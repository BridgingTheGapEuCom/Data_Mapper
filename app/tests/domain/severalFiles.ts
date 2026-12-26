import path from 'node:path';
import { parse } from 'yaml';
import { asText, param, type Json, type V } from './apis';
import { clone, text } from './parameters';
import { bytes, imported, textOf } from './updating';

// One API in several files, for all versions: a path, shared parts and schemas in files of their own, pure JSON Schema, a
// circle, and one file that is reached over different ways.

export type Tree = Record<string, Json>;
export const names = (yaml: boolean) => { const e = yaml ? 'yaml' : 'json'; return { main: `api/main.${e}`, item: `api/paths/items.${e}`, parts: `api/common/parts.${e}`, order: 'schemas/order.json', common: `schemas/common.${e}` }; };
export function tree(v: V, yaml = false): Tree {
  const n = names(yaml), old = v === '2.0', e = yaml ? 'yaml' : 'json', content = (schema: Json, more: Json = {}): Json => ({ description: 'x', ...more, ...old ? { schema } : { content: { 'application/json': { schema } } } }), body = (schema: Json): Json => old ? { parameters: [{ name: 'body', in: 'body', schema }] } : { requestBody: { content: { 'application/json': { schema } } } };
  const ref = ($ref: string) => ({ $ref }), list = old ? 'definitions' : 'schemas', schemas = { Local: { type: 'object', properties: { home: ref(`../schemas/common.${e}#/definitions/Address`), own: text } } };
  return {
    [n.main]: { ...old ? { swagger: '2.0' } : { openapi: v === '3.0' ? '3.0.3' : '3.1.0' }, info: { title: 'T', version: '1' }, paths: {
      '/orders': {
        get: { operationId: 'list', parameters: [ref(`common/parts.${e}#/Limit`), param(v, 'own', 'query', text)], responses: { 200: content(ref('../schemas/order.json'), { headers: { 'X-Total': old ? { type: 'integer' } : ref(`common/parts.${e}#/Total`) } }), 404: ref(`common/parts.${e}#/Problem`) } },
        post: { operationId: 'make', ...body(ref('../schemas/order.json')), responses: { 200: content(ref(old ? '#/definitions/Local' : '#/components/schemas/Local')) } },
      },
      '/items': ref(`paths/items.${e}`),
    }, ...old ? { [list]: schemas } : { components: { [list]: schemas } } },
    [n.item]: { get: { operationId: 'items', parameters: [ref(`../common/parts.${e}#/Limit`)], responses: { 200: content(ref('../../api/../schemas/order.json')), 404: ref(`./../common/./parts.${e}#/Problem`) } } },
    [n.parts]: { Limit: param(v, 'limit', 'query', { type: 'integer', maximum: 100 }, { description: 'How many' }), Problem: content({ type: 'object', required: ['code'], properties: { code: text, at: ref(`../../schemas/common.${e}#/definitions/Address`) } }), ...!old && { Total: { schema: { type: 'integer' } } } },
    [n.order]: { title: 'Order', type: 'object', required: ['id'], properties: { id: text, to: ref(`common.${e}#/definitions/Address`), parent: ref('#'), first: ref(`common.${e}#/definitions/Line`) } },
    [n.common]: { definitions: { Address: { type: 'object', required: ['city'], properties: { city: { type: 'string', maxLength: 50 }, zip: text } }, Line: { type: 'object', properties: { nr: { type: 'integer' }, order: ref('order.json') } } } },
  };
}
export const filesOf = (t: Tree) => Object.entries(t).map(([path, v]) => ({ path, bytes: bytes(asText(v, path.endsWith('yaml'))) }));
export const openAll = async (t: Tree, more: Parameters<typeof imported>[1] = {}) => (await imported(filesOf(t), more))!;
export const read = (f: { path: string; bytes: Uint8Array }) => (f.path.endsWith('yaml') ? parse(textOf(f.bytes)) : JSON.parse(textOf(f.bytes))) as Json;
export const outAll = (files: { path: string; bytes: Uint8Array }[]): Tree => Object.fromEntries(files.map(f => [f.path, read(f)]));

/** One file from many, without the application: what is in another file is put into a list of the main one. It fails if a reference leads nowhere. */
export function bundled(files: Tree, main: string): Json {
  const root = clone(files[main]), old = 'swagger' in root, known = new Map<string, string>(), open: [string, string, Json][] = [];
  const get = (file: string, pointer: string) => { const v = pointer.split('/').slice(1).reduce<unknown>((x, s) => (x as Json | undefined)?.[decodeURIComponent(s).replaceAll('~1', '/').replaceAll('~0', '~')], files[file]); if (v === undefined) throw new Error(`${file}#${pointer} leads nowhere`); return v as Json; };
  const lists: Record<string, string> = old ? { schema: 'definitions', parameter: 'parameters', response: 'responses' } : { schema: 'components/schemas', parameter: 'components/parameters', response: 'components/responses', header: 'components/headers' };
  const kindAt = (way: string[]) => { const [a, b] = [way.at(-1), way.at(-2)]; return b === 'parameters' && /^\d+$/.test(a!) ? 'parameter' : b === 'responses' ? 'response' : b === 'headers' ? 'header' : b === 'paths' ? 'item' : 'schema'; };
  const go = (v: unknown, file: string, way: string[]): unknown => {
    if (Array.isArray(v)) return v.map((x, i) => go(x, file, [...way, String(i)]));
    if (typeof v !== 'object' || v === null) return v;
    const r = (v as Json).$ref as unknown;
    if (typeof r === 'string') {
      const [p, part = ''] = r.split('#'), to = p ? path.posix.join(path.posix.dirname(file), p) : file, kind = kindAt(way);
      if (!files[to]) throw new Error(`${r} in ${file} leads to no file`);
      if (kind === 'item') return go(get(to, part), to, way);
      if (to === main) { get(to, part); return v; }
      const key = `${to}#${part}`;
      if (!known.has(key)) { const name = `N${known.size}`; known.set(key, `#/${lists[kind]}/${name}`); open.push([lists[kind], name, go(get(to, part), to, kind === 'schema' ? ['schemas', name] : kind === 'response' ? ['responses', name] : [kind]) as Json]); }
      return { $ref: known.get(key) };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, go(x, file, [...way, k])]));
  };
  const out = go(root, main, []) as Json;
  for (const [list, name, v] of open) { let at = out; for (const s of list.split('/')) at = at[s] ??= {}; at[name] = v; }
  return out;
}
