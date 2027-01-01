import type { XsdReach } from './xsdReach';
import { choicesOf, whenOf, type Composition, type Definition, type Element, type Entries, type Union } from '../formats';
import { allParts } from '../project';
import { leftOf } from '../rules';
import { ABOUT, ADDRESS, LISTS, means, NAMES, RULES, visit, type Draft } from './jsonDrafts';
import { Clash, type Text, type Written } from './jsonText';
import { isNull, matches, Reach, shapeOf, spotKey, type Shape, type Spot, type Usage } from './jsonReach';
import { digitsOfStep, stepOfDigits } from './limits';
import { toJson } from './pattern';
import { isObject, step, steps, valueAt } from './read';
import type { Owners } from './adapter';
import { COMPONENT, operationsOf, type ApiUse, type Beside } from './openapiPlaces';
import { ApiParts, WORD, type Kind, type Part, type Twin } from './openapiParts';
import type { Sources } from './sources';
import { JSON_SCHEMA, type Surround } from './surround';

// The changes of the architect, planned as small changes in the original JSON Schema. What cannot be planned for
// certain is refused with its reason. Nothing is guessed here, and the result is checked again by "update.ts".

export interface At { file: string; pointer: string }
/** Why a change is not written. "conflict": a rule of the original stands against it. "unsupported": nobody can write it, or not yet. */
export interface Reason { kind: 'conflict' | 'unsupported' | /** It can be written, but somebody has to agree to what it does to an API. */ 'confirm'; text: string; place?: At; /** What else would change. */ also?: string[]; /** What the architect could decide. If it works is only known when it was tried. */ ways?: Way[] }
/** "take-out": the rule goes. "for-all": the shared place changes for everything that uses it. "only-here": this use gets a copy of its own. */
export type Choice = 'take-out' | 'for-all' | 'only-here';
export interface Way { choice: Choice; rule: string; place: At; /** For "for-all": what else gets what the place says. */ shared?: Shared }
/** "values" are the things of UDM that come from the same place. */
export interface Shared { values: string[]; line?: number; usages: Usage[]; unsure: string[]; /** The operations that it reaches, and why the list may not be complete. */ api?: { uses: ApiUse[]; unsure: string[] }; /** Whose schema it is. */ owner?: { kind: 'schema' | 'part' | 'operation' | 'address'; name?: string }; /** Other fields of UDM that come from the same parameter or header, and what of them does not. */ twins?: Twin[];
  /** For an XSD: who uses it there. */ xsd?: XsdReach;
  /** For the rule "media": the content is described several times, and this is one of them. */ scope?: Scope }
/** A content that is described once for each of its types. "of" is the one that the import took. */
export interface Scope { of: { media: string; at: At; line?: number; uses: ApiUse[] }; media: string; at: At; line?: number; uses: ApiUse[] }
class Refuse extends Error { constructor(readonly reason: Reason) { super(reason.text); } }
const conflict = (text: string, place?: At, also?: string[], ways?: Way[]): never => { throw new Refuse({ kind: 'conflict', text, place, also, ways }); };
const unsupported = (text: string, place?: At): never => { throw new Refuse({ kind: 'unsupported', text, place }); };

const TYPES: Record<string, Record<string, unknown>> = {
  string: { type: 'string' }, integer: { type: 'integer' }, decimal: { type: 'number' }, boolean: { type: 'boolean' }, any: {}, binary: { type: 'string', contentEncoding: 'base64' },
  date: { type: 'string', format: 'date' }, time: { type: 'string', format: 'time' }, dateTime: { type: 'string', format: 'date-time' },
  // Only OpenAPI has it. Everywhere else, it is refused before this is asked.
  float: { type: 'number', format: 'double' },
};
/** How one type is written. OpenAPI has formats for what JSON Schema says in another way, or not at all. */
const written = (type: string, draft: Draft): Record<string, unknown> | undefined => type === 'binary' && draft < 4 ? { type: 'string', format: 'byte' } : TYPES[type];
/** This format is the type itself, and no limit. */
const isType = (type: string | undefined, format: unknown, api: boolean) => format !== undefined && (format === TYPES[type ?? '']?.format || (api && ((type === 'float' && format === 'float') || (type === 'binary' && (format === 'byte' || format === 'binary')))));
/** Only null. OpenAPI 3.0 has no type for it: "nullable" needs another type beside it, and the list of values leaves nothing else. */
const nothing = (draft: Draft): Record<string, unknown> => draft === 3 ? { type: 'string', nullable: true, enum: [null] } : { type: 'null' };
/** Beside a reference, OpenAPI 2.0 and 3.0 ignore everything. So the reference goes into "allOf". */
const beside = (s: Record<string, unknown>, draft: Draft): Record<string, unknown> => draft < 4 && '$ref' in s && Object.keys(s).length > 1 ? Object.fromEntries(Object.entries(s).map(([k, v]) => k === '$ref' ? ['allOf', [{ $ref: v }]] : [k, v])) : s;
const NOT_NULL = ['string', 'number', 'boolean', 'object', 'array'];
/** The keywords behind a limit of UDM, and those that go with one form of a type. */
const EXCLUSIVE: Record<string, string> = { minimum: 'exclusiveMinimum', maximum: 'exclusiveMaximum' }, SIZES = ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems'], LIMIT_KEYS = [...SIZES, ...Object.values(EXCLUSIVE), 'pattern', 'enum', 'const'];
/** What UDM could not say before reading 5. */
const NEW_LIMITS = ['exclusiveMinimum', 'exclusiveMaximum', 'fractionDigits', 'totalDigits', 'format'], DIGITS = ['fractionDigits', 'totalDigits'];
/** Formats that are types in UDM. */
const AS_TYPE: Record<string, string> = { date: 'date', time: 'time', 'date-time': 'dateTime' };
const KIND: Record<string, string> = { string: 'string', date: 'string', time: 'string', dateTime: 'string', binary: 'string', integer: 'decimal', decimal: 'decimal', float: 'decimal', boolean: 'boolean' };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [], own = (o: unknown, k: string) => isObject(o) && Object.hasOwn(o, k);
const BESIDE = 'The limit stands beside the reference. If the result is imported again, the field gets a type of its own with all of the limits.';
const SEVERAL = 'The original has several different rules for fields with any name, and UDM only knows what they have in common';
/** Everything about the name or the value of an entry. */
const said = (all: Map<string, Definition>, { type, ...e }: { type: Definition['type']; nullable?: boolean; description?: string }) => { const s = shapeOf(all, type); return JSON.stringify([e.nullable, e.description, s.form, s.builtin, s.ref, s.object?.id, s.items, [...s.limits].sort(), s.unique, s.words?.text]); };
/** The rules for fields that have no name of their own. */
const ANY_NAME = ['additionalProperties', 'unevaluatedProperties', 'patternProperties'];
const short = (v: unknown) => { const t = JSON.stringify(v) ?? ''; return t.length > 60 ? `${t.slice(0, 60)}…` : t; };
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** The same values, in any order. */
const same2 = (a: unknown[], b: unknown[]) => a.length === b.length && a.every(v => b.includes(v));

const useKey = (u: ApiUse) => [u.inside, u.method, u.address, u.part, u.status, u.media, u.name].join(' ');
/** One schema of the original with the changes that one value wants there. */
interface Entry { key: string; value: unknown; was?: string }
interface MapEdit { rename: Map<string, string>; drop: Set<string>; add: { key: string; value: unknown; after?: string }[]; lists: Map<string, unknown[]> }
interface Parts { elements: Element[]; composition?: Composition[]; entries?: Entries }

class Work {
  readonly entries: Entry[];
  readonly maps = new Map<string, MapEdit>();
  readonly why = new Set<string>();
  constructor(readonly spot: At, readonly was: unknown) { this.entries = isObject(was) ? Object.entries(was).map(([key, value]) => ({ key, value, was: key })) : []; }
  get(k: string) { return this.entries.find(e => e.key === k)?.value; }
  has(k: string) { return this.entries.some(e => e.key === k); }
  /** A new one comes after the last of "after" that is there. */
  set(key: string, value: unknown, after: string[] = []) {
    const there = this.entries.find(e => e.key === key);
    if (there) { there.value = value; return; }
    const i = this.entries.findLastIndex(e => after.includes(e.key));
    this.entries.splice(i < 0 ? after.length && !this.entries.length ? 0 : this.entries.length : i + 1, 0, { key, value });
  }
  drop(...keys: string[]) { for (const k of keys) { const i = this.entries.findIndex(e => e.key === k); if (i >= 0) this.entries.splice(i, 1); } }
  rekey(from: string, to: string, value: unknown) { const e = this.entries.find(e => e.key === from)!; e.key = to; e.value = value; }
  map(k: string): MapEdit { const m = this.maps.get(k) ?? { rename: new Map(), drop: new Set(), add: [], lists: new Map() }; this.maps.set(k, m); return m; }
  /** Two values that share this place want the same. */
  said() { return JSON.stringify([this.entries, [...this.maps].filter(([, m]) => m.rename.size || m.drop.size || m.add.length || m.lists.size).map(([k, m]) => [k, [...m.rename], [...m.drop], m.add.map(a => [a.key, a.value]), [...m.lists]])]); }
}

/** Only for a reader. No message is another one because of it. */
function onlyRemarks(w: Work): boolean {
  const said = (all: [string, unknown][]) => JSON.stringify(all.filter(([k]) => !['title', 'description', 'example', 'examples'].includes(k)).map(([k, v]) => k === 'allOf' && Array.isArray(v) && v.length === 1 && isObject(v[0]) && Object.keys(v[0]).join() === '$ref' ? ['$ref', v[0].$ref] : [k, v]).sort(([a], [b]) => a as string < (b as string) ? -1 : 1));
  return isObject(w.was) && said(Object.entries(w.was)) === said(w.entries.map(e => [e.key, e.value])) && ![...w.maps.values()].some(m => m.rename.size || m.drop.size || m.add.length || m.lists.size);
}
/** Who changes something at this place or in it. If nobody does, who changes the smallest part around it. */
export function nearest(touched: { at: At; ids: string[] }[], { file, pointer }: At): string[] {
  const all = touched.filter(t => t.at.file === file), inside = all.filter(t => t.at.pointer === pointer || t.at.pointer.startsWith(`${pointer}/`)), around = all.filter(t => pointer.startsWith(`${t.at.pointer}/`)), deepest = Math.max(...around.map(t => t.at.pointer.length));
  return [...new Set((inside.length ? inside : around.filter(t => t.at.pointer.length === deepest)).flatMap(t => t.ids))];
}
export interface Plan { reasons: Map<string, Reason[]>; notes: Map<string, string[]>; texts: Map<string, Written>; /** Where something is afterwards. */ moved: (at: At) => At; /** New definitions, as the import names them. */ added: string[]; /** What got a name, with its place in the original. */ named: At[]; /** The fields that went with a whole alternative. */ cut: string[]; /** Its names have a rule now, so the original allows no others. */ closes: boolean; /** What was changed for which field or definition. */ touched: { at: At; ids: string[] }[]; /** Every part of the text that is written again, and for what. "reference": it only leads to something that has another name now. */ written: { at: At; ids: string[]; how: 'change' | 'name' | 'reference' | 'new' }[]; /** Keywords that go on purpose, and parts that go with their type. */ taken: { at: At; key: string }[]; emptied: At[]; /** The operations of an API that use what was changed. */ uses: Map<string, ApiUse[]>; /** Parameters and headers with another name, or that are required now or not any more. */ calls: Map<string, { name?: string; required?: boolean }>; /** The same content in another type: whether it changes too. "mixed": for some of the changes. */ media: { from: At; to: At; how: 'too' | 'not' | 'mixed' }[] }
interface Input { sources: Sources; /** What is around the schemas. Without it, it is a JSON Schema. */ surround?: Surround; owners: Owners; links: Record<string, At[]>; was: Definition[]; /** With the IDs of "was", where it is the same thing. */ now: Definition[]; picked: Record<string, number>; /** How the original was read. */ reading: number; /** The text of a file, to be changed. With another text, one that was changed before. */ open: (file: string, text?: string, value?: unknown) => Text; /** What was decided about a place. */ decided?: (id: string, place: At, rule: string) => Choice | undefined }

const SHUT = 'The object around it allows no other fields in the original, so a new object here does not allow them either';
const AMOUNTS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'], TOTAL = 'JSON Schema cannot say how many digits a number has in all', TOO_SMALL = 'A step for so many digits after the point is too small for a number here';
/** The place of a new field that belongs to one case. */
interface InCase { spot: Spot; required: boolean; only: boolean }
export class Planner {
  private readonly reasons = new Map<string, Reason[]>();
  private readonly notes = new Map<string, Set<string>>();
  private readonly reach: Reach;
  private readonly surround: Surround;
  private get isApi() { return this.surround.api !== undefined; }
  private readonly parts?: ApiParts;
  /** New names of parameters and headers, and if they are required, by their places. */
  private readonly calls = new Map<string, { name?: string; required?: boolean }>();
  private readonly works = new Map<string, Map<string, Work>>();
  private readonly before: Map<string, Definition>;
  private readonly after: Map<string, Definition>;
  private readonly renamed: { file: string; pointer: string; name: string }[] = [];
  /** What is found once, because a large schema can have many changes. */
  private readonly at = new Map<string, string[]>();
  private readonly fieldsNow: Set<string>;
  private readonly fieldsBefore: Set<string>;
  private unknown?: [string, string][];
  private readonly gone: At[] = [];
  private readonly taken: { at: At; key: string }[] = [];
  private readonly emptied: At[] = [];
  /** Whole alternatives that go, with the fields that they were for. */
  private readonly cuts: { file: string; list: string; index: number; ids: string[] }[] = [];
  private closes = false;
  private users?: Map<string, Definition[]>;
  /** Where the objects of the original are. One without a name is at the field that has it. */
  private homes?: Map<string, string[]>;
  /** How many new objects were closed. */
  private shut = 0;
  private readonly fresh: { definition: Definition; value: unknown }[] = [];
  private readonly moves: { id: string; value: string; definition: Definition }[] = [];
  constructor(private readonly input: Input) {
    this.surround = input.surround ?? JSON_SCHEMA;
    this.before = new Map(input.was.map(d => [d.id, d]));
    this.after = new Map(input.now.map(d => [d.id, d]));
    const fields = (all: Definition[]) => new Set(all.flatMap(d => allParts(d.type).map(e => e.id)));
    this.fieldsNow = fields(input.now); this.fieldsBefore = fields(input.was);
    for (const [id, places] of Object.entries(input.links)) for (const p of places) this.at.set(spotKey(p), [...this.at.get(spotKey(p)) ?? [], id]);
    this.reach = new Reach(input.sources, input.was, input.owners, id => input.links[id]?.[0], input.picked, this.surround);
    if (this.surround.api) this.parts = new ApiParts(this.surround.api, this.surround.names, input.sources, input.links, input.was);
  }

  /** Does one change. A reason not to do it belongs to this field or definition. */
  private attempt(id: string, action: () => void) {
    try { action(); } catch (e) { if (!(e instanceof Refuse)) throw e; this.refuse(id, e.reason); }
  }
  private refuse(id: string, r: Reason) { const all = this.reasons.get(id) ?? []; if (!all.some(x => x.text === r.text)) this.reasons.set(id, [...all, r]); }
  private note(id: string, text: string) { this.notes.set(id, (this.notes.get(id) ?? new Set()).add(text)); }
  private work(value: string, spot: At, id: string): Work {
    const by = this.reach.carrier(value, spot), all = this.works.get(by) ?? new Map<string, Work>(), key = spotKey(spot);
    this.works.set(by, all);
    let w = all.get(key);
    if (!w) { const v = this.reach.value(spot); if (v === false) unsupported('The original does not allow anything here', spot); all.set(key, w = new Work({ file: spot.file, pointer: spot.pointer }, v)); }
    w.why.add(id);
    return w;
  }
  /** The schemas that decide about a value. */
  private looks(value: string): Spot[] { const owners = new Map((this.input.owners.get(value) ?? []).map(o => [spotKey(o), o])); return this.reach.of(value).filter(s => owners.has(spotKey(s)) && !owners.get(spotKey(s))!.other); }
  private others(value: string): Spot[] { const mine = new Set(this.looks(value).map(spotKey)); return this.reach.of(value).filter(s => !mine.has(spotKey(s))); }
  private readonly nameOf = (id: string) => {
    const field = [...this.before.values()].flatMap(d => allParts(d.type).map(e => ({ d, e }))).find(x => x.e.id === id.replace(/( item)+$/, ''));
    return field ? `${field.d.name ?? 'an object without a name'} / ${field.e.name}` : this.before.get(id)?.name ?? 'something without a name';
  };

  run(): Plan {
    for (const d of this.input.now) {
      const was = this.before.get(d.id);
      if (d.name && was?.name) this.definition(was, d); else if (d.name && !was) this.attempt(d.id, () => this.add(d));
    }
    for (const d of this.input.was) if (d.name && !this.after.has(d.id)) this.attempt(d.id, () => this.remove(d));
    return this.finish();
  }

  // ---- definitions ----

  private definition(was: Definition, now: Definition) {
    if (was.name !== now.name) this.attempt(now.id, () => {
      const [at] = this.input.links[now.id] ?? [], way = at ? steps(at.pointer) : [];
      if (at && !way.length) { this.work(now.id, at, now.id).set('title', now.name, ADDRESS); return; }
      if (!at || !this.surround.defines(at)) return unsupported('The original has no name for this. The application made its name from the place.', at);
      const around = at.pointer.slice(0, at.pointer.lastIndexOf('/')), there = around + step(now.name!);
      if (this.reach.value({ file: at.file, pointer: there }) !== undefined && !this.input.now.some(d => d !== now && this.input.links[d.id]?.some(l => l.file === at.file && l.pointer === there) && d.name !== this.before.get(d.id)?.name)) conflict(`The original has another definition called "${now.name}"`, { file: at.file, pointer: there });
      this.goodName(now.name!, at);
      const blind = this.surround.api?.blind(at) ?? [];
      if (blind.length) unsupported(`It is not certain what else uses this name: ${blind[0]}`, at);
      this.byName(at, was.name!, now.name!, now.id);
      this.renamed.push({ ...at, name: now.name! });
    });
    if (was.description !== now.description) this.attempt(now.id, () => { this.since('descriptions of definitions'); this.remark(now.id, 'description', now.description); });
    this.value(now.id, shapeOf(this.before, undefined, was), shapeOf(this.after, undefined, now), now.id);
  }
  /** A schema is always read in the way that made it. So what that way does not know would not come back. */
  private since(what: string) { if (this.input.reading < 5) unsupported(`This schema was imported before ${what} were known, so its original is still read in the old way. They cannot be written into it`); }
  private goodName(name: string, at?: At) { if (this.isApi && this.surround.api!.version.draft !== 2 && !COMPONENT.test(name)) unsupported(`${this.surround.language} allows only letters without accents, digits, ".", "-" and "_" in the name of a schema`, at); }
  /** The name of a schema can be a value in the messages, and no reference says it. */
  private byName(at: At, from: string, to: string, id: string) {
    for (const d of this.surround.names?.discriminators ?? []) {
      if (d.implied.has(spotKey(at))) unsupported(`"${from}" is a value in the messages too, because "${d.field}" decides by the name of the schema. So messages would change`, d.text);
      for (const m of d.mapping) if (m.target && spotKey(m.target) === spotKey(at)) { this.texts.push({ at: m.at, id, value: () => m.text === from ? to : this.readdress({ file: m.at.file, at: '', text: m.text, target: m.target }) }); this.note(id, `The value "${m.value}" of "${d.field}" leads to the new name. The value itself stays`); }
    }
  }
  /** Texts that are no reference and have to be written again. */
  private readonly texts: { at: At; id: string; value: () => string | undefined }[] = [];
  /** Nothing but a text says that this field is meant. */
  private byText(e: Element, spots: At[], to?: string) {
    const names = this.surround.names;
    if (!names) return;
    for (const d of names.deciding(e.name, spots)) {
      if (to === undefined) conflict(`"${e.name}" decides which schema a message has (discriminator)`, d.text);
      if (!spots.some(s => spotKey(s) === spotKey(d.at))) conflict(`"${e.name}" decides which schema a message has (discriminator), and this change is not for all of these schemas`, d.text);
      if (!this.texts.some(t => spotKey(t.at) === spotKey(d.text))) this.texts.push({ at: d.text, id: e.id, value: () => to });
      this.note(e.id, 'The discriminator of the original has the new name too');
    }
    for (const n of names.naming(e.name, spots)) conflict(`${n.what} in the original names it, and this is only a text`, n.at);
  }
  /** A discriminator goes with its alternatives, and nobody can say here what becomes of its values. */
  private free0(s: At) { const v = this.reach.value(s); if (this.isApi && own(v, 'discriminator')) unsupported('The original has a discriminator here. Which value belongs to which schema would have to be decided too', { file: s.file, pointer: `${s.pointer}/discriminator` }); }
  private add(d: Definition) {
    this.goodName(d.name!);
    const { main } = this.input.sources, root = this.reach.value({ file: main, pointer: '' });
    for (const k of this.surround.lists(root, 2020)) if (own(valueAt(root, k), d.name!)) conflict(`The original has another definition called "${d.name}", which was not imported`, { file: main, pointer: k + step(d.name!) });
    this.fresh.push({ definition: d, value: beside({ ...this.build(d.id, shapeOf(this.after, undefined, d), { file: main, pointer: this.list() }, false), ...d.description !== undefined && (this.since('descriptions of definitions'), { description: d.description }) }, this.reach.draft({ file: main, pointer: '' })) });
  }
  /** Where the main file has its definitions. */
  private list() { const root = this.reach.value({ file: this.input.sources.main, pointer: '' }); return this.surround.lists(root, this.reach.draft({ file: this.input.sources.main, pointer: '' }))[0]; }
  /** Adds definitions to their list, which can be missing, with what is around it. */
  private define(t: Text, root: unknown, all: [string, unknown][]) {
    const way = steps(this.list()), n = way.findIndex((_, i) => !isObject(valueAt(root, way.slice(0, i + 1).map(step).join(''))));
    if (n < 0) for (const [name, value] of all) t.insert(this.list(), { value }, name);
    else t.insert(way.slice(0, n).map(step).join(''), { value: way.slice(n + 1).reduceRight<unknown>((v, k) => ({ [k]: v }), Object.fromEntries(all)) }, way[n]);
  }
  private remove(d: Definition) {
    const [at] = this.input.links[d.id] ?? [], way = at ? steps(at.pointer) : [];
    if (!at) return;
    if (!way.length) unsupported('It is the file itself, so it cannot be taken out of it', at);
    // It is only a part of something else, which says itself what becomes of it.
    if (!this.surround.defines(at)) return;
    for (const x of this.surround.names?.discriminators ?? []) if (x.implied.has(spotKey(at)) && spotKey(x.at) !== spotKey(at) || x.mapping.some(m => m.target && spotKey(m.target) === spotKey(at))) conflict(`Messages can be of this kind: "${x.field}" decides it (discriminator)`, x.text);
    this.free(at, d.id);
    this.gone.push(at);
  }
  /** Nothing else needs what is inside of this place. */
  private free(at: At, id: string, itself = false) {
    const inside = (x: At) => x.file === at.file && (x.pointer === at.pointer || x.pointer.startsWith(`${at.pointer}/`));
    for (const [other, places] of Object.entries(this.input.links)) if (other !== id && this.after.get(other)?.name && this.before.get(other)?.name && places[0] && inside(places[0])) conflict(`The definition "${this.after.get(other)!.name}" is inside of it in the original`, places[0]);
    for (const r of this.reach.references) if (r.target && (itself || r.target.pointer !== at.pointer) && inside(r.target) && !inside({ file: r.file, pointer: r.at })) conflict(`"${r.text}" refers to ${r.target.pointer === at.pointer ? 'it' : 'something inside of it'}`, { file: r.file, pointer: r.at });
    const by = this.reach.usedOutside(at);
    if (by !== undefined) conflict(`"${by}" uses it too, and was not imported`, at);
  }

  // ---- values ----

  /** The type and the limits of a field, of the entries of a list, or of a definition. */
  private value(value: string, was: Shape, now: Shape, id: string, isNow = false, wasNull = isNow) {
    // A definition that got a name moves, with everything in it.
    const named = now.form === 'ref' && !this.before.get(now.ref!)?.name && this.before.has(now.ref!) ? this.after.get(now.ref!) : undefined;
    if (named) {
      if (!was.made.includes(named.id) && was.object?.id !== named.id) { this.attempt(id, () => unsupported('It uses a definition that had no name before, and that belonged to something else')); return; }
      this.moves.push({ id: named.id, value, definition: named });
      now = shapeOf(this.after, undefined, named);
    }
    this.attempt(id, () => {
      if (was.form === 'ref' && this.after.has(was.ref!) && !this.after.get(was.ref!)!.name) unsupported(`"${this.before.get(was.ref!)?.name}" has no name any more. Writing this into the original is not possible yet.`);
      if (this.input.reading < 4 && (now.form === 'union' || (now.nulls && !was.nulls))) unsupported(`This schema was imported before ${now.form === 'union' ? 'values of several kinds' : 'lists with null in them'} were known, so its original is still read in the old way. They cannot be written into it`);
      const kept = was.form === now.form && was.builtin === now.builtin && was.ref === now.ref;
      if (!kept) this.type(value, was, now, id, isNow);
      // A limit for this use stands beside the reference. The definition does not change.
      if (kept && now.form === 'ref') { const its = new Set(this.reach.of(now.ref!).filter(s => this.input.owners.get(now.ref!)?.some(o => spotKey(o) === spotKey(s))).map(spotKey)); this.limits(value, was.limits, now.limits, id, now, isNow, was, this.decided(value).filter(s => '$ref' in this.reach.rules(s) || !its.has(spotKey(s)))); if (now.limits.size) this.note(id, BESIDE); return; }
      if (kept || (was.form === 'builtin' && now.form === 'builtin')) this.limits(value, was.limits, now.limits, id, now, isNow, was);
    });
    if (was.form === 'list' && now.form === 'list' && was.unique !== now.unique) this.attempt(id, () => {
      this.since('lists without the same entry twice');
      const looks = this.decided(value);
      if (now.unique) { const s = looks.find(s => 'items' in this.reach.rules(s)) ?? this.first(looks); this.put1(this.work(value, s, id), 'uniqueItems', true, ['type', 'items', 'minItems', 'maxItems']); this.taken.push({ at: s, key: 'uniqueItems' }); }
      else for (const s of looks.filter(s => this.reach.rules(s).uniqueItems === true)) { this.work(value, s, id).drop('uniqueItems'); this.taken.push({ at: s, key: 'uniqueItems' }); }
    });
    if (was.words?.text !== now.words?.text && was.form === now.form) this.attempt(id, () => {
      this.since('descriptions of definitions');
      if (this.fieldsNow.has(value) && !this.reach.family.has(value)) unsupported('The type of this field has a description, but no name. The original has a place only for the description of the field');
      this.remark(value, 'description', now.words?.text, this.input.links[(was.words ?? now.words)!.id]);
    });
    if (was.form === 'list' && now.form === 'list') this.value(`${value} item`, shapeOf(this.before, was.items), shapeOf(this.after, now.items), id, now.nulls, was.nulls);
    if (was.form === 'union' && now.form === 'union') this.kinds(value, was.union!, now.union!, id);
    if (was.form === 'object' && now.form === 'object') this.fields(value, was.object!, now.object!, id);
    if (wasNull !== isNow) this.attempt(id, () => this.nullable(value, isNow, id, now));
  }

  /** The places that decide about a value of several kinds. Its alternatives are its kinds, so they are nothing beside it. */
  private choices(value: string): Spot[] {
    const all = this.looks(value), other = this.others(value).find(s => s.how !== 'condition' && !all.some(l => l.file === s.file && s.pointer.startsWith(`${l.pointer}/`)) && Object.keys(this.reach.rules(s)).some(k => RULES.has(k)));
    if (!all.length) unsupported('It contains itself, or the original describes it in a way that is not followed yet');
    if (other) unsupported('The original has several alternatives for it, and UDM does not say which one is meant', other);
    return all;
  }
  /** Where the original has the kinds: a list of alternatives, or a list of types. */
  private choice(value: string): { spot: Spot; key: 'oneOf' | 'anyOf' | 'type' } {
    const found = this.choices(value).flatMap(spot => { const r = this.reach.rules(spot); return (['oneOf', 'anyOf', 'type'] as const).filter(k => Array.isArray(r[k]) && (r[k] as unknown[]).filter(o => o !== 'null' && !isNull(o)).length > 1).map(key => ({ spot, key })); });
    return found.length === 1 ? found[0] : unsupported('The original says in several parts which kinds of value it can be', found[0]?.spot ?? this.looks(value)[0]);
  }
  private readonly word = (s: Shape) => s.form === 'object' ? 'object' : s.form === 'list' ? 'array' : s.form === 'builtin' && s.builtin !== 'any' ? TYPES[s.builtin!]?.type as string | undefined : undefined;
  /** What a type is, behind the definitions that it refers to. Several, if it is of several kinds. */
  private words(s: Shape, seen = new Set<string>()): string[] | undefined {
    if (s.form === 'ref') { if (seen.has(s.ref!)) return []; seen.add(s.ref!); return this.after.has(s.ref!) ? this.words(shapeOf(this.after, undefined, this.after.get(s.ref!)), seen) : undefined; }
    if (s.form === 'union') { const all = s.union!.options.map(o => this.words(shapeOf(this.after, o.type), seen)); return all.includes(undefined) ? undefined : all.flat() as string[]; }
    const w = this.word(s);
    return w === undefined ? undefined : [w === 'integer' ? 'number' : w];
  }
  /** What the import calls a kind that has no title. */
  private called(s: Shape, all: Map<string, Definition>): string | undefined { return s.form === 'ref' ? all.get(s.ref!)?.name : s.form === 'list' ? 'list' : this.word(s); }
  private kinds(value: string, was: Union, now: Union, id: string) {
    const old = new Map(was.options.map(o => [o.id, o])), next = new Set(now.options.map(o => o.id)), gone = was.options.filter(o => !next.has(o.id)), added = now.options.filter(o => !old.has(o.id));
    if (was.kind !== now.kind) this.attempt(id, () => {
      const { spot, key } = this.choice(value);
      if (key === 'type') unsupported('The original has a list of types here. They can never be mixed up, so this is no choice that could be another one', spot);
      if (now.kind !== 'oneOf' && now.kind !== 'anyOf') unsupported('The original has alternatives here, and says if exactly one of them has to fit, or at least one', spot);
      const w = this.work(value, spot, id), to = now.kind as 'oneOf' | 'anyOf';
      if (w.has(to)) unsupported(`The original has "${to}" here too`, spot);
      w.rekey(key, to, w.get(key));
      this.renamed.push({ file: spot.file, pointer: `${spot.pointer}/${key}`, name: to });
      this.taken.push({ at: spot, key });
    });
    for (const o of now.options) {
      const x = old.get(o.id);
      if (!x) continue;
      const [before, after] = [this.called(shapeOf(this.before, x.type), this.before), this.called(shapeOf(this.after, o.type), this.after)];
      if (x.name !== o.name || (before !== after && o.name !== after)) this.attempt(o.id, () => {
        const looks = this.looks(o.id), [s] = looks, one = looks.length === 1 && !this.reach.together(o.id, s) && this.reach.carrier(o.id, s) === o.id, title = one && own(this.reach.value(s), 'title');
        if (o.name === after && !title) return;
        if (!one) unsupported(`The original has no name for this kind. The application made it from its type${after ? `, and here it is "${after}"` : ''}`, s);
        const w = this.work(o.id, s, o.id);
        if (o.name === after) w.drop('title'); else w.set('title', o.name, ADDRESS);
        this.taken.push({ at: s, key: 'title' });
      });
      this.value(o.id, shapeOf(this.before, x.type), shapeOf(this.after, o.type), o.id);
    }
    if (gone.length || added.length) for (const [i, o] of [...gone, ...added].entries()) this.attempt(o.id, () => { const at = this.choice(value); this.free0(at.spot); if (i < gone.length) this.dropKind(value, o, at); else this.addKind(value, o, now, at); });
  }
  private dropKind(value: string, o: Union['options'][number], { spot, key }: { spot: Spot; key: 'oneOf' | 'anyOf' | 'type' }) {
    const was = shapeOf(this.before, o.type), looks = this.looks(o.id);
    if (key !== 'type') {
      const at = looks.length === 1 && !this.reach.together(o.id, looks[0]) ? new RegExp(`^/${key}/(\\d+)$`).exec(looks[0].file === spot.file && looks[0].pointer.startsWith(spot.pointer) ? looks[0].pointer.slice(spot.pointer.length) : '') : null;
      if (!at) return unsupported('The original has no alternative that is only for this kind', looks[0] ?? spot);
      this.free(looks[0], o.id, true);
      const w = this.work(value, spot, o.id), all = list((this.reach.value(spot) as Record<string, unknown>)[key]), index = Number(at[1]);
      const entry = w.entries.find(e => e.was === key)!;
      // The list as it is now, without this one of the original.
      entry.value = list(entry.value).filter(x => x !== all[index]);
      this.cuts.push({ file: spot.file, list: `${spot.pointer}/${key}`, index, ids: [o.id] });
      this.emptied.push({ file: spot.file, pointer: looks[0].pointer });
      this.note(o.id, 'The whole alternative of the original goes with it, and everything else that is said there');
      return;
    }
    const word = this.word(was) ?? unsupported('The original has no type that is only for this kind', spot), w = this.work(value, spot, o.id), types = list(w.get('type'));
    if (was.form !== 'builtin') unsupported('The original describes this kind and the others in one part. Writing this into it is not possible yet', spot);
    if (['enum', 'const'].some(k => w.has(k))) unsupported('The original has one list of values for all kinds', spot);
    if (!types.includes(word)) unsupported('The original has no type that is only for this kind', spot);
    const left = types.filter(t => t !== word);
    w.set('type', left.length === 1 ? left[0] : left);
    for (const { key: k } of [...w.entries]) if (Object.hasOwn(ABOUT, k) && ABOUT[k] === KIND[was.builtin!]) {
      if (this.known(was, k, w.get(k)) || was.limits.has(k) || (EXCLUSIVE[k.replace('exclusiveM', 'm')] === k && was.limits.has(k.replace('exclusiveM', 'm')))) { w.drop(k); this.taken.push({ at: spot, key: k }); } else this.takeOut(o.id, w, spot, k, `The original has the rule "${k}", which only makes sense for this kind`);
    }
    if (KIND[was.builtin!] === 'string') for (const k of ['format', 'contentEncoding']) if (w.has(k)) { if (TYPES[was.builtin!]?.[k] === w.get(k) || (k === 'format' && was.limits.get(k) === w.get(k))) { w.drop(k); this.taken.push({ at: spot, key: k }); } else this.takeOut(o.id, w, spot, k, `The original has "${k}", which only makes sense for this kind`); }
  }
  private addKind(value: string, o: Union['options'][number], now: Union, { spot, key }: { spot: Spot; key: 'oneOf' | 'anyOf' | 'type' }) {
    const s = shapeOf(this.after, o.type), w = this.work(value, spot, o.id);
    if (key === 'type') {
      const { type, ...more } = this.make(s, spot, false), types = list(w.get('type'));
      if (s.form !== 'builtin' || typeof type !== 'string') return unsupported('The original has a list of types here, and this kind needs more than a type', spot);
      if (types.includes(type) || (['integer', 'number'].includes(type) && types.some(t => t === 'integer' || t === 'number'))) return conflict('The original has this type already', spot);
      if ('enum' in more || ['enum', 'const'].some(k => w.has(k))) unsupported('In the original, a list of values would be for all kinds', spot);
      const twice = Object.keys(more).find(k => w.has(k)) ?? w.entries.find(e => RULES.has(e.key) && ABOUT[e.key] === KIND[s.builtin!])?.key;
      if (twice) conflict(`The original has the rule "${twice}" here, and it would count for this kind`, spot);
      w.set('type', [...types, type]);
      for (const [k, v] of Object.entries(more)) w.set(k, v, ['type']);
      if (o.name !== type) unsupported(`The original has no name for this kind. Call it "${type}"`, spot);
      return;
    }
    // Of "exactly one", a new alternative could take away what fits another one.
    if (key === 'oneOf') {
      const own = this.words(s), clash = now.options.find(x => { if (x === o) return false; const its = this.words(shapeOf(this.after, x.type)); return !own || !its || its.some(t => own.includes(t)); });
      if (clash) conflict(`Exactly one alternative of the original has to fit. A message could fit this one and "${clash.name}", and would not be allowed any more`, spot);
    }
    const made = this.build(o.id, s, { file: spot.file, pointer: `${spot.pointer}/${key}/0` }, false), called = this.called(s, this.after);
    w.entries.find(e => e.was === key)!.value = [...list(w.entries.find(e => e.was === key)!.value), beside({ ...o.name !== called && { title: o.name }, ...made }, this.reach.draft(spot))];
  }

  /** Conditions that would go on to say something about the old type. */
  private conditions(value: string, kinds = false) {
    for (const s of this.others(value)) {
      // Its own alternatives go with the old type, also the one for null.
      if (kinds && (s.how === 'alternative' || this.looks(value).some(l => l.file === s.file && s.pointer.startsWith(`${l.pointer}/`)))) continue;
      const rule = Object.keys(this.reach.rules(s)).find(k => RULES.has(k) && !['allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else', '$ref', 'dependentSchemas'].includes(k));
      if (rule && !this.twin(value, s)) conflict(`${s.how === 'condition' ? 'A condition' : s.how === 'alternative' ? 'One of several alternatives' : 'Another part'} of the original also has a rule for it ("${rule}")`, s);
    }
  }
  /** The same schema once more, such as a field that all alternatives have. */
  private twin(value: string, s: Spot): Spot | undefined { return s.how === 'alternative' || s.how === 'rule' ? this.looks(value).find(l => same(this.reach.value(l), this.reach.value(s))) : undefined; }

  private decided(value: string): Spot[] {
    const all = this.looks(value), other = this.others(value).find(s => s.how === 'alternative' && !this.twin(value, s) && Object.keys(this.reach.rules(s)).some(k => RULES.has(k)));
    if (!all.length) unsupported('It contains itself, or the original describes it in a way that is not followed yet');
    if (other) unsupported('The original has several alternatives for it, and UDM does not say which one is meant', other);
    const several = all.find(s => this.reach.carrier(value, s) !== value && !Array.isArray(this.reach.rules(s).type));
    if (several) unsupported('The original has several alternatives of this kind, and UDM does not say which one is meant', several);
    return all;
  }

  private type(value: string, was: Shape, now: Shape, id: string, isNow: boolean) {
    if (now.builtin === 'float' && !this.surround.api) unsupported('JSON Schema does not tell "float" from other numbers. Use "decimal".');
    const looks = was.form === 'union' ? this.choices(value) : this.decided(value), draft = this.reach.draft(looks[0]), choice = was.form === 'union' ? this.choice(value) : undefined;
    if (choice?.key === 'type' && was.union!.options.some(o => shapeOf(this.before, o.type).form !== 'builtin')) unsupported('The original describes all kinds in one part. Writing this into it is not possible yet', choice.spot);
    if (now.builtin === 'binary' && draft < 7 && draft > 3) unsupported(`${this.surround.draft} has nothing for "binary"`, looks[0]);
    // The Schema Editor keeps the limits when the type changes.
    if (now.form === 'builtin') for (const k of now.limits.keys()) if (k === 'format' ? !['string', 'decimal'].includes(KIND[now.builtin!]) || TYPES[now.builtin!]?.format !== undefined : DIGITS.includes(k) ? now.builtin !== 'decimal' : Object.hasOwn(ABOUT, k) && ABOUT[k] !== KIND[now.builtin!]) conflict(`The limit "${k}" in the schema does not fit the type "${now.builtin}". Take it out there`);
    if (was.form !== 'ref' && was.form !== 'builtin') looks.forEach(s => this.free0(s));
    this.conditions(value, was.form === 'union');
    const says = looks.filter(s => { const r = this.reach.rules(s); return ['type', '$ref', 'enum', 'const', ...choice && choice.key !== 'type' ? [choice.key] : [], ...Object.keys(ABOUT)].some(k => k in r); });
    if (was.form === 'ref' && now.form === 'ref') {
      const s = says.filter(s => typeof this.reach.rules(s).$ref === 'string');
      if (s.length !== 1) unsupported('The original combines several schemas here', says[0]);
      this.work(value, s[0], id).set('$ref', this.address(s[0], now.ref!));
      return;
    }
    const kind = now.form === 'builtin' ? KIND[now.builtin!] : now.form === 'list' ? 'array' : now.form === 'object' ? 'object' : undefined, simple = was.form === 'builtin' && now.form === 'builtin';
    if (!simple && says.length > 1) unsupported('The original combines several schemas here', says[0]);
    const want: Record<string, unknown> = now.form === 'builtin' ? written(now.builtin!, draft) ?? unsupported(`The type "${now.builtin}" is not known`) : {}, target = says.length ? says : [looks[0]];
    let typed = false;
    for (const s of target) {
      const w = this.work(value, s, id), types = [w.get('type')].flat().filter(t => t !== undefined), hasNull = types.includes('null') || (draft === 3 && w.get('nullable') === true);
      if (types.filter(t => t !== 'null').length > 1 && this.reach.together(value, s)) {
        const before = this.word(was);
        if (!simple || !want.type || !before || !types.includes(before) || ['enum', 'const'].some(k => w.has(k))) return unsupported('The original describes this kind and the others in one part. Writing this into it is not possible yet', s);
        if (before !== want.type && types.includes(want.type)) conflict('The original has this type already', s);
        if (was.builtin === 'binary' || want.contentEncoding) unsupported('The original describes this kind and the others in one part. Writing this into it is not possible yet', s);
        w.set('type', types.map(t => t === before ? want.type : t));
        const format = w.get('format');
        if (isType(was.builtin, format, this.isApi) && format !== want.format) { w.drop('format'); this.taken.push({ at: s, key: 'format' }); }
        if (want.format) { if (w.has('format') && w.get('format') !== want.format && w.get('format') !== was.limits.get('format')) conflict(`The original says that it is a text in the format "${w.get('format')}"`, s); w.set('format', want.format, ['type']); }
        if (KIND[was.builtin!] !== kind) for (const { key } of [...w.entries]) if (RULES.has(key) && Object.hasOwn(ABOUT, key) && ABOUT[key] === KIND[was.builtin!] && !this.known(was, key, w.get(key))) this.takeOut(id, w, s, key, `The original has the rule "${key}", which only makes sense for the old type`);
        typed = true;
        continue;
      }
      if (simple) {
        const format = w.get('format'), mapped = isType(was.builtin, format, this.isApi);
        if (mapped) { if (want.format) w.set('format', want.format); else w.drop('format'); this.taken.push({ at: s, key: 'format' }); } else if (format !== undefined && format === was.limits.get('format')) { if (want.format) { w.set('format', want.format); this.taken.push({ at: s, key: 'format' }); } } else if (format !== undefined && (want.format || kind !== 'string')) this.takeOut(id, w, s, 'format', `The original says that it is a text in the format "${format}"`);
        if (w.get('contentEncoding') === 'base64' && was.builtin === 'binary' && !want.contentEncoding) { w.drop('contentEncoding'); this.taken.push({ at: s, key: 'contentEncoding' }); }
        if (types.length || !typed) this.setType(w, want.type as string | undefined, types, hasNull, isNow);
        // What said nothing about its type could also be null.
        if (!types.length && !typed && isNow && was.builtin === 'any' && want.type) this.orNull(w);
        if (!typed) for (const k of ['format', 'contentEncoding']) if (want[k] !== undefined) w.set(k, want[k], ['type']);
        typed = true;
      } else {
        // Its parts go with the old type. What UDM does not know about them is said.
        const dynamic = was.object && 'object' in was.object.type && was.object.type.object.entries, parts = choice && choice.key !== 'type' ? [choice.key] : was.form === 'ref' ? ['$ref'] : was.form === 'list' ? ['type', 'items', 'minItems', 'maxItems', ...was.unique ? ['uniqueItems'] : []] : was.form === 'object' ? ['type', 'properties', 'required', ...dynamic ? [...ANY_NAME, 'propertyNames'] : typeof w.get('additionalProperties') === 'boolean' ? ['additionalProperties'] : []] : ['type', ...LIMIT_KEYS, ...['format', 'multipleOf'].filter(k => this.known(was, k, w.get(k))), ...isType(was.builtin, w.get('format'), this.isApi) ? ['format'] : [], ...was.builtin === 'binary' ? ['contentEncoding'] : []];
        if (choice && choice.key !== 'type') { const at = { file: s.file, pointer: `${s.pointer}/${choice.key}` }; this.free(at, id, true); this.emptied.push(at); this.note(id, 'All alternatives of the original go with it, and everything else that is said there'); }
        if (was.form === 'list' || was.form === 'object') { this.free({ file: s.file, pointer: `${s.pointer}/${was.form === 'list' ? 'items' : 'properties'}` }, id); for (const k of dynamic ? [...ANY_NAME, 'propertyNames'] : []) if (typeof w.get(k) === 'object') { this.free({ file: s.file, pointer: `${s.pointer}/${k}` }, id, true); this.emptied.push({ file: s.file, pointer: `${s.pointer}/${k}` }); } this.note(id, `Everything that the original says about ${was.form === 'list' ? 'its entries' : 'its fields'} goes with it`); }
        if (this.beside(now)) this.note(id, BESIDE);
        if (hasNull && draft === 3) parts.push('nullable');
        const made = Object.entries(this.build(id, now, s, hasNull || Boolean(choice && list(w.get(choice.key)).some(isNull))) as object), at = w.entries.findIndex(e => parts.includes(e.key)), before = at > 0 ? [w.entries[at - 1].key] : at < 0 ? [...ADDRESS, 'title', 'description'] : [];
        w.drop(...parts);
        for (const key of parts) this.taken.push({ at: s, key });
        this.emptied.push(...['items', 'properties'].filter(k => parts.includes(k)).map(k => ({ file: s.file, pointer: `${s.pointer}/${k}` })));
        if (at === 0) w.entries.unshift(...made.map(([key, v]) => ({ key, value: v }))); else made.reduce((last, [k, v]) => { w.set(k, v, last); return [k]; }, before);
      }
      for (const { key } of [...w.entries]) if (RULES.has(key) && Object.hasOwn(ABOUT, key) && !(key === 'required' && this.reach.itself(s)) && ABOUT[key] !== kind && kind !== undefined && !(simple && this.known(was, key, w.get(key)))) this.takeOut(id, w, s, key, `The original has the rule "${key}", which only makes sense for ${{ string: 'a text', decimal: 'a number', object: 'an object', array: 'a list' }[ABOUT[key] as string]}`);
      if (now.form === 'ref') for (const { key } of [...w.entries]) if (RULES.has(key) && !['$ref', 'anyOf'].includes(key) && !now.limits.has(key) && !(key === 'multipleOf' && now.limits.has('fractionDigits'))) this.takeOut(id, w, s, key, `The original has the rule "${key}" here, and it would count beside the definition`);
    }
  }
  /** A limit of UDM says this keyword of the original, so it is no rule that only the original has. */
  private known(was: Shape, key: string, v: unknown) { return LIMIT_KEYS.includes(key) || (key === 'multipleOf' && was.limits.has('fractionDigits') && digitsOfStep(v) !== undefined) || (key === 'format' && v !== undefined && was.limits.get('format') === v); }
  /** A rule that only the original has goes only if the architect has decided it. */
  private takeOut(id: string, w: Work, s: At, key: string, why: string) {
    if (this.input.decided?.(id, s, key) !== 'take-out') conflict(why, s, undefined, [{ choice: 'take-out', rule: key, place: { file: s.file, pointer: s.pointer } }]);
    const v = w.get(key), at = { file: s.file, pointer: s.pointer + step(key) };
    if (typeof v === 'object' && v !== null) { this.free(at, id, true); this.emptied.push(at); }
    w.drop(key);
    this.taken.push({ at: s, key });
    this.note(id, `"${key}": ${short(v)} is taken out of the original`);
  }
  /** "Anything" allows null in OpenAPI, and nothing takes it away. */
  private anything(at?: At): never { return unsupported(`${this.surround.language} cannot say "anything but null". Say in the schema that it can be null too`, at); }
  private orNull(w: Work) { if (this.reach.draft(w.spot) === 3) w.set('nullable', true, ['type']); else w.set('type', [w.get('type'), 'null']); }
  private setType(w: Work, type: string | undefined, types: unknown[], hasNull: boolean, isNow: boolean) {
    const others = types.filter(t => t !== 'null');
    if (type === undefined && this.reach.draft(w.spot) < 4) { if (!isNow) this.anything(w.spot); w.drop('type', 'nullable'); this.taken.push({ at: w.spot, key: 'nullable' }); return; }
    if (type === undefined) { if (isNow && !/\/oneOf\/\d+$/.test(w.spot.pointer)) w.drop('type'); else w.set('type', NOT_NULL, [...ADDRESS, 'title', 'description']); return; }
    if (!types.length) { const first = w.entries.findIndex(e => ![...ADDRESS, 'title', 'description'].includes(e.key)); w.entries.splice(first < 0 ? w.entries.length : first, 0, { key: 'type', value: type }); return; }
    w.set('type', !hasNull || !types.includes('null') ? type : others.length ? types.flatMap(t => t === 'null' ? [t] : t === others[0] ? [type] : []) : [type, 'null']);
  }

  private limits(value: string, was: Map<string, unknown>, now: Map<string, unknown>, id: string, shape: Shape, isNow: boolean, before: Shape, places?: Spot[]) {
    const base = this.baseOf(shape, this.after), exact = this.input.reading > 4 && base !== 'integer', turned = this.input.reading > 4 && KIND[base ?? ''] === 'decimal' && base !== 'integer' && this.baseOf(before, this.before) === 'integer', done = new Set<boolean>();
    for (const kind of new Set([...was.keys(), ...now.keys()])) {
      const v = now.get(kind);
      if (same(was.get(kind), v) && !(turned && AMOUNTS.includes(kind))) continue;
      if (NEW_LIMITS.includes(kind)) this.since('limits of this kind');
      const looks = places ?? this.decided(value), keys = kind === 'enum' ? ['enum', 'const'] : [kind, ...EXCLUSIVE[kind] ? [EXCLUSIVE[kind]] : []], have = looks.filter(s => keys.some(k => k in this.reach.rules(s)));
      if (AMOUNTS.includes(kind) && (exact || (kind.startsWith('ex') && v === undefined))) { const low = /min/i.test(kind); if (!done.has(low)) { done.add(low); this.end(value, low, was, exact ? now : new Map(), looks, id, turned); } }
      else if (kind.startsWith('ex')) conflict(this.whole(kind, v));
      else if (kind === 'fractionDigits') this.digits(value, was.get(kind) as number | undefined, v, looks, id, base);
      else if (kind === 'totalDigits') unsupported(TOTAL);
      else if (kind === 'format') this.format(value, was.get(kind), v, looks, id, base);
      else if (SIZES.includes(kind)) this.size(value, kind, was.get(kind) as number | undefined, v, have, looks, id);
      else if (kind === 'pattern') {
        if (have.length > 1) unsupported('The original has several patterns for it', have[0]);
        const s = have[0] ?? this.first(looks), w = this.work(value, s, id), p = v === undefined ? undefined : toJson(String(v), 'json');
        if (v !== undefined && !p) unsupported(`The pattern "${v}" is not valid`);
        if (p) this.put1(w, 'pattern', p.text, ['type', 'minLength', 'maxLength']); else w.drop('pattern');
      } else if (kind === 'enum') {
        if (have.length > 1) unsupported('The original has several lists of allowed values for it', have[0]);
        if (looks.some(s => this.reach.together(value, s))) unsupported('In the original, a list of values is for all kinds', looks[0]);
        const s = have[0] ?? this.first(looks), w = this.work(value, s, id), next = v as unknown[] | undefined, old = 'const' in this.reach.rules(s) ? [w.get('const')] : list(w.get('enum')), known = old.filter(o => o === null || next?.some(n => same(n, o)));
        if (next && (!Array.isArray(next) || !next.length)) unsupported('The list of allowed values is empty');
        if (!next) { w.drop('enum', 'const'); if (!looks.some(l => 'type' in this.reach.rules(l)) && !w.has('type')) this.setType(w, TYPES[shape.builtin ?? '']?.type as string | undefined, [], false, isNow); if (isNow && w.has('type') && typeof w.get('type') === 'string') this.orNull(w); } else {
          const all = [...known.filter(o => o !== null), ...next.filter(n => !old.some(o => same(o, n))), ...old.includes(null) || (isNow && !have.length) ? [null] : []];
          if (w.has('const')) { if (all.length === 1) w.set('const', all[0]); else w.rekey('const', 'enum', all); } else this.put1(w, 'enum', all, ['type', 'format']);
        }
      } else unsupported(`The limit "${kind}" is not known`);
      for (const s of this.others(value)) if (s.how === 'condition' && keys.some(k => k in this.reach.rules(s))) this.note(id, `A condition in the original also has "${keys.find(k => k in this.reach.rules(s))}" for it. It was not changed.`);
    }
  }
  /** What a value is, also behind a reference. */
  private baseOf(s: Shape, all: Map<string, Definition>) { for (let n = 0; s.form === 'ref' && n < 50; n++) s = shapeOf(all, undefined, all.get(s.ref!)); return s.builtin; }
  private whole(kind: string, v: unknown) { const low = /min/i.test(kind); return `For a whole number, "${low ? 'more' : 'less'} than ${v as number}" and "at ${low ? 'least' : 'most'} ${low ? Math.floor(v as number) + 1 : Math.ceil(v as number) - 1}" are the same, and the import only knows the second. Use the limit "${low ? 'minimum' : 'maximum'}"`; }
  /**
   * One end of a range, for numbers that can have digits after the point. "More than 5" and "at least 5" are two limits
   * here, as they are in UDM. Draft 4 has one number for both, and a word that says which of them it is.
   */
  private end(value: string, low: boolean, was: Map<string, unknown>, now: Map<string, unknown>, looks: Spot[], id: string, turned: boolean) {
    const plain = low ? 'minimum' : 'maximum', open = EXCLUSIVE[plain], kinds = [plain, open], states = looks.map(s => {
      const r = this.reach.rules(s), one = this.reach.draft(s) <= 4, get = (k: string) => { const v = !one ? r[k] : (r[open] === true) === (k === open) ? r[plain] : undefined; return typeof v === 'number' ? v : undefined; };
      const is: Record<string, number | undefined> = { [plain]: get(plain), [open]: get(open) }, then = { ...is };
      // The rules were read for a whole number. Now they have to say what was read.
      if (turned) { const all = [is[plain] === undefined ? [] : low ? Math.ceil(is[plain]) : Math.floor(is[plain]), is[open] === undefined ? [] : low ? Math.floor(is[open]) + 1 : Math.ceil(is[open]) - 1].flat(); then[plain] = all.length ? low ? Math.max(...all) : Math.min(...all) : undefined; then[open] = undefined; }
      return { s, one, is, then };
    });
    for (const k of kinds) {
      const [a, v] = [was.get(k), now.get(k)], have = states.filter(x => x.then[k] !== undefined), other = k === plain ? open : plain;
      if (same(a, v)) continue;
      if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) unsupported(`The limit "${k}" is not a number`);
      if (a !== undefined && !have.length) unsupported('The limit comes from another rule of the original', looks[0]);
      if (v === undefined) { for (const x of have) x.then[k] = undefined; continue; }
      if (a === undefined) { (states.find(x => x.is[other] !== undefined && now.get(other) === undefined) ?? states.find(x => x.s === this.first(looks)))!.then[k] = v as number; continue; }
      // All that are stricter have to give way. If none is, the strictest one becomes stricter.
      const at = (x: typeof have[number]) => x.then[k]!, stricter = have.filter(x => low ? at(x) > (v as number) : at(x) < (v as number)), exact = have.some(x => at(x) === v), strictest = have.toSorted((x, y) => low ? at(y) - at(x) : at(x) - at(y))[0];
      for (const x of stricter.length ? stricter : exact ? [] : [strictest]) x.then[k] = v as number;
    }
    for (const { s, one, is, then } of states) {
      if (same(is, then)) continue;
      const w = this.work(value, s, id), gone = kinds.filter(k => is[k] !== undefined && then[k] === undefined), more = kinds.filter(k => then[k] !== undefined && then[k] !== is[k]), after = ['type', 'format', 'multipleOf', ...low ? [] : ['minimum', 'exclusiveMinimum']];
      if (one) {
        if (kinds.every(k => then[k] !== undefined)) unsupported(`${this.surround.api ? this.surround.language : 'This version of JSON Schema'} has only one number for "${plain}" and "${open}"`, s);
        const v = then[plain] ?? then[open];
        if (v === undefined) { w.drop(plain, open); continue; }
        this.put1(w, plain, v, after);
        if (then[open] !== undefined) this.put1(w, open, true, [plain]); else w.drop(open);
      } else if (gone.length === 1 && more.length === 1 && gone[0] !== more[0]) w.rekey(gone[0], more[0], then[more[0]]);
      else { w.drop(...gone); for (const k of more) this.put1(w, k, then[k], after); }
    }
  }
  /** "Two digits after the point" is a step of 0.01 here, and nothing else is. */
  private digits(value: string, was: number | undefined, v: unknown, looks: Spot[], id: string, base: string | undefined) {
    const of = (s: Spot) => digitsOfStep(this.reach.rules(s).multipleOf), have = looks.filter(s => of(s) !== undefined), put = (s: Spot, w = this.work(value, s, id)) => { this.put1(w, 'multipleOf', stepOfDigits(v as number) ?? unsupported(TOO_SMALL), ['type', 'format']); this.taken.push({ at: s, key: 'multipleOf' }); };
    if (was !== undefined && !have.length) unsupported('The limit comes from another rule of the original', looks[0]);
    if (v === undefined) { for (const s of have) { this.work(value, s, id).drop('multipleOf'); this.taken.push({ at: s, key: 'multipleOf' }); } return; }
    if (!Number.isInteger(v) || (v as number) < 0) unsupported('The limit "fractionDigits" is not a whole number');
    if (base !== 'decimal') conflict('The limit "fractionDigits" has no effect on this type. Take it out there');
    if (!have.length) { const s = this.first(looks), w = this.work(value, s, id); if (w.has('multipleOf')) this.takeOut(id, w, s, 'multipleOf', `The original has another step for this number: ${short(w.get('multipleOf'))}`); put(s, w); return; }
    const stricter = have.filter(s => of(s)! < (v as number)), exact = have.some(s => of(s) === v), strictest = have.toSorted((a, b) => of(a)! - of(b)!)[0];
    for (const s of stricter.length ? stricter : exact ? [] : [strictest]) put(s);
  }
  private format(value: string, was: unknown, v: unknown, looks: Spot[], id: string, base: string | undefined) {
    const have = looks.filter(s => was !== undefined && this.reach.rules(s).format === was), note = (s: Spot) => this.taken.push({ at: s, key: 'format' });
    if (was !== undefined && !have.length) unsupported('The format comes from another rule of the original', looks[0]);
    this.goodFormat(v, base);
    if (looks.some(s => this.reach.together(value, s)) && KIND[base!] !== 'string') unsupported('The original has a list of types here. A format beside it is for the text', looks[0]);
    for (const s of have) { const w = this.work(value, s, id); if (w.get('format') !== was) continue; if (v === undefined) w.drop('format'); else w.set('format', v); note(s); }
    if (have.length || v === undefined) return;
    const s = this.first(looks), w = this.work(value, s, id);
    if (w.has('format')) this.takeOut(id, w, s, 'format', `The original has another format here: ${short(w.get('format'))}`);
    this.put1(w, 'format', v, ['type']); note(s);
  }
  private goodFormat(v: unknown, base: string | undefined) {
    if (v === undefined) return;
    if (typeof v !== 'string' || !v.trim()) unsupported('The format is not a text');
    if (!['string', 'decimal'].includes(KIND[base!]) || TYPES[base!]?.format !== undefined || (this.isApi && base === 'binary')) conflict(`A format has no place beside the type "${base}". Take the limit out there`);
    const as = KIND[base!] === 'string' && Object.hasOwn(AS_TYPE, v as string) ? AS_TYPE[v as string] : !this.isApi ? undefined : KIND[base!] === 'string' && (v === 'byte' || v === 'binary') ? 'binary' : base === 'decimal' && (v === 'float' || v === 'double') ? 'float' : undefined;
    if (as) conflict(`The format "${v as string}" is a type in the schema. Use the type "${as}"`);
  }
  /** A limit as keywords, for something new. */
  private words1(k: string, v: unknown, base: string | undefined, draft: Draft, all: Map<string, unknown>): Record<string, unknown> {
    if (!NEW_LIMITS.includes(k)) return k === 'pattern' ? { pattern: (toJson(String(v), 'json') ?? unsupported(`The pattern "${v}" is not valid`)).text } : { [k]: v };
    this.since('limits of this kind');
    if (k === 'totalDigits') return unsupported(TOTAL);
    if (k === 'format') { this.goodFormat(v, base); return { format: v }; }
    if (k === 'fractionDigits') { if (base !== 'decimal' || !Number.isInteger(v)) conflict('The limit "fractionDigits" has no effect on this type. Take it out there'); return { multipleOf: stepOfDigits(v as number) ?? unsupported(TOO_SMALL) }; }
    if (base === 'integer') conflict(this.whole(k, v));
    if (KIND[base!] !== 'decimal') unsupported(`The limit "${k}" does not fit the type`);
    const plain = k.replace('exclusiveM', 'm');
    if (draft > 4) return { [k]: v };
    if (all.has(plain)) unsupported(`${this.surround.api ? this.surround.language : 'This version of JSON Schema'} has only one number for "${plain}" and "${k}"`);
    return { [plain]: v, [k]: true };
  }
  /** In the older drafts, nothing beside a reference counts. So both stand in "allOf". */
  private put1(w: Work, key: string, v: unknown, after: string[]) {
    if (this.reach.draft(w.spot) > 7 || w.has(key) || !(w.has('$ref') || (w.was as Record<string, unknown> | undefined)?.$ref !== undefined)) { w.set(key, v, after); return; }
    if (w.has('$ref')) { if (w.entries.some(e => e.key !== '$ref' && RULES.has(e.key))) unsupported('Rules beside "$ref" have no effect in this draft. They would have one afterwards.', w.spot); w.rekey('$ref', 'allOf', [{ $ref: w.get('$ref') }, { [key]: v }]); } else { const [ref, more] = w.get('allOf') as [unknown, object]; w.set('allOf', [ref, { ...more, [key]: v }]); }
  }
  /** Where a new rule fits: beside the type. */
  private first(looks: Spot[]) { return looks.find(s => 'type' in this.reach.rules(s)) ?? looks[0]; }
  private size(value: string, kind: string, was: number | undefined, v: unknown, have: Spot[], looks: Spot[], id: string) {
    const x = EXCLUSIVE[kind], low = kind.startsWith('min'), hard = (s: Spot) => { const r = this.reach.rules(s); return typeof r[x] === 'number' ? r[x] as number : r[kind] as number; };
    if (v === undefined) { for (const s of have) this.work(value, s, id).drop(kind, x); if (!have.length) unsupported('The limit comes from another rule of the original'); return; }
    if (typeof v !== 'number' || !Number.isFinite(v)) unsupported(`The limit "${kind}" is not a number`);
    if (was !== undefined && !have.length) unsupported('The limit comes from another rule of the original', looks[0]);
    if (!have.length) { const s = this.first(looks); this.put1(this.work(value, s, id), kind, v, ['type', 'format', 'items', ...SIZES.slice(0, SIZES.indexOf(kind))]); return; }
    // All that are stricter have to give way. If none is, the strictest one becomes stricter.
    const stricter = have.filter(s => low ? hard(s) > (v as number) : hard(s) < (v as number)), exact = have.some(s => hard(s) === v && !(x in this.reach.rules(s))), strictest = have.toSorted((a, b) => low ? hard(b) - hard(a) : hard(a) - hard(b))[0];
    for (const s of stricter.length ? stricter : exact ? [] : [strictest]) {
      const w = this.work(value, s, id), numeric = typeof w.get(x) === 'number';
      if (x && w.has(x) && w.get(x) !== false) this.note(id, `The original said ${low ? 'more' : 'less'} than ${numeric ? w.get(x) : w.get(kind)}. Now it says ${low ? 'at least' : 'at most'} ${v}.`);
      if (numeric && !w.has(kind)) w.rekey(x, kind, v); else { w.set(kind, v, ['type']); if (x && w.get(x) !== false) w.drop(x); }
    }
  }

  private nullable(value: string, on: boolean, id: string, shape: Shape) {
    const looks = shape.form === 'union' ? this.choices(value) : this.decided(value);
    let done = false;
    for (const s of looks) {
      const r = this.reach.rules(s), w = this.works.get(value)?.get(spotKey(s)), has = (k: string) => w ? w.has(k) : k in r, get = (k: string) => w ? w.get(k) : r[k], put = () => this.work(value, s, id);
      if (on) {
        if (has('const')) unsupported('The original allows only one value here', s);
        if (has('$ref')) {
          if (s.pointer.includes('/allOf/')) continue;
          if (has('anyOf') || looks.length > 1 + Number(looks.some(l => l.pointer.startsWith(`${s.pointer}/`)))) unsupported('The original combines several schemas here', s);
          const old = this.reach.value(s) as Record<string, unknown>;
          if (this.reach.draft(s) <= 7 && Object.keys(old).some(k => k !== '$ref' && RULES.has(k))) unsupported('Rules beside "$ref" have no effect in this draft. They would have one afterwards.', s);
          put().rekey('$ref', 'anyOf', [{ $ref: get('$ref') }, nothing(this.reach.draft(s))]); done = true; continue;
        }
        const several = !has('type') && !has('enum') && shape.form === 'union' ? (['oneOf', 'anyOf'] as const).find(has) : undefined;
        if (several) { if (!list(get(several)).some(isNull)) put().set(several, [...list(get(several)), nothing(this.reach.draft(s))]); done = true; continue; }
        if (has('type')) { const t = [get('type')].flat(); if (this.reach.draft(s) === 3) { if (get('nullable') !== true) this.orNull(put()); } else if (!t.includes('null')) put().set('type', [...t, 'null']); done = true; }
        if (has('enum') && !list(get('enum')).includes(null)) { put().set('enum', [...list(get('enum')), null]); done = true; } else if (has('enum')) done = true;
      } else {
        if (this.reach.draft(s) === 3 && has('type') && get('nullable') === true) { put().drop('nullable'); this.taken.push({ at: s, key: 'nullable' }); done = true; }
        if (has('type') && [get('type')].flat().includes('null')) { const t = [get('type')].flat().filter(t => t !== 'null'); put().set('type', t.length === 1 ? t[0] : t); done = true; }
        if (list(get('enum')).includes(null)) { put().set('enum', list(get('enum')).filter(v => v !== null)); done = true; }
        for (const k of ['anyOf', 'oneOf']) { const all = list(get(k)), left = all.filter(o => !isNull(o)); if (left.length && left.length < all.length) { this.withoutNull(id, s, k); put().set(k, left); done = true; } }
      }
    }
    if (done) return;
    if (looks.length > 1) unsupported('The original combines several schemas here', looks[0]);
    const w = this.work(value, looks[0], id);
    // Without a type and a list of values, it is anything, and also null.
    if (on && shape.builtin === 'any' && !w.has('type') && !w.has('enum') && w.said() !== new Work(w.spot, w.was).said()) return;
    if (!on && shape.builtin === 'any' && this.reach.draft(looks[0]) < 4) this.anything(looks[0]);
    if (!on && shape.builtin === 'any') { w.set('type', NOT_NULL, [...ADDRESS, 'title', 'description']); return; }
    const type = shape.form === 'object' ? 'object' : shape.form === 'list' ? 'array' : TYPES[shape.builtin ?? '']?.type;
    if (on && type) this.setType(w, type as string, [], false, true); else unsupported('The original says in another way that it can be null', looks[0]);
    if (on) this.orNull(w);
  }

  /** An alternative that is only there for null goes. What else it says goes with it, and that is said. */
  private withoutNull(id: string, s: At, key: string) {
    list((this.reach.value(s) as Record<string, unknown>)[key]).forEach((o, i) => {
      if (!isNull(o)) return;
      const at = { file: s.file, pointer: `${s.pointer}/${key}/${i}` };
      this.free(at, id, true);
      this.emptied.push(at);
      if (Object.keys(o as object).some(k => !['type', 'const', 'enum'].includes(k))) this.note(id, `The alternative for null goes, with everything that it says: ${short(Object.fromEntries(Object.entries(o as object).filter(([k]) => !/^examples?$/.test(k))))}`);
    });
  }

  // ---- objects ----

  private fields(value: string, was: Definition, now: Definition, id: string) {
    const kind = this.parts?.kind(was.id);
    if (kind) { this.parameters(kind, was, now); return; }
    const [a, b] = [was, now].map(d => 'object' in d.type ? d.type.object as Parts : { elements: [] } as Parts), old = new Map(a.elements.map(e => [e.id, e])), next = new Map(b.elements.map(e => [e.id, e])), all = this.reach.of(value), cut = this.cutOut(value, a, next, all);
    const spots = all.filter(s => !cut.some(c => c.file === s.file && (s.pointer === c.pointer || s.pointer.startsWith(`${c.pointer}/`))));
    const groups = (o: { composition?: Composition[] }) => JSON.stringify(choicesOf(o).map(c => [c.kind, c.required, c.options.map(x => x.toSorted()).toSorted()])), grouped = new Set([...choicesOf(a), ...choicesOf(b)].flatMap(c => c.options.flat())), left = { composition: leftOf(a.composition, { has: i => next.has(i) || this.fieldsNow.has(i) }) };
    if (groups(left) !== groups(b)) this.attempt(id, () => unsupported('Which of its fields belong together ("one of several") cannot be changed in the original yet'));
    const inCase = this.caseRules(value, left, b, old, spots, id);
    const owned = new Set((this.input.owners.get(value) ?? []).map(spotKey)), mine = (s: Spot) => owned.has(spotKey(s)), rename = new Map<string, string>(), gone = new Map<string, string>();
    for (const e of a.elements) {
      const n = next.get(e.id);
      if (!n) this.attempt(e.id, () => { if (this.fieldsNow.has(e.id)) unsupported('It was moved into another object. Writing this into the original is not possible yet.'); this.byText(e, spots); this.removable(e, spots, mine, grouped); gone.set(e.name, e.id); });
      else if (n.name !== e.name) this.attempt(e.id, () => { this.renamable(e.name, n.name, spots, a.elements, next); this.byText(e, spots, n.name); rename.set(e.name, n.name); });
    }
    for (const s of spots) this.rewrite(value, s, rename, gone, a.elements);
    for (const [i, e] of b.elements.entries()) {
      const x = old.get(e.id);
      if (!x) { if (!this.fieldsBefore.has(e.id)) this.attempt(e.id, () => this.addField(value, e, b.elements.slice(0, i), old, spots, grouped, inCase.get(e.id))); continue; }
      if (x.role !== e.role) this.attempt(e.id, () => unsupported(`${this.surround.language} has no ${e.role}`));
      // "At least one of" with only one option left: the original says with this option that its fields are required.
      const last = e.required && choicesOf(a).some(c => c.kind === 'anyOf' && c.required && (o => o.length === 1 && o[0].includes(e.id))(c.options.map(o => o.filter(i => next.has(i))).filter(o => o.length)));
      if (x.required !== e.required && !last) this.attempt(e.id, () => {
        if (!e.required) for (const d of this.surround.names?.deciding(x.name, spots) ?? []) conflict(`"${x.name}" decides which schema a message has (discriminator), so it is always required`, d.text);
        if (grouped.has(e.id)) { this.requireInside(value, e, x, b, spots); return; }
        this.require(value, e.name, e.required, e.id, x.name);
      });
      this.value(e.id, shapeOf(this.before, x.type), shapeOf(this.after, e.type), e.id, e.nullable, x.nullable);
      if (this.surround.names?.deciding(x.name, spots).length && JSON.stringify([...shapeOf(this.before, x.type).limits, shapeOf(this.before, x.type).builtin]) !== JSON.stringify([...shapeOf(this.after, e.type).limits, shapeOf(this.after, e.type).builtin])) this.attempt(e.id, () => unsupported(`"${x.name}" decides which schema a message has (discriminator). Its type and its values cannot be changed here, because they belong to the schemas`, this.surround.names!.deciding(x.name, spots)[0].text));
      if (e.default !== undefined && (!same(x.default, e.default) || !same(x.type, e.type))) this.attempt(e.id, () => {
        const s = shapeOf(this.after, e.type), v = e.default, is = v === null ? 'null' : typeof v === 'number' ? 'decimal' : typeof v, kind = KIND[s.builtin ?? ''];
        if (s.form === 'builtin' && kind && is !== 'null' && (is !== kind || (s.builtin === 'integer' && !Number.isInteger(v)))) conflict(`The default ${JSON.stringify(v)} does not fit the type "${s.builtin}"`);
      });
      for (const key of ['description', 'default'] as const) if (!same(x[key], e[key])) this.attempt(e.id, () => this.remark(e.id, key, e[key]));
      for (const key of ['examples', 'deprecated', 'access'] as const) if (!same(x[key] || undefined, e[key] || undefined)) this.attempt(e.id, () => this.fact(e.id, key, e));
    }
    this.dynamicEntries(value, a, b, spots);
  }

  // ---- parameters and headers of an API ----

  /** Each of them stands alone in the original. Its name and "required" are its own, and not something that an object says. */
  private parameters(kind: Kind, was: Definition, now: Definition) {
    const parts = this.parts!, [a, b] = [was, now].map(d => 'object' in d.type ? d.type.object as Parts : { elements: [] } as Parts), old = new Map(a.elements.map(e => [e.id, e])), next = new Map(b.elements.map(e => [e.id, e])), one = kind === 'response header' ? 'header' : 'parameter';
    if (b.entries || b.composition?.length) this.attempt(now.id, () => unsupported(`The original has no rules for which ${one}s belong together, or for ${one}s with any name`));
    for (const e of a.elements) if (!next.has(e.id)) this.attempt(e.id, () => unsupported(`Taking a ${one} out changes how the API is called. This has to be done in the original`));
    const renamed = new Map(this.input.now.flatMap(d => 'object' in d.type ? d.type.object.elements : []).flatMap(e => { const p = parts.part(e.id); return p ? [[spotKey(p.kind === 'response header' ? p.entry : p.at), e.name] as const] : []; }));
    for (const e of b.elements) {
      const x = old.get(e.id), p = parts.part(e.id);
      if (!x) { this.attempt(e.id, () => unsupported(`Adding a ${one} changes how the API is called. This has to be done in the original`)); continue; }
      const [s, t] = [x, e].map((y, i) => shapeOf(i ? this.after : this.before, y.type));
      // What is inside of it can still be different.
      if (same([x, [...s.limits]], [e, [...t.limits]])) { this.value(e.id, s, t, e.id, e.nullable, x.nullable); continue; }
      if (!p) { this.attempt(e.id, () => unsupported('It is not known where the original describes it')); continue; }
      const twice = parts.twice(e.id);
      if (twice) { this.attempt(e.id, () => conflict(twice.text, twice.at)); continue; }
      if (x.role !== e.role) this.attempt(e.id, () => unsupported(`${this.surround.language} has no ${e.role}`));
      if (x.name !== e.name) this.attempt(e.id, () => this.renamePart(p, x, e, renamed));
      if (x.required !== e.required) this.attempt(e.id, () => this.requirePart(p, e));
      if (!x.nullable && e.nullable && !p.content) this.attempt(e.id, () => unsupported('OpenAPI does not say how null is written in a call'));
      if (s.form !== t.form || s.builtin !== t.builtin || s.ref !== t.ref) this.attempt(e.id, () => this.typeOfPart(p, t, e.id));
      this.value(e.id, s, t, e.id, e.nullable, x.nullable);
      this.fitting(x, s, e, t);
      if (x.description !== e.description) this.attempt(e.id, () => this.describePart(p, e));
      if (!same(x.default, e.default)) this.attempt(e.id, () => { this.remark(e.id, 'default', e.default, this.looks(e.id)); if (e.default !== undefined && e.required) this.note(e.id, 'A default has no effect for something that is always required'); });
      if (!same(x.examples ?? [], e.examples ?? [])) this.attempt(e.id, () => this.examplesOfPart(p, e));
      if (Boolean(x.deprecated) !== Boolean(e.deprecated)) this.attempt(e.id, () => this.deprecatePart(p, e));
      if (x.access !== e.access) this.attempt(e.id, () => unsupported(`"${e.access ?? x.access}" only means something for a field of an object, and not for a ${one}`));
    }
  }
  private renamePart(p: Part, x: Element, e: Element, renamed: Map<string, string>) {
    if (p.kind === 'path') unsupported(`"${x.name}" is a part of the address too, and other operations of this address can have it. So it cannot get another name here`);
    const no = this.parts!.clash(e.id, e.name, renamed);
    if (no) (no.unsupported ? unsupported : conflict)(no.text, no.at);
    if (p.kind === 'response header') {
      // Its name is a key in the list of the response, also if it refers to a shared header. That one has no name of its own here.
      const at = { file: p.entry.file, pointer: p.entry.pointer.slice(0, p.entry.pointer.lastIndexOf('/')) }, w = this.work(p.of, at, e.id);
      w.entries.find(y => y.was === x.name)!.key = e.name;
      this.renamed.push({ ...p.entry, name: e.name });
      this.said(p.entry, { name: e.name });
    } else { this.work(e.id, p.at, e.id).set('name', e.name); this.taken.push({ at: p.at, key: 'name' }); this.said(p.at, { name: e.name }); }
    for (const k of this.parts!.extensions(p, x.name)) this.note(e.id, `"${k}" in the original contains the text ${JSON.stringify(x.name)}. It was not changed.`);
  }
  private said(at: At, more: { name?: string; required?: boolean }) { this.calls.set(spotKey(at), { ...this.calls.get(spotKey(at)), ...more }); }
  private requirePart(p: Part, e: Element) {
    if (p.kind === 'path') unsupported('A path parameter is always required');
    if (p.kind === 'response header' && this.surround.api!.version.draft === 2) unsupported(`${this.surround.language} cannot say whether a header of a response is always there`);
    this.work(e.id, p.at, e.id).set('required', e.required, ['name', 'in', 'description']);
    this.taken.push({ at: p.at, key: 'required' });
    if (p.kind !== 'response header') this.said(p.at, { required: e.required });
    if (e.required && e.default !== undefined) this.note(e.id, 'The original has a default for it. A default has no effect for something that is always required');
  }
  /** Of a type, a call needs to know how it is written. For one single value, this is always the same. */
  private typeOfPart(p: Part, now: Shape, id: string) {
    if (now.form === 'ref' && this.surround.api!.version.draft === 2) unsupported(`In ${this.surround.language}, a ${WORD[p.kind]} cannot refer to a schema`);
    if (now.builtin === 'any' && !p.content) unsupported('Then it could be a list or an object too, and the original also has to say how these are written in the call. UDM does not know this');
    const style = this.parts!.style(p);
    if (style.length && !p.content) this.note(id, `The original says how it is written in a call (${style.join(', ')}). This stays as it is`);
  }
  /** A default or an example that was right has to be right for the new type and its limits too. */
  private fitting(x: Element, was: Shape, e: Element, now: Shape) {
    const why = (v: unknown, s: Shape): string | undefined => {
      const kind = KIND[s.builtin ?? ''], is = typeof v === 'number' ? 'decimal' : typeof v, get = (k: string) => s.limits.get(k) as number | undefined;
      if (s.form !== 'builtin' || !kind || v === null) return undefined;
      if (is !== kind || (s.builtin === 'integer' && !Number.isInteger(v))) return `does not fit the type "${s.builtin}"`;
      const values = s.limits.get('enum');
      if (Array.isArray(values) && !values.some(o => same(o, v))) return 'is not one of the allowed values';
      const n = typeof v === 'number' ? v : typeof v === 'string' ? [...v].length : 0, [low, high] = typeof v === 'number' ? ['minimum', 'maximum'] : ['minLength', 'maxLength'];
      for (const [k, wrong] of [[low, n < (get(low) ?? -Infinity)], [high, n > (get(high) ?? Infinity)], ...typeof v === 'number' ? [['exclusiveMinimum', n <= (get('exclusiveMinimum') ?? -Infinity)], ['exclusiveMaximum', n >= (get('exclusiveMaximum') ?? Infinity)]] as const : []] as const) if (wrong) return `does not fit the limit "${k}" (${get(k)})`;
      const p = s.limits.get('pattern');
      return typeof v === 'string' && typeof p === 'string' && !matches(`^(?:${p})$`, v) && !matches(p, v) ? `does not fit the pattern "${p}"` : undefined;
    };
    for (const [what, all, before] of [['default', e.default === undefined ? [] : [e.default], [x.default]], ['example', e.examples ?? [], x.examples ?? []]] as const) for (const v of all) {
      const no = why(v, now);
      if (no && !(before.some(b => same(b, v)) && why(v, was))) this.attempt(e.id, () => conflict(`The ${what} ${short(v)} ${no}`));
    }
  }
  private describePart(p: Part, e: Element) {
    if (p.words === 'schema') { this.remark(e.id, 'description', e.description, this.looks(e.id)); return; }
    const at = p.words ?? p.at, w = this.work(e.id, at, e.id);
    this.taken.push({ at, key: 'description' });
    if (e.description !== undefined) { w.set('description', e.description, ['name', 'in', ...w.has('name') ? [] : ['$ref']]); return; }
    w.drop('description');
    // What it says further on would be read instead of it.
    const i = p.chain.findIndex(c => spotKey(c) === spotKey(at)), other = p.chain.slice(i + 1).find(c => typeof (this.reach.value(c) as Record<string, unknown> | undefined)?.description === 'string') ?? (this.surround.api!.version.draft !== 2 && typeof (this.reach.value(p.schema) as Record<string, unknown> | undefined)?.description === 'string' ? p.schema : undefined);
    if (other) unsupported('The original has another description behind this one, and it would be read instead', other);
  }
  /** An example stands beside the schema. Only a text that contains something has it in the schema: there is no other place that is read. */
  private examplesOfPart(p: Part, e: Element) {
    this.since('examples and "deprecated"');
    const label = this.surround.language, v = this.reach.value(p.at) as Record<string, unknown>, next = e.examples ?? [], looks = this.looks(e.id), inSchema = looks.flatMap(s => { const r = this.reach.rules(s); return [...list(r.examples), ...'example' in r ? [r.example] : []]; });
    if (this.surround.api!.version.draft === 2) { if (!('example' in v)) unsupported(`${label} has no place for an example of a ${WORD[p.kind]}`); this.exampleInSchema(e, looks); return; }
    const named = isObject(v.examples) ? Object.entries(v.examples) : [], several = named.length > 0 && named.every(([, x]) => own(x, 'value')), mine = several ? named.map(([, x]) => (x as { value: unknown }).value) : 'example' in v ? [v.example] : [];
    if (!mine.length && (inSchema.length || p.content)) { this.exampleInSchema(e, looks); return; }
    // The ones of the schema come after these.
    const tail = inSchema.filter((x, i) => !mine.some(m => same(m, x)) && !inSchema.slice(0, i).some(y => same(x, y))), head = tail.length ? next.slice(0, -tail.length) : next;
    if (tail.length && !same(next.slice(-tail.length), tail)) unsupported('The original has examples at two places: beside its schema, and in it. Only the first ones can be changed here', p.schema);
    if (named.length && !several) unsupported('The original has examples that are somewhere else, so they cannot be changed here', { file: p.at.file, pointer: `${p.at.pointer}/examples` });
    const w = this.work(e.id, p.at, e.id), fresh = (i: number, taken: string[]) => { let n = i; while (taken.includes(`example${n}`)) n++; return `example${n}`; };
    this.taken.push({ at: p.at, key: 'example' }, { at: p.at, key: 'examples' });
    if (!head.length) { w.drop('example', 'examples'); return; }
    if (!several) {
      if (head.length === 1) { w.set('example', head[0], [...w.entries.map(x => x.key)]); return; }
      const all = Object.fromEntries(head.map((value, i) => [`example${i + 1}`, { value }]));
      if (w.has('example')) w.rekey('example', 'examples', all); else w.set('examples', all, [...w.entries.map(x => x.key)]);
      return;
    }
    if (head.length === mine.length) {
      named.forEach(([n], i) => { if (same(mine[i], head[i])) return; const at = { file: p.at.file, pointer: `${p.at.pointer}/examples${step(n)}` }; this.work(e.id, at, e.id).set('value', head[i]); this.taken.push({ at, key: 'value' }); });
      return;
    }
    const kept = named.filter((_, i) => head.some(h => same(h, mine[i]))), names = named.map(([n]) => n), m = w.map('examples');
    if (!same(head.filter(h => mine.some(x => same(h, x))), kept.map(([, x]) => (x as { value: unknown }).value))) unsupported('The examples are in another order now. Change the order back', { file: p.at.file, pointer: `${p.at.pointer}/examples` });
    for (const [n] of named) if (!kept.some(([k]) => k === n)) m.drop.add(n);
    let after = undefined as string | undefined;
    for (const h of head) { const there = kept.find(([, x]) => same((x as { value: unknown }).value, h))?.[0]; if (there !== undefined) { after = there; continue; } const key = fresh(names.length + 1, names); names.push(key); m.add.push({ key, value: { value: h }, after }); after = key; }
    this.taken.push(...named.map(([n]) => ({ at: { file: p.at.file, pointer: `${p.at.pointer}/examples` }, key: n })), ...m.add.map(x => ({ at: { file: p.at.file, pointer: `${p.at.pointer}/examples` }, key: x.key })));
  }
  private exampleInSchema(e: Element, looks: Spot[]) {
    const [s] = looks.filter(s => ['example', 'examples'].some(k => k in this.reach.rules(s))).concat(looks), w = this.work(e.id, s ?? unsupported('It is not known where the original describes it'), e.id), draft = this.reach.draft(s), next = e.examples ?? [];
    this.taken.push({ at: s, key: 'example' }, { at: s, key: 'examples' });
    if (draft < 4 && next.length > 1) unsupported(`${this.surround.language} has a place for only one example here`, s);
    if (!next.length) w.drop('example', 'examples');
    else if (draft < 4 || (w.has('example') && !w.has('examples') && next.length === 1)) w.set('example', next[0], [...w.entries.map(x => x.key)]);
    else if (w.has('example') && !w.has('examples')) w.rekey('example', 'examples', next);
    else if (w.has('example')) unsupported('The original has examples in two ways here', s);
    else w.set('examples', next, [...w.entries.map(x => x.key)]);
  }
  private deprecatePart(p: Part, e: Element) {
    this.since('examples and "deprecated"');
    const old = this.surround.api!.version.draft === 2, inSchema = this.looks(e.id).filter(s => this.reach.rules(s).deprecated === true);
    if (e.deprecated) {
      if (old) unsupported(`${this.surround.language} cannot say that a parameter or a header is deprecated`);
      this.work(e.id, p.at, e.id).set('deprecated', true, ['name', 'in', 'description', 'required']);
      this.taken.push({ at: p.at, key: 'deprecated' });
      return;
    }
    const all = [...isObject(this.reach.value(p.at)) && (this.reach.value(p.at) as Record<string, unknown>).deprecated === true ? [p.at] : [], ...inSchema];
    if (!all.length) unsupported('The original says it in another way');
    for (const s of all) { this.work(e.id, s, e.id).drop('deprecated'); this.taken.push({ at: s, key: 'deprecated' }); }
  }

  // ---- what depends on the value of a field ----

  /**
   * What a case requires can be written, if one alternative or one condition of the original is for exactly these values. A new
   * field can go into such a case. The place for it is returned. Everything else that is different in the rules is refused.
   */
  private caseRules(value: string, was: { composition?: Composition[] }, now: Parts, old: Map<string, Element>, spots: Spot[], id: string): Map<string, InCase> {
    const out = new Map<string, InCase>(), [x, y] = [whenOf(was), whenOf(now)], key = (all: typeof x, but: (id: string) => boolean) => JSON.stringify(all.map(r => [r.by, (r.only ?? []).filter(e => !but(e)).toSorted(), r.cases.map(c => [c.values.map(v => JSON.stringify(v)).sort(), (c.elements ?? []).filter(e => !but(e)).toSorted(), Object.entries(c.options ?? {}).sort()]).sort((p, q) => JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)]).sort((p, q) => JSON.stringify(p) < JSON.stringify(q) ? -1 : 1)), fresh = (e: string) => !old.has(e) && !this.fieldsBefore.has(e);
    const same = JSON.stringify(x) === JSON.stringify(y);
    if (same) return out;
    if (key(x, () => false) !== key(y, fresh)) { this.attempt(id, () => unsupported('Which fields there are for which value cannot be changed in the original yet. Only what a case requires, and a new field of one case, can be written')); return out; }
    for (const r of y) {
      const by = old.get(r.by)!.name, before = x.find(o => o.by === r.by)!;
      for (const c of r.cases) {
        const b = before.cases.find(o => same2(o.values, c.values))!, has = (l: string[] | undefined, e: string) => l?.includes(e) === true;
        for (const e of (c.elements ?? []).filter(fresh)) this.attempt(e, () => {
          if (r.cases.filter(o => has(o.elements, e)).length > 1) unsupported('It is there in several cases. The original would need it in each of them');
          out.set(e, { spot: this.caseAt(by, c.values, spots), required: has(c.required, e), only: has(r.only, e) });
        });
        for (const e of new Set([...b.required ?? [], ...c.required ?? []])) if (old.has(e) && has(b.required, e) !== has(c.required, e)) this.attempt(e, () => {
          const w = this.work(value, this.caseAt(by, c.values, spots), e), name = now.elements.find(n => n.id === e)!.name, names = list(w.get('required'));
          if (has(c.required, e)) { if (!names.includes(name)) w.set('required', [...names, name], ['type', 'properties']); return; }
          if (!names.includes(name)) unsupported('The original requires it in another way');
          const rest = names.filter(n => n !== name);
          if (rest.length) w.set('required', rest); else w.drop('required');
        });
      }
    }
    return out;
  }
  /** Where the original describes what holds for these values. */
  private caseAt(by: string, values: unknown[], spots: Spot[]): Spot {
    const says = (s: Spot) => { const p = (this.reach.rules(s).properties as Record<string, unknown> | undefined)?.[by], v = isObject(p) ? 'const' in p ? [p.const] : p.enum : undefined; return Array.isArray(v) && same2(v, values); };
    const at = spots.filter(s => s.how === 'alternative' && says(s)), then = spots.filter(s => s.pointer.endsWith('/if') && says(s)).flatMap(s => spots.filter(t => t.file === s.file && t.pointer === s.pointer.replace(/if$/, 'then'))), all = [...at, ...then];
    return all.length === 1 ? all[0] : unsupported(all.length ? 'The original has several parts for these values' : 'The original has no part that is only for these values', all[0]);
  }

  // ---- fields with any name ----

  private dynamicEntries(value: string, a: { elements: Element[]; entries?: Entries }, b: { elements: Element[]; entries?: Entries }, spots: Spot[]) {
    const [x, y] = [a.entries, b.entries];
    if (!x && !y) return;
    if (!x) { this.attempt(y!.id, () => this.addEntries(y!, b.elements, value, spots)); return; }
    if (!y) { this.attempt(x.id, () => this.dropEntries(x, a.elements, value, spots)); return; }
    if (x.id !== y.id) { this.attempt(y.id, () => unsupported('It takes the place of other dynamic entries. Writing this into the original is not possible yet.')); return; }
    // Of several rules, UDM only knows what they have in common.
    const at = this.dynamicAt(spots), apart = at.length > 1 && !this.looks(y.value.id).length;
    if (apart) {
      for (const k of ['key', 'value'] as const) if (said(this.before, x[k]) !== said(this.after, y[k])) this.attempt(y[k].id, () => unsupported(SEVERAL, at[0].spot));
      return;
    }
    this.value(y.value.id, shapeOf(this.before, x.value.type), shapeOf(this.after, y.value.type), y.value.id, y.value.nullable, x.value.nullable);
    if (x.value.description !== y.value.description) this.attempt(y.value.id, () => this.remark(y.value.id, 'description', y.value.description));
    this.nameRules(x, y, value, spots, b.elements);
    if (x.key.description !== y.key.description) this.attempt(y.key.id, () => { if (!this.looks(y.key.id).length) unsupported('The original has no place for a description of the names'); this.remark(y.key.id, 'description', y.key.description); });
  }
  private misfit(names: string[], limits: Map<string, unknown>) {
    const p = limits.get('pattern'), all = limits.get('enum'), low = limits.get('minLength') as number | undefined, high = limits.get('maxLength') as number | undefined;
    return names.find(n => (p !== undefined && !matches(`^(?:${p})$`, n)) || (Array.isArray(all) && !all.includes(n)) || [...n].length < (low ?? 0) || [...n].length > (high ?? Infinity));
  }
  /** What the names have to look like: a rule for all names, or the pattern that says which fields are meant. */
  private nameRules(x: Entries, y: Entries, value: string, spots: Spot[], elements: Element[]) {
    const id = y.key.id, [was, now] = [shapeOf(this.before, x.key.type), shapeOf(this.after, y.key.type)], said = (s: Shape) => JSON.stringify([s.form, s.builtin, s.ref, [...s.limits].sort()]);
    if (said(was) === said(now)) return;
    if (this.looks(id).length) {
      const wrong = this.misfit(elements.map(e => e.name), now.limits);
      if (wrong !== undefined) { this.attempt(id, () => conflict(`The rule of the original is for all names, and the field "${wrong}" would not fit it`, this.looks(id)[0])); return; }
      this.value(id, was, now, id);
      return;
    }
    this.attempt(id, () => {
      if (now.form !== 'builtin' || now.builtin !== 'string') unsupported('A reusable definition for the names cannot be written into the original yet');
      const at = this.dynamicAt(spots), patterns = at.filter(p => p.pattern !== undefined), [first] = patterns, limit = now.limits.get('pattern');
      if (first) {
        if (at.length > 1) unsupported('The original has several rules for fields with any name', first.spot);
        if (limit === undefined || now.limits.size > 1) unsupported('In the original, a pattern says which fields are meant. It can be another pattern, but not another sort of limit', first.spot);
        const p = toJson(String(limit), 'json') ?? unsupported(`The pattern "${limit}" is not valid`), r = this.reach.rules(first.spot), hit = elements.find(e => matches(p.text, e.name));
        if (hit) conflict(`The rule of the original would also hold for the field "${hit.name}", because its name fits the pattern`, first.spot);
        this.apart(at, elements, 'would not hold for it any more');
        if (own(r.patternProperties, p.text)) conflict(`The original has a rule for "${p.text}" already`, first.spot);
        this.work(value, first.spot, id).map('patternProperties').rename.set(first.pattern!, p.text);
        this.renamed.push({ file: first.spot.file, pointer: `${first.spot.pointer}/patternProperties${step(first.pattern!)}`, name: p.text });
        return;
      }
      this.limitNames(at.length === 1 ? at[0].spot : unsupported('The original has several rules for fields with any name', spots[0]), y, value, now, elements);
    });
  }
  /** Where the original has a rule for fields with any name. */
  private dynamicAt(spots: Spot[]): { spot: Spot; key: string; pattern?: string }[] {
    return spots.flatMap(spot => { const r = this.reach.rules(spot); return ANY_NAME.flatMap(key => key === 'patternProperties' ? Object.keys(isObject(r[key]) ? r[key] : {}).map(pattern => ({ spot, key, pattern })) : isObject(r[key]) && Object.keys(r[key]).length ? [{ spot, key }] : []); });
  }
  /** A rule for names can also hold for a field that has a name of its own. UDM does not know this. */
  private apart(at: { spot: Spot; key: string; pattern?: string }[], elements: Element[], what: string) {
    for (const { spot, key, pattern } of at) {
      const place = `${spot.pointer}/${key}${pattern === undefined ? '' : step(pattern)}`, hit = elements.find(e => this.fieldsNow.has(e.id) && this.reach.of(e.id).some(s => s.file === spot.file && s.pointer === place));
      if (hit) conflict(`The rule of the original also holds for the field "${hit.name}", and ${what}`, { file: spot.file, pointer: place });
    }
  }
  private limitNames(s: Spot, y: Entries, value: string, now: Shape, elements: Element[]) {
    if (this.reach.draft(s) < 6) unsupported(`${this.surround.draft} has no rule for names`, s);
    const wrong = this.misfit(elements.map(e => e.name), now.limits);
    if (wrong !== undefined) conflict(`In ${this.surround.language}, a rule for names is for all of them, and the field "${wrong}" would not fit it`, s);
    const { type: _, ...limits } = this.make(now, { file: s.file, pointer: `${s.pointer}/propertyNames` }, false);
    this.work(value, s, y.key.id).set('propertyNames', { ...limits, ...y.key.description !== undefined && { description: y.key.description } }, ['type', 'properties', 'required', ...ANY_NAME]);
    this.closes = true;
    this.note(y.key.id, 'The original then allows no other names');
  }
  private addEntries(y: Entries, elements: Element[], value: string, spots: Spot[]) {
    if (this.input.reading < 3) unsupported('This schema was imported before dynamic entries were known, so its original is still read in the old way. They cannot be written into it');
    const looks = this.looks(value), s = looks.find(s => isObject(this.reach.rules(s).properties)) ?? looks[0] ?? unsupported('The original describes this object only with alternatives', spots[0]), key = shapeOf(this.after, y.key.type), id = y.id;
    for (const x of spots) {
      const r = this.reach.rules(x), k = [...ANY_NAME, 'propertyNames'].find(k => k in r && !(x === s && k === 'additionalProperties') && r[k] !== true);
      if (k) conflict(`The original has a rule for fields with any name already ("${k}")`, x);
    }
    if (key.form !== 'builtin' || key.builtin !== 'string') unsupported('A reusable definition for the names cannot be written into the original yet');
    // "additionalProperties" only knows the fields beside it, and a pattern holds for all fields.
    const known = this.reach.rules(s).properties, strange = elements.find(e => !own(known, e.name) && !this.works.get(value)?.get(spotKey(s))?.map('properties').add.some(a => a.key === e.name) && ![...this.works.get(value)?.get(spotKey(s))?.map('properties').rename.values() ?? []].includes(e.name));
    if (strange) unsupported(`The original describes "${strange.name}" in another part, and a rule here would hold for it too`, s);
    const w = this.work(value, s, id), pattern = key.limits.size === 1 && y.key.description === undefined ? key.limits.get('pattern') : undefined, closed = w.get('additionalProperties') === false;
    const content = beside({ ...this.make(shapeOf(this.after, y.value.type), { file: s.file, pointer: `${s.pointer}/additionalProperties` }, y.value.nullable, true), ...y.value.description !== undefined && { description: y.value.description } }, this.reach.draft(s)), after = ['type', 'properties', 'required', 'additionalProperties'];
    if (pattern !== undefined) {
      const p = toJson(String(pattern), 'json') ?? unsupported(`The pattern "${pattern}" is not valid`), hit = elements.find(e => matches(p.text, e.name));
      if (this.reach.draft(s) < 4) unsupported(`${this.surround.api ? this.surround.language : 'This version'} has no patterns for names`, s);
      if (hit) conflict(`The rule would also hold for the field "${hit.name}", because its name fits the pattern`, s);
      w.set('patternProperties', { [p.text]: content }, after);
      return;
    }
    if (closed) this.takeOut(id, w, s, 'additionalProperties', 'The original allows no other fields');
    w.set('additionalProperties', content, after.slice(0, 3));
    if (key.limits.size || y.key.description !== undefined) {
      if (this.reach.draft(s) < 6) unsupported(`${this.surround.draft} has no rule for names`, s);
      const wrong = this.misfit(elements.map(e => e.name), key.limits);
      if (wrong !== undefined) conflict(`In ${this.surround.language}, a rule for names is for all of them, and the field "${wrong}" would not fit it`, s);
      const { type: _, ...limits } = this.make(key, { file: s.file, pointer: `${s.pointer}/propertyNames` }, false);
      w.set('propertyNames', { ...limits, ...y.key.description !== undefined && { description: y.key.description } }, after);
    }
  }
  private dropEntries(x: Entries, elements: Element[], value: string, spots: Spot[]) {
    const at = this.dynamicAt(spots);
    this.apart(at, elements, 'would be gone for it too');
    if (!at.length) unsupported('It is not known where the original describes it');
    if (at.some(p => p.spot.how !== 'rule')) unsupported('The original has several alternatives for fields with any name', at.find(p => p.spot.how !== 'rule')!.spot);
    if (at.length > 1 && !this.looks(x.value.id).length) unsupported(SEVERAL, at[0].spot);
    for (const { spot, key, pattern } of at) {
      const w = this.work(value, spot, x.id), place = { file: spot.file, pointer: `${spot.pointer}/${key}${pattern === undefined ? '' : step(pattern)}` };
      this.free(place, x.id, true);
      this.emptied.push(place);
      if (pattern !== undefined && Object.keys(this.reach.rules(spot)[key] as object).length > at.filter(p => p.spot === spot && p.key === key).length) w.map(key).drop.add(pattern); else { w.drop(key); this.taken.push({ at: spot, key }); }
    }
    for (const s of this.looks(x.key.id).filter(s => s.pointer.endsWith('/propertyNames'))) { const spot = spots.find(o => o.file === s.file && `${o.pointer}/propertyNames` === s.pointer); if (spot) { this.work(value, spot, x.id).drop('propertyNames'); this.emptied.push(s); this.taken.push({ at: spot, key: 'propertyNames' }); } }
    this.note(x.id, 'The original then says nothing about other fields. Unless it forbids them, they can be there and contain anything');
  }

  private renamable(from: string, to: string, spots: Spot[], all: Element[], next: Map<string, Element>) {
    for (const s of spots) {
      const r = this.reach.rules(s), pattern = isObject(r.patternProperties) ? Object.keys(r.patternProperties).find(p => matches(p, from) !== matches(p, to) || (matches(p, to) && !own(r.properties, from))) : undefined;
      if (pattern !== undefined) conflict(`The original has rules for all names that fit "${pattern}"`, s);
      if ('propertyNames' in r) conflict('The original has a rule for the names of the fields', s);
      const there = all.find(e => e.name === to);
      if (this.mentions(r, to) && !(there && (!next.has(there.id) || next.get(there.id)!.name !== to))) conflict(`The original has something else that is called "${to}" here`, s);
      if (s.how === 'foreign' && this.mentions(r, from)) conflict('Another alternative of the original, which was not imported, has a field with this name too', s);
    }
  }
  private mentions(r: Record<string, unknown>, name: string) { return own(r.properties, name) || list(r.required).includes(name) || ['dependentRequired', 'dependencies'].some(k => own(r[k], name) || (isObject(r[k]) && Object.values(r[k]).some(v => list(v).includes(name)))) || own(r.dependentSchemas, name); }

  private removable(e: Element, spots: Spot[], mine: (s: Spot) => boolean, grouped: Set<string>) {
    const alone = grouped.has(e.id) && !this.reasons.has(e.id) ? spots.find(s => s.how === 'alternative' && list(this.reach.rules(s).required).includes(e.name) && !this.needed(s).length) : undefined;
    if (alone) { const others = this.named(alone).filter(x => x !== e.name); unsupported(`Without it, nothing tells this alternative of the original from the others.${others.length ? ` Make another field of it required first (${others.join(', ')}), or remove ${others.length > 1 ? 'these fields' : 'this field'} too` : ''}`, alone); }
    for (const s of spots) {
      const { properties, required, dependentRequired, dependencies, ...others } = this.reach.rules(s), rest = { ...others, ...isObject(dependencies) && { dependencies: Object.fromEntries(Object.entries(dependencies).filter(([, v]) => !Array.isArray(v))) } };
      // A rule that only lists names can go without this one.
      for (const [rule, map] of Object.entries({ dependentRequired, dependencies })) if (isObject(map) && Object.entries(map).some(([k, v]) => Array.isArray(v) && (k === e.name || v.includes(e.name)))) {
        if (this.input.decided?.(e.id, s, rule) !== 'take-out') conflict(`"${rule}" in the original names it`, s, undefined, [{ choice: 'take-out', rule, place: { file: s.file, pointer: s.pointer } }]);
        this.taken.push({ at: s, key: rule });
        this.note(e.id, `It is taken out of "${rule}" too`);
      }
      if (this.mentions(mine(s) ? rest : { ...rest, required, ...s.how !== 'alternative' && { properties } }, e.name) && !(grouped.has(e.id) && s.how === 'alternative' && !this.mentions(rest, e.name))) conflict(`${s.how === 'condition' ? 'A condition' : 'Another rule'} of the original names it`, s);
      if (own(properties, e.name)) this.free({ file: s.file, pointer: `${s.pointer}/properties${step(e.name)}` }, e.id);
    }
    if (!spots.some(s => mine(s) && (this.reach.rules(s).additionalProperties === false || this.reach.rules(s).unevaluatedProperties === false))) this.note(e.id, 'The original allows other fields, so a message can still have it');
  }
  /** The fields of an alternative that are still there. */
  private named(s: Spot) { const p = this.reach.rules(s).properties; return isObject(p) ? Object.keys(p).filter(n => this.stays(s, n)) : []; }
  private stays(s: Spot, name: string) { return this.input.was.some(d => 'object' in d.type && d.type.object.elements.some(e => e.name === name && this.fieldsNow.has(e.id) && this.reach.of(e.id).some(p => p.file === s.file && p.pointer === `${s.pointer}/properties${step(name)}`))); }
  /** What an alternative still requires, or requires now. */
  private needed(s: Spot) {
    const r = this.reach.rules(s), now = new Map(this.input.now.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => [e.id, e] as const) : [])), here = this.input.was.flatMap(d => 'object' in d.type ? d.type.object.elements : []).filter(e => own(r.properties, e.name) ? this.reach.of(e.id).some(p => p.file === s.file && p.pointer === `${s.pointer}/properties${step(e.name)}`) : list(r.required).includes(e.name));
    return here.filter(e => now.get(e.id)?.required).map(e => e.name);
  }
  /**
   * The alternatives that go as a whole. If all fields go that only this one has, and it needs one of them, then every
   * message that fits it has something to do with the change. The other alternatives stay as they are.
   */
  private cutOut(value: string, a: Parts, next: Map<string, Element>, spots: Spot[]): At[] {
    const out: At[] = [], option = choicesOf(a).flatMap(c => c.options), gone = new Map(a.elements.filter(e => !next.has(e.id) && !this.fieldsNow.has(e.id)).map(e => [e.name, e.id]));
    if (![...gone.values()].some(id => option.some(o => o.includes(id)))) return out;
    for (const s of spots) for (const k of ['oneOf', 'anyOf']) {
      const all = list(this.reach.rules(s)[k]).map((_, index) => {
        const at = { file: s.file, pointer: `${s.pointer}/${k}/${index}` }, to = this.reach.references.find(r => r.file === at.file && r.at === at.pointer && r.key === '$ref')?.target, places = [at, ...to ? [to] : []], rules = places.map(p => this.reach.rules(p));
        return { at, places, index, needs: rules.flatMap(r => list(r.required) as string[]), names: new Set(rules.flatMap(r => [...isObject(r.properties) ? Object.keys(r.properties) : [], ...list(r.required) as string[]])) };
      });
      const cut = all.filter(x => { const own = [...x.names].filter(n => !all.some(y => y !== x && y.names.has(n))); return own.length && own.every(n => gone.has(n)) && x.needs.some(n => own.includes(n) && option.some(o => o.includes(gone.get(n)!))); });
      if (!cut.length) continue;
      const ids = cut.flatMap(x => [...x.names].flatMap(n => gone.get(n) ?? [])), id = ids[0];
      this.attempt(id, () => {
        this.free0(s);
        for (const x of cut) this.free(x.at, id, true);
        const w = this.work(value, s, id), left = list(w.get(k)).filter((_, i) => !cut.some(x => x.index === i));
        for (const x of ids) w.why.add(x);
        if (left.length) w.set(k, left); else w.drop(k);
        if (!left.length) this.taken.push({ at: s, key: k });
        for (const x of cut) { this.cuts.push({ file: s.file, list: `${s.pointer}/${k}`, index: x.index, ids }); this.emptied.push(x.at); out.push(...x.places); }
        this.note(id, `${cut.length > 1 ? 'Whole alternatives' : 'The whole alternative'} of the original ${cut.length > 1 ? 'go' : 'goes'} with it, and everything else that is said there`);
      });
    }
    return out;
  }
  /** A field of one of several options is required inside of its alternative, and only there. */
  private requireInside(value: string, e: Element, was: Element, now: Parts, spots: Spot[]) {
    const mates = choicesOf(now).flatMap(c => c.options).find(o => o.includes(e.id)) ?? [], at = spots.filter(s => s.how === 'alternative' && (e.required ? own(this.reach.rules(s).properties, was.name) : list(this.reach.rules(s).required).includes(was.name)));
    if (!e.required && !now.elements.some(x => x !== e && x.required && mates.includes(x.id))) unsupported('Nothing else in its alternative of the original is required, and this is what tells the alternatives apart. The field is only there if its alternative is used, so other messages do not need it');
    if (at.length !== 1) unsupported('The original says in another way which of these fields are there', at[0]);
    const w = this.work(value, at[0], e.id), names = list(w.get('required'));
    if (e.required) { if (!names.includes(e.name)) w.set('required', [...names, e.name], ['type', 'properties']); } else w.set('required', names.filter(n => n !== e.name));
    this.note(e.id, `It is ${e.required ? 'required' : 'optional'} inside of its alternative in the original`);
  }
  /** Names in one schema: all at once, so that two fields can also exchange their names. */
  private rewrite(value: string, s: Spot, rename: Map<string, string>, gone: Map<string, string>, all: Element[]) {
    const r = this.reach.rules(s), id = (name: string) => gone.get(name) ?? all.find(e => e.name === name)!.id, needed = [...rename.keys(), ...gone.keys()].filter(n => this.mentions(r, n));
    if (!needed.length) return;
    for (const n of needed) this.work(value, s, id(n));
    const w = this.work(value, s, id(needed[0]));
    if (Array.isArray(r.required)) { const next = r.required.filter(n => !gone.has(n)).map(n => rename.get(n) ?? n); if (!same(next, r.required)) { if (next.length) w.set('required', next); else w.drop('required'); } }
    for (const k of ['properties', 'dependentRequired', 'dependencies', 'dependentSchemas']) {
      const map = r[k];
      if (!isObject(map)) continue;
      for (const n of gone.keys()) if (own(map, n)) w.map(k).drop.add(n);
      for (const [n, to] of rename) if (own(map, n)) { w.map(k).rename.set(n, to); if (k === 'properties') this.renamed.push({ file: s.file, pointer: `${s.pointer}/properties${step(n)}`, name: to }); }
      for (const [n, v] of Object.entries(map)) if (k !== 'properties' && Array.isArray(v) && v.some(x => rename.has(x) || gone.has(x))) { const left = v.filter(x => !gone.has(x)).map(x => rename.get(x) ?? x); if (left.length) w.map(k).lists.set(n, left); else w.map(k).drop.add(n); }
    }
    if (!s.pointer.endsWith('/properties') && !own(r.properties, needed[0]) || s.how === 'condition') for (const n of needed) if (rename.has(n)) this.note(id(n), 'Another rule of the original names it, and was changed too');
  }

  private require(value: string, name: string, on: boolean, id: string, before = name) {
    const looks = this.looks(value), lists = this.reach.of(value).filter(s => this.input.owners.get(value)?.some(o => spotKey(o) === spotKey(s)) && list(this.reach.rules(s).required).includes(before));
    if (!on) {
      if (lists.some(s => !looks.some(l => spotKey(l) === spotKey(s)))) unsupported('The original has several alternatives, and all of them require it', lists[0]);
      if (!lists.length) unsupported('The original requires it in another way');
      for (const s of lists) { const w = this.work(value, s, id), next = list(w.get('required')).filter(n => n !== name); if (next.length) w.set('required', next); else w.drop('required'); }
      return;
    }
    const s = looks.find(s => own(this.reach.rules(s).properties, before)) ?? looks.find(s => 'required' in this.reach.rules(s)) ?? looks[0] ?? unsupported('The original describes this object in a way that is not followed yet'), w = this.work(value, s, id);
    if (!list(w.get('required')).includes(name)) w.set('required', [...list(w.get('required')), name], ['type', 'properties']);
  }

  private addField(value: string, e: Element, before: Element[], old: Map<string, Element>, spots: Spot[], grouped: Set<string>, into?: InCase) {
    if (grouped.has(e.id)) unsupported('Which of its fields belong together ("one of several") cannot be changed in the original yet');
    if (e.role !== 'property') unsupported(`${this.surround.language} has no ${e.role}`);
    const looks = into ? [into.spot] : this.looks(value).filter(s => { const r = this.reach.rules(s); return isObject(r.properties) || r.type !== undefined; });
    if (!looks.length) unsupported('The original describes this object only with alternatives', spots[0]);
    // It comes after the field that it follows in UDM.
    const prior = before.toReversed().map(p => ({ p, was: old.get(p.id)?.name })).find(({ was }) => was !== undefined && looks.some(s => own(this.reach.rules(s).properties, was))), s = looks.find(s => prior ? own(this.reach.rules(s).properties, prior.was!) : isObject(this.reach.rules(s).properties)) ?? looks[0];
    const taken = [...old.values()].find(o => o.name === e.name), w = this.work(value, s, e.id);
    for (const x of spots) {
      const r = this.reach.rules(x), pattern = isObject(r.patternProperties) ? Object.keys(r.patternProperties).find(p => matches(p, e.name)) : undefined;
      if (pattern !== undefined) conflict(`The original has rules for all names that fit "${pattern}"`, x);
      if ('propertyNames' in r) conflict('The original has a rule for the names of the fields', x);
      if (this.mentions(r, e.name) && !(e.required && !own(r.properties, e.name) && list(r.required).includes(e.name)) && !(taken && this.input.now.every(d => !('object' in d.type) || !d.type.object.elements.some(y => y.id === taken.id && y.name === taken.name)))) conflict(`The original already says something about "${e.name}", which was not imported`, x);
      if (spotKey(x) !== spotKey(s) && x.how !== 'alternative' && (r.additionalProperties === false || (isObject(r.additionalProperties) && Object.keys(r.additionalProperties).length))) conflict('Another part of the original does not allow more fields', x);
    }
    const edit = w.map('properties'), previous = edit.add.findLast(x => before.some(p => p.name === x.key)), near = before.at(-1);
    if (this.beside(shapeOf(this.after, e.type))) this.note(e.id, BESIDE);
    const made = this.build(e.id, shapeOf(this.after, e.type), { file: s.file, pointer: `${s.pointer}/properties/x` }, e.nullable, true) as Record<string, unknown>, content = beside({ ...made, ...e.description !== undefined && { description: e.description }, ...e.default !== undefined && { default: e.default }, ...this.facts(e, this.reach.draft(s)) }, this.reach.draft(s));
    if (isObject(this.reach.rules(s).properties)) edit.add.push({ key: e.name, value: content, after: previous && near?.name === previous.key ? previous.key : prior?.was });
    else w.set('properties', { ...w.get('properties') as object, [e.name]: content }, [...ADDRESS, 'title', 'description', 'type']);
    if (e.required || into?.required) this.require2(w, e.name);
    // Whether the original forbids it for the other values has to be what UDM says.
    if (into) {
      const others = s.how === 'alternative' ? spots.filter(x => x.how === 'alternative' && spotKey(x) !== spotKey(s)) : [], shut = others.filter(x => this.reach.rules(x).additionalProperties === false);
      if (into.only && (!others.length || shut.length < others.length)) unsupported('The original does not forbid a new field for the other values, and UDM says that it must not be there. A field that can be there for them can be written');
      if (!into.only && shut.length) unsupported('The original allows only its own fields for the other values, and UDM does not say that this one must not be there', shut[0]);
    }
  }
  private require2(w: Work, name: string) { if (!list(w.get('required')).includes(name)) w.set('required', [...list(w.get('required')), name], ['type', 'properties']); }

  /** Examples, and what else is said about a field, as keywords. */
  private facts(e: Element, draft: Draft): Record<string, unknown> {
    if (draft < 4 && (e.examples?.length ?? 0) > 1) unsupported(`${this.surround.language} has a place for only one example`);
    const out = { ...e.examples?.length && (draft < 4 ? { example: e.examples[0] } : { examples: e.examples }), ...e.deprecated === true && { deprecated: true }, ...e.access !== undefined && { [e.access]: true } };
    for (const k of Object.keys(out)) { this.since('examples and "deprecated"'); if (!['examples', 'example', 'deprecated', 'readOnly', 'writeOnly'].includes(k)) unsupported(`"${k}" is not known`); if (!means(k, draft)) unsupported(`${this.surround.draft} has no "${k}"`); }
    return out;
  }
  private fact(value: string, key: 'examples' | 'deprecated' | 'access', e: Element) {
    const keys = key === 'access' ? ['readOnly', 'writeOnly'] : key === 'examples' && this.isApi ? ['examples', 'example'] : [key], places = this.input.links[value] ?? [], mine = this.looks(value).filter(l => places.some(p => spotKey(p) === spotKey(l))), have = mine.filter(s => keys.some(k => k in this.reach.rules(s))), s = have[0] ?? mine[0] ?? places[0] ?? unsupported('It is not known where the original describes it');
    this.since('examples and "deprecated"');
    const all = this.facts({ ...e, examples: undefined, deprecated: undefined, access: undefined, [key]: e[key] }, this.reach.draft(s));
    for (const p of [s, ...have.slice(1)]) {
      const w = this.work(value, p, value), [[k0, v0] = []] = p === s ? Object.entries(all) : [], old = keys.find(x => w.has(x)), one = k0 === 'examples' && old === 'example' && !w.has('examples') && (v0 as unknown[]).length === 1, k = one ? 'example' : k0, v = one ? (v0 as unknown[])[0] : v0;
      for (const x of keys) if (x !== old && x !== k) w.drop(x);
      if (k === undefined) w.drop(...keys); else if (old !== undefined && old !== k) w.rekey(old, k, v); else w.set(k, v, [...w.entries.map(e => e.key)]);
      for (const key of keys) this.taken.push({ at: p, key });
    }
  }
  private remark(value: string, key: 'description' | 'default', v: unknown, places = this.input.links[value] ?? []) {
    const looks = this.looks(value), have = (key === 'default' ? looks : looks.filter(l => places.some(p => spotKey(p) === spotKey(l)))).filter(s => key in this.reach.rules(s));
    if (v === undefined) { for (const s of have) this.work(value, s, value).drop(key); return; }
    const s = have[0] ?? looks.find(l => places.some(p => spotKey(p) === spotKey(l))) ?? places[0] ?? unsupported('It is not known where the original describes it');
    this.work(value, s, value).set(key, v, key === 'description' ? ['title'] : []);
  }

  // ---- new parts ----

  /** What a reference to a definition is called at this place. */
  private address(from: At, id: string): string {
    const d = this.after.get(id), known = this.before.get(id)?.name ? this.input.links[id]?.[0] : undefined, to = known ?? { file: this.input.sources.main, pointer: this.list() + step(d?.name ?? '') };
    if (!d) unsupported('Its type is not in this schema');
    const { sources } = this.input, [a, b] = [sources.areaOf(from.file, from.pointer), sources.areaOf(to.file, to.pointer)], code = (p: string) => encodeURI(p).replaceAll('#', '%23');
    if (b.pointer && b.pointer !== a.pointer) unsupported(`"${d!.name}" is in a part of the original with an address of its own`, to);
    let path = '';
    if (from.file !== to.file) {
      // As another reference in this file says it, or by the folders.
      const other = this.reach.references.find(r => r.file === from.file && r.target?.file === to.file && !sources.areaOf(r.file, r.at).pointer);
      const [x, y] = [from.file.split('/').slice(0, -1), to.file.split('/')], n = x.findIndex((s, i) => s !== y[i]), common = n < 0 ? x.length : n;
      path = other?.text.split('#')[0] ?? code([...x.slice(common).map(() => '..'), ...y.slice(common)].join('/'));
    }
    const text = `${path}#${code(to.pointer.slice(b.pointer.length))}`;
    // It has to lead where it should, whatever addresses the files have.
    if (known) { let ok = false; try { const t = sources.target(from.file, from.pointer, text); ok = t.place === to.file && t.pointer === to.pointer; } catch { /* It does not. */ } if (!ok) unsupported(`There is no certain way to refer to "${d!.name}" from here`, from); }
    const name = known && this.renamed.find(r => r.file === to.file && r.pointer === to.pointer)?.name;
    return known && d!.name !== this.before.get(id)!.name && this.surround.defines(to) ? `${path}#${code(to.pointer.slice(b.pointer.length, to.pointer.lastIndexOf('/')) + step(name ?? d!.name!))}` : text;
  }
  private beside(s: Shape): boolean { return s.form === 'ref' ? s.limits.size > 0 : s.form === 'list' && this.beside(shapeOf(this.after, s.items)); }
  private home(object: string): string[] {
    if (!this.homes) {
      const homes = this.homes = new Map<string, string[]>(), visit = (value: string, s: Shape): void => { if (s.object) homes.set(s.object.id, [...homes.get(s.object.id) ?? [], value]); else if (s.form === 'list') visit(`${value} item`, shapeOf(this.before, s.items)); };
      for (const d of this.before.values()) { if (d.name) visit(d.id, shapeOf(this.before, undefined, d)); for (const e of allParts(d.type)) visit(e.id, shapeOf(this.before, e.type)); }
    }
    return this.homes.get(object) ?? [];
  }
  /** Whether an object of the original, or everything around a new one, allows no other fields. What is not certain stays open. */
  private isShut(d: Definition, seen = new Set<string>()): boolean {
    const was = this.before.get(d.id);
    // Names that fit a pattern, such as "x-…", can be allowed beside it. But if it just got any names, it is not closed any more.
    if ('object' in d.type && d.type.object.entries && !(was && 'object' in was.type && was.type.object.entries)) return false;
    if (was && 'object' in d.type) { const looks = this.home(d.id).flatMap(v => this.looks(v)).map(s => this.reach.rules(s)); return looks.length > 0 && looks.every(r => r.additionalProperties === false || r.unevaluatedProperties === false); }
    if (seen.has(d.id)) return true;
    seen.add(d.id);
    this.users ??= [...this.after.values()].reduce((all, u) => { for (const id of new Set([...JSON.stringify(u.type).matchAll(/"definition":"([^"]*)"/g)].map(m => m[1]))) all.set(id, [...all.get(id) ?? [], u]); return all; }, new Map<string, Definition[]>());
    const around = (this.users.get(d.id) ?? []).filter(u => u !== d);
    return around.length > 0 && around.every(u => this.isShut(u, seen));
  }
  /** A new schema for this field or definition. What the original then forbids is said. */
  private build(id: string, ...what: Parameters<Planner['make']>) {
    const was = this.shut, made = this.make(...what);
    if (this.shut > was) this.note(id, SHUT);
    return made;
  }
  /** A schema for something that the original does not have yet. */
  private make(s: Shape, from: At, orNull: boolean, field = false, depth = 0): Record<string, unknown> {
    if (depth > 50) unsupported('It contains itself, and has no name');
    const draft: Draft = this.reach.draft(from), done = (o: Record<string, unknown>) => orNull ? { ...o, ...'type' in o && (draft === 3 ? { nullable: true } : { type: [o.type, 'null'].flat() }), ...Array.isArray(o.enum) && !o.enum.includes(null) && { enum: [...o.enum, null] } } : o;
    if (s.form === 'ref') {
      if (orNull && draft === 2) unsupported(`${this.surround.language} cannot say that a value can be null`);
      const $ref = this.address(from, s.ref!), all = Object.fromEntries([...s.limits].flatMap(([k, v]) => k === 'enum' && orNull ? [[k, [...list(v).filter(x => x !== null), null]]] : Object.entries(this.words1(k, v, this.baseOf(s, this.after), draft, s.limits))));
      return { ...orNull ? { anyOf: [{ $ref }, nothing(draft)] } : s.limits.size && draft <= 7 ? { allOf: [{ $ref }, all] } : { $ref }, ...(orNull || draft > 7) && all };
    }
    if (orNull && draft === 2 && s.builtin !== 'any') unsupported(`${this.surround.language} cannot say that a value can be null`);
    if (s.form === 'none') unsupported('It has no type');
    if (s.form === 'union') return this.makeUnion(s.union!, from, orNull, depth);
    if (s.builtin === 'float' && !this.surround.api) unsupported('JSON Schema does not tell "float" from other numbers. Use "decimal".');
    if (s.builtin === 'binary' && draft < 7 && draft > 3) unsupported(`${this.surround.draft} has nothing for "binary"`, from);
    const limits: Record<string, unknown> = {};
    for (const [k, v] of s.limits) {
      const fits = k === 'enum' ? Array.isArray(v) && v.length > 0 : k === 'pattern' ? KIND[s.builtin ?? ''] === 'string' : ['minItems', 'maxItems'].includes(k) ? s.form === 'list' : NEW_LIMITS.includes(k) ? s.form === 'builtin' : SIZES.includes(k) && ABOUT[k] === KIND[s.builtin ?? ''];
      if (!fits) unsupported(`The limit "${k}" does not fit the type`);
      Object.assign(limits, this.words1(k, v, s.builtin, draft, s.limits));
    }
    if (s.form === 'builtin') { const t = written(s.builtin!, draft) ?? unsupported(`The type "${s.builtin}" is not known`); if (s.builtin === 'any' && field && !orNull && !('enum' in limits) && draft < 4) this.anything(from); return done({ ...t, ...s.builtin === 'any' && field && !orNull && !('enum' in limits) && { type: NOT_NULL }, ...limits }); }
    if (s.form === 'list') { const inner = shapeOf(this.after, s.items); if (s.unique) this.since('lists without the same entry twice'); return done({ type: 'array', items: beside({ ...this.make(inner, from, Boolean(s.nulls), false, depth + 1), ...this.described(inner) }, draft), ...limits, ...s.unique && { uniqueItems: true } }); }
    const o = (s.object!.type as { object: { elements: Element[]; composition?: unknown[]; entries?: Entries } }).object, names = o.elements.map(e => e.name);
    if (o.composition?.length) unsupported('Rules about which fields belong together, or depend on a value, cannot be written into the original for a new object yet');
    if (new Set(names).size < names.length) unsupported('Two of its fields have the same name');
    const free = o.entries, key = free && shapeOf(this.after, free.key.type), any = !free ? (!this.before.has(s.object!.id) && this.isShut(s.object!) && ++this.shut ? { additionalProperties: false } : {}) : ((): Record<string, unknown> => {
      const content = beside({ ...this.make(shapeOf(this.after, free.value.type), from, free.value.nullable, true, depth + 1), ...free.value.description !== undefined && { description: free.value.description } }, draft), { type: _, ...limits } = this.make(key!, from, false, false, depth + 1);
      if (key!.form !== 'builtin' || key!.builtin !== 'string') unsupported('A reusable definition for the names cannot be written into the original yet');
      if (key!.limits.size === 1 && 'pattern' in limits && free.key.description === undefined && names.some(n => matches(limits.pattern as string, n))) unsupported('The pattern for the names also fits a field that has a name of its own');
      if (key!.limits.size === 1 && 'pattern' in limits && draft < 4) unsupported(`${this.surround.language} has no patterns for names`);
      if (key!.limits.size === 1 && 'pattern' in limits && free.key.description === undefined) return { patternProperties: { [limits.pattern as string]: content } };
      const said = { ...limits, ...free.key.description !== undefined && { description: free.key.description } };
      if (Object.keys(said).length && (draft < 6 || this.misfit(names, key!.limits) !== undefined)) unsupported('A rule for the names cannot be written here, because it is only possible for all names');
      return { additionalProperties: content, ...Object.keys(said).length && { propertyNames: said } };
    })();
    return done({ type: 'object', properties: Object.fromEntries(o.elements.map(e => {
      if (e.role !== 'property') unsupported(`${this.surround.language} has no ${e.role}`);
      return [e.name, beside({ ...this.make(shapeOf(this.after, e.type), from, e.nullable, true, depth + 1), ...e.description !== undefined && { description: e.description }, ...e.default !== undefined && { default: e.default }, ...this.facts(e, draft) }, draft)];
    })), ...o.elements.some(e => e.required) && { required: o.elements.filter(e => e.required).map(e => e.name) }, ...any });
  }

  private described(s: Shape) { if (s.words) this.since('descriptions of definitions'); return s.words && { description: s.words.text }; }
  private makeUnion({ kind, options }: Union, from: At, orNull: boolean, depth: number): Record<string, unknown> {
    const draft = this.reach.draft(from);
    if (draft === 2) unsupported(`${this.surround.language} cannot say that a value can be of several kinds`);
    if (draft === 3 && kind === 'types') unsupported(`${this.surround.language} has no list of types. Use "exactly one" or "at least one"`);
    const all = options.map(o => { const s = shapeOf(this.after, o.type), made = this.make(s, from, false, true, depth + 1), called = this.called(s, this.after); return beside({ ...o.name !== called && { title: o.name }, ...made, ...this.described(s) }, draft); });
    if (kind === 'oneOf' || kind === 'anyOf') return { [kind]: [...all, ...orNull ? [nothing(draft)] : []] };
    if (kind !== 'types') unsupported(`The kind of choice "${kind}" is not known`);
    const keys = all.flatMap(s => Object.keys(s).filter(k => k !== 'type'));
    if (all.some(s => typeof (s as Record<string, unknown>).type !== 'string' || 'enum' in s || 'title' in s || 'description' in s || ('format' in s && (s as Record<string, unknown>).type !== 'string')) || new Set(keys).size < keys.length) unsupported('JSON Schema has one list of types for this, and not all of these kinds can be written into it. Use "exactly one" or "at least one"');
    return { ...Object.assign({}, ...all) as object, type: [...all.map(s => (s as Record<string, unknown>).type), ...orNull ? ['null'] : []] };
  }

  // ---- writing ----

  private finish(): Plan {
    const texts = new Map<string, Text>(), { sources } = this.input, all: { value: string; w: Work }[] = [];
    // A field that all alternatives have is changed in all of them.
    for (const [value, works] of this.works) for (const w of [...works.values()]) for (const s of this.others(value)) {
      const l = this.twin(value, s);
      if (!l || spotKey(l) !== spotKey(w.spot) || works.has(spotKey(s))) continue;
      const copy = new Work({ file: s.file, pointer: s.pointer }, w.was);
      copy.entries.splice(0, copy.entries.length, ...w.entries.map(e => ({ ...e }))); w.maps.forEach((m, k) => copy.maps.set(k, m)); w.why.forEach(y => copy.why.add(y));
      works.set(spotKey(s), copy);
    }
    // OpenAPI 2.0 and 3.0 ignore what is beside a reference. What was there before stays as it was written.
    for (const works of this.works.values()) for (const w of works.values()) if (this.reach.draft(w.spot) < 4 && w.has('$ref') && w.entries.some(e => e.was === undefined && e.key !== '$ref')) {
      if (w.entries.some(e => e.key !== '$ref' && RULES.has(e.key))) for (const id of w.why) this.refuse(id, { kind: 'unsupported', text: 'Rules beside "$ref" have no effect in this version. They would have one afterwards.', place: w.spot });
      else w.rekey('$ref', 'allOf', [{ $ref: w.get('$ref') }]);
    }
    const uses = new Map<string, ApiUse[]>(), meets = (id: string, all: ApiUse[]) => uses.set(id, [...new Map([...uses.get(id) ?? [], ...all].map(u => [`${spotKey(u.at)} ${useKey(u)}`, u])).values()]);
    for (const [value, works] of this.works) for (const w of works.values()) if (w.said() !== new Work(w.spot, w.was).said()) all.push({ value, w });
    // The same change of the same place, wanted by another field that comes from it, is agreed to with the first one.
    const agreed = new Map<string, Set<string>>();
    // A copy is at the place of its reference. So what was decided there is about the copy, and the operations need a decision of their own.
    const says = (id: string, at: At) => { const said = this.input.decided?.(id, at, 'shared'); return said === 'only-here' ? this.input.decided?.(id, at, 'api') : said; };
    if (this.surround.api) for (const { value, w } of all) if ([...w.why].some(id => says(id, w.spot) === 'for-all')) agreed.set(spotKey(w.spot), (agreed.get(spotKey(w.spot)) ?? new Set()).add(value));
    for (const { value, w } of all) {
      const place = this.surround.api?.occurrence(w.spot), heads = w.entries.filter(e => e.was !== undefined && e.key !== e.was).map(e => step(e.was!)), list = [...this.parts && w.spot.pointer.endsWith('/headers') && this.parts.kind(value) ? heads : []], partUses = this.partUses(w.spot, list);
      if (this.surround.api && !place && !partUses) { for (const id of w.why) this.refuse(id, { kind: 'unsupported', text: 'This part of an OpenAPI file cannot be changed', place: w.spot }); continue; }
      const blind = this.surround.api && !onlyRemarks(w) ? this.surround.api.blind(w.spot) : [];
      if (blind.length) { for (const id of w.why) this.refuse(id, { kind: 'unsupported', text: `It is not certain what else uses this: ${blind[0]}${blind.length > 1 ? `. There ${blind.length === 2 ? 'is 1 more reference' : `are ${blind.length - 1} more references`} like this` : ''}`, place: w.spot }); continue; }
      const reached0 = this.surround.api?.reached(w.spot), reached = reached0 && partUses ? { ...reached0, uses: partUses } : reached0, touches = Boolean(reached?.uses.length) && (list.length > 0 || !onlyRemarks(w));
      if (reached) for (const id of w.why) { meets(id, reached.uses); this.examples(id, w); }
      const by = this.reach.usedOutside(w.spot), twins = [...new Map([...w.why].flatMap(id => this.parts?.twins(id, w.spot) ?? []).map(t => [t.id, t])).values()], sharing = [...new Set([...this.reach.shared(w.spot, value), ...twins.map(t => t.id)])], others = sharing.filter(v => this.works.get(v)?.get(spotKey(w.spot))?.said() !== w.said() && this.there(v)), site0 = by !== undefined || others.length ? this.reach.site(value, w.spot) : undefined, site = site0 && this.surround.api && !this.copyFits({ file: site0.file, pointer: site0.at }) ? undefined : site0;
      const all = by !== undefined || others.length || touches ? this.reach.usages(w.spot) : { usages: [], unsure: [] }, apart = [...new Set(all.usages.filter(u => u.why === 'apart').map(u => u.name))], names = apart.length ? apart : by !== undefined ? [by] : [], line = this.input.sources.placed.get(w.spot.file)?.parsed.line(w.spot.pointer);
      const shared: Shared = { ...all, ...reached && { api: { uses: reached.uses, unsure: reached.unsure }, owner: this.surround.api!.owner(w.spot) }, ...twins.length && { twins }, line, values: [...new Set(sharing.map(v => v.replace(/( item)+$/, '')))] };
      const ways: Way[] = [...others.some(v => this.works.get(v)?.has(spotKey(w.spot))) ? [] : [{ choice: 'for-all' as const, rule: 'shared', place: w.spot, shared }], ...site ? [{ choice: 'only-here' as const, rule: 'shared', place: { file: site.file, pointer: site.at } }] : []];
      for (const id of w.why) {
        if ((by !== undefined || others.length || touches) && ways[0]?.choice === 'for-all' && says(id, w.spot) === 'for-all') { if (by !== undefined || others.length) this.note(id, `It is changed for everything that uses this place of the original${by !== undefined ? `: also for ${names.slice(0, 5).map(n => `"${n}"`).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}, which ${names.length === 1 ? 'was' : 'were'} not imported` : ''}`); continue; }
        if (by !== undefined) this.refuse(id, { kind: 'conflict', text: `The same place of the original is used by "${by}" too, which was not imported`, place: w.spot, also: names, ways });
        else if (others.length) this.refuse(id, { kind: 'conflict', text: `The same place of the original is used in ${count(others.length, 'other place')} too, which would change as well`, place: w.spot, also: others.map(this.nameOf), ways });
        else if (touches && !this.reasons.has(id) && ![...agreed.get(spotKey(w.spot)) ?? []].some(v => v !== value)) this.refuse(id, { kind: 'confirm', text: `${count(operationsOf(reached!.uses), 'operation')} of the API ${operationsOf(reached!.uses) === 1 ? 'uses' : 'use'} it, so this changes what is sent there`, place: w.spot, ways: this.input.decided?.(id, w.spot, 'shared') === 'only-here' ? [{ choice: 'for-all', rule: 'api', place: w.spot, shared }] : ways });
      }
    }
    const media = this.media(all, meets);
    for (const r of this.renamed.filter(r => this.surround.defines(r))) { const id = this.at.get(spotKey(r))?.find(k => this.after.get(k)?.name); if (id) { this.loose(id, this.before.get(id)!.name!, r); if (this.surround.api) meets(id, this.surround.api.reached(r).uses); } }
    const names = new Map(this.input.now.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => [e.id, e.name] as const) : []));
    for (const d of this.input.was) if ('object' in d.type) for (const e of d.type.object.elements) if (names.has(e.id) && names.get(e.id) !== e.name) this.loose(e.id, e.name, this.input.links[e.id]?.[0]);
    const plan: Plan = { reasons: this.reasons, notes: new Map([...this.notes].map(([k, v]) => [k, [...v]])), texts: new Map(), moved: at => this.moved(at), added: this.fresh.map(f => this.list() + step(f.definition.name!)), named: [], touched: all.map(({ w }) => ({ at: w.spot, ids: [...w.why] })), written: [], taken: this.taken, emptied: this.emptied, cut: this.cuts.flatMap(c => c.ids), closes: this.closes, uses, calls: this.calls, ...media };
    if (this.reasons.size) return plan;
    const open = (file: string) => { const t = texts.get(file) ?? this.input.open(file); texts.set(file, t); return t; };
    this.names = new Map(this.renamed.map(x => [spotKey(x), x.name]));
    let last: string[] = [];
    try {
      const done = new Set<string>(), wanted = Map.groupBy(all, x => spotKey(x.w.spot));
      for (const { w } of all) { last = [...w.why]; const t = open(w.spot.file); if (!done.has(spotKey(w.spot))) { done.add(spotKey(w.spot)); plan.written.push({ at: w.spot, ids: wanted.get(spotKey(w.spot))!.flatMap(x => [...x.w.why]), how: 'change' }); this.put(t, w); } }
      for (const r of this.renamed) if (this.surround.defines(r)) { last = this.at.get(spotKey(r)) ?? []; open(r.file).rename(r.pointer, r.name); plan.written.push({ at: r, ids: last, how: 'name' }); }
      const inGone = (at: At) => this.gone.some(g => g.file === at.file && (at.pointer === g.pointer || at.pointer.startsWith(`${g.pointer}/`)));
      for (const g of this.gone) { last = this.at.get(spotKey(g)) ?? []; open(g.file).remove(g.pointer); plan.written.push({ at: g, ids: last, how: 'change' }); }
      last = this.renamed.flatMap(x => this.at.get(spotKey(x)) ?? []);
      for (const r of this.reach.references) {
        const next = this.readdress(r);
        if (next === undefined || inGone({ file: r.file, pointer: r.at }) || this.replaced(r.file, r.at, r.key, all)) continue;
        open(r.file).replace(`${r.at}/${r.key}`, next);
        plan.written.push({ at: { file: r.file, pointer: r.at }, ids: last, how: 'reference' });
      }
      for (const x of this.texts) { const next = x.value(); last = [x.id]; if (next !== undefined && !inGone(x.at)) { open(x.at.file).replace(x.at.pointer, next); plan.written.push({ at: x.at, ids: last, how: 'reference' }); } }
      if (this.fresh.length) {
        const { main } = sources, t = open(main);
        last = this.fresh.map(f => f.definition.id);
        for (const f of this.fresh) plan.written.push({ at: { file: main, pointer: this.list() + step(f.definition.name!) }, ids: [f.definition.id], how: 'new' });
        this.define(t, sources.placed.get(main)!.parsed.value, this.fresh.map(f => [f.definition.name!, f.value]));
      }
      if (!this.reasons.size) for (const [file, t] of texts) { this.file = file; last = [...new Set(all.filter(x => x.w.spot.file === file).flatMap(x => [...x.w.why]))]; if (!last.length) last = plan.touched[0]?.ids ?? this.input.now.filter(d => d.name && d.name !== this.before.get(d.id)?.name).map(d => d.id); try { plan.texts.set(file, t.write()); } catch (e) { if (e instanceof Clash && e.pointer.startsWith('/')) { const ids = nearest(plan.touched, { file, pointer: e.pointer }); if (ids.length) last = ids; } throw e; } }
      if (!this.reasons.size) for (const m of this.moves) { last = [m.id]; this.move(plan, m); }
    } catch (e) {
      if (e instanceof Refuse) this.refuse(last[0] ?? '', e.reason); else if (e instanceof Clash) for (const id of last.length ? last : ['']) this.refuse(id, e.why ? { kind: 'conflict', text: e.why, place: { file: 'pointer' in e && sources.placed.has(this.file) ? this.file : sources.main, pointer: e.pointer.startsWith('/') ? e.pointer : '' } } : { kind: 'unsupported', text: 'Two of the changes do not fit together in the original. Undo one of them.' }); else throw e;
      plan.texts.clear();
    }
    return plan;
  }
  /** Who uses a parameter, a header, or the headers of a response that get another name. Nothing if this is no such place. */
  private partUses(spot: At, heads: string[]): ApiUse[] | undefined {
    for (const p of [spot, ...spot.pointer.includes('/examples/') ? [{ file: spot.file, pointer: spot.pointer.slice(0, spot.pointer.lastIndexOf('/examples/')) }] : []]) { const all = this.surround.api?.occurrence(p) && !this.surround.api.occurrence(p)!.itself ? undefined : this.parts?.uses(p, heads); if (all) return all; }
    return undefined;
  }
  /** A copy for one use is possible here. If the content is written for several types, nobody could say which of them gets it. */
  private copyFits(site: At) { const { api } = this.surround, role = api!.occurrence(site)?.role; return role === 'named' || ((role === 'request' || role === 'response') && !api!.beside(site).some(b => b.how === 'copy')); }

  /** A content can be written once for each of its types. The import took one of them. Each of the others only changes if
   *  this was decided for it, and then in exactly the same way. */
  private media(all: { value: string; w: Work }[], meets: (id: string, uses: ApiUse[]) => void): Pick<Plan, 'media'> {
    const { api } = this.surround, out: Pick<Plan, 'media'> = { media: [] };
    if (!api) return out;
    const lineOf = (p: At) => this.input.sources.placed.get(p.file)?.parsed.line(p.pointer), roots = Map.groupBy(all.filter(({ w }) => api.occurrence(w.spot)?.content), ({ w }) => spotKey(api.occurrence(w.spot)!));
    for (const [, works] of roots) {
      const root = api.occurrence(works[0].w.spot)!, from = { file: root.file, pointer: root.pointer }, there = (p: At) => p.file === from.file && (p.pointer === from.pointer || p.pointer.startsWith(`${from.pointer}/`)), ids = [...new Set(works.flatMap(({ w }) => [...w.why]))], others = api.beside(from), only = (at: At) => api.reached(at).uses.filter(u => spotKey(u.at) === spotKey(at));
      for (const o of others.filter(o => o.how === 'different')) for (const id of ids) this.note(id, `The original has other rules for ${o.media}${lineOf(o.at) ? ` (line ${lineOf(o.at)})` : ''}. They were not changed`);
      for (const o of others.filter(o => o.how === 'copy')) {
        const said = new Map(ids.map(id => [id, this.input.decided?.(id, o.at, 'media')])), way = (): Way[] => [{ choice: 'for-all', rule: 'media', place: o.at, shared: { values: [], usages: [], unsure: [], line: lineOf(o.at), scope: this.scope(root.media!, from, o, only) } }];
        const ask = (id: string, text: string) => { if (!this.reasons.has(id)) this.refuse(id, { kind: 'confirm', text, place: o.at, ways: way() }); };
        for (const id of ids) if (said.get(id) === undefined) ask(id, `The original describes this content twice: for ${root.media} and for ${o.media}. It has to be decided whether ${o.media} changes too`);
        if (ids.some(id => !['for-all', 'only-here'].includes(said.get(id) ?? '') || this.reasons.has(id))) continue;
        // Two changes of one part are one text. It cannot be there for one of them only.
        for (const { w } of works) { const [first, ...rest] = [...w.why]; for (const id of rest) if (said.get(id) !== said.get(first)) ask(id, `Another change is in the same part of the content, and it was decided in another way for ${o.media}. Both have to be decided in the same way`); }
        if (ids.some(id => this.reasons.has(id))) continue;
        const too = ids.filter(id => said.get(id) === 'for-all'), to = (p: At): At => ({ file: o.at.file, pointer: o.at.pointer + p.pointer.slice(from.pointer.length) });
        out.media.push({ from, to: o.at, how: too.length === ids.length ? 'too' : too.length ? 'mixed' : 'not' });
        for (const id of ids) this.note(id, too.includes(id) ? `It is changed for ${o.media} too` : `${o.media} stays as it was, so the original says something else for it now`);
        if (!too.length) continue;
        // What is not only a change inside of this one schema is not repeated.
        if (this.texts.some(x => there(x.at)) || this.moves.some(m => (this.input.links[m.id] ?? []).some(there))) { for (const id of too) this.refuse(id, { kind: 'unsupported', text: `This kind of change can only be written for one type of the content, and not for ${o.media} too`, place: o.at }); continue; }
        for (const { value, w } of works) if ([...w.why].some(id => too.includes(id))) {
          const at = to(w.spot), copy = new Work(at, this.reach.value(at));
          copy.entries.splice(0, copy.entries.length, ...w.entries.map(e => ({ ...e }))); w.maps.forEach((m, k) => copy.maps.set(k, m)); w.why.forEach(y => copy.why.add(y));
          all.push({ value, w: copy });
        }
        for (const id of too) meets(id, only(o.at));
        this.taken.push(...this.taken.filter(t => there(t.at)).map(t => ({ ...t, at: to(t.at) }))); this.emptied.push(...this.emptied.filter(there).map(to));
        this.renamed.push(...this.renamed.filter(there).map(r => ({ ...to(r), name: r.name }))); this.cuts.push(...this.cuts.filter(c => there({ file: c.file, pointer: c.list })).map(c => ({ ...c, list: to({ file: c.file, pointer: c.list }).pointer })));
      }
    }
    return out;
  }
  private scope(media: string, from: At, o: Beside, only: (at: At) => ApiUse[]): Scope { const line = (p: At) => this.input.sources.placed.get(p.file)?.parsed.line(p.pointer); return { of: { media, at: from, line: line(from), uses: only(from) }, media: o.media, at: o.at, line: line(o.at), uses: only(o.at) }; }

  /** It is still in UDM. */
  private there(value: string) { const id = value.replace(/( item)+$/, ''); return this.after.has(id) || this.fieldsNow.has(id); }

  private put(t: Text, w: Work) {
    const { pointer } = w.spot;
    if (!isObject(w.was)) { t.replace(pointer, Object.fromEntries(w.entries.map(e => [e.key, e.value]))); return; }
    for (const k of Object.keys(w.was)) if (!w.entries.some(e => e.was === k)) t.remove(pointer + step(k));
    w.entries.forEach((e, i) => {
      if (e.was === undefined) { const before = w.entries[i - 1]; t.insert(pointer, { value: e.value }, e.key, before ? before.was ?? before.key : null); return; }
      const at = pointer + step(e.was), old = (w.was as Record<string, unknown>)[e.was];
      // A reference that is inside of alternatives now can also have another address.
      if (e.was === '$ref' && (e.key === 'anyOf' || e.key === 'allOf')) { const r = this.reach.references.find(r => r.file === w.spot.file && r.at === pointer && r.key === '$ref'), next = r && this.readdress(r), all = e.value as Record<string, unknown>[]; if (next && all[0].$ref === old) e.value = [{ $ref: next }, ...all.slice(1)]; }
      if (e.key !== e.was) t.rename(at, e.key);
      if (e.value !== old && !same(e.value, old)) { if (Array.isArray(e.value) && Array.isArray(old)) this.entries(t, at, old, e.value); else t.replace(at, e.value); }
    });
    for (const [k, m] of w.maps) {
      const at = pointer + step(k), value = (w.was as Record<string, unknown>)[k] as Record<string, unknown>;
      if (!w.has(k)) continue;
      for (const [from, to] of m.rename) t.rename(at + step(from), to);
      for (const n of m.drop) t.remove(at + step(n));
      for (const [n, next] of m.lists) if (!m.drop.has(n)) this.entries(t, at + step(n), value[n] as unknown[], next);
      for (const a of m.add) t.insert(at, { value: a.value }, a.key, a.after !== undefined && m.drop.has(a.after) ? undefined : a.after);
    }
  }
  /** Changes only the entries of a list that are different. */
  private entries(t: Text, at: string, a: unknown[], b: unknown[]) {
    if (a.length === b.length) { a.forEach((v, i) => { if (!same(v, b[i])) t.replace(`${at}/${i}`, b[i]); }); return; }
    if (a.length * b.length > 4e6) { t.replace(at, b); return; }
    // The longest list of entries that both have, in the same order.
    const n = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1)), [x, y] = [a, b].map(l => l.map(v => JSON.stringify(v)));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = x[i] === y[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
    let i = 0, j = 0, last: number | null = null;
    const add: { after: number | null; values: unknown[] }[] = [];
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && x[i] === y[j]) { last = i; i++; j++; } else if (j < b.length && (i >= a.length || n[i][j + 1] >= n[i + 1][j])) { const g = add.at(-1); if (g?.after === last) g.values.push(b[j]); else add.push({ after: last, values: [b[j]] }); j++; } else { t.remove(`${at}/${i}`); i++; }
    }
    for (const g of add) for (const v of g.values.toReversed()) t.insert(at, { value: v }, undefined, g.after);
  }

  private file = '';
  private names = new Map<string, string>();
  /** The text of a reference whose way has another name now. */
  private readdress(r: { file: string; at: string; text: string; target?: At }): string | undefined {
    const [path, ...rest] = r.text.split('#'), part = rest.join('#');
    if (!r.target || !part.startsWith('/')) return undefined;
    const raw = part.split('/'), skip = steps(r.target.pointer).length - (raw.length - 1);
    let hit = false;
    const way = r.target.pointer.split('/');
    for (let n = 1; n < way.length; n++) {
      const name = this.names.get(`${r.target.file}#${way.slice(0, n + 1).join('/')}`), i = n - skip;
      if (name !== undefined && i > 0) { raw[i] = encodeURI(step(name)).slice(1).replaceAll('#', '%23'); hit = true; }
    }
    return hit ? `${path}#${raw.join('/')}` : undefined;
  }
  /** Another change has written this reference already, or has taken it out. */
  private replaced(file: string, at: string, key: string, all: { w: Work }[]) {
    return all.some(({ w: { spot, was, entries, maps } }) => {
      if (spot.file !== file || !(at === spot.pointer || at.startsWith(`${spot.pointer}/`)) || !isObject(was)) return false;
      const [first, second] = [...steps(at.slice(spot.pointer.length)), key], e = entries.find(e => e.was === first);
      // Of a list, only the entries that are different are written.
      const [a, b, i] = [was[first], e?.value, Number(second)];
      if (Array.isArray(a) && Array.isArray(b) && Number.isInteger(i)) return !(a.length === b.length ? same(a[i], b[i]) : b.some(x => same(x, a[i])));
      return !e || !same(e.value, was[first]) || Boolean(second !== undefined && maps.get(first)?.drop.has(second));
    });
  }
  private moved({ file, pointer }: At): At {
    const way = pointer.split('/');
    for (const r of this.renamed) if (r.file === file && (pointer === r.pointer || pointer.startsWith(`${r.pointer}/`))) way[steps(r.pointer).length] = step(r.name).slice(1);
    for (const c of this.cuts) if (c.file === file && pointer.startsWith(`${c.list}/`)) { const i = steps(c.list).length + 1, n = Number(pointer.split('/')[i]); way[i] = String(n - this.cuts.filter(x => x.file === file && x.list === c.list && x.index < n).length); }
    return { file, pointer: way.join('/') };
  }
  private extensions?: { by?: string; key: string; text: string }[];
  /** Examples are not written again. Which ones show the changed field is said. */
  private examples(id: string, w: Work) {
    const names = this.surround.names, key = `${id} ${spotKey(w.spot)}`;
    if (!names || this.looked.has(key) || onlyRemarks(w)) return;
    this.looked.add(key);
    const find = (all: Iterable<Definition>) => [...all].flatMap(d => allParts(d.type)).find(e => e.id === id), [was, now] = [find(this.before.values()), find(this.after.values())], added = !was && Boolean(now?.required), all = names.examples(w.spot, was && !(now?.required && !was.required) ? was.name : undefined);
    if (!all.length || (!was && !added && now)) return;
    const lines = [...new Set(all.map(p => this.input.sources.placed.get(p.file)?.parsed.line(p.pointer)).filter(l => l !== undefined))].sort((a, b) => a - b);
    this.note(id, `${all.length === 1 ? 'An example' : `${all.length} examples`} in the original ${all.length === 1 ? 'shows' : 'show'} it as it was${lines.length ? ` (line ${lines.slice(0, 5).join(', ')}${lines.length > 5 ? ` and ${lines.length - 5} more` : ''})` : ''}. ${all.length === 1 ? 'It was' : 'They were'} not changed, so look if ${all.length === 1 ? 'it still fits' : 'they still fit'}`);
  }
  private readonly looked = new Set<string>();
  /** What nobody can understand, but what has the old name in it. */
  private loose(id: string, name: string, at?: At) {
    const text = JSON.stringify(name), hits = new Set<string>();
    // In an API, names are common words. Only an extension near to it can mean this one. Examples have a remark of their own.
    if (this.surround.api) {
      const { api } = this.surround, near = new Set(at ? api.reached(at).occurrences.map(spotKey) : []), all = this.extensions ??= [...this.input.sources.placed].flatMap(([file, { parsed }]) => { const out: { by?: string; key: string; text: string }[] = []; visit(parsed.value, (s, way) => { for (const [k, v] of Object.entries(s)) if (k.startsWith('x-')) { const o = api.occurrence({ file, pointer: way.map(step).join('') }); out.push({ by: o && spotKey(o), key: k, text: JSON.stringify(v) ?? '' }); } }, this.surround.maps); return out; });
      for (const x of all) if (x.by !== undefined && near.has(x.by) && x.text.includes(text)) hits.add(x.key);
      for (const k of hits) this.note(id, `"${k}" in the original contains the text ${text}. It was not changed.`);
      return;
    }
    if (!this.unknown) {
      const all: [string, string][] = this.unknown = [];
    for (const [, { parsed }] of this.input.sources.placed) visit(parsed.value, s => { for (const [k, v] of Object.entries(s)) if (!RULES.has(k) && !LISTS.includes(k) && !NAMES.includes(k) && !ADDRESS.includes(k) && !['title', 'description', 'properties', 'required'].includes(k) ) all.push([k, JSON.stringify(v) ?? '']); }, this.surround.maps);
    }
    for (const [k, v] of this.unknown) if (v.includes(text)) hits.add(k);
    for (const k of hits) this.note(id, `"${k}" in the original contains the text ${text}. It was not changed.`);
  }

  /** A type inside of something becomes a definition with a name, with everything in it. It is done last, in the text that has all other changes. */
  private move(plan: Plan, { value, definition }: { value: string; definition: Definition }) {
    const { sources } = this.input, from = this.looks(value)[0] ?? unsupported('It is not known where the original describes it'), to = this.moved(from), list = this.list(), name = definition.name!;
    const known = plan.texts.get(from.file)?.value ?? sources.placed.get(from.file)!.parsed.value, schema = valueAt(known, to.pointer);
    if (from.file !== sources.main) unsupported('It is not in the main file. Moving it is not possible yet.', from);
    if (!isObject(schema) || own(valueAt(known, list), name)) return conflict(`The original has another definition called "${name}"`, { file: from.file, pointer: list + step(name) });
    if (this.reach.references.some(r => r.target?.file === from.file && r.target.pointer.startsWith(from.pointer) && (r.target.pointer === from.pointer || r.target.pointer[from.pointer.length] === '/'))) unsupported('Something refers into it. Moving it is not possible yet.', from);
    if (sources.areaOf(from.file, from.pointer).pointer || [...sources.placed.get(from.file)!.areas.keys()].some(a => a.startsWith(`${from.pointer}/`))) unsupported('It has an address of its own in the original', from);
    if ([...sources.placed.get(from.file)!.parsed.inexact.keys()].some(p => p.startsWith(`${from.pointer}/`))) unsupported('It has a number that is too long to be written again without a change', from);
    const t = this.input.open(from.file, plan.texts.get(from.file)?.text, known), stays = value.endsWith(' item') || this.after.has(value) ? [] : ['description', 'default'], types = [schema.type].flat(), draft = this.reach.draft(from), empty = types.includes('null') || (draft === 3 && schema.nullable === true && types.length > 0) || list_(schema.enum).includes(null), $ref = `#${encodeURI(list + step(name)).replaceAll('#', '%23')}`;
    const inner = Object.fromEntries(Object.entries(schema).filter(([k]) => !stays.includes(k) && !(draft === 3 && k === 'nullable')).map(([k, v]) => [k, empty && k === 'type' && draft !== 3 ? types.length === 2 ? types.find(x => x !== 'null') : types.filter(x => x !== 'null') : empty && k === 'enum' ? list_(v).filter(x => x !== null) : v]));
    t.replace(to.pointer, beside({ ...empty ? { anyOf: [{ $ref }, nothing(draft)] } : { $ref }, ...Object.fromEntries(stays.filter(k => k in schema).map(k => [k, schema[k]])) }, draft));
    this.define(t, known, [[name, inner]]);
    const w = t.write(), old = plan.texts.get(from.file);
    plan.texts.set(from.file, old ? { ...w, edits: undefined } : w);
    plan.added.push(list + step(name));
    plan.named.push({ file: from.file, pointer: from.pointer });
  }
}
const list_ = list;
