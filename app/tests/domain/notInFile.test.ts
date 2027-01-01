import { describe, expect, test } from 'vitest';
import { exportSchema } from '../../src/domain/convert/convert';
import { notInFile, type Missing } from '../../src/domain/convert/notInFile';
import { originalFacts } from '../../src/domain/convert/onlyOriginal';
import { bytes, imported, Udm } from './updating';

// What the original says and a file made from UDM does not, because UDM does not have it.

const T = { type: 'string' }, D2020 = 'https://json-schema.org/draft/2020-12/schema', FORMATS = ['json-schema', 'openapi', 'xsd'] as const;
async function read(path: string, text: string) { const i = (await imported([{ path, bytes: bytes(text) }]))!, facts = await originalFacts(i); expect(facts.problem).toBeUndefined(); return { i, u: new Udm(i.doc), facts }; }
const json = (schema: object) => read('o.json', JSON.stringify({ $schema: D2020, title: 'O', type: 'object', ...schema }, null, 1));
const titles = (m: Missing) => m.rules.map(r => `${r.title}${r.value === undefined ? '' : ` ${r.value}`}`), names = (m: Missing, title: string) => m.rules.filter(r => r.title === title).flatMap(r => r.places.map(p => p.at));
const total = (m: Missing) => m.count.rule + m.count.maybe + m.count.none, places = (m: Missing) => m.rules.reduce((n, r) => n + r.places.length, 0);

const ORDER = { additionalProperties: false, properties: { price: { type: 'number', multipleOf: 0.25 }, tip: { type: 'number', multipleOf: 0.25 }, name: { ...T, $comment: 'c' }, code: { ...T, 'x-mask': 'SECRET' } } };
const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:t="urn:t" targetNamespace="urn:t" version="2"><xs:element name="O"><xs:complexType mixed="true"><xs:sequence><xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/><xs:any minOccurs="0"/></xs:sequence></xs:complexType></xs:element></xs:schema>`;
const api = (more: object = {}) => JSON.stringify({ openapi: '3.1.0', info: { title: 'S', version: '1' }, paths: { '/o': { get: { callbacks: {}, security: [], responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } } } } }, components: { schemas: { Order: { type: 'object', ...ORDER }, ...more } } });

describe.each(FORMATS)('a file in %s', format => {
  test('from JSON Schema: rules first, remarks last, and one rule for the same thing in several places', async () => {
    const { i, facts } = await json(ORDER), m = notInFile(facts, i.doc, { format });
    expect(titles(m).filter(t => t !== 'No other fields')).toEqual(['Multiple of 0.25', 'Addition with an unknown meaning', 'Title', 'Comment']);
    expect(names(m, 'Multiple of')).toEqual(['O / price', 'O / tip']);
    expect(m.count).toEqual({ rule: format === 'xsd' ? 2 : 3, maybe: 1, none: 2 });
    expect([places(m), m.elsewhere]).toEqual([total(m), 0]);
    expect(JSON.stringify(m)).not.toContain('SECRET');
    for (const r of m.rules) for (const p of r.places) expect(p.line).toBeGreaterThan(0);
  });
  test('"no other fields" is missing where the format does not say it by itself', async () => {
    const { i, facts } = await json({ ...ORDER, properties: { a: { type: 'object', unevaluatedProperties: false, properties: { b: T } } } }), m = notInFile(facts, i.doc, { format }), text = exportSchema({ format, doc: i.doc, namespace: '' }).result!;
    expect(titles(m).filter(t => t === 'No other fields').length > 0).toBe(format !== 'xsd');
    expect(text).not.toMatch(/additionalProperties|unevaluatedProperties|xs:any/);
  });
  test.each([['a length', { minLength: 2 }], ['a length and a pattern', { minLength: 2, pattern: '^a' }], ['a pattern', { pattern: '^a' }], ['a format', { format: 'email' }], ['a description', { description: 'Key' }]])('a rule for the names of all fields, %s: it is missing exactly if the file does not have it', async (_, rule) => {
    const { i, facts } = await json({ properties: { m: { type: 'object', propertyNames: { ...T, ...rule }, additionalProperties: T } } }), m = notInFile(facts, i.doc, { format }), text = exportSchema({ format, doc: i.doc, namespace: '' }).result!;
    expect(facts.facts.some(f => f.key === 'propertyNames')).toBe(true);
    if (format !== 'xsd') expect(titles(m).includes('Names of fields')).toBe(!text.includes('propertyNames'));
  });
  test('from OpenAPI: also what is about the whole file', async () => {
    const { i, facts } = await read('s.json', api()), m = notInFile(facts, i.doc, { format });
    expect(titles(m)).toContain('Multiple of 0.25');
    const whole = m.rules.filter(r => r.places.some(p => p.id === undefined));
    expect(whole.map(r => r.title)).toContain('About the operation or the service');
    expect(whole.every(r => r.places.every(p => p.at === undefined && p.more === 0))).toBe(true);
  });
  test('from XSD, and a namespace is missing only if the new file does not have it', async () => {
    const { i, facts } = await read('o.xsd', XSD), m = notInFile(facts, i.doc, { format, namespace: '' });
    expect(titles(m)).toEqual(expect.arrayContaining(['Other elements', 'Order', 'Text between elements', 'Namespaces', 'Remark']));
    expect(m.rules.find(r => r.title === 'Order')!.text).not.toContain('This file');
    expect(m.rules.find(r => r.title === 'Text between elements')!.similar).toBe(true);
    for (const [namespace, missing] of [['urn:t', format !== 'xsd'], ['urn:other', true], ['t', true]] as const) expect(titles(notInFile(facts, i.doc, { format, namespace })).includes('Namespaces')).toBe(missing);
  });
});

test('only what is in the file counts, and the rest is counted', async () => {
  const { i, u, facts } = await json({ properties: { a: { $ref: '#/$defs/A' }, b: { $ref: '#/$defs/B' } }, $defs: { A: { type: 'object', properties: { x: { type: 'number', multipleOf: 2 }, inner: { type: 'object', minProperties: 1, properties: { y: T } } } }, B: { type: 'object', maxProperties: 3, properties: { z: T } } } });
  const all = notInFile(facts, i.doc, { format: 'openapi' }), a = notInFile(facts, i.doc, { format: 'openapi', start: u.named('A').id });
  expect([titles(all).sort(), all.elsewhere]).toEqual([['Largest number of fields 3', 'Multiple of 2', 'Smallest number of fields 1', 'Title'], 0]);
  expect([titles(a).sort(), a.elsewhere]).toEqual([['Multiple of 2', 'Smallest number of fields 1'], 2]);
  // An object without a name is shown as its field.
  expect(names(a, 'Smallest number of fields')).toEqual(['A / inner']);
});

test('the names are those of today, and what was removed from the schema is not in the file', async () => {
  const { i, u, facts } = await json(ORDER);
  u.field('O/price').name = 'cost'; u.drop('O/tip');
  const m = notInFile(facts, { ...i.doc, definitions: u.all }, { format: 'openapi' });
  expect([names(m, 'Multiple of'), m.elsewhere]).toEqual([['O / cost'], 1]);
});

test('a rule of a shared definition is shown there, and says how many others have it', async () => {
  const { i, facts } = await json({ properties: { a: { $ref: '#/$defs/P' }, b: { $ref: '#/$defs/P', maximum: 9 } }, $defs: { P: { type: 'number', multipleOf: 0.25 } } }), r = notInFile(facts, i.doc, { format: 'openapi' }).rules.find(r => r.title === 'Multiple of')!;
  expect(r.places[0].at).toBe('P');
  expect(r.places.reduce((n, p) => n + 1 + p.more, 0)).toBe(2);
});

test('nothing is missing if UDM has everything', async () => {
  const { i, facts } = await read('o.json', JSON.stringify({ $schema: D2020, type: 'object', properties: { a: T } })), m = notInFile(facts, i.doc, { format: 'openapi' });
  expect([m.rules, m.elsewhere]).toEqual([[], 0]);
});
