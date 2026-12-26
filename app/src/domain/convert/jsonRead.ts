import type { Case as CaseRule, Composition, Definition, Element, Entries, ObjectType, Type, Union } from '../formats';
import { Origins, type Owners } from './adapter';
import { fileName } from '../project';
import { ABOUT, CANNOT, ignored, LISTS, means, NAMES, REFERENCES, REMARKS, RULES, says, type Draft, type Kind } from './jsonDrafts';
import { matches } from './jsonReach';
import { boundOf, digitsOfStep, nextWhole, nothingBetween, tighter } from './limits';
import { fromJson, valid } from './pattern';
import { isObject, step, steps } from './read';
import { Blocked, LIMITS, type Look, type Place, type Report } from './report';
import type { Sources, Target } from './sources';

// JSON Schema to UDM. A schema is a list of rules that all have to hold. So everything that applies to one value is
// collected first, through "allOf" and references, and only then it is decided what it is in UDM.

type Limits = Map<string, unknown>;
/** A schema at its place in a file. "mixed" is made here: the versions of one field in several alternatives. */
interface Part { schema: unknown; place: string; pointer: string; mixed?: Part[][]; /** Which of the versions counts is known from the value of another field, so each can stay what it is. These are the names of the versions. */ cases?: string[]; /** The same for alternatives that the source lists here. */ apart?: true; /** Other places that say the same, or that name the same field. */ also?: Part[]; /** The references that led here, one inside the other. */ way?: string[] }
interface Where { /** Its title is the name of a kind, so it is not lost. */ titled?: string; label: string; path: string; /** The definition that holds an object which is found here. */ holder: string; udm: Place['udm']; depth: number; /** Inside alternatives, a reference is copied. */ copy?: boolean; /** What is known about the kind of value from around the alternatives. */ base?: Set<Kind>; /** It is a definition with this name already. */ name?: string; /** The other kinds that the same rules are for. Each has a type of its own. */ among?: Set<Kind>; /** It is a field, so it can have examples and more. */ field?: true }
interface OneOf { kind: 'oneOf' | 'anyOf'; options: Part[][]; key?: string; place: Place; /** See "cases" of a part. */ cases?: string[]; /** What an OpenAPI "discriminator" says: the field, and its values for each option. */ tag?: { by: string; values: (unknown[] | undefined)[] } }
/** What holds if a field has one of these values. Without values: for all other values. */
interface Case { values?: unknown[]; required: string[]; /** Fields that are only described here. */ adds: string[]; /** Fields that must not be there. */ forbids: string[]; /** Which version of a field it is. */ kinds: Map<string, Part[]> }
/** What the source says for one value of the field that decides. "never": it does not allow this value. */
interface Point { described: Set<string>; required: Set<string>; forbidden: Set<string>; kinds: Map<string, Part[]>; never?: true }
/** Any value that is not listed, and no value at all. UDM cannot have a case for them. */
const OTHER = Symbol('another value'), MISSING = Symbol('no value');
/** Fields that only some cases describe are "conditional". The cases are made from the points when everything about the object was read. */
interface When { by: string; place: Place; points: Map<unknown, Point>; conditional: Set<string>; only: string[]; cases: { values: unknown[]; elements: string[]; required: string[]; kinds: Map<string, Part[]> }[] }
interface Flat { looks: { look: Look; schema: Record<string, unknown>; part: Part }[]; alternatives: OneOf[]; ref?: Target; description?: string; remarks: Remarks }
/** What only a field can say. */
export type Remarks = Pick<Element, 'examples' | 'deprecated' | 'access'>;
interface Solved { remarks?: Remarks; type: Type; limits: Limits; nullable: boolean; /** It is anything, so null needs no word where null is allowed, and one where it is not. */ any: boolean; description?: string; default?: unknown; /** It contains itself, so it has to be a definition with a name. */ name?: string }
/** What is being converted. "name" is there as soon as something in it leads back to it. */
interface Working { where: Where; flat?: Flat; name?: string }
interface Fields { properties: Map<string, Part[]>; required: Set<string>; composition: { kind: string; required: boolean; options: string[][] }[]; must: Set<string>; /** What depends on the value of a field. */ when?: When[]; /** The rules for fields with any name. */ dynamic: Dynamic[]; /** The rule for all names. */ names?: Part }
/** "applies" says whether it also holds for a field that has a name of its own. */
interface Dynamic { pattern?: string; part: Part; applies: (name: string) => boolean; /** It is the rule of only one of several alternatives. */ option?: true }

const KINDS: Record<string, Kind> = { string: 'string', integer: 'integer', number: 'decimal', boolean: 'boolean', object: 'object', array: 'array' };
/** What a kind of value is called, if the source has no name for it. */
const WORDS: Record<Kind, string> = { string: 'string', integer: 'integer', decimal: 'number', boolean: 'boolean', object: 'object', array: 'list' };
const SIMPLE: Kind[] = ['string', 'integer', 'decimal', 'boolean'], ALL: Kind[] = ['string', 'decimal', 'boolean', 'object', 'array'];
const FORMATS: Record<string, string> = { date: 'date', time: 'time', 'date-time': 'dateTime' }, OPENAPI_FORMATS: Record<string, string> = { ...FORMATS, byte: 'binary', binary: 'binary' };
/** Says nothing about a message, or only how it is written. */
const OPENAPI_REMARKS = ['xml', 'externalDocs', 'collectionFormat', 'allowEmptyValue'];
const same = (a: unknown, b: unknown): boolean => a === b || (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && Array.isArray(a) === Array.isArray(b)
  && Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, (b as Record<string, unknown>)[k])));
const blank = (p?: Point): Point => ({ described: new Set(p?.described), required: new Set(p?.required), forbidden: new Set(p?.forbidden), kinds: new Map(p?.kinds) });
const kindOfValue = (v: unknown): Kind | undefined => v === null ? undefined : Array.isArray(v) ? 'array' : typeof v === 'number' ? Number.isInteger(v) ? 'integer' : 'decimal' : KINDS[typeof v];
const isNumber = (x: unknown): x is number => typeof x === 'number', isCount = (x: unknown): x is number => isNumber(x) && Number.isInteger(x) && x >= 0;
const strings = (x: unknown): string[] | undefined => Array.isArray(x) && x.every(s => typeof s === 'string') ? x : undefined;
/** Both have to hold. A whole number is also a decimal one. */
function both(a: Set<Kind> | undefined, b: Set<Kind> | undefined): Set<Kind> | undefined {
  if (!a || !b) return a ?? b;
  const has = (s: Set<Kind>, k: Kind) => s.has(k) || (k === 'integer' && s.has('decimal'));
  return new Set([...a, ...b].filter(k => has(a, k) && has(b, k)));
}
/** What a value is made of. The same parts always give the same result. */
const keyOf = (parts: Part[]): string => [...new Set(parts.map(p => p.mixed ? `(${p.mixed.map(keyOf).join('|')})` : `${p.place}#${p.pointer}`))].sort().join(' & ');
/** All places that a value was read from. */
const placesOf = (parts: Part[]): { file: string; pointer: string }[] => parts.flatMap(p => [...p.mixed ? p.mixed.flatMap(placesOf) : [{ file: p.place, pointer: p.pointer }], ...placesOf(p.also ?? [])]);
/** The entries of a list, as a step that no name can be. */
export const ITEM = '/~item';
/** The dynamic entries of an object, in the same way. */
const ENTRIES = '/~entries', KEY = '/~key', VALUE = '/~value';
/**
 * The ways of reading. 1: before alternatives with fields of their own became "one of several". 2: before fields with any
 * name became dynamic entries. 3: before a value could be of several kinds, and an entry of a list null. 4: before formats,
 * exact limits of numbers, unique entries, examples and descriptions of definitions were kept. 5: before the value of a field could say which others are there. A schema is always read in the way that made it, until somebody asks for the new one.
 */
export const READING = 6;
/** How often something can be copied into itself, before it is certain that this does not end. */
const AGAIN = 3;

const contradiction = () => new Blocked('contradiction', 'Its rules contradict each other, so nothing is allowed');

const named = (name: string, limits: Limits) => { const n = [...name].length, p = limits.get('pattern'), all = limits.get('enum'); return n >= ((limits.get('minLength') as number) ?? 0) && n <= ((limits.get('maxLength') as number) ?? Infinity) && (typeof p !== 'string' || matches(`^(?:${p})$`, name)) && (!Array.isArray(all) || all.includes(name)); };
export const nameAt = (t: Target) => {
  const way = steps(t.pointer), last = way.at(-1);
  if (last === undefined) return (isObject(t.value) && typeof t.value.title === 'string' && t.value.title.trim()) || fileName(t.place).replace(/(\.schema)?\.[^.]*$/, '');
  return /^(\d+|items|additionalProperties|not|if|then|else)$/.test(last) && way.length > 1 ? way.filter(s => !['properties', ...LISTS].includes(s)).join(' ') : last;
};

export class Reader {
  readonly definitions: Definition[] = [];
  readonly origins = new Origins();
  readonly owners: Owners = new Map();
  /** Notes which schemas say something about a value, for changes in them. */
  private own(w: Where, flat: Flat, other = w.copy) {
    const all = this.owners.get(w.holder) ?? [];
    for (const { part: p } of flat.looks) if (!all.some(o => o.file === p.place && o.pointer === p.pointer)) all.push({ file: p.place, pointer: p.pointer, ...other && { other } });
    this.owners.set(w.holder, all);
  }
  private readonly known = new Map<string, string>();
  private readonly names = new Set<string>();
  private readonly working = new Map<string, Working>();
  private readonly open: { target: Target; definition: Definition; /** For an object that no schema describes as a whole. */ make?: (where: Where) => Type }[] = [];
  private readonly closed = new Map<string, Place[]>();
  /** Rules that need all definitions. */
  private readonly later: (() => void)[] = [];
  /** What each "discriminator" says about, until it is known if a rule says it too. */
  private readonly tags: { by: string; look: Look; say: () => void }[] = [];
  /** Where each kind of a value was read from. */
  private readonly kindPlaces = new Map<string, Set<string>>();
  private readonly defaults: { element: Element; value: unknown; place: Place }[] = [];
  private readonly effective = new WeakMap<object, Record<string, unknown>>();
  constructor(private readonly sources: Sources, private readonly report: Report, private readonly picked: Record<string, number>, private readonly tops: Set<string>, private readonly openapi = false, private readonly reading = READING) {}

  private draft(p: Part): Draft { const a = this.sources.areaOf(p.place, p.pointer); if (a.unknown) throw a.unknown; return a.draft ?? 2020; }

  // ---- definitions ----

  /** The definition for a target, which is converted once however often it is used. */
  definition(target: Target, wanted = nameAt(target)): string {
    const key = `${target.place}#${target.pointer}`, there = this.known.get(key);
    if (there !== undefined) return there;
    const name = this.free(wanted), definition: Definition = { id: `def ${step(name)}`, name, type: { builtin: 'any' } };
    this.known.set(key, definition.id);
    this.origins.link(definition.id, [{ file: target.place, pointer: target.pointer }]);
    if (name !== wanted) this.report.note({ outcome: 'approximated', code: 'renamed', text: `Two things are called "${wanted}". This one becomes "${name}".`, significant: false, ...this.at(target, name, { definition: definition.id }) });
    this.definitions.push(definition);
    this.open.push({ target, definition });
    return definition.id;
  }
  /** What a message contains as a whole. Nothing around it can say that it can be null. */
  message(target: Target, wanted?: string) { this.tops.add(`${target.place}#${target.pointer}`); return this.definition(target, wanted); }
  /** One object with parameters or headers, which the format describes one by one. */
  parameters(target: Target, wanted: string, all: { name: string; required: boolean; description?: string; remarks?: Remarks; schema: unknown; place: string; pointer: string; /** The parameter itself. */ from: Target }[], from: Target): string {
    const id = this.definition(target, wanted), waiting = this.open.at(-1)!;
    this.origins.set(id, [{ file: from.place, pointer: from.pointer }]);
    if (waiting.definition.id === id) waiting.make = w => {
      const object = this.object({ properties: new Map(all.map(p => [p.name, [{ schema: p.schema, place: p.place, pointer: p.pointer }]])), required: new Set(all.filter(p => p.required).map(p => p.name)), composition: [], must: new Set(), dynamic: [] }, w);
      for (const e of object.elements) { const { description: said, remarks, from } = all.find(p => p.name === e.name)!; if (said !== undefined) e.description = said; if (remarks) { const all = [...remarks.examples ?? [], ...e.examples ?? []]; Object.assign(e, remarks, all.length && { examples: all.filter((x, i) => !all.slice(0, i).some(y => same(x, y))) }); } this.origins.set(e.id, [{ file: from.place, pointer: from.pointer }]); }
      return { object };
    };
    return id;
  }
  private at(t: { place: string; pointer: string }, label: string, udm?: Place['udm']): Place { return { at: label, external: { file: t.place, pointer: t.pointer }, udm }; }

  run() {
    // Definitions wait in a list, so a long chain of references needs no depth.
    for (let x = this.open.shift(); x; x = this.open.shift()) {
      const { target, definition: d, make } = x, name = d.name!, place = this.at(target, name, { definition: d.id });
      this.report.attempt(place, () => {
        if (make) { d.type = make({ label: name, path: step(name), holder: d.id, udm: place.udm, depth: 0 }); return; }
        const part: Part = { schema: target.value, place: target.place, pointer: target.pointer };
        const s = this.solve([part], { label: name, path: step(name), holder: d.id, udm: place.udm, depth: 0, name });
        d.type = s.type;
        if (s.limits.size) d.constraints = [...s.limits].map(([kind, value]) => ({ kind, value }));
        const lost = (code: string, text: string, significant = false) => this.report.note({ outcome: 'lost', code, text, significant, ...place });
        if (s.description !== undefined) { if (this.reading > 4) d.description = s.description; else lost('type-description', 'UDM has no description of a definition'); }
        if (s.default !== undefined) lost('type-default', 'UDM has a default only for a field');
        const top = this.tops.has(`${target.place}#${target.pointer}`);
        if (s.nullable !== s.any) lost('type-null', `${s.nullable ? 'It can be null.' : 'It cannot be null.'} ${top ? 'UDM can only say this about a field that uses it.' : 'Each field that uses it says so instead.'}`, top);
      });
    }
    for (const [place, each] of this.closed) { const n = each.length; this.report.note({ outcome: 'lost', code: 'closed', text: `UDM cannot say that an object has no other fields. This file says it ${n === 1 ? 'once' : `${n} times`}.`, significant: true, at: fileName(place), external: { file: place, pointer: '' }, each }); }
    this.later.forEach(f => f());
    this.tags.forEach(t => t.say());
    this.circles();
    this.checkDefaults();
  }

  /** A chain of references that never comes to a type says nothing. */
  private circles() {
    const all = new Map(this.definitions.map(d => [d.id, d])), done = new Set<string>();
    for (const d of this.definitions) {
      const way: Definition[] = [];
      for (let x: Definition | undefined = d; x && 'ref' in x.type && !done.has(x.id); x = all.get(x.type.ref.definition)) {
        if (way.includes(x)) { this.report.note({ outcome: 'blocking', code: 'circle', text: 'Its references lead back to itself, without a type', significant: true, at: x.name!, udm: { definition: x.id } }); break; }
        way.push(x);
      }
      way.forEach(x => done.add(x.id));
    }
  }

  // ---- what a schema says, without reporting ----

  /** The keywords that count in the draft of the file. */
  private rules(p: Part): Record<string, unknown> {
    if (!isObject(p.schema)) return {};
    let e = this.effective.get(p.schema);
    if (!e) {
      const draft = this.draft(p), old = draft <= 7 && typeof p.schema.$ref === 'string';
      e = Object.fromEntries(Object.entries(p.schema).filter(([k]) => means(k, draft) && (!old || k === '$ref' || !RULES.has(k))));
      // Only OpenAPI 3.0 has "nullable". It adds null to the type beside it, and has no effect without one.
      if (draft === 3 && e.nullable === true && typeof e.type === 'string') e.type = [e.type, 'null'];
      this.effective.set(p.schema, e);
    }
    return e;
  }
  /** What a reference means. */
  private meant(p: Part, key: string, reference: string): Target {
    if (key === '$recursiveRef' && reference !== '#') throw new Blocked('bad-reference', `"$recursiveRef" can only be "#", not "${reference}"`);
    return key === '$ref' ? this.sources.target(p.place, p.pointer, reference) : this.sources.moving(p.place, p.pointer, reference);
  }
  private follow(p: Part, key: string): Part | undefined {
    const reference = this.rules(p)[key];
    if (typeof reference !== 'string') return undefined;
    try { const t = this.meant(p, key, reference); return { schema: t.value, place: t.place, pointer: t.pointer }; } catch (e) { if (e instanceof Blocked) return undefined; throw e; }
  }
  /** Two schemas say the same. References are compared by what they lead to, because the same text can mean something else at another place. */
  private alike(p: Part, q: Part): boolean {
    if (p.mixed || q.mixed) return keyOf([p]) === keyOf([q]);
    const to = (p: Part, at: string, k: string, x: string) => { try { const t = this.meant({ ...p, pointer: p.pointer + at }, k, x); return `${t.place}#${t.pointer}`; } catch (e) { if (e instanceof Blocked) return undefined; throw e; } };
    const equal = (a: unknown, b: unknown, at: string): boolean => typeof a !== 'object' || typeof b !== 'object' || a === null || b === null ? a === b
      : Array.isArray(a) === Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => {
        const w = Object.hasOwn(b, k) ? (b as Record<string, unknown>)[k] : undefined;
        return REFERENCES.includes(k) && typeof v === 'string' && typeof w === 'string' ? ((t = to(p, at, k, v)) => t !== undefined && t === to(q, at, k, w))() : equal(v, w, at + step(k));
      });
    return equal(p.schema, q.schema, '');
  }
  private children(p: Part, key: string): Part[] {
    const list = this.rules(p)[key];
    if (!Array.isArray(list) || !list.length) throw new Blocked('not-a-schema', `"${key}" is not a list with something in it`);
    return list.map((schema, i) => ({ schema, place: p.place, pointer: `${p.pointer}/${key}/${i}`, way: p.way }));
  }

  /** The alternatives. If one of them was chosen, only that one, and null. */
  private options(p: Part, kind: 'oneOf' | 'anyOf'): Part[] {
    const all = this.children(p, kind), pick = this.picked[`${p.place}#${p.pointer}/${kind}`];
    if (pick === undefined) return all;
    const left = all.filter(o => !this.isNull([o]));
    return left[pick] ? all.filter(o => o === left[pick] || !left.includes(o)) : all;
  }

  /** If null is allowed. Nothing if the schema does not mention it. */
  private allowsNull(parts: Part[], seen: string[] = []): boolean | undefined {
    const all = parts.map((p): boolean | undefined => {
      const some = (list: Part[][]) => { const r = list.map(o => this.allowsNull(o, seen)); return r.includes(true) ? true : r.every(x => x === false) ? false : undefined; };
      if (p.mixed) return some(p.mixed);
      const key = `${p.place}#${p.pointer}`, s = this.rules(p);
      if (p.schema === false) return false;
      if (seen.includes(key)) return undefined;
      const inner = [...seen, key], found: (boolean | undefined)[] = [];
      if (s.type !== undefined) found.push([s.type].flat().includes('null'));
      if (Array.isArray(s.enum)) found.push(s.enum.includes(null));
      if ('const' in s) found.push(s.const === null);
      for (const k of REFERENCES) { const target = this.follow(p, k); if (target) found.push(this.allowsNull([target], inner)); }
      if (Array.isArray(s.allOf)) found.push(this.allowsNull(this.children(p, 'allOf'), inner));
      for (const k of ['oneOf', 'anyOf'] as const) if (Array.isArray(s[k]) && s[k].length) { const r = this.options(p, k).map(o => this.allowsNull([o], inner)); found.push(r.includes(true) ? true : r.every(x => x === false) ? false : undefined); }
      return found.includes(false) ? false : found.includes(true) ? true : undefined;
    });
    return all.includes(false) ? false : all.includes(true) ? true : undefined;
  }

  /** If null really fits, with every rule counted. Nothing if that is not certain. Without "exactly", "exactly one of" counts as "at least one of", which is how it is read. */
  private nullFits(parts: Part[], exactly: boolean, seen: string[] = []): boolean | undefined {
    const every = (all: (boolean | undefined)[]) => all.includes(false) ? false : all.includes(undefined) ? undefined : true, some = (all: (boolean | undefined)[]) => all.includes(true) ? true : all.includes(undefined) ? undefined : false;
    return every(parts.map(p => {
      if (p.mixed) return some(p.mixed.map(o => this.nullFits(o, exactly, seen)));
      const key = `${p.place}#${p.pointer}`, s = this.rules(p), inner = [...seen, key], fits = (o: Part) => this.nullFits([o], exactly, inner), under = (k: string) => fits({ schema: s[k], place: p.place, pointer: `${p.pointer}/${k}`, way: p.way });
      if (p.schema === false) return false;
      if (seen.includes(key)) return undefined;
      const all: (boolean | undefined)[] = [];
      if (s.type !== undefined) all.push([s.type].flat().includes('null'));
      if (Array.isArray(s.enum)) all.push(s.enum.includes(null));
      if ('const' in s) all.push(s.const === null);
      for (const k of REFERENCES) if (k in s) { const target = this.follow(p, k); all.push(target && fits(target)); }
      if (Array.isArray(s.allOf)) all.push(every(this.children(p, 'allOf').map(fits)));
      if (Array.isArray(s.anyOf)) all.push(some(this.children(p, 'anyOf').map(fits)));
      if (Array.isArray(s.oneOf)) { const each = this.children(p, 'oneOf').map(fits), yes = each.filter(Boolean).length; all.push(!exactly ? some(each) : yes > 1 ? false : each.includes(undefined) ? undefined : yes === 1); }
      if ('not' in s) { const no = under('not'); all.push(no === undefined ? undefined : !no); }
      if ('if' in s) { const is = under('if'), [yes, no] = ['then', 'else'].map(k => k in s ? under(k) : true); all.push(is === undefined ? yes === no ? yes : undefined : is ? yes : no); }
      return every(all);
    }));
  }

  /** The kinds of values that are allowed, other than null. Nothing if there is no restriction. "implied" also takes a keyword such as "properties" as a restriction. */
  private kinds(parts: Part[], implied: boolean, seen: string[] = []): Set<Kind> | undefined {
    const any = (list: Part[][], inner: string[]) => { const r = list.filter(o => !this.isNull(o)).map(o => this.kinds(o, implied, inner)); return r.some(x => !x) ? undefined : new Set(r.flatMap(x => [...x!])); };
    let result: Set<Kind> | undefined;
    for (const p of parts) {
      if (p.mixed) { result = both(result, any(p.mixed, seen)); continue; }
      const key = `${p.place}#${p.pointer}`, s = this.rules(p), inner = [...seen, key];
      if (seen.includes(key)) continue;
      if (s.type !== undefined) result = both(result, new Set([s.type].flat().flatMap(t => typeof t === 'string' && Object.hasOwn(KINDS, t) ? [KINDS[t]] : [])));
      const values = 'const' in s ? [s.const] : Array.isArray(s.enum) ? s.enum : undefined;
      if (values) result = both(result, new Set(values.flatMap(v => { const k = kindOfValue(v); return k === 'integer' && [s.type].flat().includes('number') ? ['decimal'] : k ?? []; })));
      for (const k of REFERENCES) { const target = this.follow(p, k); if (target) result = both(result, this.kinds([target], implied, inner)); }
      if (Array.isArray(s.allOf)) result = both(result, this.kinds(this.children(p, 'allOf'), implied, inner));
      for (const k of ['oneOf', 'anyOf'] as const) if (Array.isArray(s[k])) result = both(result, any(this.options(p, k).map(o => [o]), inner));
      if (implied && s.type === undefined && !values) { const about = new Set(Object.keys(s).flatMap(k => Object.hasOwn(ABOUT, k) ? [ABOUT[k]] : [])); if (about.size && !result) result = about; }
    }
    return result;
  }
  private isNull(o: Part[]): boolean {
    return o.length === 1 && !o[0].mixed && (() => { const s = this.rules(o[0]), t = REFERENCES.map(k => this.follow(o[0], k)).find(Boolean); return (s.type === 'null' || ('const' in s && s.const === null) || (Array.isArray(s.enum) && s.enum.length === 1 && s.enum[0] === null)) || (t !== undefined && t.pointer !== o[0].pointer && !REFERENCES.some(k => k in this.rules(t)) && this.isNull([t])); })();
  }
  private title(o: Part[]): string {
    const p = o[0], s = p && isObject(p.schema) ? p.schema : {};
    if (typeof s.title === 'string' && s.title.trim()) return s.title.trim();
    const ref = REFERENCES.map(k => s[k]).find(x => typeof x === 'string') as string | undefined;
    if (ref !== undefined) return ref.split(/[/#]/).filter(Boolean).at(-1) ?? ref;
    const own = isObject(s.properties) ? Object.keys(s.properties) : strings(s.required);
    return own?.length ? `with ${own.slice(0, 4).join(', ')}${own.length > 4 ? ' and more' : ''}` : 'const' in s ? JSON.stringify(s.const) : s.type !== undefined ? [s.type].flat().join(' or ') : 'another form';
  }

  // ---- collecting ----

  private flatten(parts: Part[], w: Where): Flat {
    const flat: Flat = { looks: [], alternatives: [], remarks: {} }, open = [...parts], followed = new Map<string, Set<string>>(), leads = (from: string, to: string, seen = new Set<string>()): boolean => from === to || (!seen.has(from) && Boolean(seen.add(from)) && [...followed.get(from) ?? []].some(x => leads(x, to, seen)));
    // Where each part comes from: the reference that led to it, or itself.
    const from = new Map(parts.map(p => [p, `${p.place}#${p.pointer}`]));
    for (let p = open.shift(); p; p = open.shift()) {
      const place = this.at(p, w.label, w.udm);
      if (p.mixed) { flat.alternatives.push({ kind: 'anyOf', options: p.mixed, place, ...p.cases && { cases: p.cases } }); continue; }
      if (p.schema === true) { this.report.preserved++; continue; }
      if (p.schema === false) throw new Blocked('nothing', 'Nothing is allowed here, so there is nothing to map');
      if (!isObject(p.schema)) throw new Blocked('not-a-schema', 'This is not a schema');
      const look = this.report.look(p.schema, place), schema = this.rules(p), draft = this.draft(p), first = parts.includes(p);
      look.skip(...LISTS, ...NAMES);
      if (this.sources.areaOf(p.place, p.pointer).pointer === p.pointer) look.skip('$schema');
      for (const k of ['$id', 'id']) if (look.get(k) !== undefined) {
        const own = look.get(k);
        if (typeof own !== 'string') continue;
        if (own.startsWith('#')) look.skip(k);
        else look.note(k, 'lost', 'address', 'UDM does not keep the address of a schema', false);
      }
      for (const k of Object.keys(p.schema)) if (!Object.hasOwn(schema, k)) {
        if (!means(k, draft)) look.note(k, 'lost', 'other-draft', `"${k}" means nothing in ${draft < 4 ? 'this version of OpenAPI' : 'this draft'}`, false);
        else look.note(k, 'lost', 'beside-ref', `"${k}" beside "$ref" does not count in this draft`, false);
      }
      if (draft === 3 && 'nullable' in schema) {
        const without = schema.nullable !== true ? undefined : !Array.isArray(schema.type) ? 'there is no type beside it' : Array.isArray(schema.enum) && !schema.enum.includes(null) ? 'null is not among the allowed values' : undefined;
        if (without) look.note('nullable', 'lost', 'nullable', `"nullable" has no effect in the source, because ${without}. So the result does not allow null because of it.`, true); else look.take('nullable');
      }
      // Other tools take it as in OpenAPI 3.0, so the author may have meant null.
      if (draft >= 4) look.note('nullable', 'lost', 'nullable', '"nullable" has no effect in this version of the format. So the result does not allow null because of it.', schema.nullable === true);
      if (this.openapi) {
        const by = isObject(schema.discriminator) ? schema.discriminator.propertyName : schema.discriminator, inside = 'oneOf' in schema || 'anyOf' in schema;
        const say = () => look.note('discriminator', 'lost', 'discriminator', inside ? `UDM cannot say which value of "${by}" belongs to which alternative` : `Its value of "${by}" says which other definition describes the rest of it. Here it only has its own fields.`, !inside);
        // A rule can still say it, and that is only known later.
        if (this.reading > 5 && typeof by === 'string') this.tags.push({ by, look, say }); else say();
        for (const k of OPENAPI_REMARKS) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
      }
      if (w.titled !== undefined && typeof schema.title === 'string' && schema.title.trim() === w.titled) look.take('title');
      if (first && w.field && this.reading > 4) this.remarks(look, schema, flat.remarks);
      for (const k of REMARKS) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
      for (const k of Object.keys(schema).filter(k => k.startsWith('x-'))) look.note(k, 'lost', 'extension', `"${k}" is an addition to the standard`, false);
      for (const k of look.rest().filter(k => ignored(k, draft))) look.note(k, 'lost', 'unknown-word', `"${k}" is not a word of JSON Schema, so it does not change which messages are allowed. UDM does not keep it.`, false);
      if (typeof schema.description === 'string') { if (first && flat.description === undefined) { flat.description = schema.description; look.take('description'); } else look.note('description', 'lost', 'inner-description', 'Only the description of the field itself is kept', false); }
      if ('allOf' in schema) { for (const c of this.children(p, 'allOf')) { open.push(c); from.set(c, from.get(p)!); } look.take('allOf'); }
      for (const kind of ['oneOf', 'anyOf'] as const) if (kind in schema) {
        const all = this.children(p, kind).map(o => [o]), left = all.filter(o => !this.isNull(o)), key = `${p.place}#${p.pointer}/${kind}`, pick = this.picked[key];
        look.take(kind);
        if (!left.length) throw new Blocked('only-null', 'Only null is allowed here');
        if (left.length === 1) { open.push(...left[0]); from.set(left[0][0], from.get(p)!); }
        else if (pick !== undefined && left[pick]) {
          this.report.note({ outcome: 'approximated', code: 'one-alternative', text: `Only the alternative "${this.title(left[pick])}" was taken over`, significant: true, alternatives: { key, options: left.map(o => this.title(o)), picked: pick }, ...place });
          open.push(...left[pick]); from.set(left[pick][0], from.get(p)!);
        } else { const tag = this.openapi && this.reading > 5 ? this.discriminator(p, schema, left) : undefined; flat.alternatives.push({ kind, options: left, key, place, ...tag && { tag }, ...p.apart && { cases: left.map(o => this.title(o)) } }); }
      }
      flat.looks.push({ look, schema, part: p });
      for (const k of REFERENCES) {
      if (!(k in schema)) continue;
      if (typeof schema[k] !== 'string') throw new Blocked('bad-reference', `"${k}" is not a text`);
      const target = this.meant(p, k, schema[k]), key = `${target.place}#${target.pointer}`, way = p.way ?? [], owner = from.get(p)!;
      look.take(k);
      // A reference alone stays a reference. With other rules beside it, what it leads to is copied.
      // A format says something about a text or a number, so it is a rule beside such a type, and nothing beside an object or a list.
      const known = this.reading > 4 && 'format' in schema, whole = known && isObject(target.value) && (['object', 'array'].includes(target.value.type as string) || 'properties' in target.value);
      const alone = !w.copy && !flat.ref && !flat.alternatives.length && open.every(o => !o.mixed && isObject(o.schema) && !says(this.rules(o))) && flat.looks.every(l => l.look.rest().every(k => !RULES.has(k) && !(k === 'format' && known && !whole)));
      if (alone) { if (whole) look.note('format', 'lost', 'no-effect', '"format" has no effect on an object or a list', false); flat.ref = target; continue; }
      // The rules of one value lead back to themselves, or something is copied into itself again and again.
      if (leads(key, owner) || way.filter(k => k === key).length >= AGAIN) throw new Blocked('circle', 'It is made of itself, so it has no end');
      const there = [...followed.values()].some(all => all.has(key));
      followed.set(owner, new Set([...followed.get(owner) ?? [], key]));
      // Reached in two ways, it says the same twice.
      if (there) continue;
      this.report.note({ outcome: 'lost', code: 'copied', text: `What "${nameAt(target)}" says is copied here, because there is more than the reference`, significant: false, ...place });
      const next: Part = { schema: target.value, place: target.place, pointer: target.pointer, way: [...way, key] };
      open.push(next); from.set(next, key);
      }
    }
    return flat;
  }

  /** Examples, "deprecated", "readOnly" and "writeOnly" of a field. */
  private remarks(look: Look, schema: Record<string, unknown>, out: Remarks) {
    const { examples: list, example: one } = schema, all = [...Array.isArray(list) ? list as unknown[] : [], ...this.openapi && 'example' in schema ? [one] : []];
    if (Array.isArray(list)) look.take('examples');
    if (this.openapi) look.take('example');
    const more = all.filter((x, i) => ![...out.examples ?? [], ...all.slice(0, i)].some(y => same(x, y)));
    if (more.length) out.examples = [...out.examples ?? [], ...more];
    if (typeof schema.deprecated === 'boolean') { look.take('deprecated'); if (schema.deprecated) out.deprecated = true; }
    // Of two that are different, the first one counts, and the other one is reported.
    for (const k of ['readOnly', 'writeOnly'] as const) if (schema[k] === true && (out.access ?? k) === k) { look.take(k); out.access = k; }
  }

  // ---- deciding ----

  /** Something that contains itself refers to itself, instead of being copied without end. */
  private solve(parts: Part[], where: Where): Solved {
    const key = keyOf(parts), around = this.working.get(key);
    if (around?.flat && !where.copy) {
      if (!around.name) {
        const wanted = steps(around.where.path.replaceAll(ITEM, ' item')).at(-1)!;
        around.name = this.free(wanted);
        this.report.note({ outcome: 'approximated', code: 'recursive', text: `It contains itself, so it becomes a definition called "${around.name}"`, significant: false, ...this.at(parts[0].mixed ? { place: this.sources.main, pointer: '' } : parts[0], around.where.label, around.where.udm) });
      }
      const said = around.flat.looks.find(l => 'default' in l.schema);
      return { type: { ref: { definition: around.where.holder } }, limits: new Map(), nullable: this.allowsNull(parts) === true, any: false, description: around.flat.description, default: said?.schema.default };
    }
    if (around || where.copy) return this.decide(parts, where);
    const own: Working = { where, name: where.name };
    this.working.set(key, own);
    try { const r = this.decide(parts, where, own); return own.name ? { ...r, name: own.name } : r; } finally { this.working.delete(key); }
  }
  private free(wanted: string) { let name = wanted; for (let n = 2; this.names.has(name); n++) name = `${wanted} ${n}`; this.names.add(name); return name; }

  private decide(parts: Part[], where: Where, own?: Working): Solved { const { remarks, ...r } = this.decided(parts, where, own); return remarks && Object.keys(remarks).length ? { ...r, remarks } : r; }
  private decided(parts: Part[], where: Where, own?: Working): Solved {
    const w = { ...where, among: undefined, field: undefined }, flat = this.flatten(parts, where), nullable = this.allowsNull(parts), { description, remarks } = flat;
    if (own) own.flat = flat;
    this.own(w, flat);
    // For one of several kinds, this belongs to the whole value, which says it.
    if (nullable && where.udm?.element !== `opt ${where.path}`) {
      const [read, exact] = [false, true].map(e => this.nullFits(parts, e));
      if (read !== false && exact !== read) this.report.note({ outcome: 'approximated', code: 'null-twice', text: `${exact === false ? 'Null fits' : 'It is not certain that null does not fit'} more than one alternative, which "oneOf" forbids. UDM says that it can be null.`, significant: true, ...this.at(parts.find(p => !p.mixed) ?? flat.looks[0]?.part ?? { place: this.sources.main, pointer: '' }, w.label, w.udm) });
    }
    if (flat.ref) return { type: { ref: { definition: this.definition(flat.ref) } }, limits: new Map(), nullable: nullable ?? !this.kinds(parts, true), any: ((k = this.kinds(parts, true)) => !k || ALL.every(x => k.has(x)))(), description, remarks, default: this.defaultOf(flat) };
    const note = (outcome: 'approximated' | 'lost', code: string, text: string, significant = true) => this.report.note({ outcome, code, text, significant, ...this.at(parts.find(p => !p.mixed) ?? flat.looks[0]?.part ?? { place: this.sources.main, pointer: '' }, w.label, w.udm) });
    let kinds = both(this.kinds(parts, false), w.base);
    if (!kinds) {
      kinds = this.kinds(parts, true);
      if (kinds && kinds.size > 1 && this.reading > 3) note('approximated', 'implied-type', `It does not say its type everywhere, so other values are allowed too. It is taken as ${[...kinds].map(k => WORDS[k]).join(' or ')}, because of its rules.`);
      else if (kinds && kinds.size > 1) throw new Blocked('no-type', `It does not say what it is, and has rules for ${[...kinds].map(k => k === 'decimal' ? 'numbers' : `${k}s`).join(' and ')}`);
      else if (kinds) note('approximated', 'implied-type', `It does not say its type, so other values are allowed too. It is taken as ${[...kinds][0] === 'decimal' ? 'a number' : `${/^[aeiou]/.test([...kinds][0]) ? 'an' : 'a'} ${[...kinds][0]}`}, because of its rules.`);
    }
    // An alternative that contradicts what is around it can never be used.
    if (kinds) for (const a of flat.alternatives) {
      const [left, never] = [true, false].map(ok => a.options.filter(o => (both(this.kinds(o, false), kinds)?.size !== 0) === ok));
      if (!left.length) throw contradiction();
      for (const o of never) this.report.note({ outcome: 'lost', code: 'impossible', text: `The alternative "${this.title(o)}" can never fit here`, significant: false, ...a.place });
      a.options = left;
    }
    // A pick can also be for one of several types.
    const typed = flat.looks.find(l => Array.isArray(l.schema.type) && l.schema.type.filter(t => t !== 'null').length > 1), typeKey = typed && `${typed.part.place}#${typed.part.pointer}/type`;
    for (const { look, schema } of flat.looks) if ('type' in schema) { if ([schema.type].flat().some(t => t !== 'null' && !(typeof t === 'string' && Object.hasOwn(KINDS, t)))) throw new Blocked('not-a-schema', `${JSON.stringify(schema.type)} is not a type`); look.take('type'); }
    if (kinds?.has('integer') && kinds.has('decimal')) kinds.delete('integer');
    if (kinds && !kinds.size) throw new Blocked(nullable ? 'only-null' : 'contradiction', nullable ? 'Only null is allowed here' : 'Its rules contradict each other, so nothing is allowed');
    const several = this.reading > 3 && kinds && kinds.size > 1 && (!typeKey || this.picked[typeKey] === undefined) ? this.several(kinds, flat, w) : undefined;
    if (several) return { type: { union: several }, limits: new Map(), nullable: nullable === true, any: false, description, remarks, default: this.defaultOf(flat) };
    const all = kinds && [...kinds];
    if (all && all.length > 1 && !ALL.every(k => kinds!.has(k)) && typeKey && !all.every(k => SIMPLE.includes(k))) {
      const pick = this.picked[typeKey], alternatives = { key: typeKey, options: all, picked: pick };
      if (pick === undefined || !all[pick]) throw new Blocked('several-kinds', `It can be ${all.join(' or ')}. A mapping could not say which of them it fills.`, alternatives);
      this.report.note({ outcome: 'approximated', code: 'one-alternative', text: `Only the alternative "${all[pick]}" was taken over`, significant: true, alternatives, ...this.at(typed!.part, w.label, w.udm) });
      kinds = new Set([all[pick]]);
    }
    const result = this.byKind(kinds, flat, w, note);
    const { limits } = result;
    for (const [low, high] of [['minLength', 'maxLength'], ['minimum', 'maximum']]) if (limits.has(low) && limits.has(high) && (limits.get(low) as number) > (limits.get(high) as number)) throw contradiction();
    if (nothingBetween(boundOf(limits, true), boundOf(limits, false))) throw contradiction();
    if ('array' in result.type && (result.type.array.minItems ?? 0) > (result.type.array.maxItems ?? Infinity)) throw contradiction();
    return { ...result, nullable: nullable === true || (nullable === undefined && !kinds), any: 'builtin' in result.type && result.type.builtin === 'any' && !limits.has('enum') && (!kinds || ALL.every(k => kinds.has(k)) || nullable === true), description, remarks, default: this.defaultOf(flat) };
  }

  private byKind(given: Set<Kind> | undefined, flat: Flat, w: Where, note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void): { type: Type; limits: Limits } {
    // Everything, said with alternatives that can each be anything: this is no choice.
    const kinds = this.reading > 3 && given && ALL.every(k => given.has(k)) && flat.alternatives.length ? undefined : given;
    // For several kinds from the same rules, this is said once, after all of them.
    const done = () => { if (!w.among) this.unsupported(flat); };
    const only = kinds?.size === 1 ? [...kinds][0] : undefined;
    // OpenAPI has formats for numbers too.
    let float = false, format: string | undefined;
    if (this.openapi && (only === 'integer' || only === 'decimal')) for (const { look, schema } of flat.looks) {
      if (only === 'decimal' && (schema.format === 'float' || schema.format === 'double')) { float = true; look.take('format'); } else if (typeof schema.format === 'string' && this.reading < 5) look.note('format', 'lost', 'format', `UDM has no format "${schema.format}"`, false);
    }
    // Beside a text, a format is one of the text.
    if (this.reading > 4 && (only === 'integer' || only === 'decimal') && !w.among?.has('string')) for (const l of flat.looks) format = this.format(l, format);
    if (only) this.withoutEffect(flat, only, w.among);
    if (only === 'object') {
      const each = this.reading > 3 ? this.reusable(flat) : undefined;
      if (each) { const [a] = flat.alternatives, all = this.kindsOf(w); for (const o of each) this.addKind(all, w, this.caseName(a, o) ?? this.kindName(o, 'object'), o, x => this.solve(o, x)); done(); return { type: { union: { kind: a.kind, options: all.options } }, limits: new Map() }; }
      const f = this.fields(flat, w, note);
      done();
      return { type: { object: this.object(f, w) }, limits: new Map() };
    }
    if (only === 'array') { const r = this.list(flat, w, note); done(); return r; }
    const mixed = kinds && !only;
    if (kinds && [...kinds].some(k => !SIMPLE.includes(k)) && !ALL.every(k => kinds.has(k))) this.refuse(flat, `It can be ${[...kinds].join(' or ')}. A mapping could not say which of them it fills.`);
    if (mixed && !ALL.every(k => kinds.has(k)) && !flat.alternatives.length && !flat.looks.some(l => 'enum' in l.schema)) note('approximated', 'several-types', `It can be ${[...kinds].join(' or ')}. UDM has only "any" for this.`);
    if (kinds && ALL.every(k => kinds.has(k)) && flat.alternatives.length) this.refuse(flat, 'Its alternatives allow different kinds of values');
    let r: { type: Type; limits: Limits } = { type: { builtin: float ? 'float' : only ?? 'any' }, limits: this.limits(flat, only, note, float) };
    if (only === 'string') ({ type: r.type, format } = this.text(flat));
    if (format !== undefined) r.limits.set('format', format);
    for (const a of flat.alternatives) {
      const next = this.oneOfSimple(a, { ...w, base: kinds }), other = next.limits.get('format');
      if (other !== undefined && other !== (r.limits.get('format') ?? other)) note('lost', 'format', `There is more than one format here. "${String(other)}" is not kept.`, false);
      r = this.together(r, next);
    }
    done();
    return r;
  }
  /** A rule for another kind of value has no effect on this one. */
  private withoutEffect(flat: Flat, only: Kind, among?: Set<Kind>) {
    for (const { look, schema } of flat.looks) for (const k of Object.keys(schema)) if (Object.hasOwn(ABOUT, k) && !(among && [...among].some(x => ABOUT[k] === (x === 'integer' ? 'decimal' : x))) && ABOUT[k] !== (only === 'integer' ? 'decimal' : only)) look.note(k, 'lost', 'no-effect', `"${k}" has no effect on ${/^[aeiou]/.test(only) ? 'an' : 'a'} ${only}`, false);
  }

  // ---- values of several kinds ----

  private kindsOf(w: Where) { return { options: [] as Union['options'], names: new Set<string>(), depth: this.deeper(w) }; }
  /** What one kind is called: its title, the definition that it refers to, or what it is. */
  private kindName(o: Part[], kind: Kind): string {
    const s = o.length === 1 && isObject(o[0].schema) ? o[0].schema : {}, title = typeof s.title === 'string' ? s.title.trim() : '';
    if (title && title.length <= 40) return title;
    const to = o.length === 1 && !o[0].mixed ? REFERENCES.map(k => this.follow(o[0], k)).find(Boolean) : undefined;
    return to ? nameAt({ place: to.place, pointer: to.pointer, value: to.schema }) : WORDS[kind];
  }
  /** An object without a name of its own is called as the value that it belongs to. */
  private caseName(a: OneOf, o: Part[]) { return a.cases && this.kindName(o, 'object') === WORDS.object ? a.cases[a.options.indexOf(o)] : undefined; }
  private addKind(all: ReturnType<Reader['kindsOf']>, w: Where, wanted: string, parts: Part[], make: (inner: Where) => { type: Type; limits: Limits; name?: string; description?: string; default?: unknown }) {
    let name = wanted;
    for (let n = 2; all.names.has(name); n++) name = `${wanted} ${n}`;
    all.names.add(name);
    const path = w.path + step(name), id = `opt ${path}`, udm = { definition: w.holder, element: id }, label = `${w.label} / (as ${name})`, option: Union['options'][number] = { id, name, type: { builtin: 'any' } };
    const place = this.at(parts.find(p => !p.mixed) ?? { place: this.sources.main, pointer: '' }, label, udm), lost = (code: string, text: string) => this.report.note({ outcome: 'lost', code, text, significant: false, ...place });
    all.options.push(option);
    this.report.field(); this.report.preserved++;
    this.origins.link(id, placesOf(parts));
    this.kindPlaces.set(id, new Set(placesOf(parts).map(p => `${p.file}#${p.pointer}`)));
    this.report.attempt(place, () => {
      const inner: Where = { titled: name, label, path, holder: `def ${path}`, udm, depth: all.depth }, index = this.definitions.length, r = make(inner);
      option.type = this.use({ nullable: false, any: false, ...r }, inner, index, parts);
      if (r.description !== undefined && !this.describe(option.type, inner, r.description)) lost('kind-description', 'UDM has no description of one of several kinds');
      if (r.default !== undefined) lost('type-default', 'UDM has a default only for a field');
    });
  }
  /**
   * One type for each kind of value. A choice of the source stays the choice that it is: "exactly one" or "at least one".
   * Alternatives of the same kind are one type together, so that a field that they share is there once.
   */
  private several(kinds: Set<Kind>, flat: Flat, w: Where): Union | undefined {
    const every = ALL.every(k => kinds.has(k)), of = (o: Part[]) => { const k = this.kinds(o, false) ?? this.kinds(o, true); return k && new Set([...k].map(x => x === 'integer' && kinds.has('decimal') ? 'decimal' as const : x)); };
    // Something that can be anything says nothing about the kinds.
    if (every && !flat.looks.some(l => Object.keys(l.schema).some(k => Object.hasOwn(ABOUT, k))) && !flat.alternatives.some(a => a.options.every(o => { const k = of(o); return k && !ALL.every(x => k.has(x)); }))) return undefined;
    const all = this.kindsOf(w), [a, more] = flat.alternatives;
    const around = Boolean(more) || flat.looks.some(l => Object.keys(l.schema).some(k => RULES.has(k) && !['type', 'allOf', 'oneOf', 'anyOf', ...REFERENCES].includes(k))) || Boolean(a?.options.some(o => { const k = of(o); return !k || [...k].some(x => !kinds.has(x)); }));
    if (!a || around) this.byRules(all, kinds, flat, w); else this.byAlternatives(all, a, of, w, flat);
    for (const { look, schema } of flat.looks) for (const k of Object.keys(schema)) if (Object.hasOwn(ABOUT, k) && !kinds.has(ABOUT[k]) && !(ABOUT[k] === 'decimal' && kinds.has('integer'))) look.note(k, 'lost', 'no-effect', `"${k}" has no effect on these kinds of value`, false);
    this.unsupported(flat);
    // What was made here from the versions of one field is no choice of the source.
    return { kind: !a || around || (!a.key && new Set(a.options.flatMap(o => [...of(o)!])).size === a.options.flatMap(o => [...of(o)!]).length) ? 'types' : a.kind, options: all.options };
  }
  /** The same rules for every kind. Each rule counts only for the kind that it is about. */
  private byRules(all: ReturnType<Reader['kindsOf']>, kinds: Set<Kind>, flat: Flat, w: Where) {
    for (const k of kinds) this.addKind(all, w, WORDS[k], flat.looks.map(l => l.part), x => { const inner = { ...x, among: kinds }, own = this.only(flat, k); this.own(inner, own); return this.byKind(new Set([k]), own, inner, this.noteAt(flat, inner)); });
  }
  private byAlternatives(all: ReturnType<Reader['kindsOf']>, a: OneOf, of: (o: Part[]) => Set<Kind> | undefined, w: Where, around: Flat) {
    const members = new Map<Kind, Part[][]>(), done = new Set<Kind>();
    for (const o of a.options) for (const k of of(o)!) members.set(k, [...members.get(k) ?? [], o]);
    for (const o of a.options) {
      const own = [...of(o)!], alone = own.every(k => members.get(k)!.length === 1);
      if (alone && own.length > 1 && !this.refersOnly(o)) {
        const w2: Where = { ...w }, f = this.flatten(o, w2), kinds = new Set(own);
        // It says several kinds itself, so these are kinds of the whole.
        if (f.alternatives.length === 1 && !f.looks.some(l => Object.keys(l.schema).some(k => RULES.has(k) && !['type', 'allOf', 'oneOf', 'anyOf', ...REFERENCES].includes(k)))) this.byAlternatives(all, { ...f.alternatives[0], options: f.alternatives[0].options }, of, w, f); else this.byRules(all, kinds, f, w);
        for (const { look } of f.looks) { look.take('type'); look.note('default', 'lost', 'type-default', 'UDM has a default only for a field', false); look.note('description', 'lost', 'kind-description', 'UDM has no description of one of several kinds', false); }
        this.unsupported(f);
        continue;
      }
      if (alone) { this.addKind(all, w, this.kindName(o, own[0]), o, x => this.solve(o, x)); continue; }
      for (const k of own) {
        if (done.has(k)) continue;
        done.add(k);
        const same = members.get(k)!, flat: Flat = { looks: [], alternatives: [{ ...a, options: same }], remarks: {} }, each = k === 'object' ? this.reusable(flat) : undefined;
        if (each) { for (const o of each) this.addKind(all, w, this.caseName(a, o) ?? this.kindName(o, k), o, x => this.solve(o, x)); continue; }
        this.addKind(all, w, WORDS[k], same.flat(), x => same.length === 1 && of(same[0])!.size === 1 ? this.solve(same[0], x) : (this.own(x, around), this.byKind(new Set([k]), flat, x, this.noteAt(flat, x))));
      }
    }
  }
  private noteAt(flat: Flat, w: Where) { return (outcome: 'approximated' | 'lost', code: string, text: string, significant = true) => this.report.note({ outcome, code, text, significant, ...this.at(flat.looks[0]?.part ?? flat.alternatives[0]?.options[0].find(p => !p.mixed) ?? { place: this.sources.main, pointer: '' }, w.label, w.udm) }); }
  /** Without the alternatives that are never of this kind. */
  private only(flat: Flat, kind: Kind): Flat {
    if (this.reading < 4) return flat;
    return { ...flat, alternatives: flat.alternatives.map(a => ({ ...a, options: a.options.filter(o => { const k = this.kinds(o, false) ?? this.kinds(o, true); return !k || k.has(kind) || (kind === 'decimal' && k.has('integer')); }) })).filter(a => a.options.length) };
  }
  /** It says nothing but which definition it is. */
  private refersOnly(o: Part[]) { return o.length === 1 && !o[0].mixed && (() => { const said = Object.keys(this.rules(o[0])).filter(k => RULES.has(k)); return said.length === 1 && REFERENCES.includes(said[0]); })(); }
  /**
   * Alternatives that are definitions of their own, with no field that two of them have. Each stays the definition that it
   * is, because there is nothing to map only once. If there are very many, a field that only some of them share is no reason
   * against it: one object with hundreds of unrelated fields would help nobody.
   */
  private reusable(flat: Flat): Part[][] | undefined {
    const [a, more] = flat.alternatives;
    // The value of another field says which one it is, so nobody has to find that out from the fields.
    if (a?.cases && !more && !flat.looks.some(l => Object.keys(l.schema).some(k => RULES.has(k) && !['type', 'oneOf', 'anyOf'].includes(k)))) return a.options;
    if (!a || more || a.options.length < 2 || !a.options.every(o => this.refersOnly(o)) || flat.looks.some(l => Object.keys(l.schema).some(k => RULES.has(k) && !['type', 'allOf', 'oneOf', 'anyOf', ...REFERENCES].includes(k)))) return undefined;
    const to = a.options.map(o => REFERENCES.map(k => this.follow(o[0], k)).find(Boolean)), keys = to.map(t => t && `${t.place}#${t.pointer}`), names = to.map(t => t ? this.fieldNames([t]) : new Set<string>()), times = new Map<string, number>();
    if (keys.includes(undefined) || new Set(keys).size < keys.length) return undefined;
    for (const n of names) for (const x of n) times.set(x, (times.get(x) ?? 0) + 1);
    return [...times.values()].every(n => a.options.length > 20 ? n < a.options.length : n === 1) ? a.options : undefined;
  }
  /** The names of all fields that are described somewhere in it. */
  private fieldNames(parts: Part[], seen = new Set<string>()): Set<string> {
    const out = new Set<string>();
    for (const p of parts) {
      const key = `${p.place}#${p.pointer}`, s = this.rules(p);
      if (seen.has(key)) continue;
      seen.add(key);
      if (isObject(s.properties)) Object.keys(s.properties).forEach(n => out.add(n));
      const inner = [...REFERENCES.flatMap(k => this.follow(p, k) ?? []), ...(['allOf', 'oneOf', 'anyOf'] as const).flatMap(k => Array.isArray(s[k]) && s[k].length ? this.children(p, k) : [])];
      this.fieldNames(inner, seen).forEach(n => out.add(n));
    }
    return out;
  }
  private refuse(flat: Flat, text: string): never {
    const a = flat.alternatives.find(a => a.key);
    throw new Blocked('several-kinds', text, a && { key: a.key!, options: a.options.map(o => this.title(o)) });
  }
  /** With "names", a "not" that only forbids fields waits: a rule by a value can still say it. */
  private unsupported(flat: Flat, names = false) { for (const { look, schema } of flat.looks) for (const k of CANNOT) if (k in schema && !(names && k === 'not' && this.forbidden(schema.not))) { if ((k === 'uniqueItems' || k === 'readOnly' || k === 'writeOnly') && schema[k] === false) look.take(k); else look.note(k, 'lost', `no-${k}`, `UDM cannot say "${k}"`, true); } }

  /** A number below this word that JavaScript cannot hold as it is written. */
  private inexact(part: Part, k: string) { return [...this.sources.placed.get(part.place)?.parsed.inexact ?? []].find(([p]) => p === `${part.pointer}/${k}` || p.startsWith(`${part.pointer}/${k}/`))?.[1]; }
  private defaultOf(flat: Flat): unknown {
    let found: unknown;
    for (const { look, schema, part } of flat.looks) if ('default' in schema) { if (found === undefined) { found = schema.default; const long = this.inexact(part, 'default'); if (long) look.note('default', 'approximated', 'number', `${long} is too long for an exact number here`, true); else look.skip('default'); } else look.note('default', 'lost', 'second-default', 'There is more than one default', false); }
    return found;
  }

  // ---- simple values ----

  /** A format that no type stands for. It is a remark: nobody has to check it. */
  private format({ look, schema }: { look: Look; schema: Record<string, unknown> }, now: string | undefined): string | undefined {
    if (typeof schema.format !== 'string' || !schema.format.trim() || !look.rest().includes('format')) return now;
    if (now !== undefined && now !== schema.format) { look.note('format', 'lost', 'format', `There is more than one format here. "${schema.format}" is not kept.`, false); return now; }
    look.take('format');
    return schema.format;
  }
  private text(flat: Flat): { type: Type; format?: string } {
    let type = 'string', format: string | undefined;
    const formats = this.openapi ? OPENAPI_FORMATS : FORMATS;
    for (const { look, schema } of flat.looks) {
      if (typeof schema.format === 'string') { if (Object.hasOwn(formats, schema.format) && (type === 'string' || type === formats[schema.format])) { type = formats[schema.format]; look.take('format'); } else if (this.reading > 4 && !Object.hasOwn(formats, schema.format)) format = this.format({ look, schema }, format); else look.note('format', 'lost', 'format', `UDM has no format "${schema.format}"`, false); }
      if (schema.contentEncoding === 'base64' && type === 'string') { type = 'binary'; look.take('contentEncoding'); } else look.note('contentEncoding', 'lost', 'encoding', 'UDM has only base64 for this', false);
    }
    return { type: { builtin: type }, format };
  }

  private limits(flat: Flat, only: Kind | undefined, note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void, float = false): Limits {
    const out: Limits = new Map(), stricter = (kind: string, v: number, low: boolean) => { const now = out.get(kind) as number | undefined; out.set(kind, now === undefined ? v : low ? Math.max(now, v) : Math.min(now, v)); };
    for (const { look, schema, part } of flat.looks) {
      const exact = (k: string) => { const at = this.inexact(part, k); if (at) note('approximated', 'number', `${at} is too long for an exact number here`); };
      const values = 'const' in schema ? [schema.const] : 'enum' in schema ? schema.enum : undefined;
      if (values !== undefined) {
        if (!Array.isArray(values)) throw new Blocked('not-a-schema', '"enum" is not a list');
        if ('const' in schema && Array.isArray(schema.enum) && !schema.enum.some(v => same(v, schema.const))) throw contradiction();
        exact('enum'); exact('const');
        const fit = values.filter(v => v !== null && (!only || kindOfValue(v) === only || (only === 'decimal' && kindOfValue(v) === 'integer'))), now = out.get('enum') as unknown[] | undefined, next = now ? now.filter(v => fit.some(x => same(x, v))) : fit.filter((v, i) => fit.findIndex(x => same(x, v)) === i);
        if (!next.length) throw contradiction();
        if (next.some(v => typeof v === 'object')) throw new Blocked('not-yet', 'The allowed values are objects or lists');
        out.set('enum', next); look.take('enum', 'const');
      }
      if (!only) { for (const k of Object.keys(ABOUT)) if (k in schema) look.note(k, 'lost', 'limit-of-any', `"${k}" cannot be kept, because the type becomes "any"`, true); continue; }
      const number = (k: string, ok: (x: unknown) => x is number) => { if (!(k in schema)) return undefined; const v = schema[k]; if (!ok(v)) { look.note(k, 'lost', 'bad-limit', `"${k}" is not valid`, true); return undefined; } exact(k); return v; };
      if (only === 'string') {
        const low = number('minLength', isCount), high = number('maxLength', isCount);
        if (low !== undefined) { stricter('minLength', low, true); look.take('minLength'); }
        if (high !== undefined) { stricter('maxLength', high, false); look.take('maxLength'); }
        if ('pattern' in schema) {
          const p = typeof schema.pattern === 'string' ? fromJson(schema.pattern) : undefined;
          if (p === undefined) look.note('pattern', 'lost', 'bad-pattern', 'The pattern is not valid', true);
          else if (out.has('pattern') && out.get('pattern') !== p) look.note('pattern', 'lost', 'second-pattern', 'UDM has only one pattern for a value', true);
          else { out.set('pattern', p); look.take('pattern'); }
        }
      }
      if (only === 'integer' || only === 'decimal') for (const [k, x, low] of [['minimum', 'exclusiveMinimum', true], ['maximum', 'exclusiveMaximum', false]] as const) {
        const draft4 = this.draft(part) <= 4, limit = number(k, isNumber), without = draft4 ? schema[x] === true ? limit : undefined : number(x, isNumber);
        if (draft4 && typeof schema[x] === 'boolean' && (limit !== undefined || !schema[x])) look.skip(x);
        if (limit !== undefined && !(draft4 && without !== undefined)) { stricter(k, only === 'integer' ? low ? Math.ceil(limit) : Math.floor(limit) : limit, low); look.take(k); }
        if (without === undefined) continue;
        if (only === 'integer') { const n = nextWhole(without, low); if (n === undefined) note('approximated', 'number', `The whole number after ${without} is too long for an exact number here`); stricter(k, n ?? without, low); look.take(k, x); continue; }
        if (this.reading > 4) { stricter(x, without, low); if (draft4) look.take(k, x); else look.take(x); continue; }
        const before = out.get(k) as number | undefined;
        stricter(k, without, low); look.skip(k, x);
        // The exact number itself is allowed by the result, unless another limit is stricter.
        if (before === undefined || (low ? without >= before : without <= before)) note('approximated', 'exclusive', `It has to be ${low ? 'more' : 'less'} than ${without}. UDM also allows ${without}.`);
      }
      // A step of 0.01 and "two digits after the point" are the same for exact numbers, and for no other step and no other type.
      if (this.reading > 4 && (only === 'integer' || only === 'decimal')) {
        const digits = this.inexact(part, 'multipleOf') ? undefined : digitsOfStep(schema.multipleOf);
        if (digits !== undefined && !float) { look.take('multipleOf'); if (only === 'decimal') stricter('fractionDigits', digits, false); }
      }
    }
    return out;
  }

  /** Two sets of rules that both have to hold. */
  private together(a: { type: Type; limits: Limits }, b: { type: Type; limits: Limits }): { type: Type; limits: Limits } {
    const [x, y] = [a, b].map(r => 'builtin' in r.type ? r.type.builtin : 'any'), limits: Limits = new Map(a.limits);
    for (const [k, v] of b.limits) {
      const now = limits.get(k);
      limits.set(k, now === undefined ? v : k === 'enum' ? (now as unknown[]).filter(i => (v as unknown[]).some(j => same(i, j))) : typeof now === 'number' ? tighter(k, now, v as number) ?? now : now);
    }
    if (limits.has('enum') && !(limits.get('enum') as unknown[]).length) throw contradiction();
    return { type: { builtin: x === 'any' || (x === 'decimal' && y === 'integer') || (x === 'string' && y !== 'any') ? y : x }, limits };
  }

  private oneOfSimple(a: OneOf, w: Where): { type: Type; limits: Limits } {
    // With something in it that can be anything, the whole can be anything.
    if (!w.base || ALL.every(k => w.base!.has(k))) {
      this.report.note({ outcome: 'approximated', code: a.kind, text: `${a.kind === 'oneOf' ? 'Exactly one' : 'At least one'} of these has to fit, and one of them can be anything: ${this.titles(a)}`, significant: true, ...a.place });
      return { type: { builtin: 'any' }, limits: new Map() };
    }
    const all = a.options.map(o => this.solve(o, { ...w, copy: true })), types = [...new Set(all.map(r => 'builtin' in r.type ? r.type.builtin : 'any'))];
    const builtin = types.length === 1 ? types[0] : types.every(t => t === 'integer' || t === 'decimal') ? 'decimal' : 'any';
    const only = (r: Solved) => [...r.limits.keys()].every(k => k === 'enum' || k === 'format'), values = all.map(r => only(r) ? r.limits.get('enum') as unknown[] | undefined : undefined), list = values.every(Boolean) ? values.flatMap(v => v!) : undefined, distinct = list?.filter((v, i) => list.findIndex(x => same(x, v)) === i);
    // Several lists of allowed values are one longer list.
    if (distinct && (a.kind === 'anyOf' || distinct.length === list!.length)) {
      const formats = new Set(all.map(r => r.limits.get('format'))), [format] = formats, limits: Limits = new Map([['enum', distinct]]);
      if (formats.size === 1 && format !== undefined) limits.set('format', format); else if (formats.size > 1) this.report.note({ outcome: 'lost', code: 'format', text: 'Only some of the alternatives have a format, or they have different ones', significant: false, ...a.place });
      return { type: { builtin }, limits };
    }
    const limits: Limits = distinct ? new Map([['enum', distinct]]) : new Map([...all[0].limits].filter(([k, v]) => all.every(r => same(r.limits.get(k), v))));
    if (all.length === 1) return { type: { builtin }, limits };
    this.report.note({ outcome: 'approximated', code: a.kind, text: `${a.kind === 'oneOf' ? 'Exactly one' : 'At least one'} of these has to fit: ${this.titles(a)}. ${builtin === 'any' ? 'UDM has only "any" for this.' : 'Only what they have in common is kept.'}`, significant: true, ...a.place });
    return { type: { builtin }, limits };
  }
  private titles(a: OneOf) { const all = a.options.map(o => this.title(o)); return all.length > 6 ? `${all.slice(0, 5).join('; ')} and ${all.length - 5} more` : all.join('; '); }

  // ---- lists ----

  private list(flat: Flat, w: Where, note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void): { type: Type; limits: Limits } {
    let min: number | undefined, max: number | undefined, unique = false;
    const items: Part[] = [], known: Part[][] = [];
    for (const { look, schema, part } of flat.looks) {
      const at = (key: string, schema: unknown): Part => ({ schema, place: part.place, pointer: `${part.pointer}/${key}`, way: part.way });
      for (const k of ['minItems', 'maxItems']) if (k in schema) {
        const v = schema[k];
        if (!isCount(v)) look.note(k, 'lost', 'bad-limit', `"${k}" is not valid`, true);
        else { look.take(k); if (k === 'minItems') min = Math.max(min ?? 0, v); else max = Math.min(max ?? Infinity, v); }
      }
      if (this.reading > 4 && schema.uniqueItems === true) { unique = true; look.take('uniqueItems'); }
      if ('enum' in schema || 'const' in schema) throw new Blocked('not-yet', 'The allowed values are objects or lists');
      const tuple = 'prefixItems' in schema ? 'prefixItems' : Array.isArray(schema.items) ? 'items' : undefined;
      if (!tuple) { if ('items' in schema) { look.take('items'); if (schema.items === false) { max = 0; continue; } items.push(at('items', schema.items)); } look.note('additionalItems', 'lost', 'no-effect', '"additionalItems" has no effect without a list of types', false); continue; }
      const rest = tuple === 'items' ? 'additionalItems' : 'items', places = (schema[tuple] as unknown[]).map((s, i) => at(`${tuple}/${i}`, s));
      look.take(tuple); look.skip(rest);
      if (schema[rest] === false) max = Math.min(max ?? Infinity, places.length);
      if (![...places, ...rest in schema && typeof schema[rest] === 'object' ? [at(rest, schema[rest])] : []].every(p => { const k = this.kinds([p], true); return k && [...k].every(x => SIMPLE.includes(x)); })) throw new Blocked('by-position', 'Each position of the list has its own type, and they are not all simple values');
      if (!(rest in schema) || schema[rest] === true) { note('approximated', 'by-position', `Each position has its own type (${places.length}), and more entries can be anything. UDM has one type for all.`); continue; }
      known.push([...places, ...rest in schema && schema[rest] !== false ? [at(rest, schema[rest])] : []]);
      note('approximated', 'by-position', `Each position has its own type (${places.length}). UDM has one type for all.`);
    }
    for (const k of known) items.push({ schema: undefined, place: this.sources.main, pointer: '', mixed: k.map(p => [p]) });
    ({ min, max, unique } = this.alternativesOfLists(flat, w, items, min, max, unique));
    const inner: Where = { ...w, path: w.path + ITEM, holder: `def ${w.path}${ITEM}`, depth: this.deeper(w), name: undefined }, index = this.definitions.length, r = items.length ? this.solve(items, inner) : undefined;
    const nulls = this.reading > 3 && r?.nullable && !r.any;
    if (r && r.nullable !== r.any && !nulls) note('lost', 'null-in-list', `The entries of the list ${r.nullable ? 'can' : 'cannot'} be null. UDM can only say this about a field.`);
    const entry = r ? this.use(r, inner, index, items) : { builtin: 'any' };
    if (r?.description !== undefined && !this.describe(entry, inner, r.description)) note('lost', 'item-description', 'UDM has no description of the entries of a list', false);
    if (r?.default !== undefined) note('lost', 'type-default', 'UDM has a default only for a field', false);
    return { type: { array: { items: entry, ...min !== undefined && { minItems: min }, ...max !== undefined && { maxItems: max }, ...nulls && { nullableItems: true }, ...unique && { uniqueItems: true } } }, limits: new Map() };
  }
  /** What several alternatives that are all lists have in common. */
  private alternativesOfLists(flat: Flat, w: Where, items: Part[], min: number | undefined, max: number | undefined, unique: boolean) {
    for (const a of flat.alternatives) {
      const all = a.options.map(o => { const f = this.only(this.flatten(o, { ...w, copy: true }), 'array'); this.own(w, f, true); return this.shapeOfList(f, w); });
      const lists = all.map(x => x.items);
      min = Math.max(min ?? 0, Math.min(...all.map(x => x.min ?? 0))) || min;
      if (all.every(x => x.unique)) unique = true;
      if (all.every(x => x.max !== undefined)) max = Math.min(max ?? Infinity, Math.max(...all.map(x => x.max!)));
      if (lists.every(l => l.length)) items.push(lists.every(l => l.length === lists[0].length && l.every((p, i) => this.alike(p, lists[0][i]))) ? { ...lists[0][0], also: lists.flat().slice(1) } : { schema: undefined, place: this.sources.main, pointer: '', mixed: lists });
      if (all.length > 1) this.report.note({ outcome: 'approximated', code: a.kind, text: `${a.kind === 'oneOf' ? 'Exactly one' : 'At least one'} of these has to fit: ${this.titles(a)}. Only what they have in common is kept.`, significant: true, ...a.place });
    }
    return { min, max, unique };
  }
  /** The entries and the limits of a list that is one of several alternatives. It can have alternatives of its own. */
  private shapeOfList(flat: Flat, w: Where): { items: Part[]; min?: number; max?: number; unique: boolean } {
    let min: number | undefined, max: number | undefined, unique = false;
    const items: Part[] = [];
    for (const { look, schema, part } of flat.looks) {
      look.take('type');
      if ('prefixItems' in schema || Array.isArray(schema.items)) throw new Blocked('by-position', 'Each position of the list has its own type');
      if (isCount(schema.minItems)) { min = Math.max(min ?? 0, schema.minItems); look.take('minItems'); }
      if (this.reading > 4 && schema.uniqueItems === true) { unique = true; look.take('uniqueItems'); }
      if (isCount(schema.maxItems)) { max = Math.min(max ?? Infinity, schema.maxItems); look.take('maxItems'); }
      if ('items' in schema) { look.take('items'); items.push({ schema: schema.items, place: part.place, pointer: `${part.pointer}/items`, way: part.way }); }
    }
    this.unsupported(flat);
    this.withoutEffect(flat, 'array');
    this.defaultOf(flat);
    return { items, ...this.alternativesOfLists(flat, w, items, min, max, unique) };
  }
  private deeper(w: Where) { if (w.depth >= LIMITS.depth) throw new Blocked('too-deep', `Types are inside each other more than ${LIMITS.depth} levels deep`); return w.depth + 1; }

  /** The type for one place. Limits, lists and objects need a definition, which belongs to this place only. */
  private use(r: Solved, w: Where, index: number, parts: Part[]): Type {
    if (!r.limits.size && !('object' in r.type) && !('array' in r.type) && !('union' in r.type)) return r.type;
    this.origins.link(w.holder, placesOf(parts));
    this.definitions.splice(index, 0, { id: w.holder, ...r.name !== undefined && { name: r.name }, type: r.type, ...r.limits.size && { constraints: [...r.limits].map(([kind, value]) => ({ kind, value })) } });
    return { ref: { definition: w.holder } };
  }

  /** A description of something that is no field. It belongs to the definition, if there is one for this place only. */
  private describe(t: Type, w: Where, text: string): boolean {
    const d = this.reading > 4 && 'ref' in t && t.ref.definition === w.holder && this.definitions.find(d => d.id === w.holder);
    if (d) d.description = text;
    return Boolean(d);
  }

  // ---- objects ----

  private fields(flat: Flat, w: Where, note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void): Fields {
    const f: Fields = { properties: new Map(), required: new Set(), composition: [], must: new Set(), dynamic: [] };
    if (this.reading < 3 && flat.looks.some(({ schema: s }) => (isObject(s.additionalProperties) && Object.keys(s.additionalProperties).length) || 'patternProperties' in s) && !flat.looks.some(({ schema: s }) => isObject(s.properties) && Object.keys(s.properties).length) && !flat.alternatives.length) throw new Blocked('free-keys', 'It only has fields with any name. This schema is read as it was imported, and then UDM had only fields with a fixed name.');
    for (const { look, schema, part } of flat.looks) {
      look.take('type');
      const values = 'const' in schema ? [schema.const] : schema.enum;
      if (values !== undefined) {
        const objects = Array.isArray(values) ? values.filter(isObject) : [];
        // The empty object is an object without fields. With any other value, UDM would say something else.
        if (objects.length !== 1 || Object.keys(objects[0]).length || flat.alternatives.length || flat.looks.some(l => isObject(l.schema.properties) && Object.keys(l.schema.properties).length)) throw new Blocked('not-yet', 'The allowed values are objects or lists');
        if (flat.looks.some(l => strings(l.schema.required)?.length)) throw contradiction();
        look.skip('enum', 'const'); note('approximated', 'only-empty', 'Only an empty object is allowed. UDM says that it has no fields, but not that there can be no others.');
      }
      if ('properties' in schema) {
        if (!isObject(schema.properties)) throw new Blocked('not-a-schema', '"properties" is not an object');
        // Something that is reached in two ways says the same twice.
        for (const [k, s] of Object.entries(schema.properties)) { const there = f.properties.get(k) ?? [], pointer = `${part.pointer}/properties${step(k)}`; if (!there.some(p => p.place === part.place && p.pointer === pointer)) f.properties.set(k, [...there, { schema: s, place: part.place, pointer, way: part.way }]); }
        look.skip('properties');
      }
      if ('required' in schema) {
        const r = strings(schema.required);
        if (!r) throw new Blocked('not-a-schema', '"required" is not a list of names');
        r.forEach(k => f.required.add(k)); look.take('required');
      }
      if (this.reading > 2 && 'patternProperties' in schema) this.patterns(f, look, schema, part, note);
      for (const k of ['additionalProperties', 'unevaluatedProperties']) if (k in schema) {
        const v = schema[k];
        if (v === true || (isObject(v) && !Object.keys(v).length)) look.take(k);
        else if (v === false) { look.skip(k); this.close(look, k); }
        else if (this.reading > 2) this.rest(f, look, schema, part, k);
        else look.note(k, 'lost', 'free-keys', 'It can have fields with any name. This schema is read as it was imported, and then UDM had only fields with a fixed name.', true);
      }
    }
    const groups = flat.alternatives.map(a => [a, a.options.map(o => this.group(o))] as const);
    for (const [a, g] of groups) if (g.some(x => !x)) this.merge(f, a, w, note);
    for (const [a, g] of groups) if (g.every(x => x !== undefined)) this.compose(f, a, g, w);
    if (this.reading > 5) { this.conditions(f, flat); this.settle(f, w); }
    // A rule for all names is one for the dynamic ones. Beside a pattern, it would be a second one.
    const names = flat.looks.filter(l => 'propertyNames' in l.schema);
    if (f.dynamic.length && !w.copy && names.length === 1 && f.dynamic.every(d => d.pattern === undefined) && names[0].schema.propertyNames !== false) {
      const { look, schema, part } = names[0];
      look.skip('propertyNames');
      if (schema.propertyNames !== true && !(isObject(schema.propertyNames) && !Object.keys(schema.propertyNames).length)) {
        f.names = { schema: schema.propertyNames, place: part.place, pointer: `${part.pointer}/propertyNames`, way: part.way };
        this.close(look, 'propertyNames');
      }
    }
    return f;
  }
  /** No other fields can be there. This is said once for each file. */
  private close(look: Look, key: string) { const { file, pointer } = look.place.external!; this.closed.set(file!, [...this.closed.get(file!) ?? [], { ...look.place, external: { file, pointer: pointer + step(key) } }]); }
  private dynamic(f: Fields, d: Dynamic) { if (!f.dynamic.some(x => x.part.place === d.part.place && x.part.pointer === d.part.pointer)) f.dynamic.push(d); }
  private patterns(f: Fields, look: Look, schema: Record<string, unknown>, part: Part, note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void) {
    if (!isObject(schema.patternProperties)) throw new Blocked('not-a-schema', '"patternProperties" is not an object');
    look.skip('patternProperties');
    for (const [p, s] of Object.entries(schema.patternProperties)) {
      if (!valid(p)) note('lost', 'bad-pattern', `The pattern "${p}" is not valid`);
      else if (s === false) note('lost', 'no-names', `Names that fit "${p}" are not allowed. UDM cannot say this.`);
      else this.dynamic(f, { pattern: p, part: { schema: s, place: part.place, pointer: `${part.pointer}/patternProperties${step(p)}`, way: part.way }, applies: n => matches(p, n) });
    }
  }
  /** What holds for all fields that the schema does not name. */
  private rest(f: Fields, look: Look, schema: Record<string, unknown>, part: Part, k: string) {
    if (k === 'unevaluatedProperties' && 'additionalProperties' in schema) { look.note(k, 'lost', 'no-effect', '"unevaluatedProperties" has no effect beside "additionalProperties"', false); return; }
    look.skip(k);
    const own = isObject(schema.properties) ? schema.properties : {}, patterns = isObject(schema.patternProperties) ? Object.keys(schema.patternProperties) : [];
    // The fields of another part are other fields for this one. Only "unevaluatedProperties" knows them.
    this.dynamic(f, { part: { schema: schema[k], place: part.place, pointer: `${part.pointer}/${k}`, way: part.way }, applies: n => k === 'additionalProperties' && !Object.hasOwn(own, n) && !patterns.some(p => matches(p, n)) });
  }

  /** An alternative that only says which fields have to be there, and which must not. */
  private group(option: Part[]): { must: string[]; some: string[]; not: string[] } | undefined {
    if (option.length !== 1 || option[0].mixed || !isObject(option[0].schema)) return undefined;
    const s = this.rules(option[0]), required = (x: unknown) => isObject(x) && Object.keys(x).every(k => k === 'required') ? strings(x.required) : undefined, names = (x: unknown) => Array.isArray(x) ? x.map(required).map(r => r?.length === 1 ? r[0] : undefined) : undefined;
    if (!says(s) || Object.keys(s).some(k => !['required', 'not', 'anyOf', 'type'].includes(k) && RULES.has(k)) || (s.type !== undefined && s.type !== 'object')) return undefined;
    const must = 'required' in s ? strings(s.required) : [], some = 'anyOf' in s ? names(s.anyOf) : [], not = 'not' in s ? isObject(s.not) && Object.keys(s.not).length === 1 && 'anyOf' in s.not ? names(s.not.anyOf) : ((r = required(s.not)) => r?.length === 1 ? r : undefined)() : [];
    return !must || !some || !not || some.includes(undefined) || not.includes(undefined) || (!must.length && !some.length && !not.length) ? undefined : { must, some: some as string[], not: not as string[] };
  }

  private compose(f: Fields, a: OneOf, all: { must: string[]; some: string[]; not: string[] }[], w: Where) {
    for (const o of a.options) { const l = this.report.look(o[0].schema as Record<string, unknown>, this.at(o[0], w.label, w.udm)); for (const k of ['description', ...REMARKS]) l.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false); for (const k of l.rest().filter(k => ignored(k, this.draft(o[0])))) l.note(k, 'lost', 'unknown-word', `"${k}" is not a word of JSON Schema, so it does not change which messages are allowed. UDM does not keep it.`, false); l.skip('type', 'required', 'not', 'anyOf', 'default'); }
    this.report.preserved++;
    const every = new Set(all.flatMap(g => [...g.must, ...g.some, ...g.not])), used = all.filter(g => g.must.length || g.some.length), none = all.filter(g => !g.must.length && !g.some.length);
    const own = used.map(g => [...every].filter(n => !g.not.includes(n) && (g.must.includes(n) || g.some.includes(n) || used.every(x => x === g || x.not.includes(n))))), taken = new Set(f.composition.flatMap(c => c.options.flat()));
    const apart = own.flat().length === new Set(own.flat()).size, there = [...every].every(n => f.properties.has(n) && !f.required.has(n) && !taken.has(n));
    // Each alternative forbids the fields of the others. For single fields, "oneOf" does this by itself.
    const strict = own.every((_, i) => own.every((x, j) => i === j || x.every(n => used[i].not.includes(n)))), single = a.kind === 'oneOf' && used.every((g, i) => own[i].length === 1 && g.must.length === 1);
    const anyFits = used.every(g => !g.some.length || g.must.length === 0) && used.every((g, i) => g.must.length || own[i].every(n => g.some.includes(n))), noneFits = none.every(g => every.size === g.not.length) && none.length <= 1;
    const say = (code: string, text: string) => this.report.note({ outcome: 'approximated', code, text, significant: true, ...a.place });
    // "At least one of these has to be complete" is what UDM says too. Nothing forbids the others.
    if (this.reading > 5 && a.kind === 'anyOf' && all.every(g => g.must.length && !g.some.length && !g.not.length) && [...every].every(n => f.properties.has(n))) { this.atLeast(f, all.map(g => g.must)); return; }
    if (used.length < 2 || !apart || !there || (a.kind === 'anyOf' && !strict) || !noneFits || !anyFits) {
      say('required-groups', `${a.kind === 'oneOf' ? 'Exactly one' : 'At least one'} of these is required: ${all.map(g => [...g.must, ...g.some].join(' with ') || 'none of them').join('; ')}. UDM only says which fields there are.`);
      return;
    }
    f.composition.push({ kind: 'oneOf', required: !none.length, options: own });
    used.forEach(g => g.must.forEach(n => f.must.add(n)));
    if (!strict && !single) say('groups-overlap', `Exactly one of these has to be complete: ${used.map(g => g.must.join(' with ')).join('; ')}. The source also allows single fields of the others beside it, UDM does not.`);
  }

  /** The fields of all alternatives in one object. */
  private merge(f: Fields, a: OneOf, w: Where, note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void) {
    const all = a.options.map(o => {
      const x: Where = { ...w, copy: true }, flat = this.only(this.flatten(o, x), 'object'), inner = this.fields(flat, x, note);
      this.own(w, flat, true);
      this.withoutEffect(flat, 'object');
      this.unsupported(flat, this.reading > 5);
      this.defaultOf(flat);
      if (flat.description !== undefined) note('lost', 'inner-description', 'Only the description of the field itself is kept', false);
      return { ...inner, flat };
    });
    // Each alternative has its own fields, and the rule of another one says nothing about them.
    for (const o of all) for (const d of o.dynamic) this.dynamic(f, { ...d, applies: () => false, option: true });
    const before = new Set(f.properties.keys());
    const byValue = this.byValue(f, a, all, note);
    if (this.reading > 5) for (const o of all) for (const { look, schema } of o.flat.looks) if (this.forbidden(schema.not) && look.rest().includes('not')) look.note('not', 'lost', 'no-not', 'UDM cannot say "not"', true);
    if (byValue) return;
    const names = [...new Set(all.flatMap(o => [...o.properties.keys()]))];
    if (all.length > 20 && !names.some(n => all.every(o => o.properties.has(n)))) throw new Blocked('too-many-alternatives', `These are ${all.length} alternatives without a common field. One object with all of them would only be a list of unrelated fields.`, a.key ? { key: a.key, options: a.options.map(o => this.title(o)) } : undefined);
    for (const n of names) {
      // What is said around the alternatives counts for all of them. What only some of them add does not.
      if (f.properties.has(n) && !all.every(o => o.properties.has(n))) { if (this.reading < 6 || !all.every(o => (o.properties.get(n) ?? []).every(p => f.properties.get(n)!.some(q => this.alike(p, q))))) note('approximated', 'only-in-some', `Only some of the alternatives say more about "${n}". This is not kept.`); const [p, ...more] = f.properties.get(n)!; f.properties.set(n, [{ ...p, also: [...p.also ?? [], ...all.flatMap(o => o.properties.get(n) ?? [])] }, ...more]); continue; }
      const versions = all.flatMap(o => o.properties.has(n) ? [o.properties.get(n)!] : []), one = versions.every(v => v.length === versions[0].length && v.every((p, i) => this.alike(p, versions[0][i])));
      f.properties.set(n, [...f.properties.get(n) ?? [], ...one ? [{ ...versions[0][0], also: [...versions[0][0].also ?? [], ...versions.slice(1).flat()] }, ...versions[0].slice(1)] : [{ schema: undefined, place: a.place.external!.file!, pointer: a.place.external!.pointer, mixed: versions }]]);
    }
    for (const n of new Set(all.flatMap(o => [...o.required]))) if (all.every(o => o.required.has(n))) f.required.add(n);
    const rule = this.apart(f, a, all, before);
    if (rule) { f.composition.push({ kind: 'oneOf', required: true, options: rule.options }); rule.must.forEach(n => f.must.add(n)); this.report.preserved++; }
    if (rule?.exact) return;
    const least = this.reading > 5 && !rule && all.length > 1 ? this.eachComplete(f, a, all, before) : undefined;
    if (least === 'exact') {
      const own = names.filter(n => !before.has(n) && !all.every(o => o.properties.has(n)));
      if (own.length) this.report.note({ outcome: 'approximated', code: 'open-alternatives', text: `At least one of these has to fit: ${this.titles(a)}. If another one fits, ${own.map(n => `"${n}"`).join(', ')} can contain anything in the source. UDM always says what a field is.`, significant: true, ...a.place });
      return;
    }
    if (least) { this.report.note({ outcome: 'approximated', code: a.kind, text: `${a.kind === 'oneOf' ? 'Exactly one' : 'At least one'} of these has to fit: ${this.titles(a)}. Their fields are in one object. UDM says that at least one of these is complete: ${least.map(o => o.join(' with ')).join('; ')}. What else belongs to only one of them is not kept.`, significant: true, ...a.place }); return; }
    if (all.length > 1) this.report.note({ outcome: 'approximated', code: a.kind, text: `${a.kind === 'oneOf' ? 'Exactly one' : 'At least one'} of these has to fit: ${this.titles(a)}. Their fields are in one object${rule ? `. Exactly one of these is there: ${rule.options.map(o => o.join(' with ')).join('; ')}. What else belongs to only one of them is not kept.` : ', and what only one of them requires is optional.'}`, significant: true, ...a.place });
  }
  /** The fields of at least one of these are all there. What is always there says nothing, and a longer list with a shorter one in it neither. */
  private atLeast(f: Fields, options: string[][]): string[][] | undefined {
    const all = options.map(o => [...new Set(o)].filter(n => !f.required.has(n))), left = all.filter((o, i) => !all.some((x, j) => i !== j && x.every(n => o.includes(n)) && (x.length < o.length || j < i)));
    if (left.some(o => !o.length) || left.length < 2) { if (left.length === 1) left[0].forEach(n => f.required.add(n)); return undefined; }
    if (!f.composition.some(c => c.kind === 'anyOf' && same(c.options, left))) f.composition.push({ kind: 'anyOf', required: true, options: left });
    this.report.preserved++;
    return left;
  }
  /** Alternatives that nothing tells apart. "exact" if it is enough that one of them has all fields that it requires. */
  private eachComplete(f: Fields, a: OneOf, all: (Fields & { flat: Flat })[], before: Set<string>): string[][] | 'exact' | undefined {
    const versions = (n: string) => all.flatMap(o => o.properties.has(n) ? [o.properties.get(n)!] : []), equal = (v: Part[][]) => v.every(x => x.length === v[0].length && x.every((p, i) => this.alike(p, v[0][i])));
    const names = [...new Set(all.flatMap(o => [...o.properties.keys()]))], open = !all.some(o => o.flat.looks.some(({ schema: s }) => s.additionalProperties === false || s.unevaluatedProperties === false));
    const plain = open && all.every(o => !o.composition.length && !o.when?.length && !o.dynamic.length && !o.flat.alternatives.length && !o.flat.looks.some(l => CANNOT.some(k => k in l.schema))) && names.every(n => (before.has(n) && !all.every(o => o.properties.has(n))) || equal(versions(n)));
    if (all.some(o => [...o.required].some(n => !f.properties.has(n)))) return undefined;
    const rule = this.atLeast(f, all.map(o => [...o.required]));
    return plain && a.kind === 'anyOf' ? 'exact' : rule;
  }

  // ---- what depends on the value of a field ----

  /** The values that are allowed, if they are listed. */
  private valuesOf(parts: Part[], depth = 0): unknown[] | undefined {
    let out: unknown[] | undefined;
    const both = (v: unknown[] | undefined) => { if (v) out = out ? out.filter(x => v.includes(x)) : v; };
    if (depth > 20) return undefined;
    for (const p of parts) {
      if (p.mixed) { const all = p.mixed.map(o => this.valuesOf(o, depth + 1)); if (all.every(v => v)) both([...new Set(all.flat())]); continue; }
      const s = this.rules(p);
      both('const' in s ? [s.const] : Array.isArray(s.enum) ? s.enum : s.type === 'boolean' ? [true, false] : undefined);
      for (const k of REFERENCES) { const t = this.follow(p, k); if (t) both(this.valuesOf([t], depth + 1)); }
      if (Array.isArray(s.allOf) && s.allOf.length) both(this.valuesOf(this.children(p, 'allOf'), depth + 1));
    }
    return out;
  }
  /** It says nothing about a field but which values it has, or, with "not", which it does not have. */
  private onlyValues(p: Part): { values: unknown[]; not: boolean } | undefined {
    if (p.mixed || !isObject(p.schema)) return undefined;
    const s = this.rules(p), said = Object.keys(s).filter(k => RULES.has(k) && k !== 'type'), v = 'const' in s ? [s.const] : s.enum;
    if (said.length !== 1) return undefined;
    if (said[0] !== 'not') return ['const', 'enum'].includes(said[0]) && Array.isArray(v) ? { values: v, not: false } : undefined;
    const inner = s.type === undefined && isObject(s.not) ? this.onlyValues({ ...p, schema: s.not, pointer: `${p.pointer}/not` }) : undefined;
    return inner && !inner.not && !('type' in (s.not as object)) ? { values: inner.values, not: true } : undefined;
  }
  /** The names that "not" forbids, if it does nothing else. */
  private forbidden(x: unknown): string[] | undefined {
    const one = (x: unknown) => isObject(x) && Object.keys(x).length === 1 ? ((r = strings(x.required)) => r?.length === 1 ? r[0] : undefined)() : undefined, names = isObject(x) && Object.keys(x).length === 1 && Array.isArray(x.anyOf) ? x.anyOf.map(one) : [one(x)];
    return names.length && !names.includes(undefined) ? names as string[] : undefined;
  }
  /** What the "discriminator" of OpenAPI says: a value for each of the alternatives. Without a value of its own, it is the name of the definition. */
  private discriminator(p: Part, schema: Record<string, unknown>, options: Part[][]): OneOf['tag'] {
    const d = schema.discriminator;
    if (!isObject(d) || typeof d.propertyName !== 'string') return undefined;
    const to = (ref: string) => { try { const t = this.meant(p, '$ref', /[#/.]/.test(ref) ? ref : `#/components/schemas/${ref}`); return `${t.place}#${t.pointer}`; } catch (e) { if (e instanceof Blocked) return undefined; throw e; } };
    const mapping = Object.entries(isObject(d.mapping) ? d.mapping : {}).map(([value, ref]) => ({ value, to: typeof ref === 'string' ? to(ref) : undefined }));
    const values = options.map(o => { const t = o.length === 1 && !o[0].mixed ? this.follow(o[0], '$ref') : undefined, at = t && `${t.place}#${t.pointer}`, mine = mapping.filter(m => at !== undefined && m.to === at).map(m => m.value); return mine.length ? mine : t ? [nameAt({ place: t.place, pointer: t.pointer, value: t.schema })] : undefined; });
    return { by: d.propertyName, values };
  }
  private say(by: string, looks: Look[]) { for (const t of this.tags) if (t.by === by && looks.includes(t.look)) t.look.take('discriminator'); }

  /** Alternatives that the value of one field tells apart. False if there is no such field, and then nothing was changed. */
  private byValue(f: Fields, a: OneOf, all: (Fields & { flat: Flat })[], note: (o: 'approximated' | 'lost', code: string, text: string, significant?: boolean) => void): boolean {
    if (this.reading < 6 || all.length < 2) return false;
    const simple = (v: unknown) => ['string', 'number', 'boolean'].includes(typeof v), versions = (n: string) => all.map(o => o.properties.get(n)), equal = (v: Part[][]) => v.every(x => x.length === v[0].length && x.every((p, i) => this.alike(p, v[0][i])));
    /** The values of this field for each alternative. "undefined" is for the one that has all the others. */
    const tagged = (n: string): (unknown[] | undefined)[] | undefined => {
      const outer = f.properties.get(n), others = all.map(o => { const p = o.properties.get(n), v = p?.length === 1 ? this.onlyValues(p[0]) : undefined; return v?.not ? v.values : undefined; }), rest = others.filter(Boolean);
      if (rest.length > 1 || (rest.length && !outer)) return undefined;
      const values = all.map((o, i) => others[i] ? undefined : o.required.has(n) || f.required.has(n) ? this.valuesOf([...outer ?? [], ...o.properties.get(n) ?? []]) : undefined), flat = values.flatMap(v => v ?? []);
      if (values.some((v, i) => !others[i] && (!v?.length || !v.every(simple) || !(all[i].properties.has(n)))) || new Set(flat).size < flat.length) return undefined;
      return rest.length && !(rest[0]!.length === flat.length && rest[0]!.every(v => flat.includes(v))) ? undefined : values;
    };
    const names = [...new Set(all.flatMap(o => [...o.properties.keys()]))], first = a.tag?.by, order = first !== undefined && names.includes(first) ? [first, ...names.filter(n => n !== first)] : names;
    let by = order.find(n => tagged(n)), values = by === undefined ? undefined : tagged(by), said = false;
    if (!values && a.tag && a.options.length === all.length) {
      // The schemas do not say the value themselves. The format has a word for it.
      const { by: n, values: v } = a.tag, flat = v.flatMap(x => x ?? []);
      if (v.every(x => x?.length) && new Set(flat).size === flat.length && all.every(o => o.properties.has(n) && (o.required.has(n) || f.required.has(n)) && !this.valuesOf(o.properties.get(n)!))) { by = n; values = v; said = true; }
    }
    if (by === undefined || !values) return false;
    const tag = by, title = values.map(v => v ? v.map(String).join(', ') : 'all others');
    this.report.preserved++;
    this.say(tag, [...this.tags.filter(t => t.look.place.external?.pointer === a.place.external?.pointer && t.look.place.external?.file === a.place.external?.file).map(t => t.look), ...all.flatMap(o => o.flat.looks.map(l => l.look))]);
    if (said) note('approximated', 'discriminator-values', `The values of "${tag}" that tell the alternatives apart come from the "discriminator": ${title.join('; ')}. The schemas do not say them, so in the source each alternative also fits another value. UDM says for each of these values which fields are described and required.`, true);
    const cases: Case[] = values.map((v, i) => ({ values: v, required: [...all[i].required], adds: [], forbids: [], kinds: new Map() }));
    // What must not be there in one of them.
    all.forEach((o, i) => { for (const { look, schema } of o.flat.looks) { const no = this.forbidden(schema.not); if (no?.every(n => !o.required.has(n))) { if (no.every(n => names.includes(n) || f.properties.has(n))) look.take('not'); cases[i].forbids.push(...no.filter(n => names.includes(n) || f.properties.has(n))); } } });
    for (const n of names) {
      const v = versions(n), there = v.flatMap(x => x ? [x] : []), link = (parts: Part[]): Part[] => { const [p, ...more] = parts; return [{ ...p, also: [...p.also ?? [], ...there.flat().filter(x => x !== p)] }, ...more]; };
      const outer = f.properties.get(n);
      // Another condition describes it only for some values, and so does this one.
      if (outer && n !== tag && this.conditional(f, n)) v.forEach((x, i) => { if (x) cases[i].adds.push(n); });
      // The other alternatives say nothing about it. That is not the same as forbidding it.
      all.forEach((o, i) => { if (!v[i] && n !== tag && !cases[i].forbids.includes(n) && this.shut(o.flat, n)) cases[i].forbids.push(n); });
      if (n === tag) {
        const known = outer && this.valuesOf(outer), listed = values.flatMap(v => v ?? []), rest = values.includes(undefined);
        // The field says its values itself, so the alternatives add nothing.
        if (outer && (rest || (known?.every(x => listed.includes(x)))) && there.every(x => x.length === 1 && this.onlyValues(x[0]) && !REMARKS.concat('description', 'default').some(k => k in this.rules(x[0])))) { f.properties.set(n, link(outer)); continue; }
        f.properties.set(n, [...outer ?? [], ...equal(there) ? link(there[0]) : [{ schema: undefined, place: a.place.external!.file!, pointer: a.place.external!.pointer, mixed: there }]]);
        continue;
      }
      if (outer) {
        const more = v.map(x => x?.filter(p => !(p.schema === true || (!p.mixed && isObject(p.schema) && !says(this.rules(p)) && !Object.keys(p.schema).length) || outer.some(q => this.alike(p, q))))), kinds = more.map(x => x?.length ? this.chosen(outer, x) : undefined);
        if (more.every((x, i) => !x?.length || kinds[i])) { more.forEach((x, i) => { if (x?.length) cases[i].kinds.set(n, kinds[i]!); });
          if (kinds.some(Boolean)) this.nullsDiffer(n, v.map(x => x?.length ? x : outer), a.place);
          f.properties.set(n, link(kinds.some(Boolean) && outer.length === 1 ? [{ ...outer[0], apart: true }] : outer)); continue; }
        if (!all.every(o => o.properties.has(n))) { note('approximated', 'only-in-some', `Only some of the alternatives say more about "${n}". This is not kept.`); f.properties.set(n, link(outer)); continue; }
      } else if (there.length < all.length) v.forEach((x, i) => { if (x) cases[i].adds.push(n); });
      f.properties.set(n, [...outer ?? [], ...this.versions(cases, n, v, title, a.place)]);
    }
    for (const n of new Set(all.flatMap(o => [...o.required]))) if (all.every(o => o.required.has(n))) f.required.add(n);
    const inner = all.flatMap((o, i) => o.composition.length || o.when?.length ? [title[i]] : []);
    if (inner.length) note('approximated', 'case-rule', `If "${tag}" is ${inner.join(', or ')}, the source has more rules about which fields belong together. UDM only says which fields there are then.`);
    const free = all.filter(o => o.dynamic.length);
    if (free.length && free.length < all.length) note('approximated', 'case-entries', `Only for some values of "${tag}" there can be fields with any name. UDM says this for all.`);
    // A "discriminator" refuses no value. So nothing is known about one that it does not name.
    this.depends(f, tag, cases, a.place, !said);
    return true;
  }
  /** The versions of a field that depend on a value. Different kinds, and different objects, stay apart. */
  private versions(cases: Case[], n: string, all: (Part[] | undefined)[], title: string[], at: Place): Part[] {
    const there = all.flatMap(v => v ? [v] : []), equal = (x: Part[], y: Part[]) => x.length === y.length && x.every((p, i) => this.alike(p, y[i])), different: { parts: Part[]; name: string }[] = [];
    all.forEach((v, i) => { if (!v) return; const d = different.find(d => equal(d.parts, v)); if (d) { d.name += `, ${title[i]}`; d.parts = [{ ...d.parts[0], also: [...d.parts[0].also ?? [], ...v] }, ...d.parts.slice(1)]; } else different.push({ parts: v, name: title[i] }); });
    if (different.length === 1) return [{ ...there[0][0], also: [...there[0][0].also ?? [], ...there.slice(1).flat()] }, ...there[0].slice(1)];
    all.forEach((v, i) => { if (v) cases[i].kinds.set(n, v); });
    this.nullsDiffer(n, there, at);
    return [{ schema: undefined, place: at.external!.file!, pointer: at.external!.pointer, mixed: different.map(d => d.parts), cases: different.map(d => d.name) }];
  }
  /** A field can be null or not, but not only for some values of another one. */
  private nullsDiffer(n: string, all: Part[][], at: Place) {
    const nulls = all.map(v => this.allowsNull(v) !== false);
    if (new Set(nulls).size > 1) this.report.note({ outcome: 'approximated', code: 'null-by-case', text: `"${n}" can be null only in some of the cases. UDM says that it can be null in all of them.`, significant: true, ...at });
  }
  /** The alternative of a field that is said again in one case, also with null beside it. */
  private chosen(outer: Part[], again: Part[]): Part[] | undefined {
    if (again.length !== 1 || again[0].mixed) return undefined;
    const said = [...again], words = this.rules(again[0]), list = (['oneOf', 'anyOf'] as const).find(k => Array.isArray(words[k])), own = Object.keys(words).filter(k => RULES.has(k)), left = list && this.children(again[0], list).filter(o => !this.isNull([o]));
    if (list && own.length === 1 && left!.length === 1 && (words[list] as unknown[]).length === 2) said[0] = left![0];
    else if (own.length === 1 && Array.isArray(words.type) && words.type.length === 2 && words.type.includes('null')) said[0] = { ...again[0], schema: { type: words.type.find(t => t !== 'null') } };
    const same = (p: Part, depth = 0): Part | undefined => { if (p.mixed || depth > 9) return undefined; const s = this.rules(p); for (const k of ['oneOf', 'anyOf'] as const) if (Array.isArray(s[k]) && s[k].length > 1) { const hit = this.children(p, k).find(o => this.alike(o, said[0])); if (hit) return hit; } if (Array.isArray(s.type) && isObject(said[0].schema) && Object.keys(said[0].schema).length === 1 && typeof said[0].schema.type === 'string' && s.type.includes(said[0].schema.type)) return said[0]; for (const k of REFERENCES) { const t = this.follow(p, k), hit = t && same(t, depth + 1); if (hit) return hit; } return undefined; };
    const hit = outer.map(p => same(p)).find(Boolean);
    return hit && [hit];
  }
  /** Its own fields are all that it allows. */
  private shut(flat: Flat, n: string) { return flat.looks.some(({ schema: s }) => (s.additionalProperties === false && !('patternProperties' in s) && !(isObject(s.properties) && Object.hasOwn(s.properties, n))) || (isObject(s.properties) && s.properties[n] === false)); }

  /** "if", "then" and "else", where the condition is the value of one field. Everything else stays reported. */
  private conditions(f: Fields, flat: Flat) {
    for (const { look, schema, part } of flat.looks) {
      if (!('if' in schema) || !isObject(schema.if) || !('then' in schema || 'else' in schema)) continue;
      const cond = this.rules({ ...part, schema: schema.if, pointer: `${part.pointer}/if` }), said = Object.keys(cond).filter(k => RULES.has(k)), props = isObject(cond.properties) ? Object.entries(cond.properties) : [], need = 'required' in cond ? strings(cond.required) : [];
      if (said.some(k => !['properties', 'required', 'type'].includes(k)) || (cond.type !== undefined && cond.type !== 'object') || props.length !== 1 || !need) continue;
      const [by, test] = props[0], is = this.onlyValues({ schema: test, place: part.place, pointer: `${part.pointer}/if/properties${step(by)}`, way: part.way }), field = f.properties.get(by);
      // Without the field, the condition holds. So it has to be there, or the condition has to say it.
      if (!is || !field || need.some(n => n !== by) || (!need.length && !f.required.has(by)) || !is.values.every(v => ['string', 'number', 'boolean'].includes(typeof v))) continue;
      const all = this.valuesOf(field), other = all && f.required.has(by) ? all.filter(v => !is.values.includes(v)) : undefined, sides = is.not ? [other && all!.filter(v => !is.values.includes(v)), is.values] : [is.values, other];
      const at: Place = { ...look.place, external: { file: part.place, pointer: `${part.pointer}/if` } }, cases: Case[] = [], added = new Map<string, (Part[] | undefined)[]>(), done: string[] = [];
      (['then', 'else'] as const).forEach((side, i) => {
        if (!(side in schema)) return;
        const c = this.side(f, flat, by, { schema: schema[side], place: part.place, pointer: `${part.pointer}/${side}`, way: part.way }, sides[i], all, added, cases.length, at);
        if (c) { cases.push(c); done.push(side); }
      });
      if (!done.length) continue;
      look.take(...done); if (['then', 'else'].every(k => !(k in schema) || done.includes(k))) look.take('if'); else look.skip('if');
      const title = cases.map(c => c.values!.map(String).join(', '));
      for (const [n, v] of added) f.properties.set(n, this.versions(cases, n, cases.map((_, i) => v[i]), title, at));
      this.depends(f, by, cases, at, false);
    }
  }
  /** What holds in one case, if it is only about which fields are there. */
  private side(f: Fields, flat: Flat, by: string, p: Part, values: unknown[] | undefined, all: unknown[] | undefined, added: Map<string, (Part[] | undefined)[]>, index: number, place: Place): Case | undefined {
    if (!isObject(p.schema) || !values?.length) return undefined;
    const s = this.rules(p), props = isObject(s.properties) ? Object.entries(s.properties) : [], required = 'required' in s ? strings(s.required) : [], no = 'not' in s ? this.forbidden(s.not) : [];
    if (Object.keys(s).some(k => RULES.has(k) && !['properties', 'required', 'type', 'not'].includes(k)) || (s.type !== undefined && s.type !== 'object') || !required || !no) return undefined;
    const out: Case = { values, required: [...required], adds: [], forbids: [...no], kinds: new Map() }, mine: [string, Part[]][] = [];
    for (const [n, schema] of props) {
      const part: Part = { schema, place: p.place, pointer: `${p.pointer}/properties${step(n)}`, way: p.way }, outer = f.properties.get(n);
      if (schema === false) { out.forbids.push(n); continue; }
      if (outer && schema !== true && !(isObject(schema) && !Object.keys(schema).length) && this.conditional(f, n)) out.adds.push(n);
      if (schema === true || (outer && (outer.some(q => this.alike(q, part)) || (isObject(schema) && !Object.keys(schema).length)))) continue;
      const kind = outer && this.chosen(outer, [part]);
      if (kind) { this.nullsDiffer(n, [outer, [part]], { ...place, external: { file: p.place, pointer: p.pointer } }); out.kinds.set(n, kind); if (outer.length === 1) f.properties.set(n, [{ ...outer[0], apart: true }]); continue; }
      // It says more about a field that is always described, or the schema around it does not allow this field at all.
      if (outer || this.shut(flat, n)) return undefined;
      out.adds.push(n); mine.push([n, [part]]);
    }
    // Where a field must not be there is only a list of cases if all values are known.
    if ((out.forbids.length && !(all && f.required.has(by))) || required.some(n => !f.properties.has(n) && !out.adds.includes(n) && !added.has(n)) || out.forbids.some(n => !f.properties.has(n))) return undefined;
    for (const [n, v] of mine) { const list = added.get(n) ?? []; list[index] = v; added.set(n, list); }
    return out;
  }

  /** Whether it is only described for some values of a field. */
  private conditional(f: Fields, n: string) { return f.when?.some(r => r.conditional.has(n)) === true; }
  /** Keeps what each case says, for each value by itself. "closed": the source refuses every value that no case is for. */
  private depends(f: Fields, by: string, cases: Case[], place: Place, closed: boolean) {
    let rule = f.when?.find(r => r.by === by);
    const known = this.valuesOf(f.properties.get(by) ?? []), named = cases.flatMap(c => c.values ?? []);
    if (!rule) (f.when ??= []).push(rule = { by, place, points: new Map([[OTHER, blank()], [MISSING, blank()]]), conditional: new Set(), only: [], cases: [] });
    const { points } = rule, other = points.get(OTHER);
    for (const v of known ?? named) if (!points.has(v)) points.set(v, other ? blank(other) : blank());
    if (known) for (const v of points.keys()) if (v !== MISSING && !known.includes(v)) points.delete(v);
    if (f.required.has(by)) points.delete(MISSING);
    const rest = cases.some(c => !c.values);
    for (const c of cases) {
      for (const n of c.adds) rule.conditional.add(n);
      for (const [v, p] of points) if (c.values ? c.values.includes(v) : !named.includes(v)) {
        c.adds.forEach(n => p.described.add(n)); c.required.forEach(n => p.required.add(n)); c.forbids.forEach(n => p.forbidden.add(n)); c.kinds.forEach((k, n) => p.kinds.set(n, k));
      }
    }
    if (closed && !rest) for (const [v, p] of points) if (!named.includes(v)) p.never = true;
  }
  /**
   * From all of this to rules. A field that some values do not describe belongs to the cases that do. It is limited to them only if
   * the source forbids it for everything else. What a rule would say too much, or cannot say, is reported.
   */
  private settle(f: Fields, w: Where) {
    const before: string[] = f.composition.filter(c => c.kind === 'oneOf').flatMap(c => c.options.flat()), quoted = (l: Iterable<string>) => [...new Set(l)].map(n => `"${n}"`).join(' and '), simple = (v: unknown) => ['string', 'number', 'boolean'].includes(typeof v);
    for (const r of f.when ?? []) {
      const { by, points, place } = r, say = (code: string, text: string) => this.report.note({ outcome: 'approximated', code, text, significant: true, ...place, udm: w.udm }), needs = (p: Point, n: string) => n !== by && (p.required.has(n) || f.required.has(n));
      const wrong = [...points].filter(([, p]) => !p.never && [...p.forbidden].some(n => needs(p, n)));
      for (const [, p] of wrong) p.never = true;
      if (wrong.some(([v]) => simple(v))) say('impossible-case', `If "${by}" is ${wrong.filter(([v]) => simple(v)).map(([v]) => String(v)).join(' or ')}, a field is required and must not be there. So the source never allows this value. UDM does not say this.`);
      if (wrong.some(([v]) => !simple(v))) say('impossible-case', `If "${by}" has another value or is not there, a field is required and must not be there. So the source never allows this. UDM does not say it.`);
      const live = [...points].filter(([, p]) => !p.never), said = live.filter(([v]) => simple(v)), unsaid = live.filter(([v]) => !simple(v)).map(([, p]) => p);
      if (!live.length) continue;
      const elements = new Map<string, Set<unknown>>(), nowhere: string[] = [], loose: string[] = [], twice: string[] = [], everywhere: string[] = [], idle: string[] = [];
      for (const n of new Set([...r.conditional, ...live.flatMap(([, p]) => [...p.forbidden])])) {
        const no = (p: Point) => p.forbidden.has(n), described = (p: Point) => !no(p) && (!r.conditional.has(n) || p.described.has(n)), all = live.map(([, p]) => p);
        if (n === by || !f.properties.has(n) || all.every(described)) continue;
        if (before.includes(n)) { twice.push(n); continue; }
        if (all.every(no)) { nowhere.push(n); continue; }
        const only = all.some(no) && all.every(p => no(p) || described(p)) && unsaid.every(no);
        if (!all.some(described)) { idle.push(n); if (all.some(no)) loose.push(n); continue; }
        if (only) r.only.push(n); else if (all.some(no)) loose.push(n);
        // There is no case for a value that is not listed, so nothing can say that a field is described for it.
        if (!only && unsaid.some(described)) { if (r.conditional.has(n)) everywhere.push(n); continue; }
        elements.set(n, new Set(said.filter(([, p]) => described(p)).map(([v]) => v)));
      }
      if (nowhere.length) say('forbidden', `${quoted(nowhere)} must never be there, whatever the value of "${by}" is. UDM does not say this.`);
      if (loose.length) say('partly-forbidden', `For some values of "${by}", the source forbids ${quoted(loose)}, and for others it allows it without saying what it is, or they are not listed. UDM does not say that it is forbidden.`);
      if (idle.length) say('never-described', `${quoted(idle)} is only described for values of "${by}" that can never be there. UDM describes it for all values.`);
      for (const n of twice) say('depends-twice', `"${n}" depends on "${by}" and also on something else. UDM only keeps the other rule.`);
      for (const n of new Set(live.flatMap(([, p]) => [...p.required]))) if (n !== by && live.every(([, p]) => p.required.has(n))) f.required.add(n);
      const lost = [...unsaid.flatMap(p => [...p.required].filter(n => n !== by && !f.required.has(n))).map(n => `"${n}" is required`), ...everywhere.map(n => `"${n}" is described, but not for each of the listed values`), ...unsaid.flatMap(p => [...p.kinds.keys()]).map(n => `"${n}" is described in another way`)];
      if (lost.length) say('other-values', `If "${by}" has another value or is not there, ${[...new Set(lost)].join(', and ')}. UDM only has rules for values that are listed.`);
      const key = (c: When['cases'][number]) => JSON.stringify([c.elements.toSorted(), c.required.toSorted(), [...c.kinds].map(([n, p]) => [n, keyOf(p)]).toSorted()]);
      for (const [v, p] of said) {
        const c = { values: [v], elements: [...elements].filter(([, l]) => l.has(v)).map(([n]) => n), required: [...p.required].filter(n => n !== by && !f.required.has(n)), kinds: new Map([...p.kinds].filter(([n]) => !p.forbidden.has(n))) }, g = r.cases.find(g => key(g) === key(c));
        if (g) g.values.push(v); else if (c.elements.length || c.required.length || c.kinds.size) r.cases.push(c);
      }
      before.push(...elements.keys());
    }
    f.when = f.when?.filter(r => r.cases.length);
  }
  /** The rules, with the IDs of the fields. What cannot be said about a field is reported for it. */
  private rulesOf(f: Fields, elements: Element[], ids: Map<string, string>, w: Where, noted: Set<string>) {
    return (f.when ?? []).flatMap(({ by, cases, place, only }) => {
      const say = (code: string, text: string, element?: Element) => this.report.note({ outcome: 'approximated', code, text, significant: true, ...place, udm: element ? { definition: w.holder, element: element.id } : w.udm, at: element ? `${w.label} / ${element.name}` : w.label }), e = elements.find(e => e.name === by), type = e && this.behind(e.type);
      if (!e || !type || !('builtin' in type) || type.builtin === 'any') { say('no-decider', `Which fields there are depends on "${by}", which is no simple value here. This is not kept.`); return []; }
      const differs = new Set<string>(), out = cases.map(c => {
        const options: Record<string, string> = {};
        for (const [n, parts] of c.kinds) {
          const field = elements.find(e => e.name === n), t = field && this.behind(field.type), places = placesOf(parts).map(p => `${p.file}#${p.pointer}`), hit = t && 'union' in t ? t.union.options.filter(o => places.slice(0, 1).every(p => this.kindPlaces.get(o.id)?.has(p))) : [], kind = [...this.kinds(parts, false) ?? []], same = hit.length === 1 || !t || !('union' in t) || kind.length !== 1 ? hit : t.union.options.filter(o => { const b = this.behind(o.type); return b && (('object' in b ? 'object' : 'array' in b ? 'array' : 'builtin' in b ? ({ integer: 'integer', decimal: 'decimal', float: 'decimal', boolean: 'boolean', any: '' } as Record<string, string>)[b.builtin] ?? 'string' : '') === kind[0]); });
          if (same.length === 1) options[field!.id] = same[0].id; else if (field) differs.add(n);
        }
        const missing = c.required.filter(n => !ids.has(n));
        for (const n of missing) this.report.note({ outcome: 'lost', code: 'required-unknown', text: `"${n}" is required if "${by}" is ${c.values.join(', ')}, but it is not described`, significant: true, ...place });
        const elementIds = c.elements.flatMap(n => ids.get(n) ?? []), required = c.required.flatMap(n => ids.get(n) ?? []);
        return { values: c.values, ...elementIds.length && { elements: elementIds }, ...required.length && { required }, ...Object.keys(options).length && { options } } as CaseRule;
      }).filter(c => c.elements || c.required || c.options);
      const joined: typeof out = [];
      for (const c of out) { const rest = ({ values: _, ...x }: CaseRule) => JSON.stringify([x.elements?.toSorted(), x.required?.toSorted(), Object.entries(x.options ?? {}).sort()]), g = joined.find(g => rest(g) === rest(c)); if (g) g.values = [...g.values, ...c.values]; else joined.push(c); }
      for (const n of differs) { const field = elements.find(e => e.name === n)!; if (!noted.has(field.id)) say('differs-by-case', `What "${n}" can be depends on "${by}". UDM only says what it can be in all cases together.`, field); }
      const limited = only.flatMap(n => ids.get(n) ?? []).filter(i => joined.some(c => c.elements?.includes(i)));
      return joined.length ? [{ kind: 'when', by: e.id, ...limited.length && { only: limited }, cases: joined } satisfies Composition] : [];
    });
  }
  private behind(t: Type): Type | undefined { for (let i = 0, x: Type | undefined = t; x && i < 50; i++) { if (!('ref' in x)) return x; const id: string = x.ref.definition; x = this.definitions.find(d => d.id === id)?.type; } return undefined; }

  /** The fields that tell the alternatives apart, if the rule "one of several" says the same about them as the source. */
  private apart(f: Fields, a: OneOf, all: (Fields & { flat: Flat })[], before: Set<string>): { options: string[][]; must: string[]; exact: boolean } | undefined {
    if (this.reading < 2 || all.length < 2) return undefined;
    const times = (n: string) => all.filter(o => o.properties.has(n)).length, taken = new Set([...before, ...f.composition.flatMap(c => c.options.flat())]);
    const own = all.map(o => [...o.properties.keys()].filter(n => times(n) === 1)), must = all.map((o, i) => own[i].filter(n => o.required.has(n)));
    // Each alternative needs something that no other one has, and that nothing around them describes.
    if (must.some(m => !m.length) || own.flat().some(n => taken.has(n))) return undefined;
    // It allows only its own fields, so none of the others.
    const closed = all.every((o, i) => o.flat.looks.some(({ schema: s }) => s.additionalProperties === false && !('patternProperties' in s) && own.every((x, j) => i === j || !x.some(n => isObject(s.properties) && Object.hasOwn(s.properties, n)))));
    // What they share is the same in all of them, and nothing else can decide which one fits, such as the value of a field.
    const [first] = all, common = (n: string) => all.every(o => { const [x, y] = [first, o].map(v => v.properties.get(n)); return x && y && x.length === y.length && x.every((p, i) => this.alike(p, y[i])) && first.required.has(n) === o.required.has(n); });
    const plain = all.every(o => !o.composition.length && !o.flat.alternatives.length && !o.flat.looks.some(l => CANNOT.some(k => k in l.schema)) && [...o.required, ...o.properties.keys()].every(n => (times(n) === 1 && o.properties.has(n)) || common(n)));
    // Fields of the others can be beside it. "Exactly one" is only the same for the fields if each needs one of its own.
    if (!closed) return a.kind === 'oneOf' && plain && must.every(m => m.length === 1) ? { options: must, must: must.flat(), exact: false } : undefined;
    const exact = plain && [...before].every(common);
    return { options: own, must: must.flat(), exact };
  }

  private object(f: Fields, w: Where): ObjectType {
    const depth = this.deeper(w), elements: Element[] = [], ids = new Map<string, string>(), noted = new Set<string>();
    for (const [name, parts] of f.properties) {
      this.report.field();
      const label = `${w.label} / ${name}`, path = w.path + step(name), id = `el ${path}`, udm = { definition: w.holder, element: id }, place = this.at(parts[0], label, udm);
      if (parts.some(p => p.schema === false && !p.mixed)) { this.report.note({ outcome: 'lost', code: 'forbidden', text: 'This field must not be there. UDM leaves it out.', significant: true, ...place, udm: { definition: w.holder } }); continue; }
      const e: Element = { id, name, role: 'property', required: f.required.has(name) || f.must.has(name), nullable: false, type: { builtin: 'any' } };
      elements.push(e); ids.set(name, id);
      this.origins.link(id, placesOf(parts));
      this.report.preserved++;
      this.report.attempt(place, () => {
        const first = this.report.notes.length, inner: Where = { label, path, holder: `def ${path}`, udm, depth, field: true }, index = this.definitions.length, r = this.solve(parts.some(p => p.mixed) || w.copy ? parts : parts.map(({ way, ...p }) => p), inner);
        if (this.report.notes.slice(first).some(n => n.at === label && ['oneOf', 'anyOf'].includes(n.code))) noted.add(id);
        e.type = this.use(r, inner, index, parts);
        e.nullable = r.nullable;
        if (r.description !== undefined) e.description = r.description;
        Object.assign(e, r.remarks);
        if (r.default !== undefined) { this.defaults.push({ element: e, value: r.default, place }); }
      });
    }
    for (const n of f.required) if (!f.properties.has(n)) this.report.note({ outcome: 'lost', code: 'required-unknown', text: `"${n}" is required, but it is not described`, significant: true, at: w.label, udm: w.udm });
    // A field that was left out is in no group any more.
    const composition: Composition[] = f.composition.filter(c => c.options.flat().every(n => ids.has(n))).map(c => ({ ...c, options: c.options.map(o => o.map(n => ids.get(n)!)) }));
    // The kinds of a field can be in a definition that is read later.
    if (f.when?.length) { const o: ObjectType = { elements, ...composition.length && { composition } }; this.later.push(() => { const rules = this.rulesOf(f, elements, ids, w, noted); if (rules.length) o.composition = [...o.composition ?? [], ...rules]; }); const entries = f.dynamic.length ? this.entries(f, w, depth, elements) : undefined; return entries ? Object.assign(o, { entries }) : o; }
    const entries = f.dynamic.length ? this.entries(f, w, depth, elements) : undefined;
    return { elements, ...composition.length && { composition }, ...entries && { entries } };
  }
  /** The fields with any name: a list of names and values. */
  private entries(f: Fields, w: Where, depth: number, elements: Element[]): Entries | undefined {
    const { dynamic: all } = f, [first] = all, same = all.every(d => this.alike(d.part, first.part)), rest = all.some(d => d.pattern === undefined), patterns = [...new Set(all.flatMap(d => d.pattern ?? []))];
    const [id, key, value] = [ENTRIES, KEY, VALUE].map(x => `el ${w.path}${x}`), udm = (element: string) => ({ definition: w.holder, element }), places = placesOf(all.map(d => d.part)), at = (element: string, what: string) => this.at(first.part, `${w.label} / ${what}`, udm(element));
    const out: Entries = { id, key: { id: key, type: { builtin: 'string' } }, value: { id: value, type: { builtin: 'any' }, nullable: false } };
    this.report.field(); this.report.preserved++;
    this.origins.link(id, places); this.origins.link(value, places); this.origins.link(key, f.names ? placesOf([f.names]) : places);
    // A field with the same rule and a description of its own says nothing else.
    const bare = (p: Part): Part => { if (this.reading < 6 || !isObject(p.schema)) return p; const { description: _, title: _t, examples: _e, default: _d, ...schema } = p.schema; return { ...p, schema }; };
    for (const e of elements) {
      const d = all.find(d => d.applies(e.name) && says(this.rules(d.part)) && !f.properties.get(e.name)!.some(p => this.alike(bare(p), bare(d.part))));
      if (d) this.report.note({ outcome: 'approximated', code: 'rule-on-field', text: `${d.pattern === undefined ? 'Another part of the source has a rule for all fields that it does not name' : `The source also has a rule for all names that fit "${d.pattern}"`}, so it holds for this field too. UDM does not keep it for the field.`, significant: true, ...this.at(d.part, `${w.label} / ${e.name}`, udm(e.id)) });
    }
    // ---- the names ----
    const where = (x: string, element: string, what: string): Where => ({ label: `${w.label} / ${what}`, path: w.path + x, holder: `def ${w.path}${x}`, udm: udm(element), depth });
    const inner = where(KEY, key, '(name)'), index = this.definitions.length;
    if (f.names) this.report.attempt(at(key, '(name)'), () => {
      // A type for texts can be used here too, but it must not become another type because of that.
      const r = this.solve([f.names!], { ...inner, base: new Set<Kind>(['string']), copy: REFERENCES.some(k => k in this.rules(f.names!)) }), text = 'builtin' in r.type && r.type.builtin === 'string';
      if (!text) this.report.note({ outcome: 'approximated', code: 'name-type', text: 'The name of a field is a text. What else the source says about its type is not kept.', significant: true, ...at(key, '(name)') });
      out.key.type = this.use({ ...r, type: { builtin: 'string' } }, inner, index, [f.names!]);
      if (r.description !== undefined) out.key.description = r.description;
      for (const e of elements) if (!named(e.name, r.limits)) this.report.note({ outcome: 'approximated', code: 'name-not-allowed', text: 'The source has a rule for all names, and this name does not fit it. So this field can never be there.', significant: true, ...this.at(f.names!, `${w.label} / ${e.name}`, udm(e.id)) });
    }); else if (!rest) {
      const joined = patterns.length === 1 ? patterns[0] : patterns.some(p => /\\[1-9k]|\(\?</.test(p)) ? undefined : patterns.map(p => `(?:${p})`).join('|'), p = joined === undefined ? undefined : fromJson(joined);
      if (p === undefined) this.report.note({ outcome: 'lost', code: 'second-pattern', text: `The names have to fit one of ${patterns.length} patterns, which cannot be written as one`, significant: true, ...at(key, '(name)') });
      else out.key.type = this.use({ type: { builtin: 'string' }, limits: new Map([['pattern', p]]), nullable: false, any: false }, inner, index, all.map(d => d.part));
    }
    // ---- the values ----
    const place = at(value, '(value)'), it = where(VALUE, value, '(value)');
    if (!same) {
      // A name can fit several patterns, and then all of their rules hold. They are not alternatives, so only what they have in common can be said.
      const kinds = all.map(d => { const k = this.kinds([d.part], false); return k?.size === 1 ? [...k][0] : undefined; }), one = kinds.every(k => k === kinds[0]) ? kinds[0] : kinds.every(k => k === 'integer' || k === 'decimal') ? 'decimal' : undefined, nulls = all.map(d => this.allowsNull([d.part]));
      out.value.type = { builtin: one && SIMPLE.includes(one) ? one : 'any' };
      out.value.nullable = nulls.some((n, i) => n ?? !this.kinds([all[i].part], true));
      this.report.note({ outcome: 'approximated', code: 'several-patterns', text: all.some(d => d.option) ? `The alternatives have ${all.length} different rules for fields with any name. UDM only says what the values have in common.` : `There are ${all.length} different rules for fields with any name: ${[...patterns.map(p => `names that fit "${p}"`), ...rest ? ['all others'] : []].join(', ')}. A name can fit several of them, and then all of them hold. UDM only says what the values have in common.`, significant: true, ...place });
      return out;
    }
    this.report.attempt(place, () => {
      const parts: Part[] = [{ ...first.part, also: [...first.part.also ?? [], ...all.slice(1).map(d => d.part)] }], from = this.definitions.length, r = this.solve(w.copy ? parts : parts.map(({ way, ...p }) => p), it);
      out.value.type = this.use(r, it, from, parts);
      out.value.nullable = r.nullable;
      if (r.description !== undefined) out.value.description = r.description;
      if (r.default !== undefined) this.report.note({ outcome: 'lost', code: 'type-default', text: 'UDM has a default only for a field with a name', significant: false, ...place });
    });
    return out;
  }
  /** The rule of the checker for a default. Its type can lead to another definition, so this comes last. */
  private checkDefaults() {
    const all = new Map(this.definitions.map(d => [d.id, d]));
    for (const { element: e, value: v, place } of this.defaults) {
      let t = e.type;
      const values: unknown[][] = [], seen = new Set<string>();
      while ('ref' in t && !seen.has(t.ref.definition)) { seen.add(t.ref.definition); const d = all.get(t.ref.definition)!; values.push(...(d.constraints ?? []).filter(c => c.kind === 'enum').map(c => c.value as unknown[])); t = d.type; }
      // Of several kinds, it is the one that this value has.
      if ('union' in t && v !== null) { const own = t.union.options.map(o => { let x = o.type; const limits: unknown[][] = [], seen = new Set<string>(); while ('ref' in x && !seen.has(x.ref.definition)) { seen.add(x.ref.definition); const d = all.get(x.ref.definition)!; limits.push(...(d.constraints ?? []).filter(c => c.kind === 'enum').map(c => c.value as unknown[])); x = d.type; } return { x, limits }; }).find(({ x }) => 'builtin' in x && (typeof v === 'number' ? ['integer', 'decimal', 'float'] : typeof v === 'string' ? ['string', 'date', 'time', 'dateTime', 'binary'] : [typeof v]).includes(x.builtin)); if (own) { t = own.x; values.push(...own.limits); } }
      const b = 'builtin' in t ? t.builtin : '', type = typeof v === 'number' ? b === 'decimal' || b === 'float' || (b === 'integer' && Number.isInteger(v)) : typeof v === 'string' ? ['string', 'date', 'time', 'dateTime', 'binary'].includes(b) : typeof v === 'boolean' && b === 'boolean';
      if (v === null ? e.nullable && 'builtin' in t : type && values.every(l => l.some(x => same(x, v)))) { e.default = v; this.report.preserved++; }
      else this.report.note({ outcome: 'lost', code: 'default', text: `The default ${JSON.stringify(v).slice(0, 60)} does not fit, or is no simple value`, significant: false, ...place });
    }
  }
}
