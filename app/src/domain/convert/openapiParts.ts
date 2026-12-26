import type { Definition } from '../formats';
import { allParts } from '../project';
import type { ApiNames } from './openapiNames';
import { IGNORED_HEADER, METHODS, type ApiCall, type ApiPlaces, type ApiUse, type At } from './openapiPlaces';
import { isObject, steps, valueAt } from './read';
import type { Sources } from './sources';

// Parameters and headers. UDM has them as the fields of an object, but in an OpenAPI file each of them stands alone: its name
// is a value or a key, "required" is its own, and several operations can share it. Here is what a change has to know about
// this. Nothing is changed here.

export type Kind = 'path' | 'query' | 'header' | 'response header';
export const WORD: Record<Kind, string> = { path: 'path parameter', query: 'query parameter', header: 'request header', 'response header': 'response header' };
/** A field of UDM that comes from the same parameter. "skip" is what it has from somewhere else. */
export interface Twin { id: string; skip: string[] }
export interface Part { kind: Kind; /** The definition that has it. */ of: string; /** Its place in the list of the operation, or of the response. Several, if the address has one path for several operations. */ entry: At; /** From there to what is really there. */ chain: At[]; at: At; /** Where its description is. "schema": only its schema has one. */ words: At | 'schema' | undefined; /** Where its schema is. */ schema: At; content: boolean }
const keyOf = (p: At) => `${p.file}#${p.pointer}`, inside = (p: At, k: string): At => ({ file: p.file, pointer: `${p.pointer}/${k}` }), low = (s: string) => s.toLowerCase();
/** A header name can only have these. */
const TOKEN = /^[!#$%&'*+.^_`|~\w-]+$/;
const ALL = ['name', 'nullable', 'required', 'default', 'examples', 'deprecated', 'access', 'type'];
export const STYLE = ['style', 'explode', 'allowReserved', 'allowEmptyValue', 'collectionFormat'];

export class ApiParts {
  private readonly parts = new Map<string, Part>();
  private readonly kinds = new Map<string, Kind>();
  constructor(private readonly api: ApiPlaces, private readonly names: ApiNames | undefined, private readonly sources: Sources, private readonly links: Record<string, At[]>, was: Definition[]) {
    for (const d of was) {
      const kind = this.kindOf(d);
      if (!kind) continue;
      this.kinds.set(d.id, kind);
      const calls = kind === 'response header' ? [] : api.calls.filter(c => keyOf(c.at) === keyOf(links[d.id][0]));
      for (const e of allParts(d.type)) { const p = links[e.id]?.[0]; if (p) this.add(e.id, d.id, kind, kind === 'response header' ? p : calls.flatMap(c => c.parameters).find(x => keyOf(x.at) === keyOf(p))?.entry ?? p); }
    }
  }
  value(p: At): unknown { return valueAt(this.sources.placed.get(p.file)?.parsed.value, p.pointer); }
  private object(p: At): Record<string, unknown> { const v = this.value(p); return isObject(v) ? v : {}; }

  /** What kind of parameters this definition has. Nothing if it is a schema. */
  private kindOf(d: Definition): Kind | undefined {
    const [at] = this.links[d.id] ?? [], last = at && steps(at.pointer).at(-1)!;
    if (!d.name || !at || !('object' in d.type) || this.api.occurrence(at)) return undefined;
    if (last === 'headers') return 'response header';
    if (!METHODS.includes(last)) return undefined;
    // Read from the original: all of its parameters are of one kind.
    const kinds = new Set(allParts(d.type).flatMap(e => this.links[e.id]?.slice(0, 1) ?? []).map(p => this.object(p).in)), [kind] = kinds;
    return kinds.size === 1 && (kind === 'path' || kind === 'query' || kind === 'header') ? kind : undefined;
  }
  kind(definition: string) { return this.kinds.get(definition); }
  part(field: string) { return this.parts.get(field); }

  private add(id: string, of: string, kind: Kind, entry: At) {
    const chain = this.api.chain(entry), at = chain.at(-1)!, v = this.object(at), old = this.api.version.draft === 2, content = !old && isObject(v.content), schema = old ? at : content ? inside(at, `content/${Object.keys(v.content as object)[0]?.replace(/~/g, '~0').replace(/\//g, '~1')}/schema`) : inside(at, 'schema');
    // The import takes the first description on the way.
    const words = chain.find(p => typeof this.object(p).description === 'string') ?? (!old && typeof this.object(schema).description === 'string' ? 'schema' as const : undefined);
    this.parts.set(id, { kind, of, entry, chain, at, words, schema, content });
  }

  /** The other fields of UDM that come from this place. */
  twins(id: string, spot: At): Twin[] {
    const mine = this.parts.get(id), site = (p: Part) => p.words === 'schema' || p.words === undefined ? keyOf(p.at) : keyOf(p.words);
    if (!mine) return [];
    const real = spot.file === mine.at.file && (spot.pointer === mine.at.pointer || spot.pointer.startsWith(`${mine.at.pointer}/`));
    // The list of the headers of one response is there once.
    if (!real && !mine.chain.some(p => keyOf(p) === keyOf(spot))) return [];
    return [...this.parts].filter(([x, p]) => x !== id && (real ? keyOf(p.at) === keyOf(mine.at) : p.chain.some(c => keyOf(c) === keyOf(spot)))).map(([x, p]) => ({ id: x, skip: real ? [...mine.kind === 'response header' ? ['name'] : [], ...site(p) !== site(mine) ? ['description'] : []] : ALL }));
  }

  /** The operations that a change of a parameter, of a header or of a list of headers reaches. */
  uses(spot: At, headers: string[] = []): ApiUse[] | undefined { return headers.length ? headers.flatMap(h => this.api.usesOfPart({ file: spot.file, pointer: spot.pointer + h })) : this.api.isPart(spot) ? this.api.usesOfPart(spot) : undefined; }

  /** Why the original says something about this parameter twice. Then nobody could say which of both counts. */
  twice(id: string): { text: string; at?: At } | undefined {
    const p = this.parts.get(id)!;
    if (p.kind === 'response header') {
      const way = steps(p.entry.pointer), name = way.at(-1)!, list = { file: p.entry.file, pointer: p.entry.pointer.slice(0, p.entry.pointer.lastIndexOf('/')) }, other = Object.keys(this.object(list)).find(n => n !== name && low(n) === low(name));
      return other === undefined ? undefined : { text: `The original describes this header twice: as "${name}" and as "${other}". Upper and lower case do not count in the name of a header`, at: p.entry };
    }
    for (const c of this.callsOf(p)) {
      const me = c.parameters.find(x => keyOf(x.at) === keyOf(p.at))!, other = p.kind === 'header' ? c.parameters.find(x => x !== me && x.where === 'header' && low(x.name) === low(me.name)) : undefined;
      if (other) return { text: `The original describes this header twice for ${this.nameOf(c)}: as "${me.name}" and as "${other.name}". Upper and lower case do not count in the name of a header`, at: other.at };
    }
    return undefined;
  }
  private nameOf(c: ApiCall) { return `${c.inside ? `${c.inside}: ` : ''}${c.method} ${c.address}`; }
  private callsOf(p: Part) { return this.api.calls.filter(c => c.parameters.some(x => keyOf(x.at) === keyOf(p.at))); }

  /** Why a parameter or a header cannot have this name. "renamed" are the names of all others after the change. */
  clash(id: string, to: string, renamed: Map<string, string>): { text: string; at?: At; unsupported?: true } | undefined {
    const p = this.parts.get(id)!, header = p.kind === 'header' || p.kind === 'response header', same = (a: string, b: string) => header ? low(a) === low(b) : a === b;
    if (header && !TOKEN.test(to)) return { text: `"${to}" is not possible as the name of a header`, unsupported: true };
    if (header && (p.kind === 'header' ? IGNORED_HEADER.test(to) : /^content-type$/i.test(to))) return { text: `The header "${to}" is described by other parts of the original, and would not count here`, unsupported: true };
    if (p.kind === 'response header') {
      const name = steps(p.entry.pointer).at(-1)!, list = { file: p.entry.file, pointer: p.entry.pointer.slice(0, p.entry.pointer.lastIndexOf('/')) }, other = Object.keys(this.object(list)).find(n => n !== name && same(renamed.get(keyOf({ file: list.file, pointer: list.pointer + `/${n.replace(/~/g, '~0').replace(/\//g, '~1')}` })) ?? n, to));
      if (other !== undefined) return { text: `The response has another header called "${other}"`, at: p.entry };
      return this.named(steps(p.entry.pointer).at(-1)!, p);
    }
    for (const c of this.callsOf(p)) {
      const other = c.parameters.find(x => keyOf(x.at) !== keyOf(p.at) && x.where === p.kind && same(renamed.get(keyOf(x.at)) ?? x.name, to));
      if (other) return { text: `${this.nameOf(c)} has another ${WORD[p.kind]} called "${other.name}"`, at: other.at };
      const over = c.hidden.find(h => h.where === p.kind && h.name === c.parameters.find(x => keyOf(x.at) === keyOf(p.at))!.name);
      if (over) return { text: `The original describes it twice for ${this.nameOf(c)}, and the second one counts. With another name, the operation would have both`, at: over.at };
    }
    // An operation can have a form of its own. Then it would get this one too.
    const hides = this.api.calls.find(c => c.hidden.some(h => keyOf(h.at) === keyOf(p.at)));
    if (hides) return { text: `${this.nameOf(hides)} has a parameter of its own that takes the place of this one. With another name, it would have both`, at: p.at };
    const root = this.object({ file: this.sources.main, pointer: '' }), schemes = this.api.version.draft === 2 ? root.securityDefinitions : isObject(root.components) ? root.components.securitySchemes : undefined;
    for (const [n, s] of Object.entries(isObject(schemes) ? schemes : {})) if (isObject(s) && s.type === 'apiKey' && s.in === p.kind && typeof s.name === 'string' && same(s.name, to)) return { text: `The API uses "${s.name}" for its security ("${n}")` };
    return this.named(String(this.object(p.at).name), p);
  }
  /** Links and callbacks name a parameter only by a text. */
  private named(name: string, p: Part) { const [n] = this.names?.calling(name, p.kind, this.api.usesOfPart(p.entry).concat(this.api.usesOfPart(p.at))) ?? []; return n && { text: `${n.what} in the original names it, and this is only a text`, at: n.at }; }

  /** What the original says about how it is written in a call. */
  style(p: Part): string[] {
    const v = this.object(p.at), out = STYLE.filter(k => k in v).map(k => `"${k}": ${JSON.stringify(v[k])}`);
    for (let s: Record<string, unknown> = v, n = 0; this.api.version.draft === 2 && isObject(s.items) && n < 20; n++) { s = s.items; if ('collectionFormat' in s) out.push(`"collectionFormat": ${JSON.stringify(s.collectionFormat)} of its entries`); }
    return out;
  }
  /** Extensions of the parameter and of its operations that have its name in them. */
  extensions(p: Part, name: string): string[] {
    const text = JSON.stringify(name), all = [p.at, ...p.kind === 'response header' ? [] : this.callsOf(p).map(c => c.at)];
    return [...new Set(all.flatMap(x => Object.entries(this.object(x)).filter(([k, v]) => k.startsWith('x-') && JSON.stringify(v)?.includes(text)).map(([k]) => k)))];
  }
}

/** The names in the addresses of the calls, before and after: fields of objects can be there too. "clash": two of them are the same now. */
export function spreads(before: ApiPlaces, after: ApiPlaces): { clash: { text: string; at: At }[]; notes: string[] } {
  const out: { clash: { text: string; at: At }[]; notes: string[] } = { clash: [], notes: [] };
  after.calls.forEach((c, i) => {
    const old = before.calls[i];
    if (!old) return;
    const [a, b] = [before.spread(old), after.spread(c)];
    if (!a.some(x => x.field) && !b.some(x => x.field)) return;
    const twice = (all: typeof a) => new Set(all.map(x => x.name).filter((n, j, l) => l.indexOf(n) !== j)), had = twice(a), name = `${c.inside ? `${c.inside}: ` : ''}${c.method} ${c.address}`;
    for (const n of twice(b)) if (!had.has(n)) out.clash.push({ text: `In ${name}, the fields of an object are written as query parameters of their own, and "${n}" would be there twice`, at: b.find(x => x.name === n)!.of.at });
    const [x, y] = [a, b].map(l => new Set(l.filter(z => z.field).map(z => z.name)));
    if ([...x].some(n => !y.has(n)) || [...y].some(n => !x.has(n))) out.notes.push(`In ${name}, the fields of this object are written as query parameters of their own ("explode"). So the query parameters of the call are different now`);
  });
  return out;
}
