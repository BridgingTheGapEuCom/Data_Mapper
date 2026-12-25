import { expect, test } from 'vitest';
import type { Change, FileEdit } from '../../src/domain/change';
import { mappingRelations } from '../../src/domain/connections';
import { remove, withText, type Edit, type Place } from '../../src/domain/edit';
import type { BmdlDocument, IntegrationDocument, Mapping, Operation } from '../../src/domain/formats';
import { addInput, inputsOf, removeInput, renameInput } from '../../src/domain/inputEdit';
import { checkUnit, mappingsOf, type Project } from '../../src/domain/project';
import { emptyDraft, ruleAt, severalAt, writeRule, type Draft, type RuleAt, type Written } from '../../src/domain/ruleEdit';
import { frozenExamples } from './examples';

const project = frozenExamples();
const place = (id: string, folder = '', p: Project = project): Place => ({ project: p, unit: p.units.find(u => u.folder.includes(folder) && mappingsOf(u).some(m => m.mapping.id === id))!, mapping: id });
const mapping = (p: Place) => mappingsOf(p.unit).find(m => m.mapping.id === p.mapping)!;
const textOf = (p: Place) => p.project.files.get(mapping(p).path)!.text!;
const relations = (p: Place) => mappingRelations(mapping(p).mapping, mapping(p).doc.mappings);
const after = (p: Place, e: Edit) => place(p.mapping!, p.unit.folder, withText(p.project, e.path, e.text));
const edited = (w: Written) => { if ('refused' in w) throw new Error(w.refused); return w.edit; };
const got = (x: RuleAt | { refused: string }) => { if ('refused' in x) throw new Error(x.refused); return x; };
const why = (x: object) => 'refused' in x ? x.refused : 'possible';
const errors = (p: Place) => checkUnit(p.project, p.unit).filter(f => f.severity === 'error').map(f => f.message);
const last = (p: Place) => mapping(p).mapping.operations.at(-1)!;
/** The example with other operations. */
const having = (p: Place, change: (m: Mapping, doc: BmdlDocument) => void) => { const { path, doc } = mapping(p), copy = structuredClone(doc) as BmdlDocument; change(copy.mappings.find(m => m.id === p.mapping)!, copy); return after(p, { path, text: `${JSON.stringify(copy, null, 2)}\n`, label: '', mapping: '' }); };

const ORDER = place('map_invoice_body', 'order-to-invoice');
const EMPTY = having(ORDER, m => { m.operations = []; });
const order = { from: 'order' };

test('several fields: equal names are only proposed, and what is decided is written', () => {
  const at = got(severalAt(EMPTY, 'output')), { sources, targets } = at.copies(order);
  expect(at).toMatchObject({ several: true, goal: [], draft: { kind: 'fields', pairs: [] } });
  const same = Object.fromEntries(sources.map(s => [s.label, s.same?.join('/')]));
  expect(same).toMatchObject({ orderDate: 'el_inv_order_date', currency: 'el_inv_currency', customerId: undefined });
  // Lists of other objects have the same name, but are not the same.
  expect(same.lines).toBeUndefined();
  expect(targets.find(t => t.label === 'billingAddress.street')).toMatchObject({ detail: 'string' });
  const draft: Draft = { ...emptyDraft('fields'), source: order, pairs: [{ source: ['el_order_date'], target: ['el_inv_order_date'] }, { source: ['el_order_currency'], target: ['el_inv_currency'] }, { source: ['el_order_customer_id'], out: true }, { source: ['el_order_lines'] }] };
  const p = after(EMPTY, edited(writeRule(EMPTY, at, draft)));
  expect(last(p)).toEqual({ id: 'op_fields', map: { source: order, fields: [{ source: ['el_order_date'], target: ['el_inv_order_date'] }, { source: ['el_order_currency'], target: ['el_inv_currency'] }], exclude: ['el_order_customer_id'] } });
  expect(errors(p)).toEqual([]);
  // Another copy cannot use the same targets.
  expect(got(severalAt(p, 'output')).copies(order).targets.filter(t => t.taken).map(t => t.label)).toEqual(['orderDate', 'currency']);
  expect(why(writeRule(p, got(severalAt(p, 'output')), draft))).toMatch(/filled more than once/);
  expect(why(writeRule(EMPTY, at, { ...draft, pairs: [{ source: ['el_order_date'] }] }))).toBe('Choose where at least one field goes');
  expect(why(writeRule(EMPTY, at, { ...draft, source: undefined }))).toBe('Choose the object that is copied');
});

test('a copy that is there: a pair is added and one is left out, and the rest stays', () => {
  const r = relations(ORDER).find(x => x.target.endsWith('el_inv_street'))!, at = got(ruleAt(ORDER, r.target, r)), op = r.operations.at(-1);
  expect(at.draft.kind).toBe('fields');
  const [first, ...rest] = at.draft.pairs;
  const p = after(ORDER, edited(writeRule(ORDER, at, { ...at.draft, pairs: [{ source: first.source, out: true }, ...rest] })));
  const map = mapping(p).mapping.operations.find(o => o.id === op)!.map!;
  expect(map.fields!.length).toBe(rest.filter(x => x.target).length);
  expect(map.exclude).toEqual([first.source[0], 'el_crm_address_type']);
});

test('the items of a loop: several fields without a target of their own', () => {
  const loop = relations(ORDER).find(r => r.kind === 'forEach')!, bare = having(ORDER, m => { m.operations.find(o => o.id === loop.operations[0])!.forEach!.operations = []; });
  const at = got(severalAt(bare, loop.target));
  const p = after(bare, edited(writeRule(bare, at, { ...emptyDraft('fields'), source: { from: 'line' }, pairs: [{ source: ['el_line_sku'], target: ['el_inv_sku'] }] })));
  expect(mapping(p).mapping.operations.find(o => o.forEach)!.forEach!.operations).toEqual([{ id: 'op_fields', map: { source: { from: 'line' }, fields: [{ source: ['el_line_sku'], target: ['el_inv_sku'] }] } }]);
  expect(errors(p)).toEqual([]);
  // Without a loop there are no items.
  expect(why(severalAt(EMPTY, loop.target))).toMatch(/Map a list to lines first/);
  expect(why(severalAt(ORDER, 'output/el_inv_currency'))).toMatch(/has no fields inside/);
  expect(why(severalAt(ORDER, 'output/el_inv_address'))).not.toBe('possible');
});

const REUSE = (() => { for (const unit of project.units) for (const { mapping: m } of mappingsOf(unit)) { const p: Place = { project, unit, mapping: m.id }, r = relations(p).find(x => x.kind === 'use'); if (r) return { p, r }; } throw new Error('no example'); })();

test('another mapping is reused, for an object or for the items of a loop', () => {
  const { p, r } = REUSE, gone = after(p, (remove(p, r, '') as { edit: Edit }).edit), old = (function find(list: Operation[]): Operation | undefined { for (const o of list) { const x = o.id === r.operations.at(-1) ? o : find([...o.forEach?.operations ?? [], ...o.then ?? [], ...o.else ?? []]); if (x) return x; } return undefined; })(mapping(p).mapping.operations)!;
  const at = got(old.use!.target ? ruleAt(gone, r.target) : severalAt(gone, r.target)), draft: Draft = { ...emptyDraft('use'), mapping: old.use!.mapping, bound: { ...old.use!.inputs } };
  expect(at.reusable.map(m => m.id)).toEqual([old.use!.mapping]);
  // The object that an input needs can be read here.
  expect(at.readable.some(x => x.definition === at.reusable[0].inputs[0].definition)).toBe(true);
  const e = edited(writeRule(gone, at, draft)), made = after(gone, e);
  expect(textOf(made)).toContain(`"mapping": "${old.use!.mapping}"`);
  expect(errors(made)).toEqual([]);
  expect(relations(made).filter(x => x.kind === 'use').map(x => x.target)).toEqual(relations(p).filter(x => x.kind === 'use').map(x => x.target));
  expect(why(writeRule(gone, at, { ...draft, bound: {} }))).toMatch(/Choose what ".*" reads/);
  expect(why(writeRule(gone, at, { ...draft, mapping: '' }))).toBe('Choose the mapping that is reused');
});

// ---- inputs ----

const edit = (c: Change): FileEdit => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
const done = (p: Project, e: FileEdit) => [...e.also ?? [], { path: e.path, text: e.text }].reduce((now, f) => withText(now, f.path, f.text), p);
const BOUND = (() => {
  for (const u of project.units) if (u.integration) for (const c of (function all(cs): IntegrationDocument['flow']['calls'] { return cs.flatMap(x => [x, ...all(x.calls ?? [])]); })(u.integration.doc.flow.calls)) for (const f of c.fills ?? []) if (f.mapping && Object.keys(f.inputs ?? {}).length) return { unit: u, path: mappingsOf(u).find(m => m.mapping.id === f.mapping)!.path, id: f.mapping, input: Object.keys(f.inputs!)[0], integration: u.integration.path };
  throw new Error('no example');
})();
const inputs = (p: Project, path: string, id: string) => p.units.flatMap(mappingsOf).find(m => m.path === path && m.mapping.id === id)!.mapping.inputs.map(i => i.name);
const unitErrors = (p: Project) => p.units.flatMap(u => checkUnit(p, u)).filter(f => f.severity === 'error').map(f => f.message);

test('an input gets a new name in its mapping and in the integrations, after a question', () => {
  const { path, id, input, integration } = BOUND, e = edit(renameInput(project, path, id, input, 'renamed')), next = done(project, e);
  expect(e.question?.items?.length).toBeGreaterThan(0);
  expect(e.also!.map(f => f.path)).toContain(integration);
  expect(inputs(next, path, id)).toContain('renamed');
  expect(unitErrors(next)).toEqual(unitErrors(project));
  // Nothing but names changes.
  expect(next.files.get(integration)!.text!.replaceAll('"renamed"', `"${input}"`)).toBe(project.files.get(integration)!.text);
  expect(edit(renameInput(project, path, id, input, input)).text).toBe(project.files.get(path)!.text);
});

test('a new input names the places that then need an origin, and can be removed again', () => {
  const { path, id, integration } = BOUND, m = project.units.flatMap(mappingsOf).find(x => x.path === path && x.mapping.id === id)!.mapping;
  const s = project.schemas.find(x => x.doc.id === m.inputs[0].type.document && x.doc.version === m.schemas.find(r => r.document === x.doc.id)!.version)!, type = { path: s.path, definition: m.inputs[0].type.definition };
  const e = edit(addInput(project, path, id, { name: 'extra', type })), next = done(project, e);
  expect(e.question?.text).toMatch(/where "extra" comes from/);
  expect(e.also).toEqual([]);
  expect(inputs(next, path, id).at(-1)).toBe('extra');
  expect(inputsOf(next, path, id).at(-1)).toMatchObject({ name: 'extra', uses: [] });
  const back = done(next, edit(removeInput(next, path, id, 'extra')));
  expect(back.files.get(path)!.text).toBe(project.files.get(path)!.text);
  expect(back.files.get(integration)!.text).toBe(project.files.get(integration)!.text);
  expect(why(addInput(project, path, id, { name: m.inputs[0].name, type }))).toMatch(/Two inputs/);
  expect(why(addInput(project, path, id, { name: 'x' }))).toBe('Choose what the input is');
  expect(why(addInput(project, path, id, { name: 'a b', type }))).toMatch(/A name has/);
});

test('a name that the mapping uses already, an input that is read, and the last one', () => {
  const { path } = mapping(ORDER), id = ORDER.mapping!;
  expect(why(renameInput(project, path, id, 'customer', 'price'))).toMatch(/already used in this mapping/);
  expect(why(renameInput(project, path, id, 'customer', 'order'))).toMatch(/Two inputs/);
  expect(why(removeInput(project, path, id, 'priceList'))).toBe('priceList is still used by the value price');
  const one = having(ORDER, m => { m.inputs = m.inputs.slice(0, 1); m.operations = []; m.let = undefined; });
  expect(why(removeInput(one.project, path, id, 'order'))).toBe('A mapping needs at least one input');
  // Where another mapping reuses it, the name changes too.
  const { p, r } = REUSE, use = JSON.stringify(mapping(p).doc).match(/"use":\{"mapping":"([^"]+)","inputs":\{"([^"]+)"/)!, e = edit(renameInput(project, mapping(p).path, use[1], use[2], 'renamed'));
  expect(r.kind).toBe('use');
  expect(e.question!.items).toEqual([expect.stringMatching(/which reuses it$/)]);
  expect(unitErrors(done(project, e))).toEqual(unitErrors(project));
});
