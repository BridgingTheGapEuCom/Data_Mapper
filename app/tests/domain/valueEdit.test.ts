import { expect, test } from 'vitest';
import { withText, type Edit, type Place } from '../../src/domain/edit';
import type { LetValue, Operation } from '../../src/domain/formats';
import { checkUnit, mappingsOf, type Project } from '../../src/domain/project';
import { emptyDraft, readAs, type Draft, type RuleAt, type Written } from '../../src/domain/ruleEdit';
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

test('every named value of the examples goes through the form without changing a byte, or says that it cannot', () => {
  const seen: string[] = [], fixed: string[] = [];
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id };
    for (const g of valueGroups(p)) for (const v of g.values) {
      const at = valueAt(p, g, v.name);
      expect('refused' in at).toBe(Boolean(v.fixed));
      if ('refused' in at) { fixed.push(v.name); continue; }
      expect(edited(writeValue(p, at, structuredClone(at.draft))).text === textOf(p), `${id} ${v.name}`).toBe(true);
      seen.push(v.name);
    }
  }
  expect(seen.length).toBeGreaterThan(12);
  expect([...new Set(fixed)].sort()).toEqual(['picks', 'shipments', 'usedWarehouses']);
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
