// The JSON Schemas of UDM and BMDL accept every example, refuse common mistakes, and know the same functions as the checker.
import { registerSchema, unregisterSchema, validate, type SchemaObject } from '@hyperjump/json-schema/draft-2020-12';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, test } from 'vitest';
import { fallbackCases, functions, codes } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { exampleFiles, root } from './examples';

const read = (p: string): any => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'));
const schemas = { udm: read('schemas/udm-0.2.schema.json'), bmdl: read('schemas/bmdl-0.2.schema.json') };
const at = (k: string) => `https://formats.test/${k}`;
for (const [k, s] of Object.entries(schemas)) registerSchema(structuredClone(s) as SchemaObject, at(k));
afterAll(() => Object.keys(schemas).forEach(k => unregisterSchema(at(k))));
const fits = async (k: 'udm' | 'bmdl', x: unknown) => (await validate(at(k), x as never)).valid;

const rfc = [...readFileSync(`${root}/RFC_UDM_BMDL.md`, 'utf8').matchAll(/<!-- file: (.*?) -->\n```json\n([\s\S]*?)```/g)].map(m => ({ name: `RFC ${m[1]}`, json: JSON.parse(m[2]!) }));
const files = [...exampleFiles().filter(f => /\.(udm|bmdl)\.json$/.test(f.path)).map(f => ({ name: f.path, json: JSON.parse(f.text!) })), ...rfc];

test('there are examples', () => expect([files.length > 25, rfc.length]).toEqual([true, 3]));
test.each(files)('$name', async ({ name, json }) => expect(await fits(name.includes('.udm.') ? 'udm' : 'bmdl', json)).toBe(true));

test('the same functions, cases and checks as the checker', () => {
  const d = schemas.bmdl.$defs, known = d.calculated.oneOf.map((x: any) => x.properties.function).filter(Boolean);
  expect(known.map((f: any) => f.const).filter(Boolean).sort()).toEqual(Object.keys(functions).sort());
  expect(known.at(-1).not.enum.sort()).toEqual(Object.keys(functions).sort());
  expect(d.calculated.oneOf.find((x: any) => x.properties.function?.const === 'default').properties.when.items.enum).toEqual(fallbackCases);
  expect(d.operation.properties.accepted.items.properties.check.enum).toEqual(codes);
  for (const [name, { inputs, needs = [], options = [] }] of Object.entries(functions)) {
    const { properties: p, required } = d.calculated.oneOf.find((x: any) => x.properties.function?.const === name);
    expect(Object.keys(p.inputs?.properties ?? {}), name).toEqual(Object.keys(inputs));
    expect(p.inputs?.required ?? [], name).toEqual(Object.keys(inputs).filter(k => !(inputs as any)[k].optional));
    expect(required.filter((k: string) => !['function', 'inputs'].includes(k)), name).toEqual(needs);
    expect(Object.keys(p), name).toEqual(expect.arrayContaining([...needs, ...options]));
  }
});

const order = rfc.find(f => f.name.includes('order.udm'))!.json, mapping = rfc.find(f => f.name.includes('bmdl'))!.json;
const el = (o: any, i = 0) => o.definitions[0].type.object.elements[i], op = (o: any, i = 0) => o.mappings[0].operations[i];
test('the expressions of the RFC', async () => {
  const shown = [...readFileSync(`${root}/RFC_UDM_BMDL.md`, 'utf8').matchAll(/```json\n(\{\n {2}"(?:expression|instruction)"[\s\S]*?)```/g)].map(m => JSON.parse(m[1]!));
  expect(shown.length).toBe(3);
  for (const transform of shown) { const o = structuredClone(mapping); o.mappings[0].operations.push({ id: 'x', transform }); expect(await fits('bmdl', o)).toBe(true); }
});
const from = { from: 'order', path: ['el_order_note'] };

describe('UDM', () => {
  test.each<[string, boolean, (o: any) => void]>([
    ['no version of the format', true, o => { delete o.udmVersion; }],
    ['a version of the format that is not known', false, o => { o.udmVersion = '0.3'; }],
    ['an unknown member', false, o => { el(o).requird = true; }],
    ['an unknown role', false, o => { el(o).role = 'field'; }],
    ['no "nullable"', false, o => { delete el(o).nullable; }],
    ['two types', false, o => { el(o).type.array = { items: { builtin: 'string' } }; }],
    ['a union in a field', false, o => { el(o).type = { union: { kind: 'types', options: [{ id: 'a', name: 'a', type: { builtin: 'string' } }, { id: 'b', name: 'b', type: { builtin: 'integer' } }] } }; }],
    ['a union with a definition of its own', true, o => { o.definitions[1] = { id: 'def_status', type: { union: { kind: 'types', options: [{ id: 'a', name: 'a', type: { builtin: 'string' } }, { id: 'b', name: 'b', type: { builtin: 'integer' } }] } } }; }],
    ['a limit with a wrong value', false, o => { o.definitions[1].constraints = [{ kind: 'maxLength', value: '3' }]; }],
    ['a rule that depends on a value', true, o => { o.definitions[0].type.object.composition = [{ kind: 'when', by: 'el_order_status', only: ['el_order_note'], cases: [{ values: ['P'], elements: ['el_order_note'] }] }]; }],
    ['an unknown rule', false, o => { o.definitions[0].type.object.composition = [{ kind: 'noneOf', required: true, options: [['a'], ['b']] }]; }],
    ['dynamic entries', true, o => { o.definitions[0].type.object.entries = { id: 'e', key: { id: 'k', type: { builtin: 'string' } }, value: { id: 'v', nullable: false, type: { builtin: 'any' } } }; }],
    ['a web address as original', false, o => { o.source = { format: 'xsd', main: 'https://example.test/a.xsd' }; }],
  ])('%s: %s', async (_, right, change) => { const o = structuredClone(order); change(o); expect(await fits('udm', o)).toBe(right); });
});

describe('BMDL', () => {
  const t = (x: object) => (o: any) => { o.mappings[0].operations[2] = { id: 'op_remark', transform: { target: ['el_inv_remark'], ...x } }; };
  test.each<[string, boolean, (o: any) => void]>([
    ['no version of the format', false, o => { delete o.bmdlVersion; }],
    ['a version of the format that is not known', false, o => { o.bmdlVersion = '0.3'; }],
    ['an unknown member of a file', false, o => { o.author = 'x'; }],
    ['an unknown member of a mapping', false, o => { o.mappings[0].notMaped = []; }],
    ['an unknown member of an operation', false, o => { op(o).comment = 'x'; }],
    ['an unknown member of "map"', false, o => { op(o).map.exlude = []; }],
    ['"exclude" without "fields"', false, o => { op(o).map.exclude = ['a']; }],
    ['two kinds of operation', false, o => { op(o).transform = { literal: 1, target: ['a'] }; }],
    ['no id', false, o => { delete op(o).id; }],
    ['an input that can be missing', true, o => { o.mappings[0].inputs[0].required = false; }],
    ['an input with a dot', false, o => { o.mappings[0].inputs[0].name = 'a.b'; }],
    ['a rule in words', true, t({ instruction: 'As agreed', inputs: { note: from } })],
    ['a rule in words and a function', false, t({ instruction: 'As agreed', function: 'nope' })],
    ['a pattern of a date', true, t({ function: 'formatDate', inputs: { value: from }, pattern: 'DD.MM.YYYY HH:mm:ss' })],
    ['a pattern with other letters', false, t({ function: 'formatDate', inputs: { value: from }, pattern: 'dd MMM yyyy' })],
    ['an expression in FEEL', true, t({ expression: { language: 'feel', text: 'upper case(note)' }, inputs: { note: from } })],
    ['an expression in another language', false, t({ expression: { language: 'jq', text: '.note' }, inputs: { note: from } })],
    ['an expression without a language', false, t({ expression: 'upper case(note)', inputs: { note: from } })],
    ['a name that FEEL reads as a subtraction', false, t({ expression: { language: 'feel', text: 'a-b' }, inputs: { 'a-b': from } })],
    ['one value from each item', true, t({ expression: { language: 'feel', text: 'sum(all)' }, inputs: { all: { from: 'order', path: ['el_lines'], as: 'line', collect: { from: 'line', path: ['el_net'] } } } })],
    ['"collect" without "as"', false, t({ expression: { language: 'feel', text: 'sum(all)' }, inputs: { all: { from: 'order', path: ['el_lines'], collect: { from: 'line' } } } })],
    ['"collect" for a function', false, t({ function: 'concat', inputs: { values: { from: 'order', as: 'line', collect: { from: 'line' } } } })],
    ['a function of the catalogue without its input', false, t({ function: 'toString', inputs: {} })],
    ['a function of the catalogue with an unknown member', false, t({ function: 'toString', inputs: { value: from }, onNoMatch: 'error' })],
    ['a function of a company', true, t({ function: 'companyNumber', inputs: { value: from } })],
    ['a note with an unknown word', false, t({ function: 'lookup', inputs: { value: from }, onNoMatch: 'ignore' })],
    ['a note with a fixed value', true, t({ function: 'lookup', inputs: { value: from }, onNoMatch: { literal: '' } })],
    ['"first" where nothing matches', false, t({ function: 'lookup', inputs: { value: from }, onNoMatch: 'first' })],
    ['an object as fixed value', false, t({ literal: { a: 1 } })],
    ['null as fixed value', true, t({ literal: null })],
    ['a condition with two tests', false, o => { o.mappings[0].operations[2] = { id: 'x', if: { exists: from, notExists: from }, then: [] }; }],
    ['"and" with one condition', false, o => { o.mappings[0].operations[2] = { id: 'x', if: { and: [{ exists: from }] }, then: [] }; }],
    ['branches', true, o => { o.mappings[0].operations[2] = { id: 'x', if: { exists: from }, then: [op(o, 2)], elseIf: [{ if: { instruction: 'On Sundays' }, then: [] }], else: [] }; }],
    ['left out without a reason', false, o => { o.mappings[0].notMapped = [{ target: ['a'], reason: ' ' }]; }],
    ['a named value with a target', false, o => { o.mappings[0].let = [{ name: 'a', function: 'toString', inputs: { value: from }, target: ['x'] }]; }],
    ['a path outside of the project', false, o => { o.mappings[0].schemas[0].path = 'C:\\a.udm.json'; }],
  ])('%s: %s', async (_, right, change) => { const o = structuredClone(mapping); change(o); expect(await fits('bmdl', o)).toBe(right); });
});
