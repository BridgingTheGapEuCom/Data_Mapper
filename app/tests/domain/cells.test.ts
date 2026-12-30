import { expect, test } from 'vitest';
import { branchesOf, mappingCells, omissions } from '../../src/domain/cells';
import { mappingRelations } from '../../src/domain/connections';
import type { Mapping, Operation } from '../../src/domain/formats';
import { checkUnit, mappingsOf, Schemas } from '../../src/domain/project';
import type { TreeNode } from '../../src/domain/tree';
import { columns, mappingWorkspace } from '../../src/domain/workspace';
import { frozenExamples } from './examples';

const project = frozenExamples();
/** The Mapping column of an example, by the names of the fields. */
function column(id: string, folder = '') {
  const { mapping, doc, path } = project.units.flatMap(mappingsOf).find(m => m.mapping.id === id && m.path.includes(folder))!;
  const found = { mapping, others: doc.mappings }, names = new Schemas(project, mapping.schemas, path.slice(0, path.lastIndexOf('/'))).names();
  const cell = mappingCells({ relations: mappingRelations(mapping, doc.mappings), find: () => found, names, omitted: omissions(found, 'output'), parts: new Map([['output', '']]) });
  const out = new Map<string, string | undefined>();
  (function visit(nodes: TreeNode[], at: string) { for (const n of nodes) { out.set(`${at}${n.label}`, cell(n)?.text); visit(n.children?.() ?? [], n.kind === 'part' ? '' : `${at}${n.label}/`); } })(columns(mappingWorkspace(project, path, mapping), []).at(-1)!.roots, '');
  return out;
}
const dispatch = column('map_dispatch_manifest'), run = column('map_batch_to_run'), SHIPMENT = 'Shipments/Shipment/';

test('direct copies name the input, also with several inputs', () => {
  expect(dispatch.get('ControlHeader/SourceBatchRef')).toBe('← batch.batchId');
  expect(column('map_invoice_body', 'order-to-invoice').get('customer/name')).toBe('← customer.companyName');
  expect(column('map_invoice_body', 'order-to-invoice').get('orderReference')).toBe('← order.orderId');
});

test('functions, fixed values and generated values', () => {
  expect(run.get('sourceSystem')).toBe('= "eshop"');
  expect(run.get('customers/fullName')).toBe('concat(customer.firstName, " ", customer.lastName)');
  expect(run.get('customers/tier')).toBe('default(customer.tier, "STANDARD") when missing, null, an empty text');
  expect(run.get('customers/orders/header/status')).toBe('lookup(order.status: P → PENDING, S → SHIPPED, C → COMPLETE; else "UNKNOWN")');
  expect(run.get('customers/orders/purchaseDate')).toBe('formatDate(order.purchaseDate, pattern: "DD/MM/YYYY")');
  expect(dispatch.get('ControlHeader/GeneratedTimestamp')).toBe('generate(currentDateTime)');
});

test('a condition shows all its branches', () => {
  expect(dispatch.get(`${SHIPMENT}PickList/PickLine/ItemCode`)).toBe('if pick.component exists → pick.component.ComponentSKU; else → pick.item.SKU');
  expect(column('map_package_item').get('handlingTag')).toBe('if item.weightKg ≥ 10 → "HEAVY"; else if item.weightKg ≥ 2 → "MEDIUM"; else → "LIGHT"');
  expect(run.get('customers/orders/paymentDue')).toBe('if order.paymentType ≠ "CASH" → order.paymentDue');
});

test('loops and reused mappings are at their own target, and objects without an operation are empty', () => {
  expect(dispatch.get('Shipments')).toBeUndefined();
  expect(dispatch.get(`${SHIPMENT}PickList/PickLine`)).toBe('for each shipment.items as pick');
  expect(dispatch.get(`${SHIPMENT}Consignee`)).toBe('use "Consignee" (address: shipment.order.ShippingAddress)');
  expect(run.get('customers/orders/shipments/packages/items')).toBe('for each package.items as packageItem; use "Package Item" (item: packageItem)');
});

test('intermediate values are explained', () => {
  expect(column('map_invoice_body', 'order-to-invoice').get('lines/amount')).toBe('multiply(line.quantity, price.unitPrice), where price = find(priceList.prices, sku = line.sku; else error)');
  expect(run.get('customers/addresses')).toBe('for each billingAddresses as address, where billingAddresses = filter(customer.addresses, type = "BILLING")');
});

test('rules in words keep their words; the fields inside point to them', () => {
  expect(dispatch.get(`${SHIPMENT}shipmentId`)).toBe('“Combine SHP, the order ID and the number of the shipment within its order: SHP-ORD-900451-01.”');
  expect(dispatch.get(`${SHIPMENT}PickList/PickLine/HandlingFlags/Flag`)).toBe('↑ filled with HandlingFlags');
});

test('no ID is shown, and nothing is changed in the files or in what the checker says', () => {
  const before = project.units.map(u => JSON.stringify(checkUnit(project, u)));
  for (const { mapping } of project.units.flatMap(mappingsOf)) for (const text of column(mapping.id).values()) expect(text ?? '').not.toMatch(/\b(el|def|op|map|udm)_/);
  expect(project.units.map(u => JSON.stringify(checkUnit(project, u)))).toEqual(before);
});

// What no example has.
const field = (key: string, children?: TreeNode[]): TreeNode => ({ key: `output/${key}`, kind: 'field', label: key, detail: children ? 'object' : 'string', ...children && { children: () => children } });
function cells(operations: Operation[], more: Partial<Mapping> = {}) {
  const mapping = { id: 'm', schemas: [], inputs: [{ name: 'in', type: { document: 'd', definition: 'x' } }], output: { document: 'd', definition: 'x' }, operations, ...more } as Mapping, found = { mapping, others: [mapping] };
  return mappingCells({ relations: mappingRelations(mapping, [mapping]), find: () => found, names: new Map([['address', 'Address']]), omitted: omissions(found, 'output'), parts: new Map([['output', '']]) });
}
const copy = (id: string, target: string[]): Operation => ({ id, map: { source: { from: 'in', path: [id] }, target } });

test('a whole object is one copy', () => {
  const cell = cells([copy('address', ['address'])]), street = field('address/street');
  expect(cell(field('address', [street]))?.text).toBe('← in.Address (whole object)');
  expect(cell(street)).toMatchObject({ text: '↑ filled with Address', quiet: true, relations: [{ kind: 'map' }] });
});

test('left out on purpose, and not mapped', () => {
  const cell = cells([copy('a', ['a'])], { notMapped: [{ target: ['b'], reason: 'Billing fills this in' }] });
  expect(cell(field('b'))).toMatchObject({ text: 'left out: Billing fills this in', title: 'Left out on purpose', relations: [] });
  const inner = field('c/d');
  expect(cell(field('c', [inner]))?.text).toBe('not mapped');
  expect(cell(inner)).toBeUndefined();
});

test('a branch that does not fill the target is said, and nested conditions stay readable', () => {
  const exists = (path: string) => ({ exists: { from: 'in', path: [path] } });
  const cell = cells([{ id: 'o', if: exists('x'), then: [copy('p', ['p'])], elseIf: [{ if: exists('y'), then: [{ id: 'n', if: exists('z'), then: [copy('q', ['t'])], else: [copy('r', ['t'])] }] }] }]);
  expect(cell(field('t'))?.text).toBe('if in.x exists → not filled; else if in.y exists → (if in.z exists → in.q; else → in.r)');
});

test('expressions and custom functions are shown as they are written', () => {
  const cell = cells([{ id: 'e', transform: { expression: 'a + b', target: ['e'] } }, { id: 'f', transform: { function: 'checksum', inputs: { text: { from: 'in', path: ['a'] } }, target: ['f'] } }]);
  expect(cell(field('e'))?.text).toBe('calculate a + b');
  const feel = cells([{ id: 'e', transform: { expression: { language: 'feel', text: 'a + b' }, target: ['e'] } }, { id: 'f', transform: { expression: { language: 'other', text: 'a' }, target: ['f'] } }]);
  expect([feel(field('e'))?.text, feel(field('f'))?.text]).toEqual(['calculate a + b', 'calculate {"language":"other","text":"a"}']);
  expect(cell(field('f'))?.text).toBe('checksum(text: in.a)');
});

test('the branches of one condition are alternatives; separate operations are not', () => {
  const { mapping, doc, path } = project.units.flatMap(mappingsOf).find(m => m.mapping.id === 'map_consignee')!;
  const names = new Schemas(project, mapping.schemas, path.slice(0, path.lastIndexOf('/'))).names(), find = () => ({ mapping, others: doc.mappings });
  const all = mappingRelations(mapping, doc.mappings), street = all.filter(r => r.target.endsWith('/el_d_full_street'));
  expect(branchesOf(street.toReversed(), find, names)?.map(({ word, test, text }) => ({ word, test, text }))).toEqual([
    { word: 'if', test: 'address.StreetLine2 exists', text: 'concat(address.StreetLine1, ", ", address.StreetLine2)' },
    { word: 'else', test: '', text: 'address.StreetLine1' },
  ]);
  expect(branchesOf(all, find, names)).toBeUndefined();
  const run = project.units.flatMap(mappingsOf).find(m => m.mapping.id === 'map_batch_to_run')!, items = mappingRelations(run.mapping, run.doc.mappings).filter(r => r.target.endsWith('/el_t_items'));
  expect(items).toHaveLength(2);
  expect(branchesOf(items, () => ({ mapping: run.mapping, others: run.doc.mappings }), names)).toBeUndefined();
});

test('every text has the sort of its operation, and nothing is added to the text', () => {
  const { mapping, doc, path } = project.units.flatMap(mappingsOf).find(m => m.mapping.id === 'map_dispatch_manifest')!;
  const names = new Schemas(project, mapping.schemas, path.slice(0, path.lastIndexOf('/'))).names(), find = () => ({ mapping, others: doc.mappings });
  const cell = mappingCells({ relations: mappingRelations(mapping, doc.mappings), find, names, omitted: new Map(), parts: new Map([['output', '']]) });
  const signs = new Map<string, string | undefined>();
  (function visit(nodes: TreeNode[]) { for (const n of nodes) { const c = cell(n); if (c) signs.set(n.label, c.sign); if (c?.aside) expect(c.text.slice(c.aside)).toMatch(/^, where /); visit(n.children?.() ?? []); } })(columns(mappingWorkspace(project, path, mapping), []).at(-1)!.roots);
  expect(['SourceBatchRef', 'GeneratedTimestamp', 'CarrierSCAC', 'PickLine', 'Consignee', 'commercialDock', 'Flag'].map(n => signs.get(n))).toEqual(['copy', 'function', 'words', 'loop', 'reuse', 'branch', 'up']);
});
