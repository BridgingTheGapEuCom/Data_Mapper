import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { companionOf, companionText } from '../../src/domain/convert/companion';
import { importSchema } from '../../src/domain/convert/convert';
import { READING } from '../../src/domain/convert/jsonRead';
import { sha256 } from '../../src/domain/convert/sha256';
import { updateOriginal } from '../../src/domain/convert/update';
import { WRITES } from '../../src/domain/convert/surround';
import type { UdmDocument } from '../../src/domain/formats';
import { ALL, answer, api, asText, fixture, param, ref, send, type Json, type V } from './apis';
import { bytes, imported, textOf, update, type Imported, type Udm } from './updating';

// What the application does with an OpenAPI file today: it gives it out unchanged, or says why a change is not written.

const text = { type: 'string' };
const shop = (v: V) => api(v, { '/o/{id}': {
  parameters: [param(v, 'id', 'path', text, { description: 'Which one' })],
  get: { parameters: [param(v, 'q', 'query', text), param(v, 'h', 'header', text)], responses: { 200: answer(v, ref(v, 'Order'), undefined, { headers: { 'X-N': v === '2.0' ? text : { schema: text } } }) } },
  post: { ...send(v, { type: 'object', properties: { note: text } }), responses: { 200: answer(v, { type: 'object', properties: { done: { type: 'boolean' } } }) } },
} }, { Order: { type: 'object', properties: { id: text, list: { type: 'array', items: text } } } });
const open = async (v: Json | string, name = 'api.json') => (await imported([{ path: name, bytes: bytes(typeof v === 'string' ? v : JSON.stringify(v, null, 2)) }]))!;
const why = async (i: Imported, change: (u: Udm) => void) => { const { answer } = await update(i, change); expect([answer.files, answer.problem]).toEqual([undefined, undefined]); return answer.rows.flatMap(r => r.reasons.map(x => x.text)); };

test('only JSON Schema is written', () => expect([...WRITES]).toEqual(['json-schema']));

describe('without a change, the original is given out byte for byte', () => {
  const same = async (i: Imported) => { const a = await updateOriginal(i); expect([a.problem, a.rows, a.files?.map(f => f.bytes)]).toEqual([undefined, [], i.files.map(f => f.bytes)]); };
  test.each(['petstore-expanded.json', 'petstore-expanded.yaml'])('%s', async name => same((await imported([{ path: name, bytes: fixture(name) }]))!));
  test('our own example, in two files', async () => {
    const at = (p: string) => ({ path: p, bytes: new Uint8Array(fs.readFileSync(new URL(`../samples/shop/${p}`, import.meta.url))) });
    await same((await imported([at('shop.yaml'), at('common/problem.yaml')]))!);
  });
  test.each(ALL.flatMap(v => [[v, 'json'], [v, 'yaml']] as const))('%s as %s, with everything that UDM does not know', async (v, end) => {
    const x: Json = { ...shop(v), 'x-own': { schemas: { A: [1.0, null] }, $ref: '#/nowhere' }, unheard: { of: true } };
    let t = asText(x, end === 'yaml');
    // Everything that a writer would do in another way.
    t = end === 'yaml' ? `\uFEFF# first\r\n${t.replaceAll('\n', '\r\n')}x-last: &a   { 'on': no, n: 1.50 }   # end\r\nx-again: *a\r\n` : t.replace('{', '{\r\n\r\n').replace('"x-own"', '\t"x-number": 1.500e2 ,"x-own"');
    await same(await open(t, `api.${end}`));
  });
  test.each([1, 2, 3, 4, 5, 6].filter(n => n <= READING))('imported with reading %i, without a new import', async reading => {
    for (const v of ALL) for (const marked of reading > 2 ? [true] : [true, false]) {
      const files = [{ path: 'api.json', bytes: bytes(asText(shop(v), false)) }], a = await importSchema({ files, main: 'api.json', used: [], reading }), definitions = a.conversion.result!, doc: UdmDocument = { udmVersion: '0.2', id: 'udm_it', version: '1', source: { format: 'openapi', main: 'api.json', links: 'x' }, definitions };
      const companion = companionOf(doc, [{ path: 'api.json', sha256: sha256(files[0].bytes) }], { links: a.links, definitions, import: { chosen: a.choices.map(c => c.key), ...marked && { reading } } }), before = [JSON.stringify(doc), companionText(companion)];
      await same({ doc, companion, files });
      expect(await why({ doc, companion, files }, u => { u.field('Order/id').name = 'key'; })).toEqual(['Changing a named schema in an OpenAPI file is not possible yet']);
      // Neither the schema nor the links are touched by this.
      expect([JSON.stringify(doc), companionText(companion)]).toEqual(before);
    }
  });
});

describe.each(ALL)('why a change is not written, in %s', v => {
  const group = (u: Udm, kind: string) => u.object(u.named(`${kind === 'post' ? 'POST' : 'GET'} /o/{id} ${kind}`)).elements;
  const NO = (what: string) => `Changing ${what} in an OpenAPI file is not possible yet`;
  test.each<[string, (u: Udm) => void, string | RegExp]>([
    ['a named schema', u => { u.field('Order/id').description = 'New'; }, NO('a named schema')],
    ['another name for a named schema', u => { u.named('Order').name = 'Purchase'; }, NO('a named schema')],
    ['the content of a request', u => { u.object(u.named('POST /o/{id} request')).elements[0].required = true; }, NO('the content of a request')],
    ['the content of a response', u => { u.object(u.named('POST /o/{id} 200 response')).elements[0].required = true; }, NO('the content of a response')],
    ['a name that is not in the original', u => { u.named('POST /o/{id} 200 response').name = 'Done'; }, /The application made its name/],
    ['a query parameter', u => { group(u, 'query')[0].required = true; }, NO('a parameter')],
    ['a header of a response', u => { group(u, '200 headers')[0].description = 'New'; }, NO('a header')],
    ['the name of a path parameter', u => { group(u, 'path')[0].name = 'key'; }, /^"id" is a part of the address too/],
    ['a path parameter that is not required', u => { group(u, 'path')[0].required = false; }, 'A path parameter is always required'],
    ['a parameter as a list', u => { group(u, 'query')[0].type = { array: { items: { builtin: 'string' } } }; }, /^For a parameter that is a list/],
    ['a new parameter', u => { group(u, 'query').push({ id: 'el_new', name: 'z', role: 'property', required: false, nullable: false, type: { builtin: 'string' } }); }, /^Adding a parameter changes how the API is called/],
    ['a new header', u => { group(u, '200 headers').push({ id: 'el_new', name: 'z', role: 'property', required: false, nullable: false, type: { builtin: 'string' } }); }, /^Adding a header changes how/],
    ['a parameter that goes', u => { u.object(u.named('GET /o/{id} headers')).elements = []; }, /^Taking a header out changes/],
  ])('%s', async (_, change, want) => {
    const all = await why(await open(shop(v)), change);
    expect(all).toHaveLength(1);
    expect(all[0]).toEqual(typeof want === 'string' ? want : expect.stringMatching(want));
  });
  test('what this version cannot say is said', async () => {
    const i = await open(shop(v)), says = async (c: (u: Udm) => void) => (await why(i, c))[0], yet = NO('a named schema'), has = (from: V, text: string) => ALL.indexOf(v) >= ALL.indexOf(from) ? yet : `OpenAPI ${v} ${text}`;
    expect(await says(u => { u.field('Order/id').nullable = true; })).toBe(has('3.0', 'cannot say that a value can be null'));
    expect(await says(u => { u.field('Order/list').type = { array: { items: { builtin: 'string' }, nullableItems: true } }; })).toBe(has('3.0', 'cannot say that a value can be null'));
    expect(await says(u => { u.field('Order/id').deprecated = true; })).toBe(has('3.0', 'cannot say that a field is deprecated'));
    expect(await says(u => { u.field('Order/id').examples = ['a', 'b']; })).toBe(has('3.1', 'has a place for only one example'));
    expect(await says(u => { u.field('Order/id').examples = ['a']; })).toBe(yet);
    expect(await says(u => { u.field('Order/id').type = u.define({ type: { union: { kind: 'oneOf', options: [{ id: 'o1', name: 'string', type: { builtin: 'string' } }, { id: 'o2', name: 'integer', type: { builtin: 'integer' } }] } } }); })).toBe(has('3.0', 'cannot say that a value can be of several kinds'));
    expect(await says(u => { u.object(u.named('Order')).entries = { id: 'e1', key: { id: 'e2', type: u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'pattern', value: '^a' }] }) }, value: { id: 'e3', type: { builtin: 'integer' }, nullable: false } }; })).toBe(has('3.1', 'has no rule for the names of fields'));
  });
  test('several changes each get their own reason, with the line of the original', async () => {
    const { answer: a } = await update(await open(shop(v)), u => { u.field('Order/id').name = 'key'; group(u, 'path')[0].name = 'key'; });
    expect(a.rows.map(r => [r.state, r.reasons.length, r.reasons[0].file, r.reasons[0].line! > 1])).toEqual([['unsupported', 1, 'api.json', true], ['unsupported', 1, 'api.json', true]]);
    expect(new Set(a.rows.map(r => r.reasons[0].text)).size).toBe(2);
  });
});

describe('what is not certain', () => {
  const twice = (a: Json, b: Json) => api('3.0', { '/o': { get: { responses: { 200: { description: 'x', content: { 'application/json': { schema: a }, 'application/xml': { schema: b } } } } } } }, { A: { type: 'object', properties: { id: text } } }), own = { type: 'object', properties: { id: text } }, field = (u: Udm) => { u.object(u.named('GET /o 200 response')).elements[0].name = 'key'; };
  test('a content that is written twice is never changed in one of them without a word', async () => {
    expect(await why(await open(twice(own, own)), field)).toEqual(['The original describes this content twice, for application/json and for application/xml. It has to be decided which of them changes, and this is not possible yet']);
    expect(await why(await open(twice(own, { type: 'object' })), field)).toEqual(['Changing the content of a response in an OpenAPI file is not possible yet']);
  });
  test('another file of the API', async () => {
    const i = (await imported([{ path: 'api.json', bytes: bytes(JSON.stringify(api('3.0', { '/o': { get: { responses: { 200: answer('3.0', { $ref: 'part.json#/A' }) } } } }))) }, { path: 'part.json', bytes: bytes(JSON.stringify({ A: own })) }]))!;
    expect(await why(i, u => { u.field('A/id').name = 'key'; })).toEqual(['It is in "part.json". Changing another file of an API is not possible yet']);
  });
  test('links that do not fit the original, or lead nowhere, stop everything', async () => {
    const i = await open(shop('3.0')), id = i.doc.definitions.find(d => d.name === 'Order')!.id;
    for (const at of [[], ['0#/components/schemas/Gone']]) {
      const companion = structuredClone(i.companion);
      companion.imported[id].at = at;
      for (const doc of [i.doc, { ...i.doc, definitions: i.doc.definitions.map(d => ({ ...d, description: 'New' })) }]) { const a = await updateOriginal({ ...i, doc, companion }); expect([a.files, a.problem]).toEqual([undefined, expect.stringMatching(/^The links do not fit the original/)]); }
    }
  });
  test('an original that was changed outside of the application', async () => {
    const i = await open(shop('3.0')), files = [{ path: 'api.json', bytes: bytes(textOf(i.files[0].bytes).replace('"Order"', '"Other"')) }], a = await updateOriginal({ ...i, files });
    expect([a.files, Boolean(a.problem)]).toEqual([undefined, true]);
  });
});
