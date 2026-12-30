import type { Definition, Type, Union } from '../formats';
import { allParts } from '../project';
import type { Owners } from './adapter';
import { means, REFERENCES, RULES, visit } from './jsonDrafts';
import { isObject, step, steps, valueAt } from './read';
import type { Sources } from './sources';
import { JSON_SCHEMA, type Surround } from './surround';

// Everything in the files that says something about a value of UDM. An import only needs what it takes over. A change
// also has to know the rest: conditions, alternatives that were not chosen, and things that were not imported.

/** How a place is reached. "rule" always holds. The others hold only sometimes, or nobody knows. */
export type How = 'rule' | 'alternative' | 'condition' | 'foreign';
const HOW: How[] = ['rule', 'alternative', 'condition', 'foreign'];
const worse = (a: How, b: How) => HOW[Math.max(HOW.indexOf(a), HOW.indexOf(b))];
export interface Spot { file: string; pointer: string; how: How }
export const spotKey = (s: { file: string; pointer: string }) => `${s.file}#${s.pointer}`;

/** A type without the definitions that have no name: they are only a way to write it. */
export interface Shape { form: 'builtin' | 'ref' | 'list' | 'object' | 'union' | 'none'; builtin?: string; ref?: string; items?: Type; /** An entry of the list can be null. */ nulls?: boolean; /** No entry is there twice. */ unique?: boolean; /** The description of a definition without a name on the way. */ words?: { id: string; text: string }; object?: Definition; union?: Union; limits: Map<string, unknown>; /** The definitions without a name on the way. */ made: string[] }
export function shapeOf(all: Map<string, Definition>, t: Type | undefined, self?: Definition): Shape {
  const s: Shape = { form: 'none', limits: new Map(), made: [] };
  let d = self, type = self ? self.type : t;
  for (;;) {
    for (const c of d?.constraints ?? []) if (!s.limits.has(c.kind)) s.limits.set(c.kind, c.value);
    if (d && d !== self) { s.made.push(d.id); if (d.description !== undefined && !s.words) s.words = { id: d.id, text: d.description }; }
    if (!type) return s;
    if ('builtin' in type) return { ...s, form: 'builtin', builtin: type.builtin };
    if ('array' in type) { for (const k of ['minItems', 'maxItems'] as const) if (type.array[k] !== undefined) s.limits.set(k, type.array[k]); return { ...s, form: 'list', items: type.array.items, nulls: type.array.nullableItems === true, unique: type.array.uniqueItems === true }; }
    if ('object' in type) return { ...s, form: 'object', object: d };
    if ('union' in type) return { ...s, form: 'union', union: type.union };
    const next = all.get(type.ref.definition);
    if (!next || next.name || s.made.includes(next.id) || next === self) return { ...s, form: 'ref', ref: type.ref.definition };
    d = next; type = next.type;
  }
}

export interface Reference { file: string; /** The schema that has it. */ at: string; key: string; text: string; target?: { file: string; pointer: string } }
/** Something of the original that also gets what a place says, and that UDM does not show. */
export interface Usage {
  file: string; pointer: string; line?: number; name: string;
  /** "apart": it was not imported. "alternative": it was not taken over. "condition": it only decides when something else holds. */ why: 'apart' | 'alternative' | 'condition' | /** It is a part of a text, such as an entry of a list in one text. */ 'text';
  /** It gets there over something else that refers to it. */ over?: string;
}
const onlyRefers = (v: unknown) => isObject(v) && typeof v.$ref === 'string' && !Object.keys(v).some(k => k !== '$ref' && RULES.has(k));

export class Reach {
  readonly shapes = new Map<string, Shape>();
  private readonly spots = new Map<string, Map<string, Spot>>();
  private readonly users = new Map<string, Set<string>>();
  readonly references: Reference[] = [];
  /** From a value to the one that it is a part of. */
  private readonly around = new Map<string, string>();
  /** From one of several kinds to the value that has them. */
  /** From a kind to the value that it is one of. */
  readonly family = new Map<string, string>();
  /** The places that are only for some of the kinds. */
  private readonly kinds = new Map<string, string[]>();
  private root(value: string): string { let v = value; for (let n = 0; this.family.has(v) && n < 50; n++) v = this.family.get(v)!; return v; }
  /** The kinds of one value can be described at one place. Their changes are then made there together. */
  carrier(value: string, spot: { file: string; pointer: string }): string {
    const u = this.family.get(value);
    if (u === undefined) return value;
    if (this.owners.get(u)?.some(o => spotKey(o) === spotKey(spot))) return this.carrier(u, spot);
    return this.kinds.get(spotKey(spot))?.find(v => this.family.get(v) === u) ?? value;
  }
  /** If several kinds are described at this place. */
  together(value: string, spot: { file: string; pointer: string }): boolean {
    const u = this.family.get(value);
    return u !== undefined && [...this.family].some(([o, v]) => v === u && o !== value && this.owners.get(o)?.some(x => spotKey(x) === spotKey(spot)));
  }
  /** What is used by something that was not imported, with the name of it. */
  private readonly outside = new Map<string, { pointer: string; by: string }[]>();
  constructor(private readonly sources: Sources, definitions: Definition[], readonly owners: Owners, private readonly home: (id: string) => { file: string; pointer: string } | undefined, private readonly picked: Record<string, number>, private readonly surround: Surround = JSON_SCHEMA) {
    const all = new Map(definitions.map(d => [d.id, d]));
    const shape = (value: string, s: Shape) => {
      if (this.shapes.has(value)) return;
      this.shapes.set(value, s);
      if (s.form === 'list') { this.around.set(`${value} item`, value); shape(`${value} item`, shapeOf(all, s.items)); }
      for (const o of s.union?.options ?? []) { this.around.set(o.id, value); this.family.set(o.id, value); shape(o.id, shapeOf(all, o.type)); }
      if (s.object && 'object' in s.object.type) for (const e of allParts(s.object.type)) if (e.role !== 'entries') { this.around.set(e.id, value); shape(e.id, shapeOf(all, e.type)); }
    };
    for (const d of definitions) if (d.name) shape(d.id, shapeOf(all, undefined, d));
    for (const [option, u] of this.family) for (const o of this.owners.get(option) ?? []) if (!this.owners.get(u)?.some(x => spotKey(x) === spotKey(o))) this.kinds.set(spotKey(o), [...this.kinds.get(spotKey(o)) ?? [], option]);
    this.follow();
    this.refer();
  }
  value(s: { file: string; pointer: string }) { return valueAt(this.sources.placed.get(s.file)!.parsed.value, s.pointer); }
  of(value: string): Spot[] { return [...this.spots.get(value)?.values() ?? []]; }
  /** The keywords that count there. */
  rules(s: { file: string; pointer: string }): Record<string, unknown> {
    const v = this.value(s), draft = this.draft(s), own = this.itself(s);
    return !isObject(v) ? {} : Object.fromEntries(Object.entries(v).filter(([k]) => means(k, draft) && !(own && k === 'required') && (draft > 7 || typeof v.$ref !== 'string' || k === '$ref' || !RULES.has(k))));
  }
  /** In OpenAPI 2.0, a parameter is a schema with some more words. Its "required" is about the parameter, and names no fields. */
  itself(s: { file: string; pointer: string }) { return this.surround.api?.occurrences.get(spotKey(s))?.itself === true; }
  draft(s: { file: string; pointer: string }) { return this.sources.areaOf(s.file, s.pointer).draft ?? 2020; }
  private target(s: { file: string; pointer: string }, key: string, text: string) { try { const t = key === '$ref' ? this.sources.target(s.file, s.pointer, text) : this.sources.moving(s.file, s.pointer, text); return { file: t.place, pointer: t.pointer }; } catch { return undefined; } }

  /** A field that only refers to a definition has its rules there. */
  private real(value: string) { const s = this.shapes.get(value); return s?.form === 'ref' ? s.ref! : value; }

  private follow() {
    const open: [string, Spot][] = [];
    const add = (value: string, file: string, pointer: string, how: How) => {
      const spot: Spot = { file, pointer, how }, key = spotKey(spot), there = this.spots.get(value) ?? new Map<string, Spot>();
      if (there.has(key)) return;
      this.spots.set(value, there.set(key, spot));
      this.users.set(key, (this.users.get(key) ?? new Set()).add(value));
      open.push([value, spot]);
    };
    for (const [value, all] of this.owners) if (this.shapes.has(value)) for (const o of all) add(value, o.file, o.pointer, o.other ? 'alternative' : 'rule');
    for (let x = open.shift(); x; x = open.shift()) {
      const [value, spot] = x, s = this.rules(spot), shape = this.shapes.get(value)!, { file, pointer, how } = spot, here = (rest: string, h: How = 'rule', v = value) => add(v, file, pointer + rest, worse(how, h));
      // An alternative that is one of the other kinds says nothing about this one.
      const ofOthers = (rest: string) => { const all = this.kinds.get(spotKey({ file, pointer: pointer + rest }))?.filter(o => this.root(o) === this.root(value)); return Boolean(all?.length && !all.includes(value)); };
      const list = (k: string) => Array.isArray(s[k]) ? s[k] as unknown[] : [], map = (k: string) => isObject(s[k]) ? Object.keys(s[k]) : [];
      list('allOf').forEach((_, i) => here(`/allOf/${i}`));
      for (const k of ['oneOf', 'anyOf']) {
        const pick = this.picked[`${file}#${pointer}/${k}`], left = list(k).map((o, i) => ({ o, i })).filter(({ o }) => !isNull(o));
        list(k).forEach((o, i) => ofOthers(`/${k}/${i}`) || here(`/${k}/${i}`, isNull(o) || left.length === 1 ? 'rule' : pick === undefined ? 'alternative' : left[pick]?.i === i ? 'rule' : 'foreign'));
      }
      for (const k of ['not', 'if', 'then', 'else']) if (k in s) here(`/${k}`, 'condition');
      for (const k of ['dependentSchemas', 'dependencies']) for (const n of map(k)) if (!Array.isArray((s[k] as Record<string, unknown>)[n])) here(`/${k}${step(n)}`, 'condition');
      const to = this.real(value), at = to === value ? undefined : this.home(to);
      for (const k of REFERENCES) if (typeof s[k] === 'string') { const t = this.target(spot, k, s[k]); if (t && !(at && spotKey(at) === spotKey(t))) add(value, t.file, t.pointer, how); }
      if (to !== value && this.shapes.has(to)) add(to, file, pointer, how);
      if (shape.object && 'object' in shape.object.type) for (const e of shape.object.type.object.elements) {
        const own = isObject(s.properties) && Object.hasOwn(s.properties, e.name), patterns = map('patternProperties').filter(p => matches(p, e.name));
        if (own) here(`/properties${step(e.name)}`, 'rule', e.id);
        for (const p of patterns) here(`/patternProperties${step(p)}`, 'condition', e.id);
        if (!own && !patterns.length) for (const k of ['additionalProperties', 'unevaluatedProperties']) if (map(k).length) here(`/${k}`, 'condition', e.id);
      }
      const free = shape.object && 'object' in shape.object.type ? shape.object.type.object.entries : undefined;
      if (free) {
        // A name can fit several patterns, and then all of them hold. So every one of them is a rule.
        for (const k of ['additionalProperties', 'unevaluatedProperties']) if (map(k).length) here(`/${k}`, 'rule', free.value.id);
        for (const p of map('patternProperties')) here(`/patternProperties${step(p)}`, 'rule', free.value.id);
        if ('propertyNames' in s) here('/propertyNames', 'rule', free.key.id);
      }
      if (shape.form === 'list') {
        const item = `${value} item`;
        if (Array.isArray(s.items)) s.items.forEach((_, i) => here(`/items/${i}`, 'alternative', item)); else if ('items' in s) here('/items', 'rule', item);
        list('prefixItems').forEach((_, i) => here(`/prefixItems/${i}`, 'alternative', item));
        for (const k of ['additionalItems', 'unevaluatedItems', 'contains']) if (k in s) here(`/${k}`, 'condition', item);
      }
    }
  }

  /** The other things of UDM that come from the same place. */
  shared(spot: { file: string; pointer: string }, value: string): string[] {
    return [...this.users.get(spotKey(spot)) ?? []].filter(v => v !== value && this.root(v) !== this.root(value) && this.real(value) !== v && this.real(v) !== value);
  }

  /** The reference through which only this value, or what is around it, gets to a place that others use too. */
  site(value: string, spot: { file: string; pointer: string }): Reference | undefined {
    const mine = new Set<string>();
    for (let v: string | undefined = value; v !== undefined && !mine.has(v); v = this.around.get(v)) mine.add(v);
    return this.references.find(r => r.key === '$ref' && r.target?.file === spot.file && (spot.pointer === r.target.pointer || spot.pointer.startsWith(`${r.target.pointer}/`)) && this.usedOutside({ file: r.file, pointer: r.at }) === undefined
      && (this.users.get(`${r.file}#${r.at}`)?.size ?? 0) > 0 && [...this.users.get(`${r.file}#${r.at}`)!].every(v => mine.has(v)));
  }

  private refer() {
    const seen = new Set(this.users.keys()), open: { file: string; pointer: string; by: string }[] = [];
    for (const [file, { parsed }] of this.sources.placed) visit(parsed.value, (s, way) => {
      const at = way.map(step).join('');
      for (const key of REFERENCES) {
        const text = s[key];
        if (typeof text !== 'string') continue;
        const target = this.target({ file, pointer: at }, key, text);
        this.references.push({ file, at, key, text, target });
        // The start of a file that only says where to start uses nothing. An operation is no schema that was forgotten: "api" has its uses.
        if (target && !seen.has(`${file}#${at}`) && !(at === '' && onlyRefers(s)) && !this.surround.api?.belongs({ file, pointer: at })) open.push({ ...target, by: this.surround.called(file, way) });
      }
    }, this.surround.maps);
    for (let x = open.shift(); x; x = open.shift()) {
      const { file, pointer, by } = x, all = this.outside.get(file) ?? [];
      if (all.some(o => pointer === o.pointer || pointer.startsWith(`${o.pointer}/`))) continue;
      this.outside.set(file, [...all, { pointer, by }]);
      for (const r of this.references) if (r.file === file && (r.at === pointer || r.at.startsWith(`${pointer}/`)) && r.target) open.push({ ...r.target, by });
    }
  }
  private index?: Map<string, Reference[]>;
  /** All that gets what this place says without being in UDM, also over other references. "unsure" is what nobody can follow for certain. */
  usages(spot: { file: string; pointer: string }): { usages: Usage[]; unsure: string[] } {
    const index = this.index ??= Map.groupBy(this.references.filter(r => r.target), r => spotKey(r.target!)), usages = new Map<string, Usage>(), unsure = new Set<string>(), seen = new Set<string>(), parsed = (file: string) => this.sources.placed.get(file)!.parsed;
    const ups = (pointer: string) => { const all = [pointer]; for (let p = pointer; p; ) { p = p.slice(0, p.lastIndexOf('/')); all.push(p); } return all; };
    const add = (at: { file: string; pointer: string }, name: string, why: Usage['why'], over?: string) => { if (!usages.has(spotKey(at))) usages.set(spotKey(at), { ...at, line: parsed(at.file).line(at.pointer), name, why, ...over !== undefined && over !== name && { over } }); };
    /** How UDM knows a place. Nothing if it does not. */
    const known = (at: { file: string; pointer: string }) => { const all = [...this.users.get(spotKey(at)) ?? []].map(v => this.spots.get(v)!.get(spotKey(at))!.how); return all.length ? HOW[Math.min(...all.map(h => HOW.indexOf(h)))] : undefined; };
    const open: { file: string; pointer: string; over?: string }[] = [spot];
    for (let s = open.pop(); s; s = open.pop()) {
      if (seen.has(spotKey(s))) continue;
      seen.add(spotKey(s));
      for (const p of ups(s.pointer)) for (const r of index.get(`${s.file}#${p}`) ?? []) {
        if (r.at === '' && onlyRefers(parsed(r.file).value)) { open.push({ file: r.file, pointer: '', over: s.over }); continue; }
        const at = { file: r.file, pointer: r.at }, how = known(at), name = this.surround.called(r.file, steps(r.at));
        if ((how === undefined && !this.surround.api?.belongs(at)) || how === 'foreign' || how === 'condition') add(at, name, how === undefined ? 'apart' : how === 'foreign' ? 'alternative' : 'condition', s.over);
        open.push({ ...at, over: name });
      }
    }
    // A reference whose meaning depends on the way to it can lead here, and one to an address can mean this file.
    for (const r of this.references) if (!r.target) {
      const [path, name = ''] = r.text.split('#'), line = parsed(r.file).line(`${r.at}/${r.key}`), where = `${r.file}${line ? `, line ${line}` : ''}`;
      for (const k of seen) {
        const file = k.slice(0, k.indexOf('#')), at = k.slice(k.indexOf('#') + 1), area = this.sources.areaOf(file, at);
        if (r.key !== '$ref' ? area.moving.has(name) || r.key === '$recursiveRef' && area.moving.has('') : path && path.split('/').at(-1) === file.split('/').at(-1) && (name === '' || at === name || at.startsWith(`${name}/`))) { unsure.add(`"${r.text}" in ${where} can also mean this part of the original`); break; }
      }
    }
    const all = [...usages.values()].sort((a, b) => Number(a.over !== undefined) - Number(b.over !== undefined) || (a.file < b.file ? -1 : a.file > b.file ? 1 : (a.line ?? 0) - (b.line ?? 0)));
    return { usages: all, unsure: [...unsure] };
  }
  usedOutside(s: { file: string; pointer: string }): string | undefined { return this.outside.get(s.file)?.find(o => s.pointer === o.pointer || s.pointer.startsWith(`${o.pointer}/`))?.by; }
}
export const isNull = (o: unknown) => isObject(o) && (o.type === 'null' || ('const' in o && o.const === null) || (Array.isArray(o.enum) && o.enum.length === 1 && o.enum[0] === null));
/** A pattern that cannot be read could fit everything. */
export const matches = (pattern: string, name: string) => { try { return new RegExp(pattern, 'u').test(name); } catch { return true; } };
