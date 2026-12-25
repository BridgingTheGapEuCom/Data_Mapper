import { expect, test } from 'vitest';
import { mappingRelations, type Relation } from '../../src/domain/connections';
import { added, connect, remove, withText, type Edit, type Place } from '../../src/domain/edit';
import { mappingsOf, type Project } from '../../src/domain/project';
import { frozenExamples } from './examples';

const project = frozenExamples();
const place = (id: string, folder = '', p: Project = project): Place => ({ project: p, unit: p.units.find(u => u.folder.includes(folder) && mappingsOf(u).some(m => m.mapping.id === id))!, mapping: id });
const mapping = (p: Place) => mappingsOf(p.unit).find(m => m.mapping.id === p.mapping)!;
const relations = (p: Place) => { const m = mapping(p); return mappingRelations(m.mapping, m.doc.mappings); };
const after = (p: Place, e: Edit) => place(p.mapping!, p.unit.folder, withText(p.project, e.path, e.text));
const only = (p: Place, a: string, b: string): Edit => { const plan = connect(p, a, b); if ('refused' in plan) throw new Error(plan.refused); expect(plan.options).toHaveLength(1); return plan.options[0].edit; };
const why = (p: Place, a: string, b: string) => { const plan = connect(p, a, b); return 'refused' in plan ? plan.refused : 'possible'; };
const removed = (p: Place, target: string) => { const r = remove(p, relations(p).findLast(x => x.target === `output/${target}`)!, ''); if ('refused' in r) throw new Error(r.refused); return after(p, r.edit); };
/** The lines that are only in the first text. */
const plain = (text: string) => text.split('\n').map(l => l.replace(/,$/, '').replace(/\[\]$/, '['));
const lost = (a: string, b: string) => { const rest = plain(b); return plain(a).filter(l => { const i = rest.indexOf(l); if (i >= 0) rest.splice(i, 1); return i < 0; }); };

const ORDER = place('map_invoice_body', 'order-to-invoice');

test('a new copy adds its own lines and nothing else', () => {
  const start = removed(ORDER, 'el_inv_currency'), text = start.project.files.get(mapping(start).path)!.text!;
  const edit = only(start, 'input:order/el_order_currency', 'output/el_inv_currency');
  expect(lost(text, edit.text)).toEqual([]);
  expect(edit.operation).toBe('op_currency');
  const now = after(start, edit);
  expect(mapping(now).mapping.operations.at(-1)).toEqual({ id: 'op_currency', map: { source: { from: 'order', path: ['el_order_currency'] }, target: ['el_inv_currency'] } });
  // The order in which the two fields are chosen does not matter.
  expect(only(start, 'output/el_inv_currency', 'input:order/el_order_currency').text).toBe(edit.text);
});

test('removing and adding again gives the same relationship, for every simple copy in the examples', () => {
  const same = (r: Relation) => JSON.stringify([r.target, r.sources, r.via]);
  let n = 0;
  for (const unit of project.units) for (const { mapping: { id } } of mappingsOf(unit)) {
    const p: Place = { project, unit, mapping: id }, all = relations(p), text = project.files.get(mapping(p).path)!.text!;
    for (const r of all) {
      const gone = remove(p, r, '');
      if ('refused' in gone) continue;
      // Valid JSON, and only lines of the operation are gone.
      const next = JSON.parse(gone.edit.text), before = JSON.parse(text);
      expect(next.mappings.length).toBe(before.mappings.length);
      // A branch that keeps its place becomes empty.
      expect(lost(gone.edit.text, text).filter(l => !r.conditional || l.trim() !== '"then": ['), r.id).toEqual([]);
      if (r.kind !== 'map' || r.conditional || r.via.length || r.sources.length !== 1 || !/^input:.+\//.test(r.sources[0].key) || !r.target.includes('/')) continue;
      const without = { project: withText(project, gone.edit.path, gone.edit.text) }, unitNow = without.project.units.find(u => u.folder === unit.folder && u.integration?.path === unit.integration?.path)!;
      const start: Place = { ...without, unit: unitNow, mapping: id }, plan = connect(start, r.sources[0].key, r.target);
      if ('refused' in plan) throw new Error(`${r.id}: ${plan.refused}`);
      expect(lost(gone.edit.text, plan.options[0].edit.text), r.id).toEqual([]);
      const again = after(start, plan.options[0].edit);
      expect(relations(again).map(same).sort(), r.id).toEqual(all.map(same).sort());
      n++;
    }
  }
  expect(n).toBeGreaterThan(20);
});

test('inside a loop, the item is read; without the loop, the list has to be mapped first', () => {
  const start = removed(ORDER, 'el_inv_lines/el_inv_sku'), line = only(start, 'input:order/el_order_lines/el_line_sku', 'output/el_inv_lines/el_inv_sku');
  expect(relations(after(start, line)).at(-1)).toMatchObject({ kind: 'map', target: 'output/el_inv_lines/el_inv_sku' });
  expect(line.text).toContain('"from": "line"');

  const empty = removed(ORDER, 'el_inv_lines');
  expect(why(empty, 'input:order/el_order_lines/el_line_sku', 'output/el_inv_lines/el_inv_sku')).toBe('sku is inside the list lines. Map a list to lines first');
  const loop = only(empty, 'input:order/el_order_lines', 'output/el_inv_lines'), made = after(empty, loop);
  expect(mapping(made).mapping.operations.at(-1)).toEqual({ id: 'op_lines', forEach: { source: { from: 'order', path: ['el_order_lines'] }, as: 'line', target: ['el_inv_lines'], operations: [] } });
  expect(added(empty, loop).errors).toEqual([]);
  const inner = after(made, only(made, 'input:order/el_order_lines/el_line_sku', 'output/el_inv_lines/el_inv_sku'));
  expect(mapping(inner).mapping.operations.at(-1)!.forEach!.operations).toEqual([{ id: 'op_sku', map: { source: { from: 'line', path: ['el_line_sku'] }, target: ['el_inv_sku'] } }]);
});

test('new lines have the style of the examples: the text is the same as before the removal', () => {
  const p = place('map_invoice_path', 'order-to-invoice'), text = project.files.get(mapping(p).path)!.text!;
  // The ID is made from the name of the field.
  expect(only(removed(p, 'el_path_customer_id'), 'input:order/el_order_customer_id', 'output/el_path_customer_id').text.replace('"op_customer_id"', '"op_path_customer_id"').split('\n').map(l => l.trim()).join(' ').replace(/([[{]) | ([\]}])/g, '$1$2'))
    .toBe(text.split('\n').map(l => l.trim()).join(' ').replace(/([[{]) | ([\]}])/g, '$1$2'));
});

test('what cannot be mapped is refused in words', () => {
  expect(why(ORDER, 'input:order/el_order_id', 'output/el_inv_currency')).toBe('currency is already filled. Remove its mapping first');
  expect(why(ORDER, 'input:order/el_order_id', 'input:order/el_order_currency')).toBe('Only fields of the output can be filled');
  expect(why(ORDER, 'output/el_inv_currency', 'output/el_inv_order_date')).toBe('The value has to come from an input');
  expect(why(ORDER, 'input:order', 'output/el_inv_currency')).toBe('Choose a field, not a whole part');
  const start = removed(ORDER, 'el_inv_currency');
  expect(why(start, 'input:order/el_order_lines', 'output/el_inv_currency')).toBe('lines is a list, but currency takes one value');
  expect(why(start, 'input:order/el_order_lines/el_line_sku', 'output/el_inv_currency')).toBe('sku is inside the list lines, and no loop here goes through that list');
  const dispatch = place('map_dispatch_manifest'), all = relations(dispatch), consignee = all.find(r => r.kind === 'use')!;
  expect(why(dispatch, 'input:batch/el_o_batch_id', `${consignee.target}/el_d_name`)).toMatch(/^This is filled by the reused mapping "Consignee"/);
  const inside = all.find(r => r.operations.includes(consignee.operations.at(-1)!) && r !== consignee)!;
  expect(remove(dispatch, inside, '')).toEqual({ refused: 'This belongs to the reused mapping "Consignee". Open that mapping to change it' });
});

test('a type that does not fit is made, with the warning of the checker', () => {
  const start = removed(ORDER, 'el_inv_currency'), edit = only(start, 'input:order/el_order_date', 'output/el_inv_currency');
  expect(added(start, edit)).toMatchObject({ errors: [], warnings: [{ message: expect.stringContaining('date does not fit string') }] });
});

test('removing: one field of a copy, a loop with its content, and a condition as a whole', () => {
  const p = ORDER, what = (q: Place, target: string) => { const r = remove(q, relations(q).findLast(x => x.target === `output/${target}`)!, ''); return 'refused' in r ? r.refused : r.what; };
  expect(what(p, 'el_inv_address/el_inv_street')).toBe('Remove this field from the copy');
  expect(relations(removed(p, 'el_inv_address/el_inv_street')).map(r => r.target)).toContain('output/el_inv_address/el_inv_city');
  expect(what(p, 'el_inv_lines')).toBe('Remove the loop and the 3 operations in it');
  const c = place('map_consignee');
  // One branch after the other; the condition goes with the last one.
  expect(what(c, 'el_d_full_street')).toBe('Remove this mapping for this case');
  const one = removed(c, 'el_d_full_street');
  expect(mapping(one).mapping.operations.find(o => o.if && JSON.stringify(o).includes('el_d_full_street'))).not.toHaveProperty('else');
  expect(what(one, 'el_d_full_street')).toBe('Remove this mapping and its condition');
  expect(relations(removed(one, 'el_d_full_street')).some(r => r.target.endsWith('el_d_full_street'))).toBe(false);
});

test('in an integration, the mapping behind the message part is changed', () => {
  const unit = project.units.find(u => u.folder.endsWith('invoice-integration'))!, p: Place = { project, unit };
  expect(why(p, 'call_eapi/part_eapi_req_path/x', 'call_eapi/unknown/y')).toBe('No mapping fills this part of the message yet');
});

test('line ends and indentation of the file are kept', () => {
  const path = mapping(ORDER).path, text = project.files.get(path)!.text!.replaceAll('  ', '\t').replaceAll('\n', '\r\n');
  const p = place('map_invoice_body', 'order-to-invoice', withText(project, path, text)), edit = only(removed(p, 'el_inv_currency'), 'input:order/el_order_currency', 'output/el_inv_currency');
  expect(edit.text.replaceAll('\r\n', '')).not.toContain('\n');
  expect(edit.text).toContain('\r\n\t\t\t\t{\r\n\t\t\t\t\t"id": "op_currency"');
});
