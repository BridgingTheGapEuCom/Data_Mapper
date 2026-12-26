import type { Json } from './apis';

// One API as several files, and back again, without the application. Each named schema goes to one of three files.

export const PARTS = ['schemas/one.json', 'schemas/deep/two.json', 'three.json'];
const listOf = (api: Json): Json => ('swagger' in api ? api.definitions : api.components.schemas) as Json, prefix = (api: Json) => 'swagger' in api ? '#/definitions/' : '#/components/schemas/';
const walk = (v: unknown, to: (reference: string) => string): unknown => Array.isArray(v) ? v.map(x => walk(x, to)) : typeof v !== 'object' || v === null ? v : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === '$ref' && typeof x === 'string' ? to(x) : walk(x, to)]));
const way = (from: string, to: string) => { if (from === to) return ''; const a = from.split('/').slice(0, -1), b = to.split('/'); while (a.length && a[0] === b[0]) { a.shift(); b.shift(); } return [...a.map(() => '..'), ...b].join('/'); };
export function split(api: Json): Record<string, Json> {
  const list = prefix(api), home = new Map(Object.keys(listOf(api)).map((n, i) => [n, PARTS[i % PARTS.length]]));
  const to = (file: string) => (r: string) => r.startsWith(list) ? `${way(file, home.get(r.slice(list.length).split('/')[0])!)}#/definitions/${r.slice(list.length)}` : way(file, 'main.json') + r;
  const main = walk(api, to('main.json')) as Json, out: Record<string, Json> = { 'main.json': main, ...Object.fromEntries(PARTS.map(p => [p, { definitions: {} }])) };
  if ('swagger' in api) main.definitions = {}; else main.components.schemas = {};
  for (const [n, s] of Object.entries(listOf(api))) out[home.get(n)!].definitions[n] = walk(s, to(home.get(n)!)) as Json;
  return out;
}
/** It fails if a reference leads nowhere. */
export function joined(files: Record<string, Json>): Json {
  const list = prefix(files['main.json']), back = (file: string) => (r: string) => {
    const [path, part] = r.split('#'), at = file.split('/').slice(0, -1);
    for (const s of path.split('/')) if (s === '..') at.pop(); else if (s) at.push(s);
    const to = path ? at.join('/') : file;
    if (to === 'main.json') return `#${part}`;
    const name = part.slice('/definitions/'.length);
    if (!files[to] || !Object.hasOwn(files[to].definitions as Json, name.split('/')[0])) throw new Error(`${r} in ${file} leads nowhere`);
    return list + name;
  };
  const main = walk(files['main.json'], back('main.json')) as Json;
  for (const p of PARTS) for (const [n, s] of Object.entries((files[p].definitions ?? {}) as Json)) listOf(main)[n] = walk(s, back(p)) as Json;
  return main;
}
