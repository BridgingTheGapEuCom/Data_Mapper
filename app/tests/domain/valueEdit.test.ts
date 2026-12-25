import { expect, test } from 'vitest';
import { mappingRelations } from '../../src/domain/connections';
import { remove, withText, type Edit, type Place } from '../../src/domain/edit';
import type { LetValue, Operation } from '../../src/domain/formats';
import { checkUnit, mappingsOf, type Project } from '../../src/domain/project';
import { emptyDraft, readAs, ruleAt, writeRule, type Draft, type RuleAt, type Written } from '../../src/domain/ruleEdit';
import { emptyTest } from '../../src/domain/tests';
import { removeValue, valueAt, valueGroups, writeValue } from '../../src/domain/valueEdit';
import { frozenExamples } from './examples';

const project = frozenExamples();
const place = (id: string, folder = '', p: Project = project): Place => ({ project: p, unit: p.units.find(u => u.folder.includes(folder) && mappingsOf(u).some(m => m.mapping.id === id))!, mapping: id });
const mapping = (p: Place) => mappingsOf(p.unit).find(m => m.mapping.id === p.mapping)!;
const textOf = (p: Place) => p.project.files.get(mapping(p).path)!.text!;
const after = (p: Place, e: Edit) => place(p.mapping!, p.unit.folder, withText(p.project, e.path, e.text));
const edited = (w: Written) => { if ('refused' in w) throw new Error(w.refused); return w.edit; };
const got = (x: RuleAt | { refused: string }) => { if ('refused' in x) throw new Error(x.refused); return x; };
const why = (x: object) => 'refused' in x ? x.refused : 'possible';
const errors = (p: Place) => checkUnit(p.project, p.unit).filter(f => f.severity === 'error');

const ORDER = place('map_invoice_body', 'order-to-invoice'), WHOLE = { key: 'output' };
const LOOP = { key: 'output', loop: valueGroups(ORDER).find(g => g.loop)!.loop };
const lets = (p: Place) => mapping(p).mapping.let ?? [];
const inLoop = (p: Place) => mapping(p).mapping.operations.find((o: Operation) => o.id === LOOP.loop)!.forEach!.let ?? [];
const addresses = { from: 'customer', path: ['el_crm_addresses'] };
const kind = { ...emptyTest(), left: { from: 'entry', path: ['el_crm_address_type'] }, right: { literal: 'BILLING' } };
const add = (d: Partial<Draft>, owner = WHOLE, p = ORDER) => writeValue(p, got(valueAt(p, owner)), { ...emptyDraft('function'), ...d });

test('every named value of the examples goes through the form without changing a byte', () => {
  const seen: string[] = [];
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id };
    for (const g of valueGroups(p)) for (const v of g.values) {
      const at = got(valueAt(p, g, v.name));
      expect(edited(writeValue(p, at, structuredClone(at.draft))).text === textOf(p), `${id} ${v.name}`).toBe(true);
      seen.push(v.name);
    }
  }
  expect(seen.length).toBeGreaterThan(16);
  expect(seen).toEqual(expect.arrayContaining(['picks', 'shipments', 'warehouseId']));
});

test('the list says where a value belongs and what reads it', () => {
  const all = valueGroups(ORDER);
  expect(all.map(g => [g.title, g.values.map(v => v.name)])).toEqual([['Whole mapping', ['billingAddress']], ['For each line in order.lines', ['price']]]);
  expect(all[0].values[0].uses).toEqual(['street', 'city', 'country']);
  expect(all[1].values[0].uses).toEqual(['unitPrice', 'amount']);
  // The same mapping, reached from the integration.
  const unit = project.units.find(u => u.integration && valueGroups({ project, unit: u }).some(g => g.values.length))!, p = { project, unit }, g = valueGroups(p).find(x => x.values.length)!;
  const at = got(valueAt(p, g, g.values[0].name));
  expect(edited(writeValue(p, at, at.draft)).text).toBe(project.files.get(at.found.path)!.text);
});

test('new values: a filter, the first one of a list, and one that reads another', () => {
  const filter = add({ name: 'billing', function: 'filter', inputs: { items: [addresses] }, where: kind }), p = after(ORDER, edited(filter));
  expect(lets(p)[1]).toEqual({ name: 'billing', function: 'filter', inputs: { items: addresses }, as: 'entry', where: { equals: [kind.left, kind.right] } });
  expect(Object.keys(lets(p)[1])).toEqual(['name', 'function', 'inputs', 'as', 'where']);
  const next = after(p, edited(add({ name: 'first', function: 'find', inputs: { items: [{ from: 'billing' }] }, where: kind, options: { onNoMatch: 'error', onMultiple: 'first' } }, WHOLE, p)));
  expect(lets(next)[2]).toMatchObject({ inputs: { items: { from: 'billing' } }, onNoMatch: 'error', onMultiple: 'first' });
  expect(errors(next)).toEqual([]);
  // The one before cannot read the one after.
  const names = (name: string) => new Set(got(valueAt(next, WHOLE, name)).readable.map(r => r.operand.from));
  expect(names('billing').has('first') || names('billing').has('billing')).toBe(false);
  expect(names('first').has('billing')).toBe(true);
  // Without any other value, "let" comes before the operations.
  const none = after(ORDER, { path: mapping(ORDER).path, label: '', mapping: '', text: (() => { const doc = structuredClone(mapping(ORDER).doc) as { mappings: { id: string; let?: LetValue[] }[] }; for (const m of doc.mappings) if (m.id === ORDER.mapping) m.let = undefined; return JSON.stringify(doc, null, 2); })() });
  const split = after(none, { ...edited(writeValue(none, got(valueAt(none, WHOLE)), { ...emptyDraft('function'), name: 'parts', function: 'split', inputs: { value: [{ from: 'order', path: ['el_order_id'] }], separator: [{ literal: '-' }] } })) });
  const keys = Object.keys(mapping(split).mapping);
  expect(keys.indexOf('let')).toBe(keys.indexOf('operations') - 1);
  expect(lets(split)).toEqual([{ name: 'parts', function: 'split', inputs: { value: { from: 'order', path: ['el_order_id'] }, separator: { literal: '-' } } }]);
});

test('a value of a loop can read its item', () => {
  const at = got(valueAt(ORDER, LOOP));
  expect(at.readable.some(r => r.label === 'line.sku')).toBe(true);
  const p = after(ORDER, edited(add({ name: 'lineText', function: 'toString', inputs: { value: [{ from: 'line', path: ['el_line_quantity'] }] } }, LOOP)));
  expect(inLoop(p).map(l => l.name)).toEqual(['price', 'lineText']);
});

test('the test of a list reads its items, also when a field is picked', () => {
  const at = got(valueAt(ORDER, WHOLE)), inside = at.inside(addresses, 'entry');
  expect(inside.readable[0]).toMatchObject({ label: 'entry', detail: 'object' });
  expect(inside.readable.find(r => r.label === 'entry.type')).toBeDefined();
  const picked = (r: typeof inside) => { const x = readAs(ORDER, r, 'input:customer/el_crm_addresses/el_crm_address_type'); return 'refused' in x ? x.refused : x.options.map(o => o.name); };
  expect(picked(inside)).toEqual(['entry.type']);
  expect(picked(at.inside(undefined, 'entry'))).not.toContain('entry.type');
});

test('a new name is followed by everything that reads it', () => {
  const at = got(valueAt(ORDER, WHOLE, 'billingAddress')), p = after(ORDER, edited(writeValue(ORDER, at, { ...at.draft, name: 'invoiceAddress' })));
  expect(textOf(p)).toBe(textOf(ORDER).replaceAll('"billingAddress"', '"invoiceAddress"'));
  expect(errors(p)).toEqual([]);
  expect(valueGroups(p)[0].values[0].uses).toEqual(['street', 'city', 'country']);
});

test('what is not possible, and why', () => {
  const ok: Partial<Draft> = { name: 'x', function: 'find', inputs: { items: [addresses] }, where: kind };
  expect(why(add({ ...ok, name: ' ' }))).toBe('Write a name');
  expect(why(add({ ...ok, name: 'a.b' }))).toMatch(/A name has/);
  expect(why(add({ ...ok, name: 'price' }))).toMatch(/already used/);
  expect(why(add({ ...ok, name: 'billingAddress' }))).toMatch(/already used/);
  expect(why(add({ ...ok, function: '' }))).toBe('Choose a function');
  expect(why(add({ ...ok, inputs: { items: [undefined] } }))).toBe('Choose the list');
  expect(why(add({ ...ok, where: emptyTest() }))).toMatch(/Choose the field/);
  expect(why(add({ ...ok, function: 'split', inputs: { value: [addresses], separator: [undefined] } }))).toBe('Choose the separator');
  expect(why(removeValue(ORDER, WHOLE, 'billingAddress'))).toBe('billingAddress is still used by street, city, country');
});

test('removing a value that nothing reads', () => {
  const p = after(ORDER, edited(add({ name: 'x', function: 'filter', inputs: { items: [addresses] }, where: kind }, LOOP)));
  expect(textOf(after(p, edited(removeValue(p, LOOP, 'x'))))).toBe(textOf(ORDER));
});

const DISPATCH = (() => { for (const unit of project.units) for (const { mapping: { id, let: l } } of mappingsOf(unit)) if (l?.some(x => x.function === 'flatten')) return { project, unit, mapping: id } as Place; throw new Error('no example'); })();
const values = (p: Place) => valueGroups(p).flatMap(g => g.values.map(v => [g.row ? `${g.row}.${v.name}` : v.name, v.uses] as const));
const change = (p: Place, name: string, by: (d: Draft) => void, owner: { key: string; row?: string } = WHOLE) => { const at = got(valueAt(p, owner, name)), d = structuredClone(at.draft); by(d); return writeValue(p, at, d); };

test('rows and groups: what reads them, also through the names inside them', () => {
  const uses = new Map(values(DISPATCH));
  expect(uses.get('picks')).toEqual(['the value shipments', 'the value usedWarehouses']);
  expect(uses.get('picks.warehouseId')).toEqual(['the value shipments', 'the value usedWarehouses']);
  expect(uses.get('shipments')![0]).toMatch(/^the loop for /);
  // A value of the rows reads the lists and not the rows themselves.
  const at = got(valueAt(DISPATCH, { ...WHOLE, row: 'picks' }));
  const names = new Set(at.readable.map(r => r.operand.from));
  expect(['order', 'item', 'component', 'warehouseId'].every(n => names.has(n))).toBe(true);
  expect(names.has('picks') || names.has('shipments')).toBe(false);
});

test('a new name inside rows and groups is followed everywhere, and nothing else changes', () => {
  const rows = after(DISPATCH, edited(change(DISPATCH, 'picks', d => { d.each[0].as = 'sale'; d.each[1].source = { ...d.each[1].source, from: 'sale' }; })));
  expect(errors(rows)).toEqual([]);
  expect(textOf(rows)).toContain('"from": "pick.sale"');
  expect(textOf(rows)).not.toContain('"from": "pick.order"');
  // The key of the group has the same name and is another one.
  expect(textOf(rows)).toContain('"from": "shipment.order"');
  const group = after(rows, edited(change(rows, 'shipments', d => { d.by[0].name = 'sale'; })));
  expect(errors(group)).toEqual([]);
  expect(textOf(group)).not.toContain('"from": "shipment.order"');
  const inner = after(group, edited(change(group, 'warehouseId', d => { d.name = 'site'; }, { ...WHOLE, row: 'picks' })));
  expect(errors(inner)).toEqual([]);
  expect(textOf(inner)).toContain('"from": "pick.site"');
  expect(textOf(inner)).toContain('"from": "shipment.warehouseId"');
  expect(textOf(inner).split('\n').length).toBe(textOf(DISPATCH).split('\n').length);
  // A list that something reads cannot go.
  expect(why(change(DISPATCH, 'picks', d => { d.each.pop(); }))).toMatch(/component.* is not defined/);
});

test('new rows, a group of them, a value in the rows, and a loop over the groups', () => {
  const lines = { from: 'order', path: ['el_order_lines'] };
  const one = after(ORDER, edited(add({ name: 'rows', function: 'flatten', each: [{ source: lines, as: 'orderLine', keepEmpty: false }, { source: addresses, as: 'address', keepEmpty: true }] })));
  expect(lets(one)[1]).toEqual({ name: 'rows', function: 'flatten', each: [{ source: lines, as: 'orderLine' }, { source: addresses, as: 'address', keepEmpty: true }] });
  const row = { key: 'output', row: 'rows' };
  const two = after(one, edited(writeValue(one, got(valueAt(one, row)), { ...emptyDraft('function'), name: 'code', function: 'toString', inputs: { value: [{ from: 'orderLine', path: ['el_line_quantity'] }] } })));
  expect(lets(two)[1].let).toEqual([{ name: 'code', function: 'toString', inputs: { value: { from: 'orderLine', path: ['el_line_quantity'] } } }]);
  const at = got(valueAt(two, WHOLE)), item = at.inside({ from: 'rows' }, 'entry');
  expect(item.readable.map(r => r.label)).toEqual(expect.arrayContaining(['entry.orderLine.sku', 'entry.code']));
  const three = after(two, edited(add({ name: 'bySku', function: 'group', inputs: { items: [{ from: 'rows' }] }, by: [{ name: 'sku', value: { from: 'entry.orderLine', path: ['el_line_sku'] } }] }, WHOLE, two)));
  expect(lets(three)[2]).toEqual({ name: 'bySku', function: 'group', inputs: { items: { from: 'rows' } }, as: 'entry', by: [{ name: 'sku', value: { from: 'entry.orderLine', path: ['el_line_sku'] } }] });
  // Without the loop of the example, the list can be filled from the groups.
  const gone = remove(three, mappingRelations(mapping(three).mapping, mapping(three).doc.mappings).find(r => r.kind === 'forEach')!, '') as { edit: Edit }, free = after(three, gone.edit);
  const rule = got(ruleAt(free, 'output/el_inv_lines')), looped = after(free, edited(writeRule(free, rule, { ...emptyDraft('loop'), source: { from: 'bySku' }, as: 'group' })));
  expect(mapping(looped).mapping.operations.at(-1)).toEqual({ id: 'op_lines', forEach: { source: { from: 'bySku' }, as: 'group', target: ['el_inv_lines'], operations: [] } });
  expect(got(ruleAt(looped, 'output/el_inv_lines/el_inv_line_sku')).readable.map(r => r.label)).toContain('group.sku');
  expect(errors(looped)).toEqual([]);
  expect(why(add({ name: 'z', function: 'flatten' }))).toBe('Add at least one list');
  expect(why(add({ name: 'z', function: 'group', inputs: { items: [addresses] } }))).toBe('Add at least one key');
  expect(why(add({ name: 'z', function: 'group', inputs: { items: [addresses] }, by: [{ name: 'items', value: { from: 'entry' } }] }))).toMatch(/cannot use the name "items"/);
});

test('the item of a loop gets a new name, which its values and rules follow', () => {
  const loop = mappingRelations(mapping(ORDER).mapping, mapping(ORDER).doc.mappings).find(r => r.kind === 'forEach')!, at = got(ruleAt(ORDER, loop.target, loop));
  expect(at.draft).toMatchObject({ kind: 'loop', as: 'line' });
  const p = after(ORDER, edited(writeRule(ORDER, at, { ...at.draft, as: 'position' })));
  expect(textOf(p)).toBe(textOf(ORDER).replaceAll('"from": "line"', '"from": "position"').replace('"as": "line"', '"as": "position"'));
  expect(errors(p)).toEqual([]);
  expect(why(writeRule(ORDER, at, { ...at.draft, as: 'price' }))).toMatch(/already used/);
  expect(why(writeRule(ORDER, at, { ...at.draft, source: addresses }))).not.toBe('possible');
});
