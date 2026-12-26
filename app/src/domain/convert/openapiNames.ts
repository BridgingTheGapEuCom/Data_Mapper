import type { Element } from '../formats';
import { visit } from './jsonDrafts';
import type { ApiPlaces, ApiUse, At } from './openapiPlaces';
import { isObject, step, steps, valueAt } from './read';
import type { Sources } from './sources';

// Names that are only a text in an OpenAPI file: no reference leads from them to the field or the schema that they mean. A
// change of a name has to know them, because nothing else would notice that they are wrong afterwards. And what a change
// means for the callers of an operation, as far as this is certain.

type Json = Record<string, unknown>;
const object = (x: unknown): Json => isObject(x) ? x : {}, keyOf = (p: At) => `${p.file}#${p.pointer}`, under = (p: At, ...way: string[]): At => ({ file: p.file, pointer: p.pointer + way.map(step).join('') });

/** A field that decides which schema a message has. */
export interface Discriminator {
  /** The schema that has it. */ at: At; field: string; /** Where the name of the field stands. */ text: At;
  mapping: { value: string; at: At; text: string; target?: At }[];
  /** The schemas whose names are values in a message, because no reference says it. */ implied: Set<string>;
  /** All schemas that a message can be described by here. */ members: Set<string>;
}
/** A text such as "$request.body#/url", in a link or as the name of a callback. */
interface Expression { at: At; way: string[]; body: 'request' | 'response'; /** The operation that has it. Without one, it could be any. */ of?: { method: string; address: string } }
/** A text such as "$request.query.limit". */
interface Mention { at: At; text: string; where: 'query' | 'header' | 'response header'; name: string; of?: { method: string; address: string } }
/** A link gives values to the parameters of another operation. */
interface Gives { at: At; name: string; id?: unknown; ref?: unknown }

export class ApiNames {
  readonly discriminators: Discriminator[] = [];
  private readonly expressions: Expression[] = [];
  private readonly mentions: Mention[] = [];
  private readonly gives: Gives[] = [];
  constructor(private readonly sources: Sources, private readonly api: ApiPlaces) {
    for (const [file, { parsed }] of sources.placed) this.expressionsIn(parsed.value, { file, pointer: '' });
    for (const o of api.occurrences.values()) visit(this.value(o), (s, way) => { const at = under(o, ...way), d = s.discriminator; if (typeof d === 'string' || typeof object(d).propertyName === 'string') if (!this.discriminators.some(x => keyOf(x.at) === keyOf(at))) this.discriminators.push(this.discriminator(at, s)); });
  }
  private value(p: At): unknown { return valueAt(this.sources.placed.get(p.file)?.parsed.value, p.pointer); }
  private to(p: At, reference: unknown): At | undefined { if (typeof reference !== 'string') return undefined; try { const t = this.sources.target(p.file, p.pointer, reference); return { file: t.place, pointer: t.pointer }; } catch { return undefined; } }

  private discriminator(at: At, s: Json): Discriminator {
    const d = s.discriminator, text = typeof d === 'string' ? under(at, 'discriminator') : under(at, 'discriminator', 'propertyName'), options = (['oneOf', 'anyOf'] as const).flatMap(k => Array.isArray(s[k]) ? (s[k] as unknown[]).map((o, i) => this.to(under(at, k, String(i)), object(o).$ref)) : []).filter(x => x !== undefined), derived = this.api.derived(at);
    const mapping = Object.entries(object(object(d).mapping)).filter((e): e is [string, string] => typeof e[1] === 'string').map(([value, text]) => ({ value, text, at: under(at, 'discriminator', 'mapping', value), target: this.api.named(text, at.file) ?? this.to(at, text) }));
    // Without alternatives, a message can also be of the schema that has it.
    const implied = [...options, ...derived, ...options.length ? [] : [at]], members = new Set<string>();
    for (let open = [at, ...implied, ...mapping.flatMap(m => m.target ?? [])]; open.length;) {
      const p = open.pop()!, v = object(this.value(p));
      if (members.has(keyOf(p))) continue;
      members.add(keyOf(p));
      const next = this.to(p, v.$ref);
      if (next) open.push(next);
      for (const k of ['allOf', 'oneOf', 'anyOf']) if (Array.isArray(v[k])) (v[k] as unknown[]).forEach((_, i) => open.push(under(p, k, String(i))));
    }
    const said = new Set(mapping.flatMap(m => m.target ? [keyOf(m.target)] : []));
    return { at, field: typeof d === 'string' ? d : object(d).propertyName as string, text, mapping, implied: new Set(implied.map(keyOf).filter(k => !said.has(k))), members };
  }

  private expressionsIn(root: unknown, main: At) {
    const add = (text: string, at: At) => {
      const [, path, method] = steps(at.pointer), of = at.pointer.startsWith('/paths/') && method !== undefined ? { method: method.toUpperCase(), address: path } : undefined;
      // A callback has operations of its own, so an expression inside of it can mean another message.
      for (const [, body, pointer] of text.matchAll(/\$(request|response)\.body#(\/[^{}]*)/g)) this.expressions.push({ at, way: steps(pointer), body: body as 'request' | 'response', ...of && steps(at.pointer).filter(s => s === 'callbacks').length < 2 && { of } });
      for (const [text0, side, where, name] of text.matchAll(/\$(request|response)\.(query|header)\.([^{}]+)/g)) this.mentions.push({ at, text: text0, where: side === 'response' ? 'response header' : where as 'query' | 'header', name, ...of && steps(at.pointer).filter(s => s === 'callbacks').length < 2 && { of } });
    };
    const go = (v: unknown, at: At, inside: boolean) => {
      if (typeof v === 'string') { if (inside) add(v, at); return; }
      if (typeof v !== 'object' || v === null || this.api.occurrences.has(keyOf(at))) return;
      if (inside && isObject(v) && isObject(v.parameters) && ('operationId' in v || 'operationRef' in v)) for (const name of Object.keys(v.parameters)) this.gives.push({ at: under(at, 'parameters', name), name, id: v.operationId, ref: v.operationRef });
      for (const [k, x] of Object.entries(v)) {
        if (['example', 'examples', 'description'].includes(k) || k.startsWith('x-')) continue;
        const next = under(at, k);
        if (k.includes('$re')) add(k, next);
        go(x, next, inside || k === 'links');
      }
    };
    go(root, main, false);
  }

  /** The discriminators for which a field with this name, at one of these places, decides. */
  deciding(name: string, spots: At[]) { return this.discriminators.filter(d => d.field === name && spots.some(s => d.members.has(keyOf(s)))); }
  /** Other texts that name the field: links, callbacks and the encoding of a form. */
  naming(name: string, spots: At[]): { at: At; what: string }[] {
    const found = new Map<string, { at: At; what: string }>(), all = spots.map(s => this.api.reached(s)), uses = all.flatMap(r => r.uses);
    for (const e of this.expressions) if (e.way.includes(name) && uses.some(u => u.part === e.body && (!e.of || u.inside !== undefined || (u.method === e.of.method && u.address === e.of.address)))) found.set(keyOf(e.at), { at: e.at, what: `"$${e.body}.body#${e.way.map(step).join('')}"` });
    for (const o of all.flatMap(r => r.occurrences)) if (o.content && Object.hasOwn(object(object(object(this.value(o.content))[o.media!]).encoding), name)) { const at = under(o.content, o.media!, 'encoding', name); found.set(keyOf(at), { at, what: 'the encoding of a form' }); }
    return [...found.values()];
  }
  /** Texts that name a parameter or a header: in links and callbacks. */
  calling(name: string, where: 'path' | 'query' | 'header' | 'response header', uses: ApiUse[]): { at: At; what: string }[] {
    const same = (a: string, b: string) => where === 'query' || where === 'path' ? a === b : a.toLowerCase() === b.toLowerCase(), mine = (o: { method: string; address: string }) => uses.some(u => u.inside !== undefined || (u.method === o.method && u.address === o.address));
    const target = (g: Gives) => { const call = typeof g.id === 'string' ? this.api.calls.filter(c => c.id === g.id) : typeof g.ref === 'string' ? this.api.calls.filter(c => { const t = this.to(g.at, g.ref); return t && keyOf(t) === keyOf(c.at); }) : []; return !call.length || call.some(mine); };
    return [
      ...this.mentions.filter(m => m.where === where && same(m.name, name) && (!m.of || mine(m.of))).map(m => ({ at: m.at, what: `"${m.text}"` })),
      ...where === 'response header' ? [] : this.gives.filter(g => (same(g.name, name) || same(g.name, `${where}.${name}`)) && target(g)).map(g => ({ at: g.at, what: 'A link' })),
    ];
  }
  /** Examples of messages that this place describes. With a name: only those that have it. */
  examples(spot: At, name?: string): At[] {
    const found = new Map<string, At>(), has = (v: unknown): boolean => typeof v === 'object' && v !== null && (name === undefined || (isObject(v) && Object.hasOwn(v, name)) || Object.values(v).some(has)), add = (at: At) => { if (has(this.value(at))) found.set(keyOf(at), at); };
    for (const o of this.api.reached(spot).occurrences) {
      visit(this.value(o), (s, way) => { for (const k of ['example', 'examples']) if (k in s) add(under(o, ...way, k)); });
      const at = o.content && under(o.content, o.media!), around = object(at && this.value(at));
      if (at) for (const k of ['example', 'examples']) if (k in around) add(under(at, k));
      // In 2.0, the examples of a response stand beside its schema.
      if ((o.role === 'parameter' || o.role === 'header') && !o.content && o.pointer.endsWith('/schema')) { const p = { file: o.file, pointer: o.pointer.slice(0, -'/schema'.length) }; for (const k of ['example', 'examples']) if (k in object(this.value(p))) add(under(p, k)); } else if (!o.content && o.pointer.endsWith('/schema')) { const e = { file: o.file, pointer: o.pointer.replace(/schema$/, 'examples') }; if (this.value(e) !== undefined) add(e); }
    }
    return [...found.values()];
  }
}

/** What is certain about the callers of an operation. Nobody can say from this that a change is compatible. */
export interface Callers { request: string[]; response: string[] }
const LOWER = ['minLength', 'minimum', 'minItems', 'exclusiveMinimum'], UPPER = ['maxLength', 'maximum', 'maxItems', 'exclusiveMaximum', 'fractionDigits'];
/** Stricter, looser, both, or not known. */
function limits(a: Map<string, unknown>, b: Map<string, unknown>): { stricter: boolean; looser: boolean; unknown: boolean } {
  const out = { stricter: false, looser: false, unknown: false };
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(k), b.get(k)];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    if (x === undefined) out.stricter = true; else if (y === undefined) out.looser = true;
    else if (k === 'enum' && Array.isArray(x) && Array.isArray(y)) { if (x.some(v => !y.includes(v))) out.stricter = true; if (y.some(v => !x.includes(v))) out.looser = true; }
    else if (typeof x === 'number' && typeof y === 'number' && (LOWER.includes(k) || UPPER.includes(k))) out[(y > x) === LOWER.includes(k) ? 'stricter' : 'looser'] = true;
    else out.unknown = true;
  }
  return out;
}
/** A field or a definition before and after, with the limits of its type. "kind" says what sort of type it is. */
export interface Side { element?: Element; kind: string; limits: Map<string, unknown> }
export function callers(was: Side | undefined, now: Side | undefined): Callers {
  const out: Callers = { request: [], response: [] }, [a, b] = [was?.element, now?.element];
  if (!was && now) { if (b?.required) out.request.push('Calls without the new field can fail'); return out; }
  if (was && !now) { out.request.push('Calls that still send it can fail'); out.response.push('Who reads it may not find it'); return out; }
  if (!was || !now) return out;
  if (a?.name !== b?.name) { out.request.push('Calls with the old name can fail'); out.response.push('Who reads it may not find it under the old name'); }
  if (was.kind !== now.kind) { out.request.push('Calls with the old type can fail'); out.response.push('Who reads it may not understand the new type'); }
  if (!a?.required && b?.required) out.request.push('Calls without it can fail');
  if (a?.required && !b?.required) out.response.push('Who reads it may miss it');
  if (!a?.nullable && b?.nullable) out.response.push('Who reads it may get null');
  if (a?.nullable && !b?.nullable) out.request.push('Calls with null can fail');
  if (was.kind === now.kind) { const l = limits(was.limits, now.limits); if (l.stricter) out.request.push('Calls with values of today can fail'); if (l.looser) out.response.push('Who reads it may get values that it does not expect'); }
  return out;
}
