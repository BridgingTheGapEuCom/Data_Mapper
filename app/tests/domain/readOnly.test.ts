// A file with something that is not known is only read, and what is collected from a list is followed like any other value.
import { expect, test } from 'vitest';
import { mappingRelations } from '../../src/domain/connections';
import { newMapping } from '../../src/domain/create';
import { connect, goalOf, remove, withText, type Place } from '../../src/domain/edit';
import { inputsOf, renameInput } from '../../src/domain/inputEdit';
import type { BmdlDocument } from '../../src/domain/formats';
import { mappingsOf, onlyRead, unknownOf, type Project } from '../../src/domain/project';
import { calculationDraft, ruleAt } from '../../src/domain/ruleEdit';
import { valueAt, valueGroups } from '../../src/domain/valueEdit';
import { frozenExamples } from './examples';

const examples = frozenExamples(), ID = 'map_invoice_body';
const place = (p: Project): Place => ({ project: p, unit: p.units.find(u => mappingsOf(u).some(m => m.mapping.id === ID))!, mapping: ID });
const of = (p: Place) => mappingsOf(p.unit).find(m => m.mapping.id === ID)!;
const PATH = of(place(examples)).path;
const changed = (by: (b: BmdlDocument & Record<string, unknown>) => void) => { const b = JSON.parse(examples.files.get(PATH)!.text!); by(b); return place(withText(examples, PATH, JSON.stringify(b, null, 2))); };
const REASON = 'This file has something that is not known here, so it is only for reading';

test('no example is only for reading', () => { for (const f of examples.files.keys()) expect(unknownOf(examples, f)).toEqual([]); });

test('every way to change a mapping gives the reason, and everything is still shown', () => {
  const was = place(examples), p = changed(b => { b.author = 'x'; }), { mapping, doc } = of(p), relations = mappingRelations(mapping, doc.mappings);
  expect(unknownOf(p.project, PATH)).toEqual([{ id: doc.id, text: '"author" is not known here' }]);
  expect(onlyRead(doc)).toBe(REASON);
  expect(relations).toEqual(mappingRelations(of(was).mapping, of(was).doc.mappings));
  const one = relations.find(r => r.sources.length && r.operations.length)!;
  expect([goalOf(p, one.target), ruleAt(p, one.target, one), remove(p, one, 'x'), connect(p, one.sources[0]!.key, one.target)]).toEqual([REASON, { refused: REASON }, { refused: REASON }, { refused: REASON }]);
  const groups = valueGroups(p), named = groups.find(g => g.values.length)!;
  expect(groups.map(g => g.values)).toEqual(valueGroups(was).map(g => g.values));
  expect([groups.every(g => g.locked), valueGroups(was).some(g => g.locked), valueAt(p, named)]).toEqual([true, false, { refused: REASON }]);
  const type = { path: p.project.schemas[0]!.path, definition: p.project.schemas[0]!.doc.definitions[0]!.id };
  expect(newMapping(p.project, { name: 'New', file: PATH, output: type, inputs: [{ name: 'a', type }] })).toEqual({ refused: REASON });
});

const collected = { from: 'order', path: ['el_shop_lines'], as: 'line', collect: { from: 'line', path: ['el_shop_quantity'] } };
const [INPUT] = of(place(examples)).mapping.inputs.map(i => i.name);
test('what is collected leads to its field, follows a new name, and is not lost in a form', () => {
  const p = changed(b => { b.bmdlVersion = '0.2'; const m = b.mappings.find(m => m.id === ID)!; m.operations.push({ id: 'op_total', transform: { instruction: 'Add them', inputs: { all: { ...collected, from: INPUT!, collect: { from: 'line', path: ['x'] } }, more: { from: INPUT!, path: ['a'], as: 'one', collect: { from: INPUT!, path: ['b'] } } }, target: ['el_new'] } }); }), { mapping, doc } = of(p);
  const total = mappingRelations(mapping, doc.mappings).find(r => r.operations.at(-1) === 'op_total')!;
  expect(total.sources.map(s => s.key)).toEqual([`input:${INPUT}/el_shop_lines/x`, `input:${INPUT}/b`]);
  expect(calculationDraft(mapping.operations.at(-1)!.transform!, [])!.about!.map(a => a.value)).toEqual(Object.values(mapping.operations.at(-1)!.transform!.inputs!));
  const r = renameInput(p.project, PATH, ID, INPUT!, 'renamed');
  if ('refused' in r) throw new Error(r.refused);
  const now = [r.edit, ...r.edit.also ?? []].find(f => f.path === PATH)!.text as string, op = (JSON.parse(now) as BmdlDocument).mappings.find(m => m.id === ID)!.operations.at(-1)!;
  expect(op.transform!.inputs).toEqual({ all: { from: 'renamed', path: ['el_shop_lines'], as: 'line', collect: { from: 'line', path: ['x'] } }, more: { from: 'renamed', path: ['a'], as: 'one', collect: { from: 'renamed', path: ['b'] } } });
});

test('an input that can be missing says so', () => {
  const p = changed(b => { b.bmdlVersion = '0.2'; b.mappings.find(m => m.id === ID)!.inputs[0]!.required = false; });
  expect(inputsOf(p.project, PATH, ID).map(i => i.type.endsWith(', can be missing'))).toEqual(of(p).mapping.inputs.map((_, i) => i === 0));
});
