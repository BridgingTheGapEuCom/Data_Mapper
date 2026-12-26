import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { readSchema } from '../../src/domain/convert/convert';
import { kept } from '../../src/domain/convert/jsonKept';
import { ApiPlaces } from '../../src/domain/convert/openapiPlaces';
import { aroundApi } from '../../src/domain/convert/surround';
import { byPlace } from '../../src/domain/convert/update';
import type { Definition } from '../../src/domain/formats';
import { ALL, answer, api, asText, fixture, listOf, param, ref, send, valid, type Json, type V } from './apis';
import { judge } from './random';
import { agreed, bytes, imported, textOf, type Udm, update } from './updating';

// Each change of a named schema, in each version, as JSON and as YAML: it is written so that the official description of the
// version finds nothing wrong and an independent validator accepts the right messages, or it is refused with a reason.

const text = { type: 'string' };
const shop = (v: V) => ({ ...api(v, {
  '/o': { get: { responses: { 200: answer(v, ref(v, 'Order')), default: answer(v, { type: 'object', properties: { why: text } }) } }, post: { ...send(v, ref(v, 'Order')), responses: { 200: { description: 'x' } } } },
}, { Order: { type: 'object', properties: { id: { type: 'string', 'x-id': 1 }, line: ref(v, 'Line'), amount: { type: 'number' }, code: ref(v, 'Code'), list: { type: 'array', items: text } } }, Line: { type: 'object', properties: { a: text } }, Code: text, Free: { type: 'object', properties: {} } }), 'x-own': { keep: [1, 2] } });
const kinds = (u: Udm) => u.define({ type: { union: { kind: 'oneOf', options: [{ id: 'o1', name: 'string', type: { builtin: 'string' } }, { id: 'o2', name: 'integer', type: { builtin: 'integer' } }] } } });
/** A change, a message that it makes invalid, and one that stays valid. */
const WRITTEN: [string, (u: Udm) => void, V[], unknown?, unknown?][] = [
  ['name', u => { u.field('Order/id').name = 'key'; }, ALL, { key: 1 }, { id: 1 }], ['description', u => { u.field('Order/id').description = 'New'; }, ALL], ['required', u => { u.field('Order/id').required = true; }, ALL, {}, { id: 'x' }],
  ['type', u => { u.field('Order/id').type = { builtin: 'integer' }; }, ALL, { id: 'x' }, { id: 1 }], ['length', u => u.limit('Order/id', 'maxLength', 2), ALL, { id: 'xyz' }, { id: 'x' }], ['values', u => u.limit('Order/id', 'enum', ['a']), ALL, { id: 'b' }, { id: 'a' }],
  ['more than', u => u.limit('Order/amount', 'exclusiveMinimum', 5), ALL, { amount: 5 }, { amount: 6 }], ['limit beside a reference', u => u.limit('Order/code', 'maxLength', 2), ALL, { code: 'xyz' }, { code: 'x' }], ['list', u => { u.field('Order/id').type = { array: { items: { builtin: 'string' } } }; }, ALL, { id: 'x' }, { id: ['x'] }],
  ['new field', u => u.add('Order', 'z', { builtin: 'string' }), ALL, { z: 1 }, { z: 'x' }], ['field that goes', u => u.drop('Order/id'), ALL, undefined, { id: 1 }], ['name of a schema', u => { u.named('Line').name = 'Row'; }, ALL, { line: { a: 1 } }, { line: { a: 'x' } }],
  ['new schema', u => { u.all.push({ id: 'def_x', name: 'Extra', type: { object: { elements: [] } } }); u.add('Order', 'extra', u.ref('Extra')); }, ALL, { extra: 1 }, { extra: {} }], ['schema that goes', u => { u.drop('Order/line'); u.doc.definitions = u.all.filter(d => d.name !== 'Line'); }, ALL, undefined, { line: 1 }],
  ['free names', u => { u.object(u.named('Free')).entries = { id: 'e1', key: { id: 'e2', type: { builtin: 'string' } }, value: { id: 'e3', type: { builtin: 'integer' }, nullable: false } }; }, ALL], ['only in responses', u => { u.field('Order/id').access = 'readOnly'; }, ALL],
  ['several kinds', u => { u.field('Order/id').type = kinds(u); }, ['3.0', '3.1'], { id: true }, { id: 1 }], ['deprecated', u => { u.field('Order/id').deprecated = true; }, ['3.0', '3.1']],
  ['null', u => { u.field('Order/id').nullable = true; }, ['3.0', '3.1'], { id: 1 }, { id: null }], ['null of a reference', u => { u.field('Order/line').nullable = true; }, ['3.0', '3.1'], { line: 1 }, { line: null }], ['null in a list', u => { u.field('Order/list').type = { array: { items: { builtin: 'string' }, nullableItems: true } }; }, ['3.0', '3.1'], { list: [1] }, { list: [null] }],
  ['null beside values', u => { u.limit('Order/id', 'enum', ['a']); u.field('Order/id').nullable = true; }, ['3.0', '3.1'], { id: 'b' }, { id: null }], ['null of several kinds', u => { u.field('Order/id').type = kinds(u); u.field('Order/id').nullable = true; }, ['3.0', '3.1'], { id: true }, { id: null }],
  ['one example', u => { u.field('Order/id').examples = ['a']; }, ALL], ['binary', u => { u.field('Order/amount').type = { builtin: 'binary' }; }, ALL, { amount: 1 }, { amount: 'YQ==' }], ['float', u => { u.field('Order/id').type = { builtin: 'float' }; }, ALL, { id: 'x' }, { id: 1.5 }], ['anything, and null', u => { u.field('Order/id').type = { builtin: 'any' }; u.field('Order/id').nullable = true; }, ALL, undefined, { id: null }],
  ['any type', u => { u.field('Order/id').type = { builtin: 'any' }; }, ['3.1'], undefined, { id: 1 }], ['description beside a reference', u => { u.field('Order/line').description = 'New'; }, ALL, { line: 1 }, { line: { a: 'x' } }], ['examples', u => { u.field('Order/id').examples = ['a', 'b']; }, ['3.1']],
];
const read = (t: string, yaml: boolean) => (yaml ? parse(t) : JSON.parse(t)) as Json;
/** With an independent validator. Schemas of 2.0 are read as draft 4, on which they are built. */
const check = (v: V, x: Json, m: unknown[]) => v === '2.0' ? judge({ $schema: 'http://json-schema.org/draft-04/schema#', definitions: x.definitions, allOf: [{ $ref: '#/definitions/Order' }] }, m) : judge(x, m, '#/components/schemas/Order');

describe.each(ALL.flatMap(v => [[v, 'json'], [v, 'yaml']] as const))('%s as %s', (v, end) => {
  const yaml = end === 'yaml', file = `api.${end}`, original = asText(shop(v), yaml), start = () => imported([{ path: file, bytes: bytes(original) }]);
  test.each(WRITTEN)('%s', async (_, change, versions, bad, good) => {
    const { answer: a } = await agreed((await start())!, change);
    if (!versions.includes(v)) { expect([a.files, a.problem, a.rows.every(r => r.state !== 'updated' && r.reasons[0].text)]).toEqual([undefined, undefined, true]); return; }
    expect([a.problem, a.rows.flatMap(r => r.reasons)]).toEqual([undefined, []]);
    const x = read(textOf(a.files![0].bytes), yaml), was = shop(v), around = (y: Json) => { const { definitions: _d, components: _c, ...rest } = y; return rest; };
    expect([await valid(x), around(x)]).toEqual([true, around(was)]);
    if (bad !== undefined) expect(await check(v, x, [bad])).toEqual([false]);
    if (good !== undefined) expect(await check(v, x, [good])).toEqual([true]);
  });
  test('a response that is called "default" is not possible yet, like any other', async () => {
    const { answer: a } = await update((await start())!, u => { u.object(u.named('GET /o default response')).elements[0].name = 'reason'; });
    expect([a.files, a.rows.map(r => r.reasons[0].text)]).toEqual([undefined, ['Changing the content of a response in an OpenAPI file is not possible yet']]);
  });
});

test.each(['petstore-expanded.json', 'petstore-expanded.yaml'])('the official description finds nothing wrong in a changed %s', async name => {
  const i = (await imported([{ path: name, bytes: fixture(name) }]))!, shared = await update(i, u => { u.field('NewPet/tag').name = 'label'; });
  // A pet is built on this schema, so it would change too. That is asked, and not done.
  expect([shared.answer.files, shared.answer.rows.map(r => r.state), shared.answer.rows[0].options!.map(o => o.choice)]).toEqual([undefined, ['conflict'], expect.arrayContaining(['for-all', 'undo'])]);
  const { answer: a } = await agreed(i, u => { u.field('Error/message').name = 'words'; u.field('Error/code').description = 'A number'; }); expect(a.rows.flatMap(r => r.reasons)).toEqual([]); const before = textOf(fixture(name)), after = textOf(a.files![0].bytes), lines = [before, after].map(t => t.split('\n'));
  expect([await valid(read(before, name.endsWith('yaml'))), await valid(read(after, name.endsWith('yaml')))]).toEqual([true, true]);
  // Nothing but these lines is different.
  expect(lines[1].filter(l => !lines[0].includes(l)).length).toBeLessThanOrEqual(4);
});

describe('one operation, and three groups of parameters with the same place', () => {
  const x = (v: V) => api(v, { '/o/{a}': { get: { parameters: [param(v, 'a', 'path', text), param(v, 'b', 'query', text), param(v, 'c', 'header', text), param(v, 'd', 'query', text)], responses: { 200: { description: 'x' } } } } });
  test.each(ALL)('are told apart by the places of their fields, in %s', async v => {
    const i = (await imported([{ path: 'api.json', bytes: bytes(JSON.stringify(x(v))) }]))!, all = i.doc.definitions.filter(d => d.name), at = (id: string) => { for (const d of Object.values(i.companion.imported)) { if (i.companion.imported[id] === d) return d.at; if (d.fields?.[id]) return d.fields[id].at; } return []; };
    expect([all.length, new Set(all.map(d => at(d.id)[0])).size]).toEqual([3, 1]);
    const find = byPlace(all, at);
    expect(all.map(d => find(d, at)?.name)).toEqual(all.map(d => d.name));
  });
  test('and what is not certain is not found', () => {
    const d = (id: string, field: string): Definition => ({ id, name: id, type: { object: { elements: [{ id: field, name: 'x', role: 'property', required: false, nullable: false, type: { builtin: 'string' } }] } } }), at: Record<string, string[]> = { a: ['0#/o'], b: ['0#/o'], f: ['0#/p/0'], g: ['0#/p/1'], c: ['0#/o'], h: ['0#/p/2'] }, find = byPlace([d('a', 'f'), d('b', 'g')], x => at[x]);
    expect([find(d('c', 'h'), x => at[x])?.id, find(d('c', 'g'), x => at[x])?.id]).toEqual([undefined, 'b']);
  });
});

describe('the checks notice what a change must never do', () => {
  const sources = async (x: Json) => (await readSchema({ files: [{ path: 'api.json', bytes: bytes(JSON.stringify(x)) }], main: 'api.json', used: [] })).sources!;
  /** What is lost between two files, if nobody has planned anything. */
  const lost = async (a: Json, b: Json) => { const [s, t] = [await sources(a), await sources(b)], p = new ApiPlaces(s), values = (y: typeof s) => new Map([['api.json', y.placed.get('api.json')!.parsed.value]]); return kept(values(s), values(t), { moved: x => x, gone: () => false, named: () => false, taken: () => false, names: new Map(), api: { schemas: [...p.occurrences.values()].filter(o => !o.itself), list: p.version.schemas, maps: aroundApi(p).maps } }); };
  const rich = (v: V): Json => ({ ...api(v, { '/o': { parameters: [param(v, 'p', 'query', text)], get: { operationId: 'o', security: [], 'x-a': { b: 1 }, parameters: [param(v, 'q', 'query', text)], responses: { 200: answer(v, { ...ref(v, 'A') }), 404: { description: 'no' } } } } }, { A: { type: 'object', properties: { id: text }, 'x-b': [1], externalDocs: { url: 'http://x.test' } } }), tags: [{ name: 't' }] });
  test.each(ALL.flatMap(v => ([
    ['an operation', x => { delete x.paths['/o'].get; }], ['an address', x => { x.paths['/p'] = x.paths['/o']; delete x.paths['/o']; }], ['a new operation', x => { x.paths['/o'].put = { responses: {} }; }], ['a status', x => { delete x.paths['/o'].get.responses[404]; }], ['a description', x => { x.paths['/o'].get.responses[404].description = 'yes'; }],
    ['a parameter', x => { x.paths['/o'].get.parameters.pop(); }], ['a new parameter', x => { x.paths['/o'].get.parameters.push(param(v, 'z', 'query', text)); }], ['a parameter that is required', x => { x.paths['/o'].get.parameters[0].required = true; }], ['its name', x => { x.paths['/o'].parameters[0].name = 'z'; }],
    ['security', x => { delete x.paths['/o'].get.security; }], ['an extension', x => { x.paths['/o'].get['x-a'].b = 2; }], ['an extension of a schema', x => { delete Object.values<Json>(x.definitions ?? x.components.schemas)[0]['x-b']; }], ['documentation of a schema', x => { delete Object.values<Json>(x.definitions ?? x.components.schemas)[0].externalDocs; }],
    ['a whole schema', x => { delete (x.definitions ?? x.components.schemas).A; (x.definitions ?? x.components.schemas).B = {}; }], ['tags', x => { x.tags = []; }], ['the version', x => { if (x.swagger) x.swagger = 2; else x.openapi = x.openapi.replace(/\d+$/, '9'); }], ['a new part of the file', x => { x['x-new'] = 1; }],
  ] as [string, (x: Json) => void][]).map(([n, f]) => [v, n, f] as const)))('%s: %s', async (v, _, damage) => {
    const a = rich(v), b = structuredClone(a);
    expect((await lost(a, b)).lost).toEqual([]);
    damage(b);
    expect((await lost(a, b)).lost.length).toBeGreaterThan(0);
  });
  test.each(ALL)('%s: the list of operations with their parts is another one', async v => {
    const line = async (f: (x: Json) => void) => { const x = rich(v); f(x); return [...new ApiPlaces(await sources(x)).outline]; }, as = await line(() => {});
    expect(as).toContain('GET /o, query q');
    for (const f of [(x: Json) => { delete x.paths['/o'].get.responses[404]; }, (x: Json) => { x.paths['/o'].get.parameters[0].name = 'z'; }, (x: Json) => { x.paths['/o'].post = x.paths['/o'].get; }]) expect(await line(f)).not.toEqual(as);
  });
  test.each<[V, string, Json, string]>([
    ['2.0', 'null', { type: ['string', 'null'] }, 'OpenAPI 2.0 does not have a list of types'], ['3.0', 'null', { type: ['string', 'null'] }, 'OpenAPI 3.0 does not have a list of types'], ['3.0', 'the type null', { type: 'null' }, 'OpenAPI 3.0 does not have the type "null"'], ['2.0', 'nullable', { type: 'string', nullable: true }, 'OpenAPI 2.0 does not have "nullable"'], ['3.1', 'nullable', { type: 'string', nullable: true }, 'OpenAPI 3.1 does not have "nullable"'],
    ['2.0', 'oneOf', { oneOf: [text] }, 'OpenAPI 2.0 does not have "oneOf"'], ['3.0', 'const', { const: 1 }, 'OpenAPI 3.0 does not have "const"'], ['3.0', 'patterns', { patternProperties: {} }, 'OpenAPI 3.0 does not have "patternProperties"'], ['3.0', 'a limit as a number', { exclusiveMinimum: 1 }, 'In OpenAPI 3.0, "exclusiveMinimum" is true or false'], ['3.1', 'a limit as true', { minimum: 1, exclusiveMinimum: true }, 'In OpenAPI 3.1, "exclusiveMinimum" is a number'],
    ['3.0', 'something beside a reference', { ...ref('3.0', 'B'), description: 'x' }, 'In OpenAPI 3.0, "description" has no effect beside a reference'],
  ])('%s: a schema with %s', async (v, _, schema, want) => {
    const at = async (s: Json) => new ApiPlaces(await sources(api(v, {}, { A: { type: 'object', properties: { x: s } }, B: text }))).foreign();
    expect([await at(text), await at(schema)]).toEqual([[], [{ at: { file: 'api.json', pointer: `${listOf(v)}/A/properties/x` }, text: want }]]);
  });
});
