import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readCompanion, type Companion } from '../../src/domain/convert/companion';
import { originalFacts, type OriginalFact } from '../../src/domain/convert/onlyOriginal';
import type { UdmDocument } from '../../src/domain/formats';
import { bytes, imported, Udm, type Imported } from './updating';

// What only the original says, for each field and definition.

const D2020 = 'https://json-schema.org/draft/2020-12/schema';
const json = async (schema: object) => (await imported([{ path: 'o.json', bytes: bytes(JSON.stringify({ $schema: D2020, title: 'O', type: 'object', ...schema }, null, 1)) }]))!;
const facts = async (i: Imported, doc: UdmDocument = i.doc) => { const f = await originalFacts({ ...i, doc }); expect(f.problem).toBeUndefined(); return f; };
const at = (all: OriginalFact[], id: string) => all.filter(f => f.on.includes(id)), short = (f: OriginalFact) => `${f.key} ${f.value ?? ''} ${f.effect} ${f.state}`;

test('each field and definition has its own, with the value of a rule, its line, and what it does', async () => {
  const i = await json({ additionalProperties: false, properties: { price: { type: 'number', multipleOf: 0.25 }, name: { type: 'string', $comment: 'c', not: { const: 'x' } }, plain: { type: 'string', minLength: 2 } } }), u = new Udm(i.doc), { facts: all } = await facts(i);
  expect(at(all, u.field('O/price').id).map(short)).toEqual(['multipleOf 0.25 rule only']);
  expect(at(all, u.field('O/name').id).map(short)).toEqual(['not  rule only', '$comment  none only']);
  expect(at(all, u.field('O/plain').id)).toEqual([]);
  expect(at(all, u.named('O').id).map(short)).toContain('additionalProperties  rule only');
  const lines = new TextDecoder().decode(i.files[0].bytes).split('\n');
  for (const f of all) expect(lines[f.line! - 1]).toContain(`"${f.key}"`);
});

test('"no other fields" is shown at each object, also in a list and in a field with the name "items"', async () => {
  const closed = { type: 'object', additionalProperties: false, properties: { a: { type: 'string' } } };
  const i = await json({ properties: { list: { type: 'array', items: closed }, items: closed, open: { type: 'object', properties: { a: { type: 'string' } } } } }), u = new Udm(i.doc), { facts: all } = await facts(i);
  expect(at(all, u.field('O/list').id).map(f => [f.key, f.entries])).toEqual([['additionalProperties', true]]);
  expect(at(all, u.field('O/items').id).map(f => [f.key, f.entries])).toEqual([['additionalProperties', undefined]]);
  expect(at(all, u.field('O/open').id)).toEqual([]);
  expect(at(all, u.behindList('O/list').id)).toHaveLength(1);
});

test('a place that several parts of UDM come from names all of them', async () => {
  const i = await json({ properties: { a: { $ref: '#/$defs/P' }, b: { $ref: '#/$defs/P', maximum: 9 }, c: { $ref: '#/$defs/P', minimum: 2 } }, $defs: { P: { type: 'number', multipleOf: 0.25 } } }), u = new Udm(i.doc), { facts: all } = await facts(i), ids = [u.named('P').id, u.field('O/b').id, u.field('O/c').id];
  for (const id of ids) {
    const [f, ...more] = at(all, id).filter(f => f.key === 'multipleOf');
    expect([f.value, f.reusable, more.length]).toEqual(['0.25', true, 0]);
    expect(ids.filter(x => !f.shared.includes(x))).toEqual([]);
  }
  // It only uses the definition, which has the rule.
  expect(at(all, u.field('O/a').id)).toEqual([]);
});

test('an unknown word is not explained, and nobody says that it has no effect', async () => {
  const i = await json({ properties: { a: { type: 'string', 'x-mask': 'SECRET', requird: ['SECRET'], maxlength: 3 } } }), { facts: all } = await facts(i), got = at(all, new Udm(i.doc).field('O/a').id);
  expect(got.map(f => f.key).sort()).toEqual(['maxlength', 'requird', 'x-mask']);
  for (const f of got) expect([['Addition with an unknown meaning', 'Not understood'].includes(f.title), f.effect, f.value]).toEqual([true, 'maybe', undefined]);
});

test('no value that can be data is in what is shown', async () => {
  const S = 'SECRET', i = await json({ $comment: S, properties: {
    a: { type: 'string', title: S, $comment: S, not: { enum: [S] }, 'x-a': S, 'x-b': { c: S }, unknown: S }, b: { type: 'object', default: { x: S }, properties: { x: { type: 'string', default: 'v' } } },
    c: { type: 'integer', default: S }, d: { type: 'array', contains: { const: S }, items: { type: 'string', title: S } }, e: { type: 'string', if: { const: S }, then: { minLength: 1 } }, f: { type: 'string', contentEncoding: 'base64', contentSchema: { const: S } },
    g: { oneOf: [{ type: 'string', examples: [S] }, { type: 'number' }] } } }), all = await facts(i);
  expect(all.facts.length).toBeGreaterThan(12);
  expect(JSON.stringify(all)).not.toContain(S);
  const x = (await imported([{ path: 'o.xsd', bytes: bytes(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:o="urn:o"><xs:element name="O"><xs:complexType><xs:sequence><xs:element name="a" type="xs:date" fixed="SECRET" o:note="SECRET"/><xs:element name="b" type="xs:string" fixed="SECRET"/><xs:element name="c" type="xs:int" default="SECRET"/></xs:sequence></xs:complexType></xs:element></xs:schema>`) }]))!, xs = await facts(x);
  expect(xs.facts.length).toBeGreaterThan(3);
  expect(JSON.stringify(xs)).not.toContain(S);
});

test('XSD: the order is shown at each type, and a word is not taken for one of JSON Schema', async () => {
  const x = (await imported([{ path: 'o.xsd', bytes: bytes('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">\n<xs:element name="O"><xs:complexType id="i">\n<xs:sequence><xs:element name="a" type="xs:string"/><xs:element name="b"><xs:complexType><xs:all><xs:element name="c" type="xs:string"/><xs:element name="d" type="xs:string"/></xs:all></xs:complexType></xs:element></xs:sequence></xs:complexType></xs:element></xs:schema>') }]))!, u = new Udm(x.doc), { facts: all } = await facts(x);
  expect(at(all, u.named('O').id).filter(f => f.title === 'Order').map(f => [f.effect, f.line])).toEqual([['rule', 3]]);
  expect(at(all, u.field('O/b').id).filter(f => f.title === 'Order')).toEqual([]);
  expect(all.every(f => f.title !== 'Address')).toBe(true);
});

test('a change of the schema takes nothing away, and nothing is written', async () => {
  const i = await json({ properties: { a: { type: 'number', multipleOf: 0.25 }, b: { type: 'object', minProperties: 1, properties: { c: { type: 'string' } } } } }), before = JSON.stringify([i.companion, i.files.map(f => [...f.bytes])]), first = await facts(i), u = new Udm(i.doc);
  const a = u.field('O/a');
  a.type = { builtin: 'string' }; a.name = 'z'; a.description = 'now'; u.drop('O/b');
  const doc = JSON.stringify(u.doc), then = await facts(i, u.doc);
  expect(then).toEqual(first);
  expect([JSON.stringify(u.doc), JSON.stringify([i.companion, i.files.map(f => [...f.bytes])])]).toEqual([doc, before]);
});

test('without the right original, nothing is said', async () => {
  const i = await json({ properties: { a: { type: 'number', multipleOf: 0.25 } } });
  expect((await originalFacts({ ...i, files: [] })).problem).toBeTruthy();
  expect(await originalFacts({ ...i, files: [{ path: 'o.json', bytes: bytes(JSON.stringify({ $schema: D2020, title: 'O', type: 'object', properties: { q: { type: 'string', multipleOf: 2 } } })) }] })).toMatchObject({ facts: [], problem: expect.any(String) });
});

interface Old { name: string; original: string; schema: UdmDocument; links: Companion }
describe.each(['', '-2', '-3', '-4', '-5'])('a schema that an older version imported (%s)', n => {
  const all = JSON.parse(readFileSync(new URL(`../samples/old-imports${n}.json`, import.meta.url), 'utf8')) as Old[];
  test.each(all.map(o => [o.name, o] as const))('%s', async (_, o) => {
    const c = readCompanion(o.links, o.schema);
    if ('problem' in c) throw new Error(c.problem);
    const got = await originalFacts({ doc: o.schema, companion: c, files: [{ path: o.schema.source!.main, bytes: bytes(o.original) }] }), ids = new Set(Object.entries(c.imported).flatMap(([id, d]) => [id, ...Object.keys(d.fields ?? {}), ...Object.keys(d.options ?? {}), ...d.entries ? [d.entries.id, d.entries.key.id, d.entries.value.id] : []]));
    expect(got.problem).toBeUndefined();
    expect(got.facts.length + got.whole.length).toBeGreaterThan(0);
    for (const f of got.facts) for (const id of f.on) expect(ids.has(id), `${f.title} ${id}`).toBe(true);
  });
});
