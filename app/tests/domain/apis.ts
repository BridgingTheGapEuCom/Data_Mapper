import fs from 'node:fs';
import { registerSchema, validate, type SchemaObject } from '@hyperjump/json-schema/draft-04';
import '@hyperjump/json-schema/openapi-3-0';
import '@hyperjump/json-schema/openapi-3-1';
import { stringify } from 'yaml';
import { Random } from './random';

// Small APIs in all three versions, and the official descriptions of the versions to check them. Nothing is downloaded.

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type V = '2.0' | '3.0' | '3.1';
export const ALL: V[] = ['2.0', '3.0', '3.1'];
export const fixture = (name: string) => new Uint8Array(fs.readFileSync(new URL(`../fixtures/openapi-2.0/${name}`, import.meta.url)));
const official: Record<V, string> = { '2.0': 'http://swagger.io/v2/schema.json', '3.0': 'https://spec.openapis.org/oas/3.0/schema', '3.1': 'https://spec.openapis.org/oas/3.1/schema-base' };
let there = false;
/** What the official description of its version says about a file. */
export async function valid(api: Json): Promise<boolean> {
  if (!there) { registerSchema(JSON.parse(new TextDecoder().decode(fixture('schema.json'))) as SchemaObject); there = true; }
  const v: V = api.swagger ? '2.0' : api.openapi.startsWith('3.0') ? '3.0' : '3.1';
  return (await validate(official[v], api as never)).valid;
}
export const listOf = (v: V) => v === '2.0' ? '/definitions' : '/components/schemas';
export const ref = (v: V, name: string) => ({ $ref: `#${listOf(v)}/${name}` });
/** The content of a request or a response. In 2.0, there is only one schema for all types. */
export const answer = (v: V, schema: Json, types = ['application/json'], more: Json = {}) => ({ description: 'OK', ...v === '2.0' ? { schema } : { content: Object.fromEntries(types.map(t => [t, { schema }])) }, ...more });
export const send = (v: V, schema: Json, types = ['application/json']): Json => v === '2.0' ? { parameters: [{ name: 'body', in: 'body', schema }] } : { requestBody: { content: Object.fromEntries(types.map(t => [t, { schema }])) } };
export const param = (v: V, name: string, where: string, schema: Json, more: Json = {}) => ({ name, in: where, ...where === 'path' && { required: true }, ...more, ...v === '2.0' ? schema : { schema } });
export const api = (v: V, paths: Json, schemas: Json = {}, more: Json = {}): Json => ({ ...v === '2.0' ? { swagger: '2.0' } : { openapi: v === '3.0' ? '3.0.3' : '3.1.0' }, info: { title: 'T', version: '1' }, paths, ...v === '2.0' ? { definitions: schemas, ...more } : { components: { schemas, ...more } } });
export const asText = (v: Json, yaml: boolean) => yaml ? stringify(v, { aliasDuplicateObjects: false }) : JSON.stringify(v, null, 2);

/** An API with shared schemas, shared parts, and several types of content. */
export function randomApi(r: Random, v: V): Json {
  const names = ['A', 'B', 'C', 'D'], old = v === '2.0', to = () => ref(v, r.one(names));
  const schema = (depth = 0): Json => { const k = r.below(depth > 1 ? 3 : 6); return k < 2 ? to() : k === 2 ? { type: 'string' } : k === 3 ? { type: 'array', items: schema(depth + 1) } : { type: 'object', properties: { x: schema(depth + 1), default: schema(depth + 1) } }; };
  const named = Object.fromEntries(names.map((n, i): [string, Json] => {
    const object: Json = { type: 'object', required: ['kind'], properties: { kind: { type: 'string' }, y: schema() } };
    if (i && r.chance(0.3)) return [n, { allOf: [ref(v, names[r.below(i)]), object] }];
    return [n, { ...object, ...r.chance(0.4) && { discriminator: old ? 'kind' : { propertyName: 'kind', ...r.chance(0.5) && { mapping: { one: r.one(names), two: `#${listOf(v)}/${r.one(names)}` } } } } }];
  }));
  const types = () => r.one([['application/json'], ['application/json', 'application/xml'], ['text/plain', 'application/json']]);
  const simple = (): Json => ({ type: r.one(['string', 'integer']) }), headers = () => r.chance(0.3) ? { headers: { 'X-N': old ? simple() : { schema: r.chance(0.5) ? to() : simple() } } } : {};
  const reply = (deep = 0): Json => r.chance(0.3) ? { $ref: old ? '#/responses/Bad' : '#/components/responses/Bad' } : answer(v, schema(), types(), deep ? {} : headers());
  const operation = (deep = 0): Json => {
    const body = r.chance(0.5) ? !old && r.chance(0.4) ? { requestBody: { $ref: '#/components/requestBodies/In' } } : send(v, schema(), types()) : {}, parameters = [...r.chance(0.5) ? [param(v, 'q', 'query', simple())] : [], ...r.chance(0.4) ? [{ $ref: old ? '#/parameters/P' : '#/components/parameters/P' }] : [], ...(body as Json).parameters ?? []];
    return { ...body, ...parameters.length && { parameters }, responses: { 200: reply(deep), ...r.chance(0.5) && { default: reply(deep) } }, ...!old && !deep && r.chance(0.3) && { callbacks: { done: { '{$request.body#/url}': { post: operation(1) } } } } };
  };
  const paths = Object.fromEntries(['/a', '/b', '/c'].map(p => [p, { ...r.chance(0.4) && { parameters: [param(v, 'q', 'query', simple())] }, get: operation(), ...r.chance(0.5) && { post: operation() } }]));
  const shared: Json = old ? { parameters: { P: param(v, 'p', 'header', simple()) }, responses: { Bad: answer(v, schema()) } } : { parameters: { P: param(v, 'p', 'header', r.chance(0.5) ? to() : simple()) }, responses: { Bad: answer(v, schema(), types()) }, requestBodies: { In: { content: { 'application/json': { schema: schema() } } } } };
  return { ...api(v, paths, named, shared), ...v === '3.1' && r.chance(0.5) && { webhooks: { told: { post: operation(1) } } } };
}
