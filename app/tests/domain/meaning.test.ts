import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { significant, toConfirm } from '../../src/domain/convert/report';
import type { UdmDocument } from '../../src/domain/formats';
import { judge, Random } from './random';
import { bytes, imported, textOf, Udm, update } from './updating';
import { hasXmllint, xmllint } from './xsdRandom';

// What independent validators found when they compared the source with the exports: a message that fits the source has to
// fit an export, unless the report says why it does not.

const S = 'https://json-schema.org/draft/2020-12/schema', NULL = { type: 'null' };
const object = (properties: object, more: object = {}) => ({ $schema: S, title: 'R', type: 'object', properties, ...more });
async function through(schema: unknown, format: 'json-schema' | 'openapi' | 'xsd' = 'json-schema') {
  const { conversion: a } = await importSchema({ files: [{ path: 'r.json', bytes: bytes(JSON.stringify(schema)) }], main: 'r.json', used: [] }), doc: UdmDocument = { udmVersion: '0.2', id: 'udm_r', version: '1', name: 'R', source: { format: 'json-schema', main: 'r.json' }, definitions: a.result! };
  const b = exportSchema({ format, doc, start: a.result!.find(d => d.name === 'R')!.id });
  return { definitions: a.result!, out: b.result!, notes: [...significant(a), ...significant(b)].map(n => n.code) };
}
const card = { type: 'object', properties: { kind: { const: 'card' }, number: { type: 'string' } }, required: ['kind', 'number'] }, cash = { type: 'object', properties: { kind: { const: 'cash' } }, required: ['kind'] };

describe('an object that depends on a value, and can be null', () => {
  const messages = [{ pay: null }, { pay: { kind: 'card', number: '1' } }, { pay: { kind: 'cash' } }, { pay: { kind: 'card' } }, { pay: 'x' }, { list: [null, { kind: 'cash' }] }, { list: [{ kind: 'card' }] }], want = [true, true, true, false, false, true, false];
  const pay = { anyOf: [{ oneOf: [card, cash] }, NULL] }, schema = object({ pay, list: { type: 'array', items: pay } });
  test.each(['json-schema', 'openapi'] as const)('null fits the %s that is made from UDM', async format => {
    const { out, notes } = await through(schema, format), v = JSON.parse(out) as { $defs?: unknown; components?: { schemas: unknown } };
    const text = JSON.stringify({ $schema: S, $defs: v.$defs ?? v.components!.schemas, $ref: '#/$defs/R' }).replaceAll('#/components/schemas/', '#/$defs/');
    expect([notes, await judge(schema, messages), await judge(JSON.parse(text), messages)]).toEqual([[], want, want]);
  });
  test('the export is read as the same UDM again', async () => {
    const a = await through(schema), b = await importSchema({ files: [{ path: 'r.json', bytes: bytes(a.out) }], main: 'r.json', used: [] }), said = (d: unknown) => JSON.stringify(d).replace(/"id":"[^"]*",?/g, '');
    expect(said(b.conversion.result)).toBe(said(a.definitions));
  });
});

test.each<[string, object[], boolean]>([
  ['twice as a word', [{ type: 'string' }, NULL, NULL], true], ['beside a value that can be null', [{ type: ['null'] }, { enum: ['b', null] }], true], ['two kinds that both can be null', [{ type: ['string', 'null'] }, { type: ['integer', 'null'] }], true],
  ['only once', [{ type: 'string' }, { type: 'integer' }, NULL], false],
])('null in "oneOf", %s', async (_, oneOf, said) => {
  const schema = object({ a: { oneOf } });
  expect(await judge(schema, [{ a: null }])).toEqual([!said]);
  expect((await through(schema)).notes.includes('null-twice')).toBe(said);
});

describe('null in alternatives inside of alternatives', () => {
  const text = { type: 'string' }, whole = { type: 'integer' }, both = { oneOf: [NULL, NULL] };
  const places: [string, (v: object) => object, unknown][] = [['a field', v => object({ a: v }), { a: null }], ['an entry of a list', v => object({ a: { type: 'array', items: v } }), { a: [null] }]];
  const cases: [string, object, boolean, boolean][] = [
    // The value, if the source allows null, and if the report has to say something.
    ['only null, twice, beside a text', { anyOf: [text, both] }, false, true],
    ['the same in "oneOf"', { oneOf: [text, both] }, false, true],
    ['the same beside two kinds', { anyOf: [text, whole, both] }, false, true],
    ['a level deeper', { anyOf: [text, { anyOf: [{ allOf: [both] }] }] }, false, true],
    ['said in other words', { anyOf: [text, { oneOf: [{ const: null }, { enum: [null] }] }] }, false, true],
    ['beside an object', { anyOf: [{ type: 'object', properties: { x: text } }, both] }, false, true],
    ['two inner kinds that can be null', { anyOf: [text, { oneOf: [whole, { type: ['boolean', 'null'] }, NULL] }] }, false, true],
    ['the outer and the inner one both allow it', { oneOf: [{ type: ['string', 'null'] }, { anyOf: [whole, NULL] }] }, false, true],
    ['another alternative allows it', { anyOf: [text, NULL, both] }, true, false],
    ['the inner one never fits, so exactly one is left', { oneOf: [{ type: ['string', 'null'] }, both] }, true, false],
    ['twice in "anyOf" is one alternative', { oneOf: [text, { anyOf: [NULL, NULL] }] }, true, false],
    ['once, a level deeper', { anyOf: [text, { oneOf: [whole, NULL] }] }, true, false],
    ['once, directly', { oneOf: [text, whole, NULL] }, true, false],
    ['a list of types', { type: ['string', 'integer', 'null'] }, true, false],
    ['nowhere', { oneOf: [text, whole] }, false, false],
  ];
  for (const [where, make, message] of places) test.each(cases)(`${where}: %s`, async (_, value, fits, said) => {
    const schema = make(value), a = await through(schema), notes = a.notes.filter(n => n === 'null-twice');
    expect(await judge(schema, [message])).toEqual([fits]);
    expect(notes).toHaveLength(said ? 1 : 0);
    // What UDM says is what every export says. It is different from the source only where the report says so.
    for (const format of ['json-schema', 'openapi'] as const) {
      const v = JSON.parse((await through(schema, format)).out) as { $defs?: unknown; components?: { schemas: unknown } }, made = JSON.parse(JSON.stringify({ $schema: S, $defs: v.$defs ?? v.components!.schemas, $ref: '#/$defs/R' }).replaceAll('#/components/schemas/', '#/$defs/'));
      expect(await judge(made, [message]), format).toEqual([fits || said]);
    }
  });
  test('it has to be confirmed, it names the field, and the original stays as it is', async () => {
    const source = JSON.stringify(object({ a: { anyOf: [text, both] }, b: text }), null, 2), file = { path: 'r.json', bytes: bytes(source) }, { conversion } = await importSchema({ files: [file], main: 'r.json', used: [] });
    expect(toConfirm(conversion).map(n => [n.outcome, n.code, n.at, n.external?.pointer])).toEqual([['approximated', 'null-twice', 'R / a', '/properties/a']]);
    const i = (await imported([file]))!;
    for (const [change, now] of [[() => {}, source], [(u: Udm) => { u.field('R/b').name = 'c'; }, source.replace('"b"', '"c"')]] as const) expect((await update(i, change)).answer.files!.map(f => textOf(f.bytes))).toEqual([now]);
  });
  test('it is not certain, because the schema contains itself', async () => {
    expect((await through({ ...object({ a: { oneOf: [NULL, { $ref: '#/$defs/Loop' }] } }), $defs: { Loop: { anyOf: [text, { $ref: '#/$defs/Loop' }] } } })).notes).toContain('null-twice');
  });
  test('600 random ones: a difference is always said, and hardly ever anything without one', async () => {
    const r = new Random(20261226), wrong: unknown[] = [], n = { different: 0, same: 0, careful: 0 };
    const leaf = (): object => r.one([text, whole, NULL, NULL, { type: 'boolean' }, { type: ['string', 'null'] }, { type: ['integer', 'null'] }, { const: null }, { enum: ['b', null] }, { enum: [null] }]);
    const value = (depth: number): object => depth && r.chance(0.7) ? { [r.one(['oneOf', 'oneOf', 'anyOf'])]: Array.from({ length: 2 + r.below(2) }, () => value(depth - 1)) } : depth && r.chance(0.2) ? { allOf: [value(depth - 1)] } : leaf();
    for (let i = 0; i < 600; i++) {
      const [, make, message] = r.one(places), schema = make(value(3)), { conversion } = await importSchema({ files: [{ path: 'r.json', bytes: bytes(JSON.stringify(schema)) }], main: 'r.json', used: [] });
      if (!conversion.result?.some(d => d.name === 'R')) continue;
      const { out, notes } = await through(schema), [was] = await judge(schema, [message]), [is] = await judge({ ...JSON.parse(out), $ref: '#/$defs/R' }, [message]);
      n[was === is ? 'same' : 'different']++;
      if ((was !== is && !notes.includes('null-twice')) || (was && !is)) wrong.push([schema, was, is, notes]);
      // An inner "oneOf" that forbids null can be said also where another alternative allows it.
      if (was === is && notes.includes('null-twice')) n.careful++;
    }
    expect(wrong).toEqual([]);
    expect(Math.min(n.different, n.same)).toBeGreaterThan(50);
    expect(n.careful).toBeLessThan(25);
  }, 30_000);
});

describe('from JSON Schema to XSD', () => {
  test.skipIf(!hasXmllint)('null in a list of anything fits', async () => {
    const { out } = await through(object({ a: { type: 'array', items: {} } }));
    expect(await judge({ ...JSON.parse(out), $ref: '#/$defs/R' }, [{ a: [null, 1] }])).toEqual([true]);
    const x = await through(object({ a: { type: 'array', items: {} } }), 'xsd');
    expect(xmllint(['<R><a xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/><a>1</a></R>'], x.out)).toEqual([true]);
  });
  test('dates are checked there, and this is said', async () => {
    expect((await through(object({ a: { type: 'string', format: 'date' } }), 'xsd')).notes).toContain('format-checked');
    expect((await through(object({ a: { type: 'string' } }), 'xsd')).notes).not.toContain('format-checked');
  });
});

describe('a list in a list', () => {
  const inner = { type: 'array', items: { type: ['string', 'null'] }, minItems: 1 }, source = object({ a: { type: 'array', items: { anyOf: [inner, NULL] }, minItems: 1 } });
  const lists = (u: Udm) => u.all.flatMap(d => 'array' in d.type ? [d.type.array] : []);
  test.each<[string, (u: Udm) => void, string, unknown, boolean]>([
    ['the outer one without null', u => { delete lists(u)[0].nullableItems; }, 'entries can be null is gone', { a: [null] }, false],
    ['the inner one without null', u => { delete lists(u)[1].nullableItems; }, 'entries of the inner list can be null is gone', { a: [[null]] }, false],
    ['the inner one longer', u => { lists(u)[1].minItems = 2; }, 'minimum entries of the inner list was 1, is 2', { a: [['x']] }, false],
    ['the inner one shorter', u => { delete lists(u)[1].minItems; }, 'minimum entries of the inner list 1 is gone', { a: [[]] }, true],
    ['the inner one without repeats', u => { lists(u)[1].uniqueItems = true; }, 'no entry of the inner list can be there twice now', { a: [['x', 'x']] }, false],
  ])('%s is seen, and is in the updated original', async (_, change, text, message, fits) => {
    const i = (await imported([{ path: 'r.json', bytes: bytes(JSON.stringify(source)) }]))!, { answer } = await update(i, change);
    expect([answer.problem, answer.rows.map(r => [r.text, r.state])]).toEqual([undefined, [[text, 'updated']]]);
    expect(await judge(source, [message])).toEqual([!fits]);
    expect(await judge(JSON.parse(textOf(answer.files![0].bytes)), [message])).toEqual([fits]);
  });
});
