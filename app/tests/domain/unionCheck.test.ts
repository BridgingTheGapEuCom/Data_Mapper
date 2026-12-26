import { expect, test } from 'vitest';
import type { Operation, UdmDocument } from '../../src/domain/formats';
import { checkUnit, mappingsOf, openProject } from '../../src/domain/project';
import { copy, unionFiles, WORKFLOWS } from './union';

// What the checker says about mappings with values of several kinds. BMDL has nothing new for them: a kind is a step of a path.

const all = (operations: Operation[], edit?: Parameters<typeof unionFiles>[1]) => { const p = openProject(unionFiles(operations, edit)); return checkUnit(p, p.units.find(u => mappingsOf(u).length)!); };
const said = (operations: Operation[], edit?: Parameters<typeof unionFiles>[1]) => all(operations, edit).filter(f => f.severity !== 'info').map(f => f.message);
const but = (...ids: string[]) => WORKFLOWS.filter(o => !ids.includes(o.id));
const kindOf = (doc: UdmDocument, id: string, kind: string) => { const t = doc.definitions.find(d => d.id === id)!.type; if ('union' in t) t.union.kind = kind; };
const branch = (test: object, then: Operation[], other: Operation[]) => ({ id: 'op_if', if: test, then, else: other }) as Operation;
const fixed = (id: string, target: string[], literal: unknown) => ({ id, map: { source: { literal }, target } }) as Operation;

test('each kind to the same kind is complete', () => {
  expect(all(WORKFLOWS).filter(f => f.severity !== 'info' || !/optional and not mapped/.test(f.message)).map(f => f.message)).toEqual([]);
  expect(all(WORKFLOWS).progress.get('map_task')).toMatchObject({ missing: 0 });
});
test('a kind that nothing fills is a case that is missing', () => {
  expect(said(but('op_id_number'))).toEqual([expect.stringMatching(/one is required but filled only in some cases: to_el_id\/to_opt_id_text or to_el_id\/to_opt_id_number/)]);
  expect(said(but('op_id_text', 'op_id_number'))).toEqual([expect.stringMatching(/one is required but not mapped: to_el_id\/to_opt_id_text or/)]);
  // Of "at least one", every case of the source has to give one too.
  expect(said(but('op_phone'))).toEqual([expect.stringMatching(/one is required but filled only in some cases: to_el_contact/)]);
});
test('conditions decide by the kind that is there', () => {
  const read = copy('op_a', ['el_id', 'opt_id_text'], ['el_id', 'opt_id_text']);
  expect(said([...but('op_id_text', 'op_id_number'), branch({ exists: { from: 'call', path: ['el_id', 'opt_id_text'] } }, [read], [fixed('op_b', ['to_el_id', 'to_opt_id_number'], 0)])])).toEqual([]);
  expect(said([...but('op_id_text', 'op_id_number'), branch({ exists: { from: 'call', path: ['el_id', 'opt_id_text'] } }, [read], [])])).toEqual([expect.stringMatching(/filled only in some cases/)]);
});
test('one kind into a plain required field can be missing', () => {
  const plain = ({ task }: { task: UdmDocument }) => { const o = task.definitions[0].type; if ('object' in o) o.object.elements.push({ id: 'to_el_title', name: 'title', role: 'property', required: true, nullable: false, type: { builtin: 'string' } }); };
  expect(said([...WORKFLOWS, copy('op_title', ['el_id', 'opt_id_text'], ['el_title'])], plain)).toEqual([expect.stringMatching(/to_el_title: optional source, required target/)]);
});
test('"exactly one" and "at least one" are not the same', () => {
  // Mail and phone can both be there in the source. So both are filled in the target, and it allows only one of them.
  const one = (d: { task: UdmDocument }) => kindOf(d.task, 'to_def_contact', 'oneOf');
  expect(said(WORKFLOWS, one)).toEqual([expect.stringMatching(/only one is allowed, but more than one can be filled: to_el_contact\/to_opt_mail and to_el_contact\/to_opt_phone/)]);
  // The other way round, every message of the source is one of the target.
  expect(said(WORKFLOWS, d => kindOf(d.call, 'def_contact', 'oneOf'))).toEqual([]);
  // Two fixed values: allowed for "at least one", not for "exactly one".
  const both = [...but('op_mail', 'op_phone'), fixed('op_a', ['to_el_contact', 'to_opt_mail', 'to_el_mail'], 'a@b'), fixed('op_b', ['to_el_contact', 'to_opt_phone', 'to_el_phone'], '1')];
  expect(said(both)).toEqual([]);
  expect(said(both, one)).toHaveLength(1);
});
test('a text and a list are never there together, whatever the kind is called', () => {
  expect(said([...WORKFLOWS, fixed('op_a', ['to_el_value', 'to_opt_value_text'], 'x'), { id: 'op_b', transform: { instruction: 'All of them', target: ['to_el_value', 'to_opt_value_list'] } } as unknown as Operation])).toEqual([expect.stringMatching(/only one is allowed, but more than one can be filled: to_el_value/)]);
});
test('a required field of one kind is needed only when something else of this kind is there', () => {
  // The value is optional in the source and required in the target. Alone, there is no parameter without it.
  const strict = ({ task }: { task: UdmDocument }) => { const o = task.definitions.find(d => d.id === 'to_def_param')!.type; if ('object' in o) o.object.elements[1].required = true; };
  const title = /to_el_params\/to_opt_params_one\/to_el_param_value: optional source, required target/;
  expect(said(WORKFLOWS, strict)).toEqual([expect.stringMatching(/to_el_param_value: optional source/), expect.stringMatching(title)]);
  // An accepted remark counts for it too.
  expect(said(WORKFLOWS.map(o => o.id === 'op_value' ? { ...o, accepted: [{ check: 'optionalToRequired', reason: 'Always there' }] } as Operation : o), strict).filter(m => title.test(m))).toEqual([expect.stringMatching(/Always there/)]);
  // A function reads one kind too, so it gives nothing for the others.
  const text = { id: 'op_f', transform: { function: 'toString', inputs: { value: { from: 'call', path: ['el_id', 'opt_id_number'] } }, target: ['to_el_id', 'to_opt_id_text'] } } as unknown as Operation;
  expect(said([...but('op_id_text', 'op_id_number'), text])).toEqual([expect.stringMatching(/one is required but filled only in some cases/)]);
  expect(said([...but('op_id_number'), text])).toEqual([expect.stringMatching(/filled more than once/)]);
});
test('an object that is one of the kinds has to be complete when it is used', () => {
  expect(said(but('op_name'))).toEqual(expect.arrayContaining([expect.stringMatching(/to_el_params\/to_opt_params_one\/to_el_param_name is required but not mapped/)]));
});
test('a value of several kinds is passed on as a whole only if every kind fits', () => {
  const whole = (id: string, field: string) => copy(id, [field], [field]);
  // The objects are different definitions here, the simple kinds are not.
  expect(said([...but('op_id_text', 'op_id_number'), whole('op_id', 'el_id'), whole('op_v', 'el_value')])).toEqual([]);
  expect(said([...but('op_contact', 'op_mail', 'op_phone'), whole('op_c', 'el_contact')])).toEqual([expect.stringMatching(/one of several kinds does not fit one of several kinds \[typeMismatch\]/)]);
  const less = (d: { task: UdmDocument }) => { const t = d.task.definitions[1].type; if ('union' in t) t.union.options[1].type = { builtin: 'boolean' }; };
  expect(said([...but('op_id_text', 'op_id_number'), whole('op_id', 'el_id')], less)).toEqual([expect.stringMatching(/does not fit/)]);
  // A text is one of the kinds.
  expect(said([...but('op_id_text', 'op_id_number'), copy('op_id', ['el_id', 'opt_id_text'], ['el_id'])])).toEqual([expect.stringMatching(/optional source, required target/)]);
  expect(said([...but('op_id_text', 'op_id_number'), fixed('op_id', ['to_el_id'], 12)])).toEqual([]);
  expect(said([...but('op_id_text', 'op_id_number'), fixed('op_id', ['to_el_id'], true)])).toEqual([expect.stringMatching(/true fits none of its kinds/)]);
});
test('a value that contains itself is checked as far as it is used', () => {
  const loop = { id: 'op_v', forEach: { source: { from: 'call', path: ['el_value', 'opt_value_list'] }, as: 'v', target: ['to_el_value', 'to_opt_value_list'], operations: [
    { id: 'op_v_text', map: { source: { from: 'v', path: ['opt_value_text'] }, target: ['to_opt_value_text'] } }, { id: 'op_v_list', map: { source: { from: 'v', path: ['opt_value_list'] }, target: ['to_opt_value_list'] } }] } } as unknown as Operation;
  expect(said([...WORKFLOWS, loop])).toEqual([expect.stringMatching(/one is required but filled only in some cases: to_el_value\/to_opt_value_text or/)]);
  expect(said([...WORKFLOWS, loop, copy('op_w', ['el_value', 'opt_value_text'], ['el_value', 'opt_value_text'])])).toEqual([]);
});
test('an entry of a list can be null', () => {
  const list = (from: string, to: string, operations: Operation[]) => ({ id: 'op_n', forEach: { source: { from: 'call', path: [from] }, as: 'row', target: [to], operations } }) as Operation, own = { id: 'op_x', map: { source: { from: 'row' } } } as unknown as Operation;
  const strict = ({ task }: { task: UdmDocument }) => { for (const { type: t } of task.definitions) for (const x of [t, ...'object' in t ? t.object.elements.map(e => e.type) : []]) if ('array' in x) delete x.array.nullableItems; };
  expect(said([...WORKFLOWS, list('el_notes', 'to_el_notes', [own])])).toEqual([]);
  expect(said([...WORKFLOWS, list('el_notes', 'to_el_notes', [own])], strict)).toEqual([expect.stringMatching(/the entry can be null in the source, but not in the target/)]);
  expect(said([...WORKFLOWS, copy('op_n', ['el_notes'], ['el_notes'])], strict)).toEqual([expect.stringMatching(/an entry of the list can be null in the source, but not in the target/)]);
  // It is like an empty row: a required field needs an answer.
  const text = { id: 'op_t', map: { source: { from: 'row', path: ['el_line_text'] }, target: ['to_el_line_text'] } } as unknown as Operation;
  expect(said([...WORKFLOWS, list('el_lines', 'to_el_lines', [text])])).toEqual([expect.stringMatching(/to_el_line_text: optional source, required target/)]);
  expect(said([...WORKFLOWS, list('el_lines', 'to_el_lines', [branch({ exists: { from: 'row' } }, [text], [fixed('op_u', ['to_el_line_text'], '-')])])])).toEqual([]);
});
test('140 kinds are checked without a delay, and named in short', () => {
  const many = (d: { call: UdmDocument; task: UdmDocument }) => { for (const [doc, p] of [[d.call, ''], [d.task, 'to_']] as const) { const t = doc.definitions[1].type; if ('union' in t) { t.union.kind = 'oneOf'; for (let i = 0; i < 140; i++) t.union.options.push({ id: `${p}opt_k${i}`, name: `k${i}`, type: { ref: { definition: `${p}def_param` } } }); } } };
  const start = performance.now(), ops = [...WORKFLOWS, ...Array.from({ length: 140 }, (_, i) => copy(`op_k${i}`, ['el_id', `opt_k${i}`, 'el_param_name'], ['el_id', `opt_k${i}`, 'el_param_name']))];
  expect(said(ops, many)).toEqual([]);
  expect(performance.now() - start).toBeLessThan(2000);
  expect(said(but('op_id_text', 'op_id_number'), many)[0]).toMatch(/ or 137 more$/);
});
