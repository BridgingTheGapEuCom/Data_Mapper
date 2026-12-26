import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { readSchema } from '../../src/domain/convert/convert';
import { ApiPlaces, useText } from '../../src/domain/convert/openapiPlaces';
import { ALL, answer, api, asText, fixture, listOf, param, randomApi, ref, send, valid, type Json, type V } from './apis';
import { sameWords, usesOf } from './apiUses';
import { Random } from './random';

const text = { type: 'string' }, thing = (more: Json = {}) => ({ type: 'object', properties: { id: text, ...more } });
async function places(v: Json | string, others: Record<string, Json> = {}, name = 'api.json') {
  const files = [{ path: name, bytes: new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v)) }, ...Object.entries(others).map(([path, x]) => ({ path, bytes: new TextEncoder().encode(JSON.stringify(x)) }))];
  const { sources } = await readSchema({ files, main: name, used: [] });
  const at = new ApiPlaces(sources!), of = (pointer: string, file = name) => at.reached({ file, pointer });
  return { at, sources: sources!, of, uses: (pointer: string, file?: string) => of(pointer, file).uses.map(useText).sort() };
}
/** The second program and the application have to find the same uses of every place. */
async function same(v: Json | string, others: Record<string, Json> = {}, name = 'api.json') {
  const { at, sources } = await places(v, others, name), other = usesOf(Object.fromEntries([...sources.placed].map(([k, p]) => [k, p.parsed.value])), name), keys = new Set([...other.keys(), ...at.occurrences.keys()]);
  const got: Json = {}, want: Json = {};
  for (const k of keys) { const [file, pointer] = [k.slice(0, k.indexOf('#')), k.slice(k.indexOf('#') + 1)]; got[k] = [...new Set(at.reached({ file, pointer }).uses.map(sameWords))].sort(); want[k] = [...other.get(k) ?? []].sort(); }
  expect(got).toEqual(want);
  return keys.size;
}

describe.each(ALL)('the places of schemas in %s', v => {
  const S = listOf(v), old = v === '2.0';
  const shop = api(v, {
    '/o': { get: { parameters: [param(v, 'q', 'query', text)], responses: { 200: answer(v, { type: 'array', items: ref(v, 'Order') }) } }, post: { ...send(v, ref(v, 'Order')), responses: { default: answer(v, ref(v, 'Error')) } } },
    '/c': { get: { responses: { 200: answer(v, thing()), 201: answer(v, thing()) } } },
  }, { Order: thing({ lines: { type: 'array', items: ref(v, 'Line') } }), Line: thing(), Error: thing(), Free: thing() });

  test.each([false, true])('with a name, and in an operation (YAML: %s)', async yaml => {
    expect(await valid(shop)).toBe(true);
    const { at, uses } = await places(asText(shop, yaml), {}, yaml ? 'api.yaml' : 'api.json');
    expect(at.version.label).toBe(`OpenAPI ${v}`);
    const roles = Object.groupBy([...at.occurrences.values()], o => o.role);
    expect([roles.named!.map(o => o.pointer).sort(), roles.request!.length, roles.response!.length, roles.parameter!.map(o => o.itself ?? false)]).toEqual([['Error', 'Free', 'Line', 'Order'].map(n => `${S}/${n}`), 1, 4, [old]]);
    // Over any number of references, and also for a response that is called "default".
    const json = old ? '' : ' (application/json)', order = [`GET /o, response 200${json}`, `POST /o, request${json}`];
    expect([uses(`${S}/Line/properties/id`), uses(`${S}/Order`), uses(`${S}/Error`), uses(`${S}/Free`)]).toEqual([order, order, [`POST /o, response default${json}`], []]);
    expect(at.reached({ file: yaml ? 'api.yaml' : 'api.json', pointer: `${S}/Line` }).uses.every(u => u.line! > 1)).toBe(true);
  });
  test('two schemas that say the same are two, and not one that is shared', async () => {
    const { at, uses } = await places(shop), all = [...at.occurrences.values()].filter(o => o.pointer.startsWith('/paths/~1c')).map(o => o.pointer).sort(), json = old ? '' : ' (application/json)';
    expect(all).toHaveLength(2);
    expect(all.map(p => uses(`${p}/properties/id`))).toEqual([[`GET /c, response 200${json}`], [`GET /c, response 201${json}`]]);
    expect(uses(`${S}/Free/properties/id`)).toEqual([]);
  });
  test('a parameter of the address counts, unless the operation has its own', async () => {
    const p = param(v, 'q', 'query', text), x = api(v, { '/o/{id}': { parameters: [p, param(v, 'id', 'path', text)], get: { responses: { 200: { description: 'x' } } }, put: { parameters: [{ ...p }], responses: { 200: { description: 'x' } } } } }), { uses } = await places(x), end = old ? '' : '/schema';
    expect(await valid(x)).toBe(true);
    expect([uses(`/paths/~1o~1{id}/parameters/0${end}`), uses(`/paths/~1o~1{id}/put/parameters/0${end}`), uses(`/paths/~1o~1{id}/parameters/1${end}`)]).toEqual([['GET /o/{id}, query parameter q'], ['PUT /o/{id}, query parameter q'], ['GET /o/{id}, path parameter id', 'PUT /o/{id}, path parameter id']]);
  });
  test('shared parts lead to all operations that use them', async () => {
    const at = old ? '#/' : '#/components/', x = api(v, { '/a': { get: { parameters: [{ $ref: `${at}parameters/P` }], responses: { 400: { $ref: `${at}responses/Bad` } } } }, '/b': { get: { responses: { 400: { $ref: `${at}responses/Bad` } } } } }, { Error: thing() }, { parameters: { P: param(v, 'p', 'query', text) }, responses: { Bad: answer(v, ref(v, 'Error'), undefined, { headers: { 'X-N': old ? text : { schema: text } } }) } });
    expect(await valid(x)).toBe(true);
    const { of, uses } = await places(x), base = at.slice(1);
    expect(of(`${S}/Error`).uses.map(u => [u.address, u.status, u.over])).toEqual([['/a', '400', 'Bad'], ['/b', '400', 'Bad']]);
    expect(uses(`${base}responses/Bad/headers/X-N`)).toEqual(old ? ['GET /a, response 400, header X-N', 'GET /b, response 400, header X-N'] : []);
    expect(uses(`${base}parameters/P${old ? '' : '/schema'}`)).toEqual(['GET /a, query parameter p']);
  });
  test('a field that decides leads to schemas that no reference names', async () => {
    const x = api(v, { '/p': { get: { responses: { 200: answer(v, ref(v, 'Pet')) } } }, '/d': { get: { responses: { 200: answer(v, ref(v, 'Dog')) } } } }, { Pet: { type: 'object', required: ['kind'], discriminator: old ? 'kind' : { propertyName: 'kind' }, properties: { kind: text } }, Cat: { allOf: [ref(v, 'Pet'), thing()] }, Lion: { allOf: [ref(v, 'Cat'), thing()] }, Dog: { allOf: [ref(v, 'Pet'), thing()] } }), { uses } = await places(x), json = old ? '' : ' (application/json)';
    expect(await valid(x)).toBe(true);
    // A dog is built on a pet, but it does not get anything from a cat.
    expect([uses(`${S}/Lion`), uses(`${S}/Cat`), uses(`${S}/Dog`), uses(`${S}/Pet`)]).toEqual([[`GET /p, response 200${json}`], [`GET /p, response 200${json}`], [`GET /d, response 200${json}`, `GET /p, response 200${json}`], [`GET /d, response 200${json}`, `GET /p, response 200${json}`]]);
  });
  test('an addition that is not understood is named, and nothing is guessed about it', async () => {
    const { of } = await places({ ...shop, 'x-more': { it: ref(v, 'Free') } }), r = of(`${S}/Free`);
    expect([r.uses, r.elsewhere.map(e => e.pointer), r.unsure]).toEqual([[], ['/x-more/it'], []]);
  });
  test('a reference that leads nowhere makes the list uncertain', async () => {
    const { of } = await places(api(v, { '/o': { get: { responses: { 200: answer(v, { $ref: 'gone.json#/A' }) } } } }, { A: thing() }));
    expect(of(`${S}/A`).unsure).toEqual([expect.stringMatching(/^"gone\.json#\/A" in api\.json, line 1 leads to something that is not among the files/)]);
  });
  test('in several files', async () => {
    const part = { definitions: { E: thing({ why: { $ref: '#/definitions/Why' } }), Why: thing() } }, { uses, of } = await places(api(v, { '/o': { get: { responses: { 200: answer(v, { $ref: 'part.json#/definitions/E' }) } } } }, {}), { 'part.json': part });
    expect([uses('/definitions/Why/properties/id', 'part.json').length, of('/definitions/Why', 'part.json').elsewhere]).toEqual([1, []]);
  });
  test('random APIs: a second program finds the same uses', async () => {
    let n = 0;
    for (let seed = 0; seed < 60; seed++) { const x = randomApi(new Random(seed * 7 + v.charCodeAt(2)), v); if (seed < 12) expect(await valid(x), `seed ${seed}`).toBe(true); n += await same(asText(x, seed % 2 > 0), {}, seed % 2 ? 'api.yaml' : 'api.json'); }
    expect(n).toBeGreaterThan(2000);
  });
});

describe('what only some versions have', () => {
  const three: V[] = ['3.0', '3.1'];
  test.each(three)('%s: callbacks, forms, cookies, and what a form says about a part', async v => {
    const x = api(v, { '/o': { post: { parameters: [param(v, 'c', 'cookie', ref(v, 'A')), param(v, 'Accept', 'header', ref(v, 'A'))], requestBody: { content: { 'multipart/form-data': { schema: ref(v, 'A'), encoding: { id: { headers: { 'X-F': { schema: ref(v, 'A') } } } } } } }, responses: { 200: { description: 'x' } }, callbacks: { done: { '{$request.body#/url}': { post: { ...send(v, ref(v, 'A')), responses: { 200: { description: 'x' } } } } } } } } }, { A: thing() }), { uses, of } = await places(x);
    expect(await valid(x)).toBe(true);
    expect(uses('/components/schemas/A')).toEqual(['POST /o, cookie c', 'POST /o, header Accept', 'POST /o, request (multipart/form-data)', 'POST /o, request, header X-F (multipart/form-data)', 'callback "done" of POST /o: POST {$request.body#/url}, request (application/json)']);
    // The import takes none of these.
    expect(of('/components/schemas/A').uses.map(u => u.taken)).toEqual(Array(5).fill(false));
  });
  test.each(three)('%s: a callback that leads back to its own operation ends', async v => {
    const x = api(v, { '/o': { $ref: '#/components/x-items/I' } }, { A: thing() }) as Json;
    x.components['x-items'] = { I: { post: { ...send(v, ref(v, 'A')), responses: { 200: { description: 'x' } }, callbacks: { again: { '{$url}': { $ref: '#/components/x-items/I' } } } } } };
    expect((await places(x)).uses('/components/schemas/A')).toEqual(['POST /o, request (application/json)']);
  });
  test('webhooks and "$anchor" are only known in 3.1. In 3.0, they are left alone, and named', async () => {
    const make = (v: V) => ({ ...api(v, {}, { A: { ...thing(), $anchor: 'a' } }), webhooks: { told: { post: { ...send(v, ref(v, 'A')), responses: { 200: answer(v, { $ref: '#a' }) } } } } }), [a, b] = [await places(make('3.0')), await places(make('3.1'))];
    expect([await valid(make('3.1')), b.uses('/components/schemas/A')]).toEqual([true, ['webhook: POST told, request (application/json)', 'webhook: POST told, response 200 (application/json)']]);
    const r = a.of('/components/schemas/A');
    expect([r.uses, r.elsewhere.map(e => e.pointer), r.unsure.length]).toEqual([[], ['/webhooks/told/post/requestBody/content/application~1json/schema'], 1]);
  });
  test('the reference of a schema to something in 3.1 that stands outside of all lists', async () => {
    const { uses, of } = await places({ ...api('3.1', { '/o': { get: { responses: { 200: answer('3.1', { $ref: '#/x-types/T' }) } } } }), 'x-types': { T: thing() } });
    expect([uses('/x-types/T/properties/id'), of('/x-types/T').elsewhere]).toEqual([['GET /o, response 200 (application/json)'], []]);
  });
  test.each(three)('%s: a "mapping" names a schema by its name or by its address', async v => {
    const x = api(v, { '/p': { get: { responses: { 200: answer(v, ref(v, 'Pet')) } } } }, { Pet: { ...thing(), discriminator: { propertyName: 'id', mapping: { c: 'Cat', d: '#/components/schemas/Dog', x: 'gone' } } }, Cat: thing(), Dog: thing(), Cow: thing() }), { uses, of } = await places(x);
    expect([uses('/components/schemas/Cat').length, uses('/components/schemas/Dog').length, uses('/components/schemas/Cow').length]).toEqual([1, 1, 0]);
    expect(of('/components/schemas/Cow').unsure).toEqual([expect.stringContaining('"gone"')]);
  });
});

describe('one content in several types', () => {
  const two = (a: Json, b?: Json) => api('3.0', { '/o': { get: { responses: { 200: { description: 'x', content: { 'application/xml': { schema: a }, 'application/json': { schema: b ?? a }, 'text/csv': {} } } } } } }, { A: thing(), B: thing() }), xml = '/paths/~1o/get/responses/200/content/application~1xml/schema', json = xml.replace('xml', 'json'), A = ref('3.0', 'A');
  test.each<[string, Json, Json | undefined, string]>([
    ['refer to one schema', A, undefined, 'reference'], ['are written twice', thing(), undefined, 'copy'], ['are written twice, in another order', { properties: { id: text }, type: 'object' }, thing(), 'copy'], ['refer to two schemas that say the same', A, ref('3.0', 'B'), 'different'], ['are written, and referred to', A, thing(), 'different'],
  ])('%s', async (_, a, b, how) => {
    const { at } = await places(two(a, b));
    expect(at.beside({ file: 'api.json', pointer: `${json}/properties/id` })).toEqual([{ at: { file: 'api.json', pointer: xml }, media: 'application/xml', how }]);
  });
  test('both are listed for a schema that they share, and the import takes one', async () => {
    const { of } = await places(two(A));
    expect(of('/components/schemas/A').uses.map(u => [u.media, u.taken])).toEqual([['application/xml', false], ['application/json', true]]);
  });
});

describe('real files', () => {
  test.each(['petstore-expanded.json', 'petstore-expanded.yaml'])('%s', async name => {
    const words = new TextDecoder().decode(fixture(name)), { uses } = await places(words, {}, name);
    expect(uses('/definitions/NewPet').length).toBeGreaterThan(3);
    await same(words, {}, name);
  });
  test('our own example', async () => {
    const at = (p: string) => ({ path: p, bytes: new Uint8Array(fs.readFileSync(new URL(`../samples/shop/${p}`, import.meta.url))) }), { sources } = await readSchema({ files: [at('shop.yaml'), at('common/problem.yaml')], main: 'shop.yaml', used: [] }), x = new ApiPlaces(sources!);
    expect(x.reached({ file: 'common/problem.yaml', pointer: '/$defs/Problem' }).uses.map(useText)).toEqual(['GET /orders, response default (application/problem+json)', 'POST /orders, response 422 (application/problem+json)']);
    expect(x.reached({ file: 'shop.yaml', pointer: '/components/schemas/Line' }).uses).toHaveLength(4);
  });
});
