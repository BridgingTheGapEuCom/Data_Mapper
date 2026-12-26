import { DATA, means, RULES, SCHEMA_MAPS } from './jsonDrafts';
import { isNull, matches } from './jsonReach';
import { isObject, step, valueAt } from './read';
import type { Sources } from './sources';

// What a change means for the rules around it. In "oneOf", exactly one alternative has to fit, so a change in one of
// them can make a message of another one invalid. That is only excluded if no message can fit both, before and after.
// What cannot be shown here is not certain, and is never said to be safe. This looks only at the two texts: it knows
// nothing about how the change was planned.

export interface At { file: string; pointer: string }
export interface Effect { rule: 'oneOf' | 'anyOf' | 'condition'; /** In the original with the new names. */ place: At; text: string; /** What is different. */ changed: At[] }

const keyOf = (p: At) => `${p.file}#${p.pointer}`, under = (p: At, rest: string): At => ({ file: p.file, pointer: p.pointer + rest });
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [], own = (o: unknown, k: string) => isObject(o) && Object.hasOwn(o, k);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ONE = ['not', 'if', 'then', 'else', 'contains', 'propertyNames', 'additionalProperties', 'unevaluatedProperties', 'additionalItems', 'unevaluatedItems', 'items'], MAPS = ['properties', 'patternProperties', 'dependentSchemas', 'dependencies'], LISTS = ['allOf', 'anyOf', 'oneOf', 'prefixItems', 'items'];

/** The files at one time. */
class Side {
  private steps = 0;
  constructor(readonly sources: Sources) {}
  value(p: At) { return valueAt(this.sources.placed.get(p.file)?.parsed.value, p.pointer); }
  /** The keywords that count at a place. */
  rules(p: At): Record<string, unknown> {
    const v = this.value(p), draft = this.sources.areaOf(p.file, p.pointer).draft ?? 2020;
    return !isObject(v) ? {} : Object.fromEntries(Object.entries(v).filter(([k]) => (RULES.has(k) || k === 'format') && means(k, draft) && (draft > 7 || typeof v.$ref !== 'string' || k === '$ref')));
  }
  target(p: At, text: unknown): At | undefined { try { const t = this.sources.target(p.file, p.pointer, String(text)); return { file: t.place, pointer: t.pointer }; } catch { return undefined; } }
  /** Everything that holds for a message that fits this place. */
  private all(p: At, seen = new Set<string>()): At[] {
    if (seen.has(keyOf(p)) || seen.size > 50) return [];
    seen.add(keyOf(p));
    const r = this.rules(p), to = typeof r.$ref === 'string' ? this.target(p, r.$ref) : undefined;
    return [p, ...list(r.allOf).flatMap((_, i) => this.all(under(p, `/allOf/${i}`), seen)), ...to ? this.all(to, seen) : []];
  }
  /** No message can fit both. "false" only means that it is not certain. */
  apart(p: At, q: At, depth = 0): boolean {
    if (!depth) this.steps = 0;
    if (depth > 8 || ++this.steps > 5000) return false;
    const [a, b] = [this.all(p), this.all(q)];
    if ([...a, ...b].some(x => this.value(x) === false)) return true;
    for (const [x, y] of [[a, q], [b, p]] as const) for (const s of x) for (const k of ['oneOf', 'anyOf']) { const o = list(this.rules(s)[k]); if (o.length && o.every((_, i) => this.apart(under(s, `/${k}/${i}`), y, depth + 1))) return true; }
    const [v, w] = [a, b].map(all => values(all.map(s => this.rules(s)))), kinds = [a, b].map(all => all.map(s => types(this.rules(s))).reduce((x, y) => x.filter(t => y.includes(t)), KINDS));
    return kinds[0].filter(t => kinds[1].includes(t)).every(t => {
      const [x, y] = [v, w].map(all => all?.filter(o => kindOf(o) === t));
      if (x && y) return !x.some(o => y.some(z => same(o, z)));
      const [r, s] = [a, b].map(all => all.map(x => this.rules(x)));
      if (x) return x.every(o => outside(o, t, s));
      if (y) return y.every(o => outside(o, t, r));
      if (t === 'string' || t === 'number' || t === 'array') { const [m, n] = [range(r, t), range(s, t)]; if (beside(m, n) || beside(n, m)) return true; }
      if (t === 'array') { const [m, n] = [r, s].map(z => range(z, t).low), items = (all: At[]) => all.filter(z => isObject(this.rules(z).items) || this.rules(z).items === false).map(z => under(z, '/items')); return Math.max(m, n) >= 1 && items(a).some(c => items(b).some(d => this.apart(c, d, depth + 1))); }
      return t === 'object' && this.objects(a, b, depth);
    });
  }
  private objects(a: At[], b: At[], depth: number): boolean {
    const [needA, needB] = [a, b].map(all => new Set(all.flatMap(s => list(this.rules(s).required) as string[]))), places = (all: At[], n: string) => all.filter(s => own(this.rules(s).properties, n)).map(s => under(s, `/properties${step(n)}`));
    for (const n of new Set([...needA, ...needB])) if (places(a, n).some(x => places(b, n).some(y => this.apart(x, y, depth + 1)))) return true;
    const refuses = (all: At[], need: Set<string>) => all.some(s => {
      const r = this.rules(s), not = r.not;
      const together = (o: unknown): boolean => isObject(o) && Object.keys(o).every(k => ['required', 'anyOf', 'type'].includes(k)) && (o.type === undefined || o.type === 'object') && (!('required' in o) !== !('anyOf' in o)) && ('required' in o ? list(o.required).length > 0 && list(o.required).every(n => need.has(n as string)) : list(o.anyOf).some(together));
      return together(not) || [...need].some(n => (isObject(r.properties) && r.properties[n] === false && own(r.properties, n)) || (r.additionalProperties === false && !own(r.properties, n) && !Object.keys(isObject(r.patternProperties) ? r.patternProperties : {}).some(p => matches(p, n))));
    });
    return refuses(b, needA) || refuses(a, needB);
  }
}
const KINDS = ['null', 'boolean', 'number', 'string', 'array', 'object'];
const kindOf = (v: unknown) => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
const types = (r: Record<string, unknown>) => r.type === undefined ? KINDS : [r.type].flat().map(t => t === 'integer' ? 'number' : String(t));
/** The values that are allowed, if they are listed. */
function values(all: Record<string, unknown>[]): unknown[] | undefined {
  const lists = all.flatMap(r => [...'const' in r ? [[r.const]] : [], ...Array.isArray(r.enum) ? [r.enum as unknown[]] : []]);
  return lists.length ? lists.reduce((x, y) => x.filter(v => y.some(w => same(v, w)))) : undefined;
}
interface Range { low: number; high: number; /** The limit itself is not allowed. */ openLow?: boolean; openHigh?: boolean }
function range(all: Record<string, unknown>[], kind: string): Range {
  const [min, max] = kind === 'string' ? ['minLength', 'maxLength'] : kind === 'array' ? ['minItems', 'maxItems'] : ['minimum', 'maximum'], out: Range = { low: kind === 'number' ? -Infinity : 0, high: Infinity };
  const low = (v: unknown, open = false) => { if (typeof v === 'number' && (v > out.low || (v === out.low && open))) { out.low = v; out.openLow = open; } }, high = (v: unknown, open = false) => { if (typeof v === 'number' && (v < out.high || (v === out.high && open))) { out.high = v; out.openHigh = open; } };
  for (const r of all) { low(r[min], kind === 'number' && r.exclusiveMinimum === true); high(r[max], kind === 'number' && r.exclusiveMaximum === true); if (kind === 'number') { low(r.exclusiveMinimum, true); high(r.exclusiveMaximum, true); } }
  return out;
}
const beside = (a: Range, b: Range) => a.high < b.low || (a.high === b.low && Boolean(a.openHigh || b.openLow));
/** A single value that these rules refuse for certain. */
function outside(v: unknown, kind: string, all: Record<string, unknown>[]): boolean {
  if (all.some(r => [r.type].flat().every(t => t === 'integer') && r.type !== undefined && typeof v === 'number' && !Number.isInteger(v))) return true;
  if (kind !== 'string' && kind !== 'number' && kind !== 'array') return false;
  const n = kind === 'string' ? [...v as string].length : kind === 'array' ? (v as unknown[]).length : v as number;
  return beside({ low: n, high: n }, range(all, kind)) || beside(range(all, kind), { low: n, high: n });
}

/** "before" already has the new names: a name that is new everywhere changes no meaning. */
export function effects(before: Sources, after: Sources, maps = SCHEMA_MAPS): Effect[] {
  const [a, b] = [new Side(before), new Side(after)], out: Effect[] = [];
  /** What says something else about a message, also behind references. Remarks and unknown keywords say nothing. */
  function different(p: At, q: At, seen: Set<string>, but?: { fields: Set<string>; required: Set<string> }): At[] {
    const id = `${keyOf(p)} ${keyOf(q)}`;
    if (seen.has(id)) return [];
    seen.add(id);
    const [v, w] = [a.value(p), b.value(q)];
    if (!isObject(v) || !isObject(w)) return same(v, w) ? [] : [q];
    const [r, s] = [a.rules(p), b.rules(q)], all: At[] = [];
    let here = false;
    for (const k of new Set([...Object.keys(r), ...Object.keys(s)])) {
      const [x, y] = [r[k], s[k]], deep = (rest: string) => all.push(...different(under(p, rest), under(q, rest), seen));
      if (k === 'required') { const [m, n] = [x, y].map(l => new Set((list(l) as string[]).filter(z => !but?.required.has(z)))); if (m.size !== n.size || [...m].some(z => !n.has(z))) here = true; } else if (x === undefined || y === undefined) here = true;
      else if (k === '$ref') { const [m, n] = [a.target(p, x), b.target(q, y)]; if (m && n) all.push(...different(m, n, seen)); else if (m || n || x !== y) here = true; } else if (LISTS.includes(k) && Array.isArray(x) && Array.isArray(y)) { if (x.length !== y.length) here = true; else x.forEach((_, i) => deep(`/${k}/${i}`)); } else if (MAPS.includes(k) && isObject(x) && isObject(y)) {
        for (const n of new Set([...Object.keys(x), ...Object.keys(y)])) if (!(k === 'properties' && but?.fields.has(n))) { if (own(x, n) && own(y, n)) { if (Array.isArray(x[n]) || Array.isArray(y[n])) here ||= !same(x[n], y[n]); else deep(`/${k}${step(n)}`); } else here = true; }
      } else if (ONE.includes(k) && isObject(x) && isObject(y)) deep(`/${k}`); else if (!same(x, y)) here = true;
    }
    return here ? [q, ...all] : all;
  }
  const alternatives = (p: At, k: 'oneOf' | 'anyOf') => {
    const left = (side: Side) => list(side.rules(p)[k]).map((o, i) => ({ o, at: under(p, `/${k}/${i}`) })), [x, y] = [left(a), left(b)];
    // "null" can come and go: it is a value of its own.
    const [m, n] = x.length === y.length ? [x, y] : [x, y].map(l => l.filter(e => !isNull(e.o)));
    if (!m.length || m.length !== n.length) return;
    // What all of them say in the same way is as if it stood beside them.
    const shared = { fields: new Set<string>(), required: new Set<string>() }, [olds, news] = [m, n].map((l, i) => l.map(e => [a, b][i].rules(e.at)));
    for (const f of Object.keys(isObject(olds[0].properties) ? olds[0].properties : {})) if ([olds, news].every(l => l.every(o => own(o.properties, f) && same((o.properties as Record<string, unknown>)[f], (l[0].properties as Record<string, unknown>)[f])))) shared.fields.add(f);
    for (const f of new Set([...olds, ...news].flatMap(o => list(o.required) as string[]))) if ([olds, news].every(l => l.every(o => list(o.required).includes(f) === list(l[0].required).includes(f)))) shared.required.add(f);
    const changed = m.map((e, i) => k === 'oneOf' ? different(e.at, n[i].at, new Set(), shared) : list(olds[i].required).some(f => !shared.required.has(f as string) && !list(news[i].required).includes(f)) ? [n[i].at] : []);
    const unsure = changed.flatMap((c, i) => c.length && m.some((_, j) => j !== i && !(a.apart(m[i].at, m[j].at) && b.apart(n[i].at, n[j].at))) ? c : []);
    if (unsure.length) out.push({ rule: k, place: under(p, `/${k}`), changed: unsure, text: k === 'oneOf' ? 'Exactly one of several alternatives of the original has to fit. It cannot be shown that a message never fits two of them, so messages of another alternative could be allowed or refused by this change' : 'One of several alternatives of the original is recognized by what it requires. Without this, the others would have no effect any more' });
  };
  const seen = new Set<string>(), open: (At & { /** The names in it are free, so one can be "default". */ names?: boolean })[] = [...after.placed.keys()].map(file => ({ file, pointer: '' }));
  for (let p = open.pop(); p; p = open.pop()) {
    const v = a.value(p), w = b.value(p);
    if (typeof v !== 'object' || v === null || typeof w !== 'object' || w === null || seen.has(keyOf(p))) continue;
    seen.add(keyOf(p));
    if (isObject(v) && isObject(w)) {
      const r = a.rules(p), s = b.rules(p);
      for (const k of ['oneOf', 'anyOf'] as const) if (k in r && k in s) alternatives(p, k);
      for (const k of ['if', 'not', 'contains', 'propertyNames']) if (k in r) { const c = k in s ? different(under(p, `/${k}`), under(p, `/${k}`), new Set()) : []; if (c.length) out.push({ rule: 'condition', place: under(p, `/${k}`), changed: c, text: `A condition of the original ("${k}") depends on this, so it would mean something else` }); }
    }
    for (const k of Object.keys(v)) if (p.names || !DATA.includes(k)) open.push({ ...under(p, step(k)), names: !p.names && isObject(v[k as never]) && maps.includes(k) });
  }
  return out;
}
/** For the tests. */
export const areApart = (sources: Sources, p: At, q: At) => new Side(sources).apart(p, q);
