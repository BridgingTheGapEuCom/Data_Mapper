import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { significant, type Conversion } from '../../src/domain/convert/report';
import { compareVersions } from '../../src/domain/convert/versions';
import type { Definition, Type } from '../../src/domain/formats';
import { usesNew } from '../../src/domain/project';
import { places } from './places';
import { union } from './union';
import { bytes, imported, textOf, update } from './updating';

// Values of several kinds, and lists with null in them: from JSON Schema and back, to XSD, and between two versions.

const S = 'https://json-schema.org/draft/2020-12/schema', T = { type: 'string' }, N = { type: 'number' };
const read = (schema: object, name = 's.json') => importSchema({ files: [{ path: name, bytes: bytes(JSON.stringify(schema)) }], main: name, used: [] });
/** The title of the file itself is a remark. */
const codes = (c: Conversion<unknown>) => c.notes.filter(n => n.code !== 'remark').map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();
const write = (definitions: Definition[], format: 'json-schema' | 'xsd' = 'json-schema') => exportSchema({ format, doc: { id: 'udm_x', version: '1', definitions } });
const thing = (...parts: string[]) => ({ type: 'object', properties: Object.fromEntries(parts.map(p => [p, T])) });
const field = async (schema: object, more: object = {}) => { const { conversion: c } = await read({ $schema: S, title: 'R', type: 'object', properties: { f: schema }, ...more }); return { c, f: c.result && places(c.result).get('R / f') as unknown[] }; };
const $defs = { A: thing('a'), B: thing('b'), C: thing('a', 'c') };

describe('from JSON Schema and back', () => {
  test.each<[string, object, unknown, string[]]>([
    ['a list of types', { type: ['string', 'number'] }, { types: { string: 'string', number: 'decimal' } }, []],
    ['exactly one stays exactly one', { oneOf: [T, N] }, { oneOf: { string: 'string', number: 'decimal' } }, []],
    ['at least one stays at least one', { anyOf: [T, N] }, { anyOf: { string: 'string', number: 'decimal' } }, []],
    ['a value, an object and a list', { oneOf: [T, thing('x'), { type: 'array', items: N }] }, { oneOf: { string: 'string', object: { fields: ['x'] }, list: { items: 'decimal' } } }, []],
    ['a list with a limit, and one entry', { anyOf: [{ $ref: '#/$defs/A' }, { type: 'array', items: { $ref: '#/$defs/A' }, minItems: 1 }] }, { anyOf: { A: { uses: 'A' }, list: { items: { uses: 'A' }, minItems: 1 } } }, []],
    ['definitions that have nothing in common', { oneOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }] }, { oneOf: { A: { uses: 'A' }, B: { uses: 'B' } } }, []],
    ['titles are names', { oneOf: [{ ...T, title: 'Words' }, { ...N, title: 'Amount' }] }, { oneOf: { Words: 'string', Amount: 'decimal' } }, []],
    ['null is no kind', { oneOf: [T, N, { type: 'null' }] }, { oneOf: { string: 'string', number: 'decimal' } }, []],
    ['one kind and null is one kind', { anyOf: [T, { type: 'null' }] }, 'string', []],
    ['null in a list', { type: 'array', items: { type: ['string', 'null'] } }, { items: 'string', nullableItems: true }, []],
    ['null in a list of several kinds', { type: 'array', items: { type: ['string', 'boolean', 'null'] } }, { items: { types: { string: 'string', boolean: 'boolean' } }, nullableItems: true }, []],
  ])('%s', async (_, schema, type, notes) => {
    const { c, f } = await field(schema, { $defs });
    expect([f![6], codes(c)]).toEqual([type, notes]);
    const back = write(c.result!), again = await read(JSON.parse(back.result!));
    expect(significant(back)).toEqual([]);
    expect((places(again.conversion.result!).get('R / f') as unknown[])[6]).toEqual(type);
  });
  test('a title that became the name of a kind is not reported as lost', async () => {
    const { c } = await field({ oneOf: [{ ...T, title: 'Words' }, { ...N, title: 'Amount' }] });
    expect(c.notes.map(n => [n.code, n.at])).toEqual([['remark', 'R']]);
  });
  test('null is asked of the field', async () => {
    for (const [schema, nullable] of [[{ oneOf: [T, N, { type: 'null' }] }, true], [{ oneOf: [T, N] }, false], [{ type: ['string', 'number', 'null'] }, true]] as const) expect((await field(schema)).f![2]).toBe(nullable);
  });
  test('definitions with a field in common are one object, and the report says what that loses', async () => {
    const { c, f } = await field({ oneOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/C' }] }, { $defs });
    expect(f![6]).toEqual({ fields: ['a', 'c'] });
    expect(codes(c)).toContain('approximated! oneOf');
  });
  test('something that contains itself through one of its kinds', async () => {
    const { conversion: c } = await read({ $schema: S, $ref: '#/$defs/Value', $defs: { Value: { oneOf: [T, { type: 'array', items: { $ref: '#/$defs/Value' } }] } } });
    expect(places(c.result!).get('Value')).toEqual({ oneOf: { string: 'string', list: { items: { uses: 'Value' } } } });
  });
  test('30 definitions as alternatives, which could not be combined before', async () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`D${i}`, thing(`f${i}`)]));
    const { c, f } = await field({ oneOf: Object.keys(many).map(k => ({ $ref: `#/$defs/${k}` })) }, { $defs: many });
    expect([Object.keys((f![6] as { oneOf: object }).oneOf).length, codes(c)]).toEqual([30, []]);
  });
  test('the version of the format goes up only where something needs it', async () => {
    const needs = async (schema: object) => usesNew((await field(schema)).c.result!);
    expect([await needs(T), await needs({ type: ['string', 'null'] }), await needs({ type: 'array', items: T })]).toEqual([false, false, false]);
    expect([await needs({ type: ['string', 'number'] }), await needs({ type: 'array', items: { type: ['string', 'null'] } })]).toEqual([true, true]);
  });
});

test('the Language Server Protocol: every definition is there, and what is not exact is in the report', async () => {
  const text = readFileSync(new URL('../samples/lsp/metaModel.schema.json', import.meta.url), 'utf8'), a = await importSchema({ files: [{ path: 'lsp.json', bytes: bytes(text) }], main: 'lsp.json', used: [] }), all = places(a.conversion.result!);
  expect([a.choices.length, a.conversion.result!.filter(d => d.name).length]).toEqual([27, 27]);
  expect((all.get('Request / params') as unknown[])[6]).toEqual({ anyOf: { Type: { uses: 'Type' }, list: { items: { uses: 'Type' } } } });
  expect((all.get('EnumerationEntry / value') as unknown[])[6]).toEqual({ types: { string: 'string', number: 'decimal' } });
  // That it can be imported does not make it exact.
  expect(significant(a.conversion).map(n => n.code).sort()).toEqual(['anyOf', 'anyOf', 'closed']);
  const it = (await imported([{ path: 'lsp.json', bytes: bytes(text) }]))!, same = await update(it, () => {}), more = await update(it, u => { u.field('Request/params').required = true; });
  expect(textOf(same.answer.files![0].bytes)).toBe(text);
  const want = JSON.parse(text); want.definitions.Request.required.push('params');
  expect(more.answer.problem ?? more.answer.rows.flatMap(r => r.reasons.map(x => x.text))).toEqual([]);
  expect(JSON.parse(textOf(more.answer.files![0].bytes))).toEqual(want);
});

describe('to XSD', () => {
  const doc = (type: Type, more: Definition[] = []): Definition[] => [{ id: 'r', name: 'R', type: { object: { elements: [{ id: 'f', name: 'f', role: 'element', required: true, nullable: false, type: { ref: { definition: 'u' } } }] } } }, { id: 'u', type }, ...more];
  test('simple kinds are a union, and come back', async () => {
    const out = write(doc(union('anyOf', ['i', 'integer', { builtin: 'integer' }], ['d', 'date', { builtin: 'date' }])), 'xsd');
    expect(out.result).toMatch(/<xs:union/);
    const back = await importSchema({ files: [{ path: 'x.xsd', bytes: bytes(out.result!) }], main: 'x.xsd', used: [] });
    expect((places(back.conversion.result!).get('R / f') as unknown[])[6]).toEqual({ anyOf: { integer: 'integer', date: 'date' } });
  });
  test('XML cannot tell an object from a text here, and the report says so', () => {
    const out = write(doc(union('oneOf', ['t', 'string', { builtin: 'string' }], ['o', 'object', { ref: { definition: 'o' } }]), [{ id: 'o', type: { object: { elements: [] } } }]), 'xsd');
    expect(codes(out)).toContain('lost! several-kinds');
  });
});

describe('between two versions', () => {
  const doc = (side: string, kind: string, kinds: [string, Type][], nulls = false): Definition[] => [
    { id: `${side}r`, name: 'R', type: { object: { elements: [{ id: `${side}f`, name: 'f', role: 'property', required: true, nullable: false, type: { ref: { definition: `${side}u` } } }, { id: `${side}l`, name: 'l', role: 'property', required: false, nullable: false, type: { ref: { definition: `${side}a` } } }] } } },
    { id: `${side}u`, type: union(kind, ...kinds.map(([n, t]) => [`${side}:${n}`, n, t] as [string, string, Type])) }, { id: `${side}a`, type: { array: { items: { builtin: 'string' }, ...nulls && { nullableItems: true } } } },
  ];
  const s: Type = { builtin: 'string' }, n: Type = { builtin: 'decimal' }, b: Type = { builtin: 'boolean' };
  const options = (all: Definition[]) => all.flatMap(d => 'union' in d.type ? d.type.union.options.map(o => o.id) : []);
  const compare = (x: Definition[], y: Definition[]) => { const c = compareVersions(x, y); return { ids: options(c.definitions), gone: c.gone.map(t => t.at), added: c.added.map(t => t.at), different: c.different.map(d => `${d.at} ${d.text}`).join('; ') }; };
  test('the order of the kinds does not matter', () => {
    expect(compare(doc('o', 'oneOf', [['string', s], ['number', n]]), doc('n', 'oneOf', [['number', n], ['string', s]]))).toEqual({ ids: ['o:number', 'o:string'], gone: [], added: [], different: '' });
  });
  test('a kind with a new name is not guessed from its type, also if it is the only one', () => {
    expect(compare(doc('o', 'oneOf', [['string', s], ['number', n]]), doc('n', 'oneOf', [['Words', s], ['number', n]]))).toMatchObject({ ids: ['n:Words', 'o:number'], gone: ['R / f / (as string)'], added: ['R / f / (as Words)'] });
  });
  test('two that could both be meant are not guessed', () => {
    const c = compare(doc('o', 'oneOf', [['one', s], ['two', s]]), doc('n', 'oneOf', [['three', s], ['four', s]]));
    expect([c.gone.length, c.added.length, c.ids.some(i => i.startsWith('o:'))]).toEqual([2, 2, false]);
  });
  test('one more, and one less', () => {
    const c = compare(doc('o', 'anyOf', [['string', s], ['number', n]]), doc('n', 'anyOf', [['string', s], ['boolean', b]]));
    expect([c.ids[0], c.gone.length, c.added.length]).toEqual(['o:string', 1, 1]);
  });
  test('exactly one is not the same as at least one, and null in a list is a difference', () => {
    expect(compare(doc('o', 'oneOf', [['string', s], ['number', n]]), doc('n', 'anyOf', [['string', s], ['number', n]])).different).toMatch(/one or more of several kinds/);
    expect(compare(doc('o', 'oneOf', [['string', s], ['number', n]]), doc('n', 'oneOf', [['string', s], ['number', n]], true)).different).toMatch(/null/);
  });
});
