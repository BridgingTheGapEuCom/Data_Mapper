// A second, simple way to find what an operation uses. It shares no code with the application, and goes the other way:
// from each operation to everything that it leads to. Both have to find the same.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const is = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x), esc = (s: string) => s.replace(/~/g, '~0').replace(/\//g, '~1');
const VERBS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

/** From "file#pointer" of a schema or a part of one to the operations that lead there, such as "GET /orders: response 200". */
export function usesOf(files: Record<string, unknown>, main: string): Map<string, Set<string>> {
  const root = files[main] as Json, old = 'swagger' in root, lists = old ? root.definitions ?? {} : root.components?.schemas ?? {}, listAt = old ? '/definitions/' : '/components/schemas/', out = new Map<string, Set<string>>();
  const get = (file: string, pointer: string) => pointer.split('/').slice(1).reduce<any>((x, k) => x?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], files[file]); // eslint-disable-line @typescript-eslint/no-explicit-any
  const names: Record<string, string> = {};
  if (!old) for (const f of Object.keys(files)) (function look(x: unknown, p: string) { if (typeof x !== 'object' || x === null) return; if (is(x) && typeof x.$anchor === 'string') names[`${f}#${x.$anchor}`] = p; for (const k of Object.keys(x)) look((x as Json)[k], `${p}/${esc(k)}`); })(files[f], '');
  const lead = (from: string, ref: string): [string, string] | undefined => {
    const [path, part = ''] = ref.split('#'), file = path ? decodeURIComponent(new URL(path, `http://h/${from}`).pathname.slice(1)) : from;
    if (!(file in files)) return undefined;
    const p = part && !part.startsWith('/') ? names[`${file}#${part}`] : decodeURIComponent(part);
    return p !== undefined && get(file, p) !== undefined ? [file, p] : undefined;
  };
  /** Who is built on it, over any number of others. */
  const built = (file: string, p: string): string[] => { const all: string[] = []; const add = (f: string, q: string) => { for (const n of Object.keys(lists)) for (const o of lists[n]?.allOf ?? []) { const t = typeof o?.$ref === 'string' && lead(main, o.$ref); if (t && t[0] === f && t[1] === q && !all.includes(n)) { all.push(n); add(main, listAt + esc(n)); } } }; add(file, p); return all; };

  function schema(file: string, p: string, label: string, seen: Set<string>, base = false) {
    const id = `${file}#${p}`, x = get(file, p);
    if (seen.has(`${id} ${base}`)) return;
    seen.add(`${id} ${base}`);
    out.set(id, (out.get(id) ?? new Set()).add(label));
    if (Array.isArray(x)) { x.forEach((_, i) => schema(file, `${p}/${i}`, label, seen, /\/allOf$/.test(p))); return; }
    if (!is(x)) return;
    for (const k of Object.keys(x)) {
      if (k === '$ref' && typeof x.$ref === 'string') { const t = lead(file, x.$ref); if (t) schema(...t, label, seen, base); } else if (!['example', 'examples', 'default', 'enum', 'const'].includes(k) || /\/properties$/.test(p)) schema(file, `${p}/${esc(k)}`, label, seen);
    }
    // Used as the base of another one, it does not say that a message can be of the other kinds.
    if (base) return;
    if (old ? typeof x.discriminator === 'string' : is(x.discriminator)) {
      const map = old ? [] : Object.values(x.discriminator.mapping ?? {}) as string[];
      for (const n of [...map.filter(n => n in lists), ...built(file, p)]) schema(main, listAt + esc(n), label, seen);
      for (const n of map.filter(n => !(n in lists))) { const t = lead(file, n); if (t) schema(...t, label, seen); }
    }
  }
  const follow = (file: string, p: string): [string, string] | undefined => { for (let at: [string, string] | undefined = [file, p], n = 0; at && n < 50; n++) { const x = get(...at); if (typeof x?.$ref !== 'string') return at; at = lead(at[0], x.$ref); } return undefined; };
  function content(file: string, p: string, label: string) {
    for (const t of Object.keys(get(file, p)?.content ?? {})) {
      const m = `${p}/content/${esc(t)}`, x = get(file, m);
      if (x?.schema !== undefined) schema(file, `${m}/schema`, label, new Set());
      for (const f of Object.keys(x?.encoding ?? {})) headers(file, `${m}/encoding/${esc(f)}`, label);
    }
  }
  function single(at: [string, string] | undefined, label: string) { if (!at) return; if (old) schema(...at, label, new Set()); else { if (get(...at)?.schema !== undefined) schema(at[0], `${at[1]}/schema`, label, new Set()); content(...at, label); } }
  function headers(file: string, p: string, label: string) { for (const h of Object.keys(get(file, p)?.headers ?? {})) single(follow(file, `${p}/headers/${esc(h)}`), label); }
  function item(file: string, p: string, name: string, way: string[]) {
    const at = follow(file, p);
    if (!at) return;
    for (const verb of Object.keys(get(...at))) {
      if (!VERBS.has(verb) || (old && verb === 'trace')) continue;
      const o = `${at[1]}/${verb}`, x = get(at[0], o), label = `${verb.toUpperCase()} ${name}`;
      if (!is(x) || way.includes(`${at[0]}#${o}`)) continue;
      const all: Record<string, [string, string]> = {};
      for (const from of [at[1], o]) (get(at[0], from).parameters ?? []).forEach((_: unknown, i: number) => { const q = follow(at[0], `${from}/parameters/${i}`); if (q) { const v = get(...q); all[`${v.in} ${v.name}`] = q; } });
      for (const [k, q] of Object.entries(all)) if (old && k.startsWith('body ')) { if (get(...q).schema !== undefined) schema(q[0], `${q[1]}/schema`, `${label}: request`, new Set()); } else single(q, `${label}: ${k}`);
      if (!old && x.requestBody !== undefined) { const q = follow(at[0], `${o}/requestBody`); if (q) content(...q, `${label}: request`); }
      for (const s of Object.keys(x.responses ?? {})) if (!s.startsWith('x-')) { const q = follow(at[0], `${o}/responses/${esc(s)}`); if (!q) continue; if (old) { if (get(...q)?.schema !== undefined) schema(q[0], `${q[1]}/schema`, `${label}: response ${s}`, new Set()); } else content(...q, `${label}: response ${s}`); headers(...q, `${label}: response ${s}`); }
      if (!old) for (const c of Object.keys(x.callbacks ?? {})) { const q = follow(at[0], `${o}/callbacks/${esc(c)}`); if (q) for (const u of Object.keys(get(...q))) if (!u.startsWith('x-')) item(q[0], `${q[1]}/${esc(u)}`, `${u} in ${c} of ${label}`, [...way, `${at[0]}#${o}`]); }
    }
  }
  for (const a of Object.keys(root.paths ?? {})) if (a.startsWith('/')) item(main, `/paths/${esc(a)}`, a, []);
  if (/^3\.1/.test(root.openapi ?? '')) for (const w of Object.keys(root.webhooks ?? {})) item(main, `/webhooks/${esc(w)}`, `${w} in webhook`, []);
  return out;
}
/** The words of the application, in the form of this file. */
export function sameWords(u: { method: string; address: string; part: string; status?: string; name?: string; inside?: string }): string {
  const inside = (t?: string): string => { const m = t && /^callback "([^"]*)" of ([^]*)$/.exec(t); if (!m) return t ? ` in ${t}` : ''; const [, around, own] = /^(?:(callback [^]*): )?([^]*)$/.exec(m[2])!; return ` in ${m[1]} of ${own}${inside(around)}`; };
  const part = ({ path: 'path', query: 'query', header: 'header', cookie: 'cookie', form: 'formData' } as Record<string, string>)[u.part];
  return `${u.method} ${u.address}${inside(u.inside)}: ${part && u.status === undefined ? `${part} ${u.name}` : u.part === 'request' ? 'request' : `response ${u.status}`}`;
}
