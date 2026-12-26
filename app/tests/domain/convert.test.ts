import fs from 'node:fs';
import path from 'node:path';
import { registerSchema, unregisterSchema, validate, type SchemaObject } from '@hyperjump/json-schema/draft-2020-12';
import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { decode, encodingOf } from '../../src/domain/convert/bytes';
import { parse } from '../../src/domain/convert/read';
import { grouped, isBlocked, LIMITS, Report, significant, toConfirm, type Conversion, type Note } from '../../src/domain/convert/report';
import type { SourceFile } from '../../src/domain/convert/sources';
import { importedSchema, usedIds } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { Definition, UdmDocument } from '../../src/domain/formats';
import { openProject, originalsOf } from '../../src/domain/project';
import { checkSchema, SchemaModel } from '../../src/domain/schema';
import { exampleFiles } from './examples';

const bytes = (t: string) => new TextEncoder().encode(t), json = (v: unknown) => bytes(JSON.stringify(v));
const file = (p: string, v: unknown, loose = false): SourceFile => ({ path: p, loose, bytes: v instanceof Uint8Array ? v : typeof v === 'string' ? bytes(v) : json(v) });
const samples = path.resolve(import.meta.dirname, '../samples');
const sample = (...names: string[]) => names.map(n => file(n, new Uint8Array(fs.readFileSync(path.join(samples, 'orders', n)))));
const orders = () => sample('schemas/orders.json', 'common/types.yaml');
const run = (files: SourceFile[], main = files[0].path, chosen?: string[], used: string[] = []) => importSchema({ files, main, chosen, used });
const one = (schema: unknown) => run([file('a.json', schema)]);
const object = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more });
const codes = (c: Conversion<unknown>) => c.notes.map(n => `${n.outcome} ${n.code}`).sort();
const blocking = (c: Conversion<unknown>) => c.notes.filter(n => n.outcome === 'blocking').map(n => n.code);
const udm = (definitions: Definition[]): UdmDocument => ({ id: 'udm_x', version: '0.1', name: 'X', definitions });
const field = (name: string, more: object = {}) => ({ id: `el_${name}`, name, role: 'property', required: false, nullable: false, type: { builtin: 'string' }, ...more });
const thing = (...elements: object[]) => udm([{ id: 'def_a', name: 'A', type: { object: { elements } } } as Definition]);

/** A schema by the names of things, without IDs. */
function shape(definitions: Definition[]) {
  const all = new Map(definitions.map(d => [d.id, d]));
  const type = (t: Definition['type']): unknown => {
    if ('object' in t) return { fields: Object.fromEntries(t.object.elements.map(e => [e.name, { role: e.role, required: e.required, nullable: e.nullable, description: e.description, type: type(e.type) }])) };
    if (!('ref' in t)) return t;
    const d = all.get(t.ref.definition)!;
    return d.name ? { uses: d.name } : type(d.type);
  };
  return Object.fromEntries(definitions.filter(d => d.name).map(d => [d.name, type(d.type)]).sort());
}

describe('the report', () => {
  test('what a converter does not deal with is reported by itself, and blocks nothing', () => {
    const report = new Report(k => `no ${k}`), look = report.look({ a: 1, b: 2, c: 3, d: 4 }, { at: 'here' });
    look.take('a'); look.skip('b'); look.note('c', 'approximated', 'rule', 'c is different', false);
    const c = report.finish('done');
    expect(c).toEqual({ result: 'done', preserved: 1, notes: [
      { outcome: 'approximated', code: 'rule', text: 'c is different', significant: false, key: 'c', at: 'here' },
      { outcome: 'lost', code: 'not-understood', text: 'no d', significant: true, key: 'd', at: 'here' }] });
    expect(significant(c)).toHaveLength(1);
  });
  test('a blocking note takes the result away, and is not something to confirm', () => {
    const report = new Report(k => k);
    report.note({ outcome: 'blocking', code: 'x', text: 'x', significant: true, at: 'x' });
    const c = report.finish('done');
    expect([c.result, isBlocked(c), significant(c)]).toEqual([undefined, true, []]);
  });
  test('what only the original has to say needs no confirmation, if the original is kept', () => {
    const n = (code: string, outcome: Note['outcome'] = 'lost'): Note => ({ outcome, code, text: code, significant: true, at: '' }), c = { preserved: 0, notes: [n('closed'), n('order'), n('namespaces'), n('oneOf', 'approximated'), n('no-uniqueItems')] };
    expect(toConfirm(c, true).map(n => n.code)).toEqual(['oneOf', 'no-uniqueItems']);
    // Without the original, and in another format, all of it is gone. It is in the report in any case.
    expect(toConfirm(c)).toHaveLength(5);
    expect(grouped(c.notes).flatMap(g => g.rules)).toHaveLength(5);
  });
  test('the groups are in the order of what matters', () => {
    const n = (outcome: Note['outcome'], code: string, s: boolean, text = code): Note => ({ outcome, code, text, significant: s, at: '' });
    const all = grouped([n('lost', 'a', false), n('lost', 'b', true), n('approximated', 'c', false), n('lost', 'b', true), n('lost', 'b', true, 'other')]);
    expect(all.map(g => [g.outcome, g.count, g.rules.map(r => `${r.text} ${r.list.length}`)])).toEqual([['approximated', 1, ['c 1']], ['lost', 4, ['b 2', 'other 1', 'a 1']]]);
  });
  test('an invented keyword is reported wherever it is, in an import', async () => {
    const x = { newRule: 1 }, a = await one({ $defs: { A: object({ f: { type: 'string', ...x }, o: { ...object({ g: { type: 'integer' } }), ...x }, r: { $ref: '#/$defs/B', ...x }, n: { ...x } }, x), B: { type: 'string', ...x } }, $ref: '#/$defs/A' });
    expect(a.conversion.notes.filter(n => n.text.includes('newRule')).map(n => n.at).sort()).toEqual(['A', 'A / f', 'A / n', 'A / o', 'A / r', 'B']);
    // JSON Schema says that a word it does not have changes nothing. One that is only written in another way was meant as a rule.
    expect(a.conversion.notes.map(n => [n.code, n.significant])).toEqual(a.conversion.notes.map(() => ['unknown-word', false]));
    expect((await one({ type: 'string', maxlength: 5 })).conversion.notes.map(n => [n.code, n.significant])).toEqual([['not-understood', true]]);
    expect((await one({ type: 'string', ...x })).conversion.notes).toHaveLength(1);
    // An addition with "x-" is known to say nothing about messages.
    expect((await one({ type: 'string', 'x-new': 1 })).conversion.notes.map(n => [n.code, n.significant])).toEqual([['extension', false]]);
  });
  test('and in an export', () => {
    const x = { extra: 1 }, doc = { ...thing({ ...field('f'), ...x }), ...x } as unknown as UdmDocument;
    Object.assign(doc.definitions[0], x); Object.assign((doc.definitions[0].type as { object: object }).object, x);
    expect(exportSchema({ format: 'json-schema', doc }).notes.map(n => n.at).sort()).toEqual(['A', 'A', 'A / f', 'X']);
  });
});

describe('reading files', () => {
  test('of two equal keys, none is chosen', async () => {
    await expect(parse('a.json', bytes('{\n "a": 1,\n "a": 2 }'))).rejects.toThrow('"a" is there twice in one object, in line 3');
    await expect(parse('a.yaml', bytes('a: 1\na: 2'))).rejects.toThrow('not valid YAML');
    expect((await parse('a.json', bytes('{"a":{"a":1},"b":[{"a":1},{"a":2}]}'))).value).toEqual({ a: { a: 1 }, b: [{ a: 1 }, { a: 2 }] });
  });
  test.each([['{"a": 1,}', 'line 1'], ['{"a": }', 'line 1'], ['', 'line 1'], ['{} {}', 'line 1'], ['{\n// x\n}', 'line 2']])('%s is not valid JSON', async (t, where) => { await expect(parse('a.json', bytes(t))).rejects.toThrow(where); });
  test('YAML is read as version 1.2', async () => { expect((await parse('a.yml', bytes('country: NO\nday: 2026-12-24\n200: ok'))).value).toEqual({ country: 'NO', day: '2026-12-24', 200: 'ok' }); });
  test('a file that would grow without end, or has no end, is refused', async () => {
    const grow = `a: &a [x,x,x,x,x,x,x,x,x]\n${[...'bcdefgh'].map((c, i) => `${c}: &${c} [${Array(9).fill(`*${'abcdefgh'[i]}`).join(',')}]`).join('\n')}`;
    await expect(parse('a.yaml', bytes(grow))).rejects.toThrow('cannot be read');
    await expect(parse('a.yaml', bytes('a: &a\n  b: *a'))).rejects.toThrow();
    for (const [name, n] of [['a.json', 2000], ['a.json', 200_000], ['a.yaml', 20_000]] as const) await expect(parse(name, bytes('['.repeat(n) + ']'.repeat(n)))).rejects.toThrow('nested');
  });
  test('the encoding is the one of the file', async () => {
    const utf16 = new Uint8Array([0xFF, 0xFE, ...[...'{"a":"ą"}'].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    expect((await parse('a.json', utf16)).value).toEqual({ a: 'ą' });
    expect((await parse('a.json', new Uint8Array([0xEF, 0xBB, 0xBF, ...bytes('{"a":"ą"}')]))).value).toEqual({ a: 'ą' });
    await expect(parse('a.json', new Uint8Array([0x22, 0xB9, 0x22]))).rejects.toThrow('UTF-8');
    const xml = new Uint8Array([...bytes('<?xml version="1.0" encoding="windows-1250"?><a>'), 0xB9]);
    expect([encodingOf(xml), decode(xml).at(-1)]).toEqual(['windows-1250', 'ą']);
  });
  test('lines are found for the report, in JSON and YAML', async () => {
    const a = await run(orders());
    const at = (t: string) => a.conversion.notes.find(n => n.text.includes(t))?.external;
    expect(at('$comment')).toEqual({ file: 'schemas/orders.json', pointer: '', line: 1 });
    const b = await run([file('a.yaml', 'type: object\nproperties:\n  a:\n    type: string\n  b:\n    type: string\n    contentMediaType: a/b\n$schema: https://json-schema.org/draft/2020-12/schema')]);
    expect(b.conversion.notes[0].external).toEqual({ file: 'a.yaml', pointer: '/properties/b', line: 6 });
  });
  test.each([[{ openapi: '3.2.0' }, 'OpenAPI 3.2.0'], [{ openapi: 3 }, 'OpenAPI 3.'], [{ swagger: '1.2' }, 'OpenAPI 1.2'], [{ hello: 1 }, 'known format'], [[1], 'known format'], ['<xs:schema/>', 'not valid XML'], ['<a/>', 'not an XSD']])('%j is refused with a reason', async (v, text) => {
    const { conversion } = await one(v);
    expect([conversion.result, conversion.notes.map(n => n.outcome)]).toEqual([undefined, ['blocking']]);
    expect(conversion.notes[0].text).toContain(text);
  });
});

describe('references between files', () => {
  const main = (ref: string) => object({ a: { $ref: ref } }), type = { $defs: { T: { type: 'string' } } };
  test('files of a folder are found by their path, and circles end', async () => {
    const a = await run([file('x/a.json', main('../y/b.json#/$defs/T')), file('y/b.json', { $defs: { T: object({ back: { $ref: '../x/a.json' }, self: { $ref: '#/$defs/T' } }) } }), file('y/other.json', type)]);
    expect([isBlocked(a.conversion), a.needs.map(n => n.found), a.unused]).toEqual([false, [true, true], ['y/other.json']]);
    expect(shape(a.conversion.result!)).toMatchObject({ a: { fields: { a: { type: { uses: 'T' } } } }, T: { fields: { back: { type: { uses: 'a' } }, self: { type: { uses: 'T' } } } } });
    expect(a.originals).toEqual([{ path: 'x/a.json', file: 'x/a.json' }, { path: 'y/b.json', file: 'y/b.json' }]);
  });
  test('a loose file is put where the reference expects it', async () => {
    const a = await run([file('a.json', main('../../common/b.json#/$defs/T'), true), file('b.json', type, true)]);
    expect(isBlocked(a.conversion)).toBe(false);
    expect(a.originals).toEqual([{ path: 'main/main/a.json', file: 'a.json' }, { path: 'common/b.json', file: 'b.json' }]);
  });
  test('it cannot be in two places', async () => {
    const a = await run([file('a.json', object({ a: { $ref: 'x/b.json#/$defs/T' }, b: { $ref: 'y/b.json#/$defs/T' } }), true), file('b.json', type, true)]);
    expect(a.needs.map(n => n.found)).toEqual([true, false]);
    expect(blocking(a.conversion)).toEqual(['missing-file']);
  });
  test('the common folder of the used files is left out', async () => {
    const a = await run([file('deep/in/x/a.json', main('../y/b.json#/$defs/T')), file('deep/in/y/b.json', type), file('z.json', type)]);
    expect(a.originals.map(o => o.path)).toEqual(['x/a.json', 'y/b.json']);
    expect((await run([file('deep/in/a.json', type)])).originals).toEqual([{ path: 'a.json', file: 'deep/in/a.json' }]);
  });
  test.each([
    ['b.json#/$defs/T', 'missing-file'], ['#/$defs/None', 'missing-definition'], ['#/$defs/toString', 'missing-definition'], ['#/constructor', 'missing-definition'],
    ['https://example.test/b.json', 'not-fetched'], ['file:///etc/passwd', 'unsafe-reference'], ['/etc/passwd', 'unsafe-reference'], ['C:\\b.json', 'unsafe-reference'], ['C:/b.json', 'unsafe-reference'],
    ['..\\b.json', 'unsafe-reference'], ['../b.json', 'unsafe-reference'], ['%2e%2e/b.json', 'unsafe-reference'], ['//host/b.json', 'unsafe-reference'], ['%zz.json', 'bad-reference'], ['#name', 'missing-definition'], ['#/%zz', 'bad-reference'],
  ])('%s is blocking and is never replaced', async (ref, code) => {
    const { conversion } = await run([file('a.json', main(ref))]);
    expect([conversion.result, blocking(conversion)]).toEqual([undefined, [code]]);
    expect(conversion.notes[0].at).toBe('a / a');
  });
  test('a file is found by the address that it says it has, but not by two', async () => {
    const lib = { $id: 'https://example.test/b.json', ...type }, a = file('a.json', main('https://example.test/b.json#/$defs/T'));
    expect((await run([a, file('lib/b.json', lib)])).conversion.result).toBeDefined();
    expect(blocking((await run([a, file('b.json', lib), file('c.json', lib)])).conversion)).toEqual(['not-fetched']);
  });
  test('something missing blocks only what uses it', async () => {
    const files = [file('a.json', { $defs: { Good: object({ a: { type: 'string' } }), Bad: main('b.json') } })];
    expect(blocking((await run(files)).conversion)).toEqual(['missing-file']);
    const a = await run(files, 'a.json', ['/$defs/Good']);
    expect([a.conversion.result?.map(d => d.name), a.needs.map(n => n.found)]).toEqual([['Good'], [false]]);
  });
  test('a broken file is named where it is needed', async () => {
    const { conversion } = await run([file('a.json', main('b.json')), file('b.json', '{')]);
    expect(conversion.notes.map(n => n.text)).toEqual([expect.stringMatching(/"b.json" cannot be used. This is not valid JSON/)]);
  });
  test('references that only lead to each other are blocking', async () => {
    const { conversion } = await one({ $defs: { A: { $ref: '#/$defs/B' }, B: { $ref: '#/$defs/C' }, C: { $ref: '#/$defs/B' }, D: { $ref: '#/$defs/E' }, E: { type: 'string' } } });
    expect(blocking(conversion)).toEqual(['circle']);
  });
  test('names of files of the application cannot be originals', async () => {
    for (const n of ['integration.json', 'x/Integration.json', 'a.udm.json', 'a.bmdl.json']) expect(blocking((await run([file(n, type)])).conversion)).toEqual(['own-name']);
    expect(blocking((await run([file('A/b.json', main('../a/B.json#/$defs/T')), file('a/B.json', type)])).conversion)).toEqual(['same-name']);
  });
});

describe('limits', () => {
  test('of files', async () => {
    const big = { path: 'big.json', bytes: new Uint8Array(LIMITS.file + 1) };
    expect(blocking((await run([big])).conversion)).toEqual(['too-large']);
    expect(blocking((await run(Array.from({ length: LIMITS.files + 1 }, (_, i) => file(`${i}.json`, {})))).conversion)).toEqual(['too-many-files']);
    expect(blocking((await run([1, 2, 3].map(i => ({ path: `${i}.json`, bytes: new Uint8Array(20_000_000) })))).conversion)).toEqual(['too-large']);
  });
  test('of what comes out, and of depth, in both directions', async () => {
    const wide = Object.fromEntries(Array.from({ length: LIMITS.fields + 1 }, (_, i) => [`f${i}`, { type: 'string' }]));
    expect(blocking((await one(object(wide))).conversion)).toEqual(['too-many-fields']);
    const deep = (n: number): object => n ? object({ a: deep(n - 1) }) : { type: 'string' };
    expect(blocking((await one(deep(LIMITS.depth + 1))).conversion)).toEqual(['too-deep']);
    expect((await one(deep(LIMITS.depth))).conversion.result).toHaveLength(LIMITS.depth);
    const chain = (n: number) => udm([{ id: 'def_0', name: 'A', type: { object: { elements: [field('a0', { type: { ref: { definition: 'def_1' } } })] } } }, ...Array.from({ length: n }, (_, i) => ({ id: `def_${i + 1}`, type: i + 1 < n ? { object: { elements: [field(`a${i + 1}`, { type: { ref: { definition: `def_${i + 2}` } } })] } } : { builtin: 'string' } }))] as Definition[]);
    expect(blocking(exportSchema({ format: 'json-schema', doc: chain(LIMITS.depth + 10) }))).toEqual(['too-deep']);
    expect(exportSchema({ format: 'json-schema', doc: chain(50) }).result).toBeDefined();
  });
  test('a long chain of named types needs no depth', async () => {
    const n = 20_000, $defs = Object.fromEntries(Array.from({ length: n }, (_, i) => [`T${i}`, object(i + 1 < n ? { next: { $ref: `#/$defs/T${i + 1}` } } : {})]));
    const a = await one({ $ref: '#/$defs/T0', $defs });
    expect(a.conversion.result).toHaveLength(n);
    expect(exportSchema({ format: 'json-schema', doc: udm(a.conversion.result!), start: a.conversion.result![0].id }).result).toBeDefined();
  });
});

describe('JSON Schema and the shared parts', () => {
  test('the sample is converted', async () => {
    const a = await run(orders());
    expect(shape(a.conversion.result!)).toEqual({
      Order: { fields: {
        number: { role: 'property', required: true, nullable: false, description: 'The number that the customer sees', type: { builtin: 'string' } },
        placed: { role: 'property', required: false, nullable: false, description: undefined, type: { builtin: 'date' } }, total: { role: 'property', required: true, nullable: false, description: undefined, type: { builtin: 'decimal' } },
        paid: { role: 'property', required: false, nullable: false, description: undefined, type: { builtin: 'boolean' } }, parent: { role: 'property', required: false, nullable: false, description: undefined, type: { uses: 'Order' } },
        customer: { role: 'property', required: false, nullable: false, description: undefined, type: { fields: { name: { role: 'property', required: true, nullable: false, description: undefined, type: { builtin: 'string' } }, address: { role: 'property', required: false, nullable: false, description: undefined, type: { uses: 'Address' } } } } } } },
      Refund: expect.anything(), Address: expect.anything(),
    });
    expect(codes(a.conversion)).toEqual(['lost remark']);
    expect(a.conversion.result!.flatMap(d => d.constraints ?? [])).toEqual([{ kind: 'maxLength', value: 20 }, { kind: 'enum', value: ['PL', 'DE', 'NO'] }]);
    expect(a.choices.map(c => c.label)).toEqual(['Order', 'Refund']);
  });
  test.each<[string, unknown, string]>([
    ['no schema', 5, 'not-a-schema'], ['a type that every object has', { type: 'constructor' }, 'not-a-schema'], ['a list instead of a schema', [], 'not-a-schema'], ['fields that are no object', { type: 'object', properties: [] }, 'not-a-schema'], ['a wrong "required"', { type: 'object', required: 'a' }, 'not-a-schema'],
  ])('%s is blocking', async (_, schema, code) => { expect(blocking((await one(object({ f: schema }))).conversion)).toEqual([code]); });
  test('names that JavaScript also uses are only names', async () => {
    const a = await one('{"type":"object","properties":{"__proto__":{"type":"string"},"constructor":{"type":"integer"}},"required":["__proto__"]}'), d = a.conversion.result!;
    expect(d[0].type).toMatchObject({ object: { elements: [{ name: '__proto__', required: true }, { name: 'constructor' }] } });
    expect(exportSchema({ format: 'json-schema', doc: udm(d) }).result).toContain('"__proto__": {');
  });
  test('two things with one name are told apart, and the second is reported', async () => {
    const a = await run([file('a.json', { $defs: { T: object({ x: { $ref: 'b.json#/$defs/T' } }) } }), file('b.json', { $defs: { T: { type: 'integer' } } })]);
    expect([a.conversion.result!.map(d => d.name), codes(a.conversion)]).toEqual([['T', 'T 2'], ['approximated renamed']]);
  });
  test('IDs are free in the project and different from each other', async () => {
    const a = await run([file('a.json', { $defs: { 'A/b': object({ c: {} }), A: object({ b: object({ c: {} }), B: {} }) } })], 'a.json', undefined, ['def_a', 'el_a_b']), ids = a.conversion.result!.flatMap(d => [d.id, ...'object' in d.type ? d.type.object.elements.map(e => e.id) : []]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('def_a'); expect(ids).not.toContain('el_a_b');
  });
  test.each<[string, object, string[]]>([
    ['an XML element', { role: 'element' }, ['approximated role-element']], ['an attribute', { role: 'attribute' }, ['approximated role-attribute']], ['a text', { role: 'text' }, ['approximated role-text']],
    ['a sensitive field', { sensitive: true }, ['lost sensitive']], ['one that is not', { sensitive: false }, ['lost not-sensitive']], ['a nullable field', { nullable: true }, []], ['a default', { default: 'x' }, []], ['float', { type: { builtin: 'float' } }, ['approximated float']],
    ['a list', { type: { array: { items: { builtin: 'string' } } } }, []], ['binary', { type: { builtin: 'binary' } }, []], ['an unknown type', { type: { builtin: 'money' } }, ['blocking unknown-type']], ['an unknown role', { role: 'comment' }, ['lost not-understood']], ['a missing type', { type: { ref: { definition: 'def_none' } } }, ['blocking missing-definition']],
  ])('the export reports %s', (_, more, want) => { expect(codes(exportSchema({ format: 'json-schema', doc: thing(field('f', more)) }))).toEqual(want); });
  test('the export refuses what JSON cannot hold', () => {
    expect(blocking(exportSchema({ format: 'json-schema', doc: thing(field('a'), { ...field('a'), id: 'el_2', role: 'attribute' }) }))).toEqual(['same-name']);
    expect(blocking(exportSchema({ format: 'json-schema', doc: udm([{ id: 'def_a', name: 'A', type: { ref: { definition: 'def_b' } } }, { id: 'def_b', type: { object: { elements: [field('x', { type: { ref: { definition: 'def_b' } } })] } } }] as Definition[]) }))).toEqual(['circle']);
  });
});

describe('round trips', () => {
  /** The result of a trip, and the places where the reports announce a difference. */
  const announced = (...all: Conversion<unknown>[]) => new Set(all.flatMap(c => c.notes.map(n => n.at)));
  test('external to UDM and back: messages are judged in the same way, unless a significant note says otherwise', async () => {
    const files = orders(), there = await run(files), back = exportSchema({ format: 'json-schema', doc: udm(there.conversion.result!), start: there.conversion.result![0].id });
    const both = [JSON.parse(decode(files[0].bytes)), JSON.parse(back.result!)] as SchemaObject[];
    const types = (await parse('types.yaml', files[1].bytes)).value as SchemaObject;
    registerSchema({ $schema: both[0].$schema as string, ...types }, 'https://trip.test/common/types.yaml');
    registerSchema(both[0], 'https://trip.test/schemas/orders.json'); registerSchema(both[1], 'https://trip.test/result.json');
    const judge = async (m: unknown) => [(await validate('https://trip.test/schemas/orders.json', m as never)).valid, (await validate('https://trip.test/result.json', m as never)).valid];
    const address = { city: 'Oslo', country: 'NO' }, good = { number: '1', total: 1.5 };
    for (const m of [good, { ...good, paid: true, customer: { name: 'A', address }, parent: good }]) expect(await judge(m)).toEqual([true, true]);
    for (const m of [{}, 1, { number: 1, total: 1 }, { number: '1' }, { ...good, paid: 'yes' }, { ...good, customer: {} }, { ...good, parent: {} }, { ...good, customer: { name: 'A', address: { city: 'Oslo' } } }]) expect(await judge(m)).toEqual([false, false]);
    for (const m of [{ ...good, number: 'x'.repeat(21) }, { ...good, customer: { name: 'A', address: { ...address, country: 'XX' } } }]) expect(await judge(m)).toEqual([false, false]);
    expect(significant(there.conversion)).toEqual([]);
    expect(significant(back)).toEqual([]);
    for (const id of ['common/types.yaml', 'schemas/orders.json', 'result.json']) unregisterSchema(`https://trip.test/${id}`);
  });
  test('UDM to external and back: only what the reports announce is different', async () => {
    const doc = udm([
      { id: 'd1', name: 'A', type: { object: { elements: [field('s', { required: true, description: 'Text' }), ...['integer', 'decimal', 'boolean', 'any', 'date', 'time', 'dateTime'].map(b => field(b, { type: { builtin: b } })), field('fl', { type: { builtin: 'float' } }), field('n', { nullable: true }), field('at', { role: 'attribute' }), field('own', { type: { ref: { definition: 'd2' } } }), field('b', { type: { ref: { definition: 'd3' } } })] } } },
      { id: 'd2', type: { object: { elements: [field('in', { required: true })] } } }, { id: 'd3', name: 'B/c ~', type: { object: { elements: [field('again', { type: { ref: { definition: 'd3' } } }), field('up', { type: { ref: { definition: 'd1' } } })] } } },
      { id: 'd4', name: 'Simple', type: { builtin: 'string' } }, { id: 'd5', name: 'Alias', type: { ref: { definition: 'd4' } } },
    ] as Definition[]);
    for (const start of [undefined, 'd1', 'd5']) {
      const out = exportSchema({ format: 'json-schema', doc, start }), back = await run([file('x.json', out.result!)]), [before, after] = [shape(doc.definitions), shape(back.conversion.result!)] as Record<string, { fields?: Record<string, unknown> }>[];
      const names = start === 'd5' ? ['Alias', 'Simple'] : start ? ['A', 'B/c ~'] : ['A', 'Alias', 'B/c ~', 'Simple'];
      expect(Object.keys(after).sort()).toEqual(names);
      const different = names.flatMap(n => before[n].fields ? Object.keys(before[n].fields!).filter(f => JSON.stringify(before[n].fields![f]) !== JSON.stringify(after[n].fields![f])).map(f => `${n} / ${f}`) : JSON.stringify(before[n]) === JSON.stringify(after[n]) ? [] : [n]);
      expect(different).toEqual(start === 'd5' ? [] : ['A / fl', 'A / at']);
      for (const d of different) expect(announced(out, back.conversion)).toContain(d);
    }
  });
  test('an exported file is a valid schema and says that it is generated', async () => {
    const text = exportSchema({ format: 'json-schema', doc: thing(field('a')) }).result!;
    expect((await validate('https://json-schema.org/draft/2020-12/schema', JSON.parse(text))).valid).toBe(true);
    expect(text).toContain('Generated from \\"X\\" 0.1. Not the original contract.');
  });
  test('every example schema is exported or refused with a reason, and never changed', () => {
    for (const s of openProject(exampleFiles()).schemas) {
      const before = JSON.stringify(s.doc), c = exportSchema({ format: 'json-schema', doc: s.doc });
      expect(JSON.stringify(s.doc)).toBe(before);
      expect(c.result !== undefined || blocking(c).length > 0).toBe(true);
    }
  });
});

describe('merge keys of YAML', () => {
  const read = (text: string) => run([{ path: 'm.yaml', bytes: new TextEncoder().encode(text) }]);
  const HEAD = '$schema: https://json-schema.org/draft/2020-12/schema\ntype: object\n';
  const fields = (a: Awaited<ReturnType<typeof run>>) => a.conversion.result!.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => [e.name, 'builtin' in e.type ? e.type.builtin : 'other']) : []);
  test('they are read as what they stand for, and what is beside them counts first', async () => {
    const a = await read(`${HEAD}x-base: &base\n  id: { type: integer }\n  name: { type: string }\nx-more: &more\n  name: { type: boolean }\n  at: { type: number }\nproperties:\n  name: { type: boolean }\n  <<: [*base, *more]\n`);
    expect(Object.fromEntries(fields(a))).toEqual({ name: 'boolean', id: 'integer', at: 'decimal' });
    expect(a.conversion.notes.filter(n => n.outcome === 'blocking')).toEqual([]);
  });
  test('a note about something that was merged or repeated leads to its line', async () => {
    const a = await read(`${HEAD}x-base: &base\n  id: { type: integer,\n    multipleOf: 5 }\nproperties:\n  <<: *base\n  again: { type: object, properties: *base }\n`);
    expect(a.conversion.notes.filter(n => n.code === 'no-multipleOf').map(n => n.external!.line)).toEqual([4, 4]);
  });
  test('a name in quotes is only a name, and something that cannot be merged is refused', async () => {
    expect(fields(await read(`${HEAD}properties:\n  "<<": { type: string }\n`))).toEqual([['<<', 'string']]);
    const a = await read(`${HEAD}properties:\n  <<: 5\n`);
    expect(a.conversion.result).toBeUndefined();
    expect(a.conversion.notes.map(n => n.outcome)).toContain('blocking');
  });
});

describe('the imported schema in the project', () => {
  const empty = openProject([]);
  async function add(project = empty, name = 'Orders', at = 'schemas/orders.udm.json') {
    const files = orders(), a = await run(files, files[0].path, undefined, [...usedIds(project)]);
    return importedSchema(project, { name, file: at, format: a.format!.id, definitions: a.conversion.result!, links: { links: a.links, definitions: a.conversion.result!, import: { chosen: [] } }, originals: a.originals.map(o => ({ path: o.path, bytes: files.find(f => f.path === o.file)!.bytes })) });
  }
  const edit = (c: Awaited<ReturnType<typeof add>>) => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
  const applied = (p: typeof empty, e: ReturnType<typeof edit>) => withFiles(p, new Map([...e.also!.map(f => [f.path, f.text] as const), [e.path, e.text]]));
  test('it has its source, keeps the bytes, and the checker accepts it', async () => {
    const e = edit(await add()), p = applied(empty, e), [s] = p.schemas;
    expect(s.doc.source).toEqual({ format: 'json-schema', main: 'originals/orders-0.1/schemas/orders.json', others: ['originals/orders-0.1/common/types.yaml'], links: 'orders.source.json' });
    expect(e.also!.map(f => f.path)).toEqual([...originalsOf(s), 'schemas/orders.source.json']);
    expect(e.also!.slice(0, -1).map(f => f.text)).toEqual(orders().map(f => f.bytes));
    expect(checkSchema(p, s.path)).toEqual([]);
    expect(new SchemaModel(s.doc).structure().map(n => n.label)).toEqual(['Refund']);
    expect(p.payloads).toEqual([]);
  });
  test('a missing original is a warning', async () => {
    const e = edit(await add()), p = withFiles(empty, new Map([[e.path, e.text]]));
    expect(checkSchema(p, e.path).map(f => f.severity)).toEqual(['warning', 'warning', 'warning']);
  });
  test('another import has its own folder and IDs', async () => {
    const first = applied(empty, edit(await add())), again = edit(await add(first, 'Orders', 'schemas/ORDERS-new.udm.json'));
    expect(edit(await add(withFiles(empty, new Map([['schemas/Originals/Orders-0.1/x.xsd', 'x']])))).also![0].path).toBe('schemas/originals/orders-0.1-2/schemas/orders.json');
    const p = applied(first, again), ids = p.schemas.flatMap(s => [s.doc.id, ...s.doc.definitions.map(d => d.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(p.schemas.flatMap(s => checkSchema(p, s.path))).toEqual([]);
    expect(await add(first)).toEqual({ refused: 'schemas/orders.udm.json exists already' });
  });
});
