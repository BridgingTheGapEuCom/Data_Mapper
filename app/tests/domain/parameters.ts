import { parse } from 'yaml';
import { asText, param, type Json, type V } from './apis';
import { bytes, imported, textOf } from './updating';

// Small parts of APIs with parameters and headers, for the tests of changes in them.

export const text = Object.freeze({ type: 'string' }), ok = { description: 'x' };
export const open = async (x: Json | string, name = 'api.json') => (await imported([{ path: name, bytes: bytes(typeof x === 'string' ? x : asText(x, name.endsWith('yaml'))) }]))!;
export const texts = (a: { rows: { reasons: { text: string }[] }[] }) => a.rows.flatMap(r => r.reasons.map(x => x.text)), notes = (a: { rows: { notes: string[] }[] }) => a.rows.flatMap(r => r.notes);
export const out = (a: { files?: { bytes: Uint8Array }[] }, yaml = false) => { const t = textOf(a.files![0].bytes); return (yaml ? parse(t) : JSON.parse(t)) as Json; };
export const up = (v: V, kind: 'parameters' | 'headers' | 'responses', name: string) => ({ $ref: v === '2.0' ? `#/${kind}/${name}` : `#/components/${kind}/${name}` });
export const header = (v: V, schema: Json, more: Json = {}): Json => ({ ...more, ...v === '2.0' ? schema : { schema } });
export const shared = (v: V, x: Json, kind: string): Json => v === '2.0' ? x[kind] : x.components[kind];
/** Two operations: "a", and "b" on the same address. */
export const get = (more: Json) => ({ operationId: 'a', responses: { 200: ok }, ...more }), other = (v: V, more: Json = {}) => ({ operationId: 'b', parameters: [param(v, 'z', 'query', text)], responses: { 200: ok }, ...more });
/** Two parts of a test file can be one object. In the file they are two. */
export const clone = (x: Json) => JSON.parse(JSON.stringify(x)) as Json;
