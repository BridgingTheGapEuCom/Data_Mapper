import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { exportFile, exportSchema, importSchema, type ImportAnswer, type ImportRequest } from '../../src/domain/convert/convert';
import { significant, type Conversion } from '../../src/domain/convert/report';
import { compareVersions } from '../../src/domain/convert/versions';
import { importedSchema } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { Definition, IntegrationDocument, Type, UdmDocument } from '../../src/domain/formats';
import { withInterfaces } from '../../src/domain/integrationEdit';
import { openProject } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import { exampleFiles } from './examples';
import { places } from './places';
import { judge, message, near, Random, randomSchema, randomUdm } from './random';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const bytes = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
const read = (v: unknown, more: Partial<ImportRequest> = {}) => importSchema({ files: [{ path: 'api.json', bytes: bytes(v) }], main: 'api.json', used: [], ...more });
const codes = (c: Conversion<unknown>) => c.notes.map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();
const obj = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more });
/** All definitions with a name, in words: * is required, ? can be null. */
function shapes(all: Definition[] = []): Json {
  const by = new Map(all.map(d => [d.id, d])), limits = (d: Definition) => d.constraints?.map(c => ` ${c.kind}=${JSON.stringify(c.value)}`).join('') ?? '';
  const inner = (t: Type): string => 'ref' in t ? ((d = by.get(t.ref.definition)!) => d.name ?? inner(d.type) + limits(d))() : 'array' in t ? `[${inner(t.array.items)}]` : 'object' in t ? `{${t.object.elements.map(e => `${e.name}${e.required ? '*' : ''}${e.nullable ? '?' : ''}: ${inner(e.type)}`).join(', ')}}` : 'union' in t ? `<${t.union.kind}: ${t.union.options.map(o => `${o.name}: ${inner(o.type)}`).join(', ')}>` : t.builtin;
  return Object.fromEntries(all.filter(d => d.name).map(d => [d.name, inner(d.type) + limits(d)]));
}
const V = { '2.0': (more: Json) => ({ swagger: '2.0', info: { title: 'T', version: '1' }, paths: {}, ...more }), '3.0': (more: Json) => ({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths: {}, ...more }), '3.1': (more: Json) => ({ openapi: '3.1.0', info: { title: 'T', version: '1' }, ...more }) };
const types = (v: keyof typeof V, all: Json) => V[v](v === '2.0' ? { definitions: all } : { components: { schemas: all } });
const response = (schema: unknown, type = 'application/json') => ({ description: 'OK', content: { [type]: { schema } } });
const ops = (a: ImportAnswer) => { const by = new Map(a.conversion.result?.map(d => [d.id, d.name])); return a.operations?.map(o => [`${o.method} ${o.address}`, ...o.messages.map(m => `${[m.kind, m.status].filter(Boolean).join(' ')}: ${m.parts.map(p => `${p.kind}=${by.get(p.definition)}`).join(', ')}`)]); };

describe('a whole file, with another one', () => {
  const sample = (p: string) => ({ path: p, bytes: new Uint8Array(fs.readFileSync(new URL(`../samples/shop/${p}`, import.meta.url))) }), files = [sample('shop.yaml'), sample('common/problem.yaml')];
  test('operations and schemas are offered, and what they share is there once', async () => {
    const a = await importSchema({ files, main: 'shop.yaml', used: [] });
    expect([a.format, a.choices.map(c => c.label), a.originals.length, a.versions]).toEqual([{ id: 'openapi', label: 'OpenAPI 3.1' }, ['GET /orders', 'POST /orders', 'GET /orders/{orderId}', 'GET /orders/{orderId}/invoice', 'Status', 'Order', 'Line', 'Payment'], 2, undefined]);
    expect(shapes(a.conversion.result)).toMatchObject({ 'listOrders query': '{status: Status, tags: [string]}', 'listOrders 200 response': '[Order]', 'listOrders 200 headers': '{X-Total*: integer minimum=0}', Problem: '{title*: string, status: integer, causes: [Problem]}', Order: '{number*: string maxLength=20, status: Status, total: float minimum=0, note?: string, replaces: Order, lines*: [Line], payment: Payment}', 'GET /orders/{orderId} path': '{orderId*: string pattern="[A-Z]{2}[0-9]+"}' });
    expect(ops(a)).toEqual([
      ['GET /orders', 'request: queryParameters=listOrders query, headers=listOrders headers', 'response 200: headers=listOrders 200 headers, payload=listOrders 200 response', 'error default: payload=Problem'],
      ['POST /orders', 'request: headers=createOrder headers, payload=Order', 'response 201: payload=createOrder 201 response', 'error 422: payload=Problem'],
      ['GET /orders/{orderId}', 'request: pathParameters=GET /orders/{orderId} path', 'response 200: payload=Order', 'error 404: '],
      ['GET /orders/{orderId}/invoice', 'request: pathParameters=GET /orders/{orderId}/invoice path', 'response 200: '],
    ]);
    expect(codes(a.conversion)).toEqual(['lost format', 'lost not-offered', 'lost not-offered', 'lost not-offered', 'lost style', 'lost style', 'lost! content']);
    expect(a.conversion.result!.map(d => d.id)).toContain('def_get_orders_order_id_path');
  });
  test('only what is chosen, and what it uses', async () => {
    const a = await importSchema({ files, main: 'shop.yaml', used: [], chosen: ['/paths/~1orders~1{orderId}/get'] });
    expect([Object.keys(shapes(a.conversion.result)), a.operations!.length]).toEqual([['GET /orders/{orderId} path', 'Order', 'Status', 'Line', 'Payment'], 1]);
    expect((await importSchema({ files: files.slice(0, 1), main: 'shop.yaml', used: [], chosen: ['/components/schemas/Line'] })).conversion.result).toBeDefined();
    const without = await importSchema({ files: files.slice(0, 1), main: 'shop.yaml', used: [] });
    expect([without.needs.map(n => n.found), codes(without.conversion).filter(c => c.startsWith('blocking'))]).toEqual([[false], ['blocking missing-file', 'blocking missing-file']]);
  });
});

describe('a newer version of a file', () => {
  const v1 = (more: Json = {}, required = false) => V['3.0']({ paths: { '/o': { get: { parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }, ...more.parameters ?? []], responses: { 200: response({ $ref: '#/components/schemas/O' }) } } } }, components: { schemas: { O: obj({ id: { type: 'string' }, ...more.fields }, required ? { required: ['id'] } : {}) } } });
  test('what is the same keeps its ID, also parameters', async () => {
    const old = (await read(v1())).conversion.result!, next = (await read(v1({ parameters: [{ name: 'size', in: 'query', schema: { type: 'integer' } }], fields: { more: { type: 'string' } } }, true))).conversion.result!, c = compareVersions(old, next);
    const ids = (all: Definition[]) => all.flatMap(d => [d.id, ...'object' in d.type ? d.type.object.elements.map(e => e.id) : []]);
    expect(ids(c.definitions)).toEqual(expect.arrayContaining(ids(old)));
    expect([c.gone, c.unclear, c.added.map(a => a.at).sort(), c.different.length]).toEqual([[], [], ['GET /o query / size', 'O / more'], 1]);
  });
  test('the same API in another version of OpenAPI is the same schema', async () => {
    const old = await read(v1()), next = await read({ ...v1(), openapi: '3.1.0' }), c = compareVersions(old.conversion.result!, next.conversion.result!);
    expect([c.gone, c.added, c.unclear, c.different]).toEqual([[], [], [], []]);
  });
});

describe('what the versions do not have in common', () => {
  test.each<[string, Json, Partial<Record<keyof typeof V, [string, string[]]>>]>([
    ['nullable', { type: 'string', nullable: true }, { '3.0': ['?: string', []], '2.0': [': string', ['lost other-draft']], '3.1': [': string', ['lost! nullable']] }],
    ['nullable without a type', { nullable: true, allOf: [{ type: 'string' }] }, { '3.0': [': string', ['lost! nullable']] }],
    ['nullable with values', { type: 'string', nullable: true, enum: ['a'] }, { '3.0': [': string enum=["a"]', ['lost! nullable']] }], ['nullable with null as a value', { type: 'string', nullable: true, enum: ['a', null] }, { '3.0': ['?: string enum=["a"]', []] }],
    ['null as a type', { type: ['string', 'null'] }, { '3.1': ['?: string', []] }],
    ['a limit without the number', { type: 'integer', minimum: 1, exclusiveMinimum: true }, { '3.0': [': integer minimum=2', []], '2.0': [': integer minimum=2', []] }], ['the same as a number', { type: 'integer', exclusiveMinimum: 1 }, { '3.1': [': integer minimum=2', []] }],
    ['float', { type: 'number', format: 'double' }, { '3.0': [': float', []], '2.0': [': float', []], '3.1': [': float', []] }], ['decimal', { type: 'number' }, { '3.0': [': decimal', []] }],
    ['bytes', { type: 'string', format: 'byte' }, { '3.0': [': binary', []], '2.0': [': binary', []] }], ['date', { type: 'string', format: 'date-time' }, { '3.0': [': dateTime', []] }], ['long', { type: 'integer', format: 'int64' }, { '3.0': [': integer', ['lost format']] }],
    ['const', { type: 'string', const: 'a' }, { '3.0': [': string', ['lost other-draft']], '3.1': [': string enum=["a"]', []] }],
    ['alternatives', { oneOf: [obj({ a: {} }), obj({ b: {} })] }, { '3.0': [': {a?: any, b?: any}', ['approximated! oneOf']], '2.0': ['?: any', ['lost other-draft']] }],
    ['read only', { type: 'string', readOnly: true }, { '3.0': [': string', ['lost! no-readOnly']], '2.0': [': string', ['lost! no-readOnly']] }],
    ['remarks', { type: 'string', example: 'x', xml: { attribute: true }, externalDocs: { url: 'x' }, 'x-a': 1 }, { '3.0': [': string', ['lost extension', 'lost remark', 'lost remark', 'lost remark']] }],
    ['a rule beside a reference', { $ref: 'T', maxLength: 2 }, { '3.0': [': T', ['lost beside-ref']], '2.0': [': T', ['lost beside-ref']], '3.1': [': string maxLength=2', ['lost copied']] }],
  ])('%s', async (_, schema, want) => {
    for (const [v, [shape, notes]] of Object.entries(want) as [keyof typeof V, [string, string[]]][]) {
      const at = v === '2.0' ? '#/definitions/T' : '#/components/schemas/T', { conversion: c } = await read(types(v, { A: obj({ f: '$ref' in schema ? { ...schema, $ref: at } : schema }), T: { type: 'string' } }));
      expect([shapes(c.result).A, codes(c)], v).toEqual([`{f${shape}}`, notes]);
    }
  });
  test('a discriminator', async () => {
    const pet = (kind: string, more: object) => obj({ kind: { type: 'string', enum: [kind] }, ...more }, { required: ['kind'] }), ref = (n: string) => ({ $ref: `#/components/schemas/${n}` });
    const a = await read(types('3.0', { Pet: { oneOf: [ref('Cat'), ref('Dog')], discriminator: { propertyName: 'kind', mapping: { c: '#/components/schemas/Cat' } } }, Cat: pet('c', { lives: { type: 'integer' } }), Dog: pet('d', { size: { type: 'string' } }) }));
    expect([shapes(a.conversion.result).Pet, codes(a.conversion).filter(c => c !== 'lost copied')]).toEqual(['{kind*: string enum=["c","d"], lives: integer, size: string}', ['approximated! oneOf', 'lost discriminator']]);
    // As a base of others, it says that there is more than it describes.
    const b = await read(types('3.0', { Base: obj({ kind: { type: 'string' } }, { discriminator: { propertyName: 'kind' } }), Cat: { allOf: [ref('Base'), obj({ lives: { type: 'integer' } })] } }));
    expect([shapes(b.conversion.result), codes(b.conversion)]).toEqual([{ Base: '{kind: string}', Cat: '{lives: integer, kind: string}' }, ['lost copied', 'lost! discriminator', 'lost! discriminator']]);
  });
  test('references can use names in 3.1, and not in 3.0', async () => {
    const all = { A: obj({ f: { $ref: '#t' } }), T: { $anchor: 't', type: 'string' } };
    expect(shapes((await read(types('3.1', all))).conversion.result).A).toBe('{f: T}');
    expect(codes((await read(types('3.0', all))).conversion)).toContain('blocking missing-definition');
  });
  test('the dialect of a file counts, and an unknown one is refused', async () => {
    const all = { A: obj({ f: { $ref: '#/components/schemas/T', maxLength: 2 } }), T: { type: 'string' } };
    expect(shapes((await read({ ...types('3.1', all), jsonSchemaDialect: 'http://json-schema.org/draft-07/schema#' })).conversion.result).A).toBe('{f: T}');
    expect((await read({ ...types('3.1', all), jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/base' })).conversion.result).toBeDefined();
    expect(codes((await read({ ...types('3.1', all), jsonSchemaDialect: 'https://x.test/mine' })).conversion)).toEqual(['blocking draft']);
  });
});

describe('operations', () => {
  test('version 2.0 describes parameters and contents in its own way', async () => {
    const a = await read(V['2.0']({ basePath: '/v1', consumes: ['application/json'], produces: ['application/json'], parameters: { Page: { name: 'page', in: 'query', type: 'integer', minimum: 1 } }, responses: { Bad: { description: 'Bad', schema: { $ref: '#/definitions/Error' } } }, definitions: { Error: obj({ text: { type: 'string' } }), Order: obj({ id: { type: 'string' } }) }, paths: { '/o': {
      get: { parameters: [{ $ref: '#/parameters/Page' }, { name: 'ids', in: 'query', type: 'array', collectionFormat: 'csv', items: { type: 'integer', collectionFormat: 'csv' } }], responses: { 200: { description: 'OK', schema: { type: 'array', items: { $ref: '#/definitions/Order' } }, headers: { 'X-N': { type: 'integer', description: 'How many' } } }, 400: { $ref: '#/responses/Bad' } } },
      post: { operationId: 'add', parameters: [{ name: 'body', in: 'body', required: true, schema: { $ref: '#/definitions/Order' } }], responses: { 201: { description: 'Made' }, 400: { $ref: '#/responses/Bad' } } },
      put: { consumes: ['multipart/form-data'], produces: ['text/csv'], parameters: [{ name: 'f', in: 'formData', type: 'file' }], responses: { 200: { description: 'x', schema: { type: 'string' } }, 201: { description: 'x', schema: { type: 'file' } } } } } } }));
    expect(ops(a)).toEqual([['GET /o', 'request: queryParameters=GET /o query', 'response 200: headers=GET /o 200 headers, payload=GET /o 200 response', 'error 400: payload=Error'], ['POST /o', 'request: payload=Order', 'response 201: ', 'error 400: payload=Error'], ['PUT /o', 'request: ', 'response 200: ', 'response 201: ']]);
    expect(shapes(a.conversion.result)).toMatchObject({ 'GET /o query': '{page: integer minimum=1, ids: [integer]}', 'GET /o 200 headers': '{X-N: integer}' });
    expect(codes(a.conversion)).toEqual(['lost not-offered', 'lost remark', 'lost remark', 'lost! content', 'lost! content', 'lost! content']);
  });
  test('an operation has the parameters of its path, and its own ones count more', async () => {
    const q = (name: string, type: string, more = {}) => ({ name, in: 'query', schema: { type }, ...more }), a = await read(V['3.1']({ paths: { '/a/{id}': { parameters: [q('x', 'string'), q('y', 'string'), { name: 'id', in: 'path', required: true, schema: { type: 'string' } }], get: { parameters: [q('x', 'integer', { required: true, description: 'mine' }), { name: 'x', in: 'header', schema: { type: 'boolean' } }, { name: 'Authorization', in: 'header', schema: { type: 'string' } }, { name: 's', in: 'cookie', schema: { type: 'string' } }, { name: 'filter', in: 'query', content: { 'application/json': { schema: obj({ a: { type: 'string' } }) } } }], responses: {} } } } }));
    expect(shapes(a.conversion.result)).toEqual({ 'GET /a/{id} path': '{id*: string}', 'GET /a/{id} query': '{x*: integer, y: string, filter: {a: string}}', 'GET /a/{id} headers': '{x: boolean}' });
    expect(codes(a.conversion)).toEqual(['approximated in-text', 'lost ignored-header', 'lost! cookie']);
    const query = a.conversion.result!.find(d => d.name === 'GET /a/{id} query')!.type;
    expect('object' in query && query.object.elements.map(e => e.description)).toEqual(['mine', undefined, undefined]);
  });
  test('the content is chosen by a rule, and the others are named', async () => {
    const get = async (content: object) => { const a = await read(V['3.1']({ paths: { '/a': { get: { responses: { 200: { description: 'x', content } } } } }, components: { schemas: { T: obj({}) } } })); return [ops(a)![0][2], codes(a.conversion)]; }, T = { schema: { $ref: '#/components/schemas/T' } }, own = { schema: obj({ a: {} }) };
    expect(await get({ 'text/csv': {}, 'application/xml': own, 'application/vnd.x+json; charset=utf-8': T })).toEqual(['response 200: payload=T', ['lost! other-content']]);
    expect(await get({ 'application/xml': T, 'application/json': T })).toEqual(['response 200: payload=T', []]);
    expect(await get({ 'text/csv': {}, 'application/json': T })).toEqual(['response 200: payload=T', ['lost other-content']]);
    expect(await get({ 'text/xml': own })).toEqual(['response 200: payload=GET /a 200 response', []]);
    expect(await get({ 'application/json': {} })).toEqual(['response 200: ', ['lost! content']]);
  });
  test('names that JavaScript also uses, and responses called "default", are only names', async () => {
    const a = await read(V['3.0']({ paths: { '/constructor': { get: { responses: { default: { $ref: '#/components/responses/default' } } } } }, components: { responses: { default: response({ $ref: '#/components/schemas/enum' }) }, schemas: { enum: obj({ toString: { $ref: '#/components/schemas/default' } }), default: { type: 'string' } } } }));
    expect([ops(a), shapes(a.conversion.result)]).toEqual([[['GET /constructor', 'request: ', 'error default: payload=enum']], { enum: '{toString: default}', default: 'string' }]);
  });
  test('what cannot be read blocks only its operation', async () => {
    const paths = { '/ok': { get: { responses: { 200: response({ type: 'string' }) } } }, '/bad': { get: { responses: { 200: { $ref: '#/components/responses/None' } } } }, '/gone': { $ref: 'paths.yaml#/x' }, '/loop': { get: { parameters: [{ $ref: '#/components/parameters/A' }], responses: {} } } }, doc = V['3.0']({ paths, components: { parameters: { A: { $ref: '#/components/parameters/B' }, B: { $ref: '#/components/parameters/A' } } } });
    const a = await read(doc);
    expect([a.choices.map(c => c.label), codes(a.conversion), a.conversion.notes.map(n => n.at)]).toEqual([['GET /ok', 'GET /bad', '/gone', 'GET /loop'], ['blocking circle', 'blocking missing-definition', 'blocking missing-file'], ['GET /bad', '/gone', 'GET /loop']]);
    expect(ops(await read(doc, { chosen: ['/paths/~1ok/get'] }))).toEqual([['GET /ok', 'request: ', 'response 200: payload=GET /ok 200 response']]);
  });
});

describe('the independent validator agrees', () => {
  const at = (s: unknown) => JSON.parse(JSON.stringify(s).replaceAll('#/$defs/', '#/components/schemas/')) as Json;
  /** The same in the words of 3.0, as far as it has them. */
  function older(schema: Json): Json {
    const s = structuredClone(schema);
    const fix = (x: unknown): unknown => {
      if (x === true) return {};
      if (typeof x !== 'object' || x === null || Array.isArray(x)) return x;
      const o = x as Json;
      // Nothing is allowed beside a reference, and no empty list.
      if ('$ref' in o) return { $ref: o.$ref, ...o.$defs && { $defs: Object.fromEntries(Object.entries(o.$defs).map(([n, v]) => [n, fix(v)])) } };
      if (o.required?.length === 0) delete o.required;
      for (const k of ['prefixItems', 'uniqueItems', 'patternProperties', 'propertyNames']) delete o[k];
      if ('const' in o) { o.enum = [o.const]; delete o.const; }
      if (Array.isArray(o.type)) { const [t] = o.type.filter((t: string) => t !== 'null'); if (o.type.includes('null')) o.nullable = true; if (t) o.type = t; else delete o.type; }
      for (const [k, x] of [['minimum', 'exclusiveMinimum'], ['maximum', 'exclusiveMaximum']]) if (x in o) { o[k] = o[x]; o[x] = true; }
      for (const k of ['oneOf', 'anyOf', 'allOf']) if (o[k]) { o[k] = o[k].map(fix).filter((v: Json) => v.type !== 'null'); if (!o[k].length) delete o[k]; }
      for (const k of ['properties', '$defs']) if (o[k]) o[k] = Object.fromEntries(Object.entries(o[k]).map(([n, v]) => [n, fix(v)]));
      for (const k of ['items', 'not', 'additionalProperties']) if (k in o && (typeof o[k] === 'object' || k !== 'additionalProperties')) o[k] = fix(o[k]);
      return o;
    };
    return fix(s) as Json;
  }
  test.each(['3.1', '3.0'] as const)('random schemas in OpenAPI %s', async v => {
    let exact = 0;
    for (let i = 0; i < 300; i++) {
      const r = new Random(i), { $schema: _, ...whole } = randomSchema(r), said = v === '3.0' ? older(whole) : whole, { $defs, ...top } = said, all = { Top: top, ...$defs as Json }, doc = types(v, at(all)), where = `${i} ${JSON.stringify(doc)}`;
      const a = await read(doc, { chosen: ['/components/schemas/Top'] });
      // The same schema as plain JSON Schema gives the same.
      if (v === '3.1') { const b = await read({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: all }, { chosen: ['/$defs/Top'] }); expect([codes(a.conversion), a.conversion.result], where).toEqual([codes(b.conversion), b.conversion.result]); }
      if (!a.conversion.result) continue;
      expect(a.conversion.notes.filter(n => n.code === 'not-understood'), where).toEqual([]);
      const out = exportSchema({ format: 'json-schema', doc: { id: 'x', version: '1', source: { format: 'openapi', main: 'x' }, definitions: a.conversion.result }, start: a.conversion.result[0].id });
      if (significant(a.conversion).length + significant(out).length) continue;
      const after = JSON.parse(out.result!), messages = [...Array.from({ length: 12 }, () => near(r, at(top), doc)), ...Array.from({ length: 6 }, () => near(r, after, after)), ...Array.from({ length: 4 }, () => message(r))];
      expect(await judge(after, messages), where).toEqual(await judge(doc, messages, '#/components/schemas/Top'));
      exact++;
    }
    expect(exact).toBeGreaterThan(40);
  }, 40_000);
});

describe('interfaces of an integration', () => {
  const PATH = 'bmdl-draft/customer-integration/integration.json', project = openProject(exampleFiles()), integration = project.units.find(u => u.integration?.path === PATH)!.integration!.doc;
  const add = (a: ImportAnswer, to: { system: string } | { name: string }) => { const c = importedSchema(project, { name: 'API', file: 'bmdl-draft/customer-integration/schemas/api.udm.json', format: 'openapi', definitions: a.conversion.result!, links: { links: a.links, definitions: a.conversion.result!, import: { chosen: [] } }, originals: [{ path: 'api.json', bytes: bytes('{}') }] }); if ('refused' in c) throw new Error(c.refused); return withInterfaces(project, c.edit, PATH, to, a.operations!); };
  test('the interfaces of an example can be made from a file', async () => {
    const faces = integration.systems.flatMap(s => (s.interfaces ?? []).filter(i => i.protocol === 'REST').map(face => ({ s, face }))), { s, face } = faces.find(f => f.s.name === 'Billing System API')!, doc = project.schemas.find(x => x.doc.id === face.messages[0].parts![0].schema!.document)!.doc;
    const { $defs, ...top } = JSON.parse(exportSchema({ format: 'json-schema', doc }).result!) as Json, schemas = JSON.parse(JSON.stringify($defs).replaceAll('#/$defs/', '#/components/schemas/')) as Json, name = (id: string) => doc.definitions.find(d => d.id === id)!.name!, part = (m: { parts?: { kind: string; schema?: { definition: string } }[] }, kind: string) => { const p = m.parts?.find(p => p.kind === kind); return p?.schema && name(p.schema.definition); };
    expect(top).toBeDefined();
    const [request, ...answers] = face.messages, fields = schemas[part(request, 'headers')!] as Json, body = (n: string | undefined) => n && { content: { 'application/json': { schema: { $ref: `#/components/schemas/${n}` } } } };
    const a = await read(V['3.1']({ paths: { [face.address!]: { [face.method!.toLowerCase()]: { summary: face.name, parameters: Object.entries(fields.properties as Json).map(([n, schema]) => ({ name: n, in: 'header', required: fields.required?.includes(n) ?? false, schema })), requestBody: { required: true, ...body(part(request, 'payload')) }, responses: Object.fromEntries(answers.map(m => [m.status!, { description: m.description ?? '', ...body(part(m, 'payload')) }])) } } }, components: { schemas } }));
    const c = add(a, { name: 'From a file' });
    if ('refused' in c) throw new Error(c.refused);
    const after = JSON.parse(c.edit.also!.find(f => f.path === PATH)!.text as string) as IntegrationDocument, made = after.systems.at(-1)!, udm = JSON.parse(c.edit.text) as UdmDocument;
    const plain = (i: typeof face) => [i.name, i.protocol, i.method, i.address, i.messages.map(m => [m.kind, m.status, m.description || undefined, m.parts?.map(p => p.kind)])];
    expect(made.name).toBe('From a file'); expect(s.name).toBe('Billing System API');
    expect(plain(made.interfaces![0])).toEqual(plain(face));
    expect(after.schemas.at(-1)).toEqual({ document: udm.id, version: '0.1', path: 'schemas/api.udm.json' });
    // Everything else in the file is as it was, and the checker has no errors.
    expect({ ...after, systems: after.systems.slice(0, -1), schemas: after.schemas.slice(0, -1) }).toEqual(integration);
    const next = withFiles(project, new Map([...c.edit.also!, c.edit].map(f => [f.path, f.text]))), { edit: { path } } = c;
    expect(checkSchema(next, path).filter(f => f.severity === 'error')).toEqual([]);
    const ids = JSON.stringify(after).match(/"id":"[^"]*"/g)!;
    expect(new Set(ids).size).toBe(ids.length);
    // The payload has the same fields as the schema that was made by hand.
    const field = (d: UdmDocument, n: string) => { const t = d.definitions.find(x => x.name === n)!.type; return 'object' in t && t.object.elements.map(e => [e.name, e.required, e.nullable]); };
    expect(field(udm, part(request, 'payload')!)).toEqual(field(doc, part(request, 'payload')!));
  });
  test('what a system offers already stays, and nothing is added twice', async () => {
    const system = integration.systems.find(s => s.name === 'Billing System API')!, have = system.interfaces!.find(i => i.method)!, get = { responses: { 200: { description: 'x' } } };
    const a = await read(V['3.1']({ paths: { [have.address!]: { [have.method!.toLowerCase()]: get }, '/new': { get, delete: get } }, components: { schemas: { T: obj({}) } } })), c = add(a, { system: system.id });
    if ('refused' in c) throw new Error(c.refused);
    const after = (JSON.parse(c.edit.also!.find(f => f.path === PATH)!.text as string) as IntegrationDocument).systems.find(s => s.id === system.id)!;
    expect(after.interfaces!.slice(0, system.interfaces!.length)).toEqual(system.interfaces);
    expect(after.interfaces!.slice(system.interfaces!.length).map(i => `${i.method} ${i.address}`)).toEqual(['GET /new', 'DELETE /new']);
    const one = await read(V['3.1']({ paths: { [have.address!]: { [have.method!.toLowerCase()]: get } }, components: { schemas: { T: obj({}) } } }));
    expect([add(one, { system: system.id }), add(one, { name: ' ' }), add(one, { system: 'gone' })]).toEqual([{ refused: 'Billing System API has all of these interfaces already' }, { refused: 'Give the system a name' }, { refused: 'This system is not there any more' }]);
  });
});

describe('the export', () => {
  const doc = (definitions: Definition[], more: Partial<UdmDocument> = {}): UdmDocument => ({ id: 'udm_x', version: '1.2', name: 'Shop', definitions, ...more }), to = (definition: string): Type => ({ ref: { definition } });
  const field = (name: string, type: Type, more = {}) => ({ id: `f_${name}`, name, role: 'property', required: false, nullable: false, type, ...more });
  test('only schemas, with names that OpenAPI allows', async () => {
    const all: Definition[] = [{ id: 'a', name: 'Order type', type: { object: { elements: [field('lines', to('b'), { nullable: true }), field('price', { builtin: 'float' }), field('on', { builtin: 'dateTime' }, { sensitive: true })] } } }, { id: 'b', name: 'Order_type', type: { object: { elements: [field('again', to('a'))] } } }];
    const c = exportSchema({ format: 'openapi', doc: doc(all) }), v = JSON.parse(c.result!) as Json;
    expect(v).toMatchObject({ openapi: '3.1.0', info: { title: 'Shop', version: '1.2', description: expect.stringContaining('Generated from "Shop" 1.2. Not the original contract.') } });
    expect(v.components.schemas).toEqual({
      Order_type_2: { type: 'object', properties: { lines: { anyOf: [{ $ref: '#/components/schemas/Order_type' }, { type: 'null' }] }, price: { type: 'number', format: 'double' }, on: { type: 'string', format: 'date-time' } } },
      Order_type: { type: 'object', properties: { again: { $ref: '#/components/schemas/Order_type_2' } } },
    });
    expect(codes(c)).toEqual(['approximated renamed', 'approximated time-zone', 'lost! sensitive']);
    expect(c.notes.find(n => n.code === 'sensitive')!.text).toContain('OpenAPI');
    const back = await read(c.result);
    expect(codes(back.conversion)).toEqual([]);
    expect(shapes(back.conversion.result)).toMatchObject({ Order_type_2: '{lines?: Order_type, price: float, on: dateTime}' });
  });
  test('as YAML, it says the same, and texts stay texts', async () => {
    const texts = ['yes', 'no', '2026-01-01', '1.0', '0x1F', '012', 'null', '~', ' a', 'a: b', '# c', 'x\ny', '=', '12:30:45'], all: Definition[] = [{ id: 'a', name: 'A', type: { object: { elements: [field('__proto__', to('e')), field('no', to('e'))] } } }, { id: 'e', name: 'yes', type: { builtin: 'string' }, constraints: [{ kind: 'enum', value: texts }] }];
    const c = await exportFile({ format: 'openapi', doc: doc(all), yaml: true }), plain = exportSchema({ format: 'openapi', doc: doc(all) });
    expect(c.result).toMatch(/^openapi: 3\.1\.0\n/);
    for (const version of ['1.1', '1.2'] as const) expect(JSON.stringify(parse(c.result!, { version, schema: version === '1.1' ? 'yaml-1.1' : 'core' })), version).toBe(JSON.stringify(JSON.parse(plain.result!)));
    const from = (text: string, main: string) => importSchema({ files: [{ path: main, bytes: bytes(text) }], main, used: [] });
    expect((await from(c.result!, 'a.yaml')).conversion.result).toEqual((await from(plain.result!, 'a.json')).conversion.result);
    // The other formats have no YAML.
    expect(JSON.parse((await exportFile({ format: 'json-schema', doc: doc(all), yaml: true })).result!)).toBeDefined();
  });
  test('every example schema can be exported', async () => {
    for (const { doc: d } of openProject(exampleFiles()).schemas) {
      const c = exportSchema({ format: 'openapi', doc: d });
      if (!c.result) { expect(codes(c).filter(x => x.startsWith('blocking')).every(x => x === 'blocking same-name'), d.id).toBe(true); continue; }
      const back = await read(c.result);
      expect(significant(back.conversion)).toEqual([]);
      const a = places(d.definitions), b = places(back.conversion.result!), said = new Set(c.notes.map(n => n.at.replaceAll(' / (items)', '')));
      for (const x of d.definitions) if ('object' in x.type) for (const e of x.type.object.elements) if (e.role === 'text') for (const s of [...said]) if (s.endsWith(' / (text)')) said.add(s.replace('(text)', e.name));
      for (const k of new Set([...a.keys(), ...b.keys()])) if (!said.has(k)) expect(b.get(k), `${d.id} ${k}`).toEqual(a.get(k));
    }
  });
  test('random: OpenAPI to UDM and back, messages are judged in the same way, unless a note says otherwise', async () => {
    let exact = 0;
    for (let i = 0; i < 250; i++) {
      const r = new Random(i), { $schema: _, $defs, ...top } = randomSchema(r), at = (s: unknown) => JSON.parse(JSON.stringify(s).replaceAll('#/$defs/', '#/components/schemas/')) as Json, before = types('3.1', at({ Top: top, ...$defs as Json })), a = await read(before, { chosen: ['/components/schemas/Top'] });
      if (!a.conversion.result) continue;
      const out = exportSchema({ format: 'openapi', doc: doc(a.conversion.result, { source: { format: 'openapi', main: 'x' } }), start: a.conversion.result[0].id }), where = `${i} ${JSON.stringify(before)}`;
      expect(significant((await read(out.result)).conversion).filter(n => !(n.code === 'closed' && codes(out).includes('approximated! names-closed'))), where).toEqual([]);
      if (significant(a.conversion).length + significant(out).length) continue;
      const after = JSON.parse(out.result!) as Json, messages = [...Array.from({ length: 12 }, () => near(r, at(top), before)), ...Array.from({ length: 6 }, () => near(r, after.components.schemas.Top, after)), ...Array.from({ length: 4 }, () => message(r))];
      expect(await judge(after, messages, '#/components/schemas/Top'), where).toEqual(await judge(before, messages, '#/components/schemas/Top'));
      exact++;
    }
    expect(exact).toBeGreaterThan(30);
  }, 40_000);
  test('random: UDM to OpenAPI and back, only the places that a report names are different', async () => {
    for (let i = 0; i < 300; i++) {
      const all = randomUdm(new Random(i)), out = exportSchema({ format: 'openapi', doc: doc(all, { source: { format: 'openapi', main: 'x' } }) }), back = await read(out.result), names = new Map(out.notes.filter(n => n.code === 'renamed').map(n => [n.at, /"([^"]*)"\.$/.exec(n.text)![1]]));
      const a = places(all.map(d => ({ ...d, ...d.name && { name: names.get(d.name) ?? d.name } }))), b = places(back.conversion.result!), said = new Set([...out.notes, ...back.conversion.notes].filter(n => n.code !== 'renamed').map(n => { const at = n.at.replaceAll(' / (items)', ''), old = [...names.keys()].find(k => at === k || at.startsWith(`${k} / `)); return old ? names.get(old) + at.slice(old.length) : at; }));
      for (const at of [...said]) for (let i = at.indexOf(' / (as '); i >= 0; i = at.indexOf(' / (as ', i + 1)) said.add(at.slice(0, i));
      for (const x of [...said]) if (x.endsWith(' / (value)')) { const at = x.slice(0, -' / (value)'.length); said.add(at).add(`${at} / (name)`); }
      for (const k of new Set([...a.keys(), ...b.keys()])) if (!said.has(k)) expect(b.get(k), `${i} ${k}`).toEqual(a.get(k));
    }
  }, 30_000);
});
