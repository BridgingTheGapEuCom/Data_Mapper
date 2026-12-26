import type { Definition, Element } from '../formats';
import { ABOUT, ADDRESS, LISTS, NAMES, RULES, visit, type Draft } from './jsonDrafts';
import { Clash, type Text, type Written } from './jsonText';
import { isNull, matches, Reach, shapeOf, spotKey, type Shape, type Spot } from './jsonReach';
import { toJson } from './pattern';
import { isObject, step, steps, valueAt } from './read';
import type { Owners } from './adapter';
import type { Sources } from './sources';

// The changes of the architect, planned as small changes in the original JSON Schema. What cannot be planned for
// certain is refused with its reason. Nothing is guessed here, and the result is checked again by "update.ts".

export interface At { file: string; pointer: string }
/** Why a change is not written. "conflict": a rule of the original stands against it. "unsupported": nobody can write it, or not yet. */
export interface Reason { kind: 'conflict' | 'unsupported'; text: string; place?: At; /** What else would change. */ also?: string[]; /** What the architect could decide. If it works is only known when it was tried. */ ways?: Way[] }
/** "take-out": the rule goes. "for-all": the shared place changes for everything that uses it. "only-here": this use gets a copy of its own. */
export type Choice = 'take-out' | 'for-all' | 'only-here';
export interface Way { choice: Choice; rule: string; place: At }
class Refuse extends Error { constructor(readonly reason: Reason) { super(reason.text); } }
const conflict = (text: string, place?: At, also?: string[], ways?: Way[]): never => { throw new Refuse({ kind: 'conflict', text, place, also, ways }); };
const unsupported = (text: string, place?: At): never => { throw new Refuse({ kind: 'unsupported', text, place }); };

const TYPES: Record<string, Record<string, unknown>> = {
  string: { type: 'string' }, integer: { type: 'integer' }, decimal: { type: 'number' }, boolean: { type: 'boolean' }, any: {}, binary: { type: 'string', contentEncoding: 'base64' },
  date: { type: 'string', format: 'date' }, time: { type: 'string', format: 'time' }, dateTime: { type: 'string', format: 'date-time' },
};
const NOT_NULL = ['string', 'number', 'boolean', 'object', 'array'];
/** The keywords behind a limit of UDM, and those that go with one form of a type. */
const EXCLUSIVE: Record<string, string> = { minimum: 'exclusiveMinimum', maximum: 'exclusiveMaximum' }, SIZES = ['minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems'], LIMIT_KEYS = [...SIZES, ...Object.values(EXCLUSIVE), 'pattern', 'enum', 'const'];
const KIND: Record<string, string> = { string: 'string', date: 'string', time: 'string', dateTime: 'string', binary: 'string', integer: 'decimal', decimal: 'decimal', float: 'decimal', boolean: 'boolean' };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [], own = (o: unknown, k: string) => isObject(o) && Object.hasOwn(o, k);
const BESIDE = 'The limit stands beside the reference. If the result is imported again, the field gets a type of its own with all of the limits.';
const short = (v: unknown) => { const t = JSON.stringify(v) ?? ''; return t.length > 60 ? `${t.slice(0, 60)}…` : t; };
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One schema of the original with the changes that one value wants there. */
interface Entry { key: string; value: unknown; was?: string }
interface MapEdit { rename: Map<string, string>; drop: Set<string>; add: { key: string; value: unknown; after?: string }[]; lists: Map<string, unknown[]> }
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

/** Who changes something at this place or in it. If nobody does, who changes the smallest part around it. */
export function nearest(touched: { at: At; ids: string[] }[], { file, pointer }: At): string[] {
  const all = touched.filter(t => t.at.file === file), inside = all.filter(t => t.at.pointer === pointer || t.at.pointer.startsWith(`${pointer}/`)), around = all.filter(t => pointer.startsWith(`${t.at.pointer}/`)), deepest = Math.max(...around.map(t => t.at.pointer.length));
  return [...new Set((inside.length ? inside : around.filter(t => t.at.pointer.length === deepest)).flatMap(t => t.ids))];
}
export interface Plan { reasons: Map<string, Reason[]>; notes: Map<string, string[]>; texts: Map<string, Written>; /** Where something is afterwards. */ moved: (at: At) => At; /** New definitions, as the import names them. */ added: string[]; /** What got a name, with its place in the original. */ named: At[]; /** What was changed for which field or definition. */ touched: { at: At; ids: string[] }[]; /** Keywords that go on purpose, and parts that go with their type. */ taken: { at: At; key: string }[]; emptied: At[] }
interface Input { sources: Sources; owners: Owners; links: Record<string, At[]>; was: Definition[]; /** With the IDs of "was", where it is the same thing. */ now: Definition[]; picked: Record<string, number>; /** The text of a file, to be changed. With another text, one that was changed before. */ open: (file: string, text?: string, value?: unknown) => Text; /** What was decided about a place. */ decided?: (id: string, place: At, rule: string) => Choice | undefined }

export class Planner {
  private readonly reasons = new Map<string, Reason[]>();
  private readonly notes = new Map<string, Set<string>>();
  private readonly reach: Reach;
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
  private readonly fresh: { definition: Definition; value: unknown }[] = [];
  private readonly moves: { id: string; value: string; definition: Definition }[] = [];
  constructor(private readonly input: Input) {
    this.before = new Map(input.was.map(d => [d.id, d]));
    this.after = new Map(input.now.map(d => [d.id, d]));
    const fields = (all: Definition[]) => new Set(all.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => e.id) : []));
    this.fieldsNow = fields(input.now); this.fieldsBefore = fields(input.was);
    for (const [id, places] of Object.entries(input.links)) for (const p of places) this.at.set(spotKey(p), [...this.at.get(spotKey(p)) ?? [], id]);
    this.reach = new Reach(input.sources, input.was, input.owners, id => input.links[id]?.[0], input.picked);
  }

  /** Does one change. A reason not to do it belongs to this field or definition. */
  private attempt(id: string, action: () => void) {
    try { action(); } catch (e) { if (!(e instanceof Refuse)) throw e; this.refuse(id, e.reason); }
  }
  private refuse(id: string, r: Reason) { const all = this.reasons.get(id) ?? []; if (!all.some(x => x.text === r.text)) this.reasons.set(id, [...all, r]); }
  private note(id: string, text: string) { this.notes.set(id, (this.notes.get(id) ?? new Set()).add(text)); }
  private work(value: string, spot: At, id: string): Work {
    const all = this.works.get(value) ?? new Map<string, Work>(), key = spotKey(spot);
    this.works.set(value, all);
    let w = all.get(key);
    if (!w) { const v = this.reach.value(spot); if (v === false) unsupported('The original does not allow anything here', spot); all.set(key, w = new Work({ file: spot.file, pointer: spot.pointer }, v)); }
    w.why.add(id);
    return w;
  }
  /** The schemas that decide about a value. */
  private looks(value: string): Spot[] { const owners = new Map((this.input.owners.get(value) ?? []).map(o => [spotKey(o), o])); return this.reach.of(value).filter(s => owners.has(spotKey(s)) && !owners.get(spotKey(s))!.other); }
  private others(value: string): Spot[] { const mine = new Set(this.looks(value).map(spotKey)); return this.reach.of(value).filter(s => !mine.has(spotKey(s))); }
  private readonly nameOf = (id: string) => {
    const field = [...this.before.values()].flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => ({ d, e })) : []).find(x => x.e.id === id.replace(/( item)+$/, ''));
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
      if (!at || !LISTS.includes(way.at(-2)!)) return unsupported('The original has no name for this. The application made its name from the place.', at);
      const around = at.pointer.slice(0, at.pointer.lastIndexOf('/')), there = around + step(now.name!);
      if (this.reach.value({ file: at.file, pointer: there }) !== undefined && !this.input.now.some(d => d !== now && this.input.links[d.id]?.some(l => l.file === at.file && l.pointer === there) && d.name !== this.before.get(d.id)?.name)) conflict(`The original has another definition called "${now.name}"`, { file: at.file, pointer: there });
      this.renamed.push({ ...at, name: now.name! });
    });
    this.value(now.id, shapeOf(this.before, undefined, was), shapeOf(this.after, undefined, now), now.id);
  }
  private add(d: Definition) {
    const { main } = this.input.sources, root = this.reach.value({ file: main, pointer: '' });
    for (const k of LISTS) if (isObject(root) && own(root[k], d.name!)) conflict(`The original has another definition called "${d.name}", which was not imported`, { file: main, pointer: `/${k}${step(d.name!)}` });
    this.fresh.push({ definition: d, value: this.make(shapeOf(this.after, undefined, d), { file: main, pointer: this.list() }, false) });
  }
  /** Where the main file has its definitions. */
  private list() { const root = this.reach.value({ file: this.input.sources.main, pointer: '' }); return `/${LISTS.find(k => isObject(root) && isObject(root[k])) ?? (this.reach.draft({ file: this.input.sources.main, pointer: '' }) >= 2019 ? '$defs' : 'definitions')}`; }
  private remove(d: Definition) {
    const [at] = this.input.links[d.id] ?? [], way = at ? steps(at.pointer) : [];
    if (!at) return;
    if (!way.length) unsupported('It is the file itself, so it cannot be taken out of it', at);
    // It is only a part of something else, which says itself what becomes of it.
    if (!LISTS.includes(way.at(-2)!)) return;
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
      const kept = was.form === now.form && was.builtin === now.builtin && was.ref === now.ref;
      if (!kept) this.type(value, was, now, id, isNow);
      // A limit for this use stands beside the reference. The definition does not change.
      if (kept && now.form === 'ref') { const its = new Set(this.reach.of(now.ref!).filter(s => this.input.owners.get(now.ref!)?.some(o => spotKey(o) === spotKey(s))).map(spotKey)); this.limits(value, was.limits, now.limits, id, now, isNow, this.decided(value).filter(s => '$ref' in this.reach.rules(s) || !its.has(spotKey(s)))); if (now.limits.size) this.note(id, BESIDE); return; }
      if (kept || (was.form === 'builtin' && now.form === 'builtin')) this.limits(value, was.limits, now.limits, id, now, isNow);
    });
    if (was.form === 'list' && now.form === 'list') this.value(`${value} item`, shapeOf(this.before, was.items), shapeOf(this.after, now.items), id);
    if (was.form === 'object' && now.form === 'object') this.fields(value, was.object!, now.object!, id);
    if (wasNull !== isNow) this.attempt(id, () => this.nullable(value, isNow, id, now));
  }

  /** Conditions that would go on to say something about the old type. */
  private conditions(value: string) {
    for (const s of this.others(value)) {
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
    return all;
  }

  private type(value: string, was: Shape, now: Shape, id: string, isNow: boolean) {
    if (now.builtin === 'float') unsupported('JSON Schema does not tell "float" from other numbers. Use "decimal".');
    const looks = this.decided(value), draft = this.reach.draft(looks[0]);
    if (now.builtin === 'binary' && draft < 7) unsupported('This draft of JSON Schema has nothing for "binary"', looks[0]);
    // The Schema Editor keeps the limits when the type changes.
    if (now.form === 'builtin') for (const k of now.limits.keys()) if (Object.hasOwn(ABOUT, k) && ABOUT[k] !== KIND[now.builtin!]) conflict(`The limit "${k}" in the schema does not fit the type "${now.builtin}". Take it out there`);
    this.conditions(value);
    const says = looks.filter(s => { const r = this.reach.rules(s); return ['type', '$ref', 'enum', 'const', ...Object.keys(ABOUT)].some(k => k in r); });
    if (was.form === 'ref' && now.form === 'ref') {
      const s = says.filter(s => typeof this.reach.rules(s).$ref === 'string');
      if (s.length !== 1) unsupported('The original combines several schemas here', says[0]);
      this.work(value, s[0], id).set('$ref', this.address(s[0], now.ref!));
      return;
    }
    const kind = now.form === 'builtin' ? KIND[now.builtin!] : now.form === 'list' ? 'array' : now.form === 'object' ? 'object' : undefined, simple = was.form === 'builtin' && now.form === 'builtin';
    if (!simple && says.length > 1) unsupported('The original combines several schemas here', says[0]);
    const want: Record<string, unknown> = now.form === 'builtin' ? TYPES[now.builtin!] ?? unsupported(`The type "${now.builtin}" is not known`) : {}, target = says.length ? says : [looks[0]];
    let typed = false;
    for (const s of target) {
      const w = this.work(value, s, id), types = [w.get('type')].flat().filter(t => t !== undefined), hasNull = types.includes('null');
      if (simple) {
        const format = w.get('format'), mapped = format !== undefined && format === TYPES[was.builtin!]?.format;
        if (mapped) { if (want.format) w.set('format', want.format); else w.drop('format'); this.taken.push({ at: s, key: 'format' }); } else if (format !== undefined && (want.format || kind !== 'string')) this.takeOut(id, w, s, 'format', `The original says that it is a text in the format "${format}"`);
        if (w.get('contentEncoding') === 'base64' && was.builtin === 'binary' && !want.contentEncoding) { w.drop('contentEncoding'); this.taken.push({ at: s, key: 'contentEncoding' }); }
        if (types.length || !typed) this.setType(w, want.type as string | undefined, types, hasNull, isNow);
        if (!typed) for (const k of ['format', 'contentEncoding']) if (want[k] !== undefined) w.set(k, want[k], ['type']);
        typed = true;
      } else {
        // Its parts go with the old type. What UDM does not know about them is said.
        const parts = was.form === 'ref' ? ['$ref'] : was.form === 'list' ? ['type', 'items', 'minItems', 'maxItems'] : was.form === 'object' ? ['type', 'properties', 'required', ...typeof w.get('additionalProperties') === 'boolean' ? ['additionalProperties'] : []] : ['type', ...LIMIT_KEYS, ...w.get('format') !== undefined && w.get('format') === TYPES[was.builtin!]?.format ? ['format'] : [], ...was.builtin === 'binary' ? ['contentEncoding'] : []];
        if (was.form === 'list' || was.form === 'object') { this.free({ file: s.file, pointer: `${s.pointer}/${was.form === 'list' ? 'items' : 'properties'}` }, id); this.note(id, `Everything that the original says about ${was.form === 'list' ? 'its entries' : 'its fields'} goes with it`); }
        if (this.beside(now)) this.note(id, BESIDE);
        const made = Object.entries(this.make(now, s, hasNull) as object), at = w.entries.findIndex(e => parts.includes(e.key)), before = at > 0 ? [w.entries[at - 1].key] : at < 0 ? [...ADDRESS, 'title', 'description'] : [];
        w.drop(...parts);
        for (const key of parts) this.taken.push({ at: s, key });
        this.emptied.push(...['items', 'properties'].filter(k => parts.includes(k)).map(k => ({ file: s.file, pointer: `${s.pointer}/${k}` })));
        if (at === 0) w.entries.unshift(...made.map(([key, v]) => ({ key, value: v }))); else made.reduce((last, [k, v]) => { w.set(k, v, last); return [k]; }, before);
      }
      for (const { key } of [...w.entries]) if (RULES.has(key) && Object.hasOwn(ABOUT, key) && ABOUT[key] !== kind && kind !== undefined && !(simple && LIMIT_KEYS.includes(key))) this.takeOut(id, w, s, key, `The original has the rule "${key}", which only makes sense for ${{ string: 'a text', decimal: 'a number', object: 'an object', array: 'a list' }[ABOUT[key] as string]}`);
      if (now.form === 'ref') for (const { key } of [...w.entries]) if (RULES.has(key) && !['$ref', 'anyOf'].includes(key) && !now.limits.has(key)) this.takeOut(id, w, s, key, `The original has the rule "${key}" here, and it would count beside the definition`);
    }
  }
  /** A rule that only the original has goes only if the architect has decided it. */
  private takeOut(id: string, w: Work, s: At, key: string, why: string) {
    if (this.input.decided?.(id, s, key) !== 'take-out') conflict(why, s, undefined, [{ choice: 'take-out', rule: key, place: { file: s.file, pointer: s.pointer } }]);
    const v = w.get(key), at = { file: s.file, pointer: s.pointer + step(key) };
    if (typeof v === 'object' && v !== null) { this.free(at, id, true); this.emptied.push(at); }
    w.drop(key);
    this.taken.push({ at: s, key });
    this.note(id, `"${key}": ${short(v)} is taken out of the original`);
  }
  private setType(w: Work, type: string | undefined, types: unknown[], hasNull: boolean, isNow: boolean) {
    const others = types.filter(t => t !== 'null');
    if (type === undefined) { if (isNow && !/\/oneOf\/\d+$/.test(w.spot.pointer)) w.drop('type'); else w.set('type', NOT_NULL, [...ADDRESS, 'title', 'description']); return; }
    if (!types.length) { const first = w.entries.findIndex(e => ![...ADDRESS, 'title', 'description'].includes(e.key)); w.entries.splice(first < 0 ? w.entries.length : first, 0, { key: 'type', value: type }); return; }
    w.set('type', !hasNull ? type : others.length ? types.flatMap(t => t === 'null' ? [t] : t === others[0] ? [type] : []) : [type, 'null']);
  }

  private limits(value: string, was: Map<string, unknown>, now: Map<string, unknown>, id: string, shape: Shape, isNow: boolean, places?: Spot[]) {
    for (const kind of new Set([...was.keys(), ...now.keys()])) {
      const v = now.get(kind);
      if (same(was.get(kind), v)) continue;
      const looks = places ?? this.decided(value), keys = kind === 'enum' ? ['enum', 'const'] : [kind, ...EXCLUSIVE[kind] ? [EXCLUSIVE[kind]] : []], have = looks.filter(s => keys.some(k => k in this.reach.rules(s)));
      if (SIZES.includes(kind)) this.size(value, kind, was.get(kind) as number | undefined, v, have, looks, id);
      else if (kind === 'pattern') {
        if (have.length > 1) unsupported('The original has several patterns for it', have[0]);
        const s = have[0] ?? this.first(looks), w = this.work(value, s, id), p = v === undefined ? undefined : toJson(String(v), 'json');
        if (v !== undefined && !p) unsupported(`The pattern "${v}" is not valid`);
        if (p) this.put1(w, 'pattern', p.text, ['type', 'minLength', 'maxLength']); else w.drop('pattern');
      } else if (kind === 'enum') {
        if (have.length > 1) unsupported('The original has several lists of allowed values for it', have[0]);
        const s = have[0] ?? this.first(looks), w = this.work(value, s, id), next = v as unknown[] | undefined, old = 'const' in this.reach.rules(s) ? [w.get('const')] : list(w.get('enum')), known = old.filter(o => o === null || next?.some(n => same(n, o)));
        if (next && (!Array.isArray(next) || !next.length)) unsupported('The list of allowed values is empty');
        if (!next) { w.drop('enum', 'const'); if (!looks.some(l => 'type' in this.reach.rules(l)) && !w.has('type')) this.setType(w, TYPES[shape.builtin ?? '']?.type as string | undefined, [], false, isNow); if (isNow && w.has('type') && typeof w.get('type') === 'string') w.set('type', [w.get('type'), 'null']); } else {
          const all = [...known.filter(o => o !== null), ...next.filter(n => !old.some(o => same(o, n))), ...old.includes(null) || (isNow && !have.length) ? [null] : []];
          if (w.has('const')) { if (all.length === 1) w.set('const', all[0]); else w.rekey('const', 'enum', all); } else this.put1(w, 'enum', all, ['type', 'format']);
        }
      } else unsupported(`The limit "${kind}" is not known`);
      for (const s of this.others(value)) if (s.how === 'condition' && keys.some(k => k in this.reach.rules(s))) this.note(id, `A condition in the original also has "${keys.find(k => k in this.reach.rules(s))}" for it. It was not changed.`);
    }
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
    const looks = this.decided(value);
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
          put().rekey('$ref', 'anyOf', [{ $ref: get('$ref') }, { type: 'null' }]); done = true; continue;
        }
        if (has('type')) { const t = [get('type')].flat(); if (!t.includes('null')) put().set('type', [...t, 'null']); done = true; }
        if (has('enum') && !list(get('enum')).includes(null)) { put().set('enum', [...list(get('enum')), null]); done = true; } else if (has('enum')) done = true;
      } else {
        if (has('type') && [get('type')].flat().includes('null')) { const t = [get('type')].flat().filter(t => t !== 'null'); put().set('type', t.length === 1 ? t[0] : t); done = true; }
        if (list(get('enum')).includes(null)) { put().set('enum', list(get('enum')).filter(v => v !== null)); done = true; }
        for (const k of ['anyOf', 'oneOf']) { const all = list(get(k)), left = all.filter(o => !isNull(o)); if (left.length && left.length < all.length) { this.withoutNull(id, s, k); put().set(k, left); done = true; } }
      }
    }
    if (done) return;
    if (looks.length > 1) unsupported('The original combines several schemas here', looks[0]);
    const w = this.work(value, looks[0], id);
    if (!on && shape.builtin === 'any') { w.set('type', NOT_NULL, [...ADDRESS, 'title', 'description']); return; }
    const type = shape.form === 'object' ? 'object' : shape.form === 'list' ? 'array' : TYPES[shape.builtin ?? '']?.type;
    if (on && type) this.setType(w, type as string, [], false, true); else unsupported('The original says in another way that it can be null', looks[0]);
    if (on) w.set('type', [w.get('type'), 'null']);
  }

  /** An alternative that is only there for null goes. What else it says goes with it, and that is said. */
  private withoutNull(id: string, s: At, key: string) {
    list((this.reach.value(s) as Record<string, unknown>)[key]).forEach((o, i) => {
      if (!isNull(o)) return;
      const at = { file: s.file, pointer: `${s.pointer}/${key}/${i}` };
      this.free(at, id, true);
      this.emptied.push(at);
      if (Object.keys(o as object).some(k => !['type', 'const', 'enum'].includes(k))) this.note(id, `The alternative for null goes, with everything that it says: ${short(o)}`);
    });
  }

  // ---- objects ----

  private fields(value: string, was: Definition, now: Definition, id: string) {
    const [a, b] = [was, now].map(d => 'object' in d.type ? d.type.object : { elements: [] as Element[] }), old = new Map(a.elements.map(e => [e.id, e])), next = new Map(b.elements.map(e => [e.id, e])), spots = this.reach.of(value);
    const groups = (o: typeof a) => JSON.stringify((o.composition ?? []).map(c => [c.kind, c.required, c.options.map(x => x.toSorted()).toSorted()])), grouped = new Set([...a.composition ?? [], ...b.composition ?? []].flatMap(c => c.options.flat()));
    if (groups(a) !== groups(b)) this.attempt(id, () => unsupported('Which of its fields belong together ("one of several") cannot be changed in the original yet'));
    const owned = new Set((this.input.owners.get(value) ?? []).map(spotKey)), mine = (s: Spot) => owned.has(spotKey(s)), rename = new Map<string, string>(), gone = new Map<string, string>();
    for (const e of a.elements) {
      const n = next.get(e.id);
      if (!n) this.attempt(e.id, () => { if (this.fieldsNow.has(e.id)) unsupported('It was moved into another object. Writing this into the original is not possible yet.'); this.removable(e, spots, mine, grouped); gone.set(e.name, e.id); });
      else if (n.name !== e.name) this.attempt(e.id, () => { this.renamable(e.name, n.name, spots, a.elements, next); rename.set(e.name, n.name); });
    }
    for (const s of spots) this.rewrite(value, s, rename, gone, a.elements);
    for (const [i, e] of b.elements.entries()) {
      const x = old.get(e.id);
      if (!x) { if (!this.fieldsBefore.has(e.id)) this.attempt(e.id, () => this.addField(value, e, b.elements.slice(0, i), old, spots, grouped)); continue; }
      if (x.role !== e.role) this.attempt(e.id, () => unsupported(`JSON Schema has no ${e.role}`));
      if (x.required !== e.required) this.attempt(e.id, () => {
        if (grouped.has(e.id)) unsupported('It is one of several fields that belong together in the original');
        this.require(value, e.name, e.required, e.id, x.name);
      });
      this.value(e.id, shapeOf(this.before, x.type), shapeOf(this.after, e.type), e.id, e.nullable, x.nullable);
      if (e.default !== undefined && (!same(x.default, e.default) || !same(x.type, e.type))) this.attempt(e.id, () => {
        const s = shapeOf(this.after, e.type), v = e.default, is = v === null ? 'null' : typeof v === 'number' ? 'decimal' : typeof v, kind = KIND[s.builtin ?? ''];
        if (s.form === 'builtin' && kind && is !== 'null' && (is !== kind || (s.builtin === 'integer' && !Number.isInteger(v)))) conflict(`The default ${JSON.stringify(v)} does not fit the type "${s.builtin}"`);
      });
      for (const key of ['description', 'default'] as const) if (!same(x[key], e[key])) this.attempt(e.id, () => this.remark(e.id, key, e[key]));
    }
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
    if (grouped.has(e.id)) unsupported('It is one of several fields that belong together in the original');
    for (const s of spots) {
      const { properties, required, dependentRequired, dependencies, ...others } = this.reach.rules(s), rest = { ...others, ...isObject(dependencies) && { dependencies: Object.fromEntries(Object.entries(dependencies).filter(([, v]) => !Array.isArray(v))) } };
      // A rule that only lists names can go without this one.
      for (const [rule, map] of Object.entries({ dependentRequired, dependencies })) if (isObject(map) && Object.entries(map).some(([k, v]) => Array.isArray(v) && (k === e.name || v.includes(e.name)))) {
        if (this.input.decided?.(e.id, s, rule) !== 'take-out') conflict(`"${rule}" in the original names it`, s, undefined, [{ choice: 'take-out', rule, place: { file: s.file, pointer: s.pointer } }]);
        this.taken.push({ at: s, key: rule });
        this.note(e.id, `It is taken out of "${rule}" too`);
      }
      if (this.mentions(mine(s) ? rest : { ...rest, required, ...s.how !== 'alternative' && { properties } }, e.name)) conflict(`${s.how === 'condition' ? 'A condition' : 'Another rule'} of the original names it`, s);
      if (own(properties, e.name)) this.free({ file: s.file, pointer: `${s.pointer}/properties${step(e.name)}` }, e.id);
    }
    if (!spots.some(s => mine(s) && (this.reach.rules(s).additionalProperties === false || this.reach.rules(s).unevaluatedProperties === false))) this.note(e.id, 'The original allows other fields, so a message can still have it');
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

  private addField(value: string, e: Element, before: Element[], old: Map<string, Element>, spots: Spot[], grouped: Set<string>) {
    if (grouped.has(e.id)) unsupported('Which of its fields belong together ("one of several") cannot be changed in the original yet');
    if (e.role !== 'property') unsupported(`JSON Schema has no ${e.role}`);
    const looks = this.looks(value).filter(s => { const r = this.reach.rules(s); return isObject(r.properties) || r.type !== undefined; });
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
    const made = this.make(shapeOf(this.after, e.type), { file: s.file, pointer: `${s.pointer}/properties/x` }, e.nullable, true) as Record<string, unknown>, content = { ...made, ...e.description !== undefined && { description: e.description }, ...e.default !== undefined && { default: e.default } };
    if (isObject(this.reach.rules(s).properties)) edit.add.push({ key: e.name, value: content, after: previous && near?.name === previous.key ? previous.key : prior?.was });
    else w.set('properties', { ...w.get('properties') as object, [e.name]: content }, [...ADDRESS, 'title', 'description', 'type']);
    if (e.required) this.require2(w, e.name);
  }
  private require2(w: Work, name: string) { if (!list(w.get('required')).includes(name)) w.set('required', [...list(w.get('required')), name], ['type', 'properties']); }

  private remark(value: string, key: 'description' | 'default', v: unknown) {
    const places = this.input.links[value] ?? [], looks = this.looks(value), have = (key === 'default' ? looks : looks.filter(l => places.some(p => spotKey(p) === spotKey(l)))).filter(s => key in this.reach.rules(s));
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
    return known && d!.name !== this.before.get(id)!.name && LISTS.includes(steps(to.pointer).at(-2)!) ? `${path}#${code(to.pointer.slice(b.pointer.length, to.pointer.lastIndexOf('/')) + step(name ?? d!.name!))}` : text;
  }
  private beside(s: Shape): boolean { return s.form === 'ref' ? s.limits.size > 0 : s.form === 'list' && this.beside(shapeOf(this.after, s.items)); }
  /** A schema for something that the original does not have yet. */
  private make(s: Shape, from: At, orNull: boolean, field = false, depth = 0): Record<string, unknown> {
    if (depth > 50) unsupported('It contains itself, and has no name');
    const draft: Draft = this.reach.draft(from), done = (o: Record<string, unknown>) => orNull ? { ...o, ...'type' in o && { type: [o.type, 'null'].flat() }, ...Array.isArray(o.enum) && !o.enum.includes(null) && { enum: [...o.enum, null] } } : o;
    if (s.form === 'ref') {
      const $ref = this.address(from, s.ref!), all = Object.fromEntries([...s.limits].map(([k, v]) => [k, k === 'pattern' ? (toJson(String(v), 'json') ?? unsupported(`The pattern "${v}" is not valid`)).text : k === 'enum' && orNull ? [...list(v).filter(x => x !== null), null] : v]));
      return { ...orNull ? { anyOf: [{ $ref }, { type: 'null' }] } : s.limits.size && draft <= 7 ? { allOf: [{ $ref }, all] } : { $ref }, ...(orNull || draft > 7) && all };
    }
    if (s.form === 'none') unsupported('It has no type');
    if (s.builtin === 'float') unsupported('JSON Schema does not tell "float" from other numbers. Use "decimal".');
    if (s.builtin === 'binary' && draft < 7) unsupported('This draft of JSON Schema has nothing for "binary"', from);
    const limits: Record<string, unknown> = {};
    for (const [k, v] of s.limits) {
      const fits = k === 'enum' ? Array.isArray(v) && v.length > 0 : k === 'pattern' ? KIND[s.builtin ?? ''] === 'string' : ['minItems', 'maxItems'].includes(k) ? s.form === 'list' : SIZES.includes(k) && ABOUT[k] === KIND[s.builtin ?? ''];
      if (!fits) unsupported(`The limit "${k}" does not fit the type`);
      limits[k] = k === 'pattern' ? (toJson(String(v), 'json') ?? unsupported(`The pattern "${v}" is not valid`)).text : v;
    }
    if (s.form === 'builtin') { const t = TYPES[s.builtin!] ?? unsupported(`The type "${s.builtin}" is not known`); return done({ ...t, ...s.builtin === 'any' && field && !orNull && !('enum' in limits) && { type: NOT_NULL }, ...limits }); }
    if (s.form === 'list') return done({ type: 'array', items: this.make(shapeOf(this.after, s.items), from, false, false, depth + 1), ...limits });
    const o = (s.object!.type as { object: { elements: Element[]; composition?: unknown[] } }).object, names = o.elements.map(e => e.name);
    if (o.composition?.length) unsupported('Fields of which only one can be there cannot be written into the original yet');
    if (new Set(names).size < names.length) unsupported('Two of its fields have the same name');
    return done({ type: 'object', properties: Object.fromEntries(o.elements.map(e => {
      if (e.role !== 'property') unsupported(`JSON Schema has no ${e.role}`);
      return [e.name, { ...this.make(shapeOf(this.after, e.type), from, e.nullable, true, depth + 1), ...e.description !== undefined && { description: e.description }, ...e.default !== undefined && { default: e.default } }];
    })), ...o.elements.some(e => e.required) && { required: o.elements.filter(e => e.required).map(e => e.name) } });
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
    for (const [value, works] of this.works) for (const w of works.values()) if (w.said() !== new Work(w.spot, w.was).said()) all.push({ value, w });
    for (const { value, w } of all) {
      const by = this.reach.usedOutside(w.spot), others = this.reach.shared(w.spot, value).filter(v => this.works.get(v)?.get(spotKey(w.spot))?.said() !== w.said() && this.there(v)), site = by !== undefined || others.length ? this.reach.site(value, w.spot) : undefined;
      const ways: Way[] = [...others.some(v => this.works.get(v)?.has(spotKey(w.spot))) ? [] : [{ choice: 'for-all' as const, rule: 'shared', place: w.spot }], ...site ? [{ choice: 'only-here' as const, rule: 'shared', place: { file: site.file, pointer: site.at } }] : []];
      for (const id of w.why) {
        if ((by !== undefined || others.length) && ways[0]?.choice === 'for-all' && this.input.decided?.(id, w.spot, 'shared') === 'for-all') { this.note(id, `It is changed for everything that uses this place of the original${by !== undefined ? `: also for "${by}", which was not imported` : ''}`); continue; }
        if (by !== undefined) this.refuse(id, { kind: 'conflict', text: `The same place of the original is used by "${by}" too, which was not imported`, place: w.spot, also: [by], ways });
        else if (others.length) this.refuse(id, { kind: 'conflict', text: `The same place of the original is used in ${count(others.length, 'other place')} too, which would change as well`, place: w.spot, also: others.map(this.nameOf), ways });
      }
    }
    for (const r of this.renamed.filter(r => LISTS.includes(steps(r.pointer).at(-2)!))) { const id = this.at.get(spotKey(r))?.find(k => this.after.get(k)?.name); if (id) this.loose(id, this.before.get(id)!.name!); }
    const names = new Map(this.input.now.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => [e.id, e.name] as const) : []));
    for (const d of this.input.was) if ('object' in d.type) for (const e of d.type.object.elements) if (names.has(e.id) && names.get(e.id) !== e.name) this.loose(e.id, e.name);
    const plan: Plan = { reasons: this.reasons, notes: new Map([...this.notes].map(([k, v]) => [k, [...v]])), texts: new Map(), moved: at => this.moved(at), added: this.fresh.map(f => this.list() + step(f.definition.name!)), named: [], touched: all.map(({ w }) => ({ at: w.spot, ids: [...w.why] })), taken: this.taken, emptied: this.emptied };
    if (this.reasons.size) return plan;
    const open = (file: string) => { const t = texts.get(file) ?? this.input.open(file); texts.set(file, t); return t; };
    this.names = new Map(this.renamed.map(x => [spotKey(x), x.name]));
    let last: string[] = [];
    try {
      const done = new Set<string>();
      for (const { w } of all) { last = [...w.why]; const t = open(w.spot.file); if (!done.has(spotKey(w.spot))) { done.add(spotKey(w.spot)); this.put(t, w); } }
      for (const r of this.renamed) if (LISTS.includes(steps(r.pointer).at(-2)!)) { last = this.at.get(spotKey(r)) ?? []; open(r.file).rename(r.pointer, r.name); }
      const inGone = (at: At) => this.gone.some(g => g.file === at.file && (at.pointer === g.pointer || at.pointer.startsWith(`${g.pointer}/`)));
      for (const g of this.gone) { last = this.at.get(spotKey(g)) ?? []; open(g.file).remove(g.pointer); }
      last = this.renamed.flatMap(x => this.at.get(spotKey(x)) ?? []);
      for (const r of this.reach.references) {
        const next = this.readdress(r);
        if (next === undefined || inGone({ file: r.file, pointer: r.at }) || this.replaced(r.file, r.at, r.key, all)) continue;
        open(r.file).replace(`${r.at}/${r.key}`, next);
      }
      if (this.fresh.length) {
        const { main } = sources, t = open(main), [, key] = this.list().split('/');
        last = this.fresh.map(f => f.definition.id);
        if (isObject(valueAt(sources.placed.get(main)!.parsed.value, this.list()))) for (const f of this.fresh) t.insert(this.list(), { value: f.value }, f.definition.name!);
        else t.insert('', { value: Object.fromEntries(this.fresh.map(f => [f.definition.name!, f.value])) }, key);
      }
      if (!this.reasons.size) for (const [file, t] of texts) { this.file = file; last = [...new Set(all.filter(x => x.w.spot.file === file).flatMap(x => [...x.w.why]))]; if (!last.length) last = plan.touched[0]?.ids ?? this.input.now.filter(d => d.name && d.name !== this.before.get(d.id)?.name).map(d => d.id); try { plan.texts.set(file, t.write()); } catch (e) { if (e instanceof Clash && e.pointer.startsWith('/')) { const ids = nearest(plan.touched, { file, pointer: e.pointer }); if (ids.length) last = ids; } throw e; } }
      if (!this.reasons.size) for (const m of this.moves) { last = [m.id]; this.move(plan, m); }
    } catch (e) {
      if (e instanceof Refuse) this.refuse(last[0] ?? '', e.reason); else if (e instanceof Clash) for (const id of last.length ? last : ['']) this.refuse(id, e.why ? { kind: 'conflict', text: e.why, place: { file: 'pointer' in e && sources.placed.has(this.file) ? this.file : sources.main, pointer: e.pointer.startsWith('/') ? e.pointer : '' } } : { kind: 'unsupported', text: 'Two of the changes do not fit together in the original. Undo one of them.' }); else throw e;
      plan.texts.clear();
    }
    return plan;
  }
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
      if (e.was === '$ref' && e.key === 'anyOf') { const r = this.reach.references.find(r => r.file === w.spot.file && r.at === pointer && r.key === '$ref'), next = r && this.readdress(r), all = e.value as Record<string, unknown>[]; if (next && all[0].$ref === old) e.value = [{ $ref: next }, ...all.slice(1)]; }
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
      return !e || !same(e.value, was[first]) || Boolean(second !== undefined && maps.get(first)?.drop.has(second));
    });
  }
  private moved({ file, pointer }: At): At {
    const way = pointer.split('/');
    for (const r of this.renamed) if (r.file === file && (pointer === r.pointer || pointer.startsWith(`${r.pointer}/`))) way[steps(r.pointer).length] = step(r.name).slice(1);
    return { file, pointer: way.join('/') };
  }
  /** What nobody can understand, but what has the old name in it. */
  private loose(id: string, name: string) {
    const text = JSON.stringify(name), hits = new Set<string>();
    if (!this.unknown) {
      const all: [string, string][] = this.unknown = [];
    for (const [, { parsed }] of this.input.sources.placed) visit(parsed.value, s => { for (const [k, v] of Object.entries(s)) if (!RULES.has(k) && !LISTS.includes(k) && !NAMES.includes(k) && !ADDRESS.includes(k) && !['title', 'description', 'properties', 'required'].includes(k) ) all.push([k, JSON.stringify(v) ?? '']); });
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
    const t = this.input.open(from.file, plan.texts.get(from.file)?.text, known), stays = value.endsWith(' item') || this.after.has(value) ? [] : ['description', 'default'], types = [schema.type].flat(), empty = types.includes('null') || list_(schema.enum).includes(null), $ref = `#${encodeURI(list + step(name)).replaceAll('#', '%23')}`;
    const inner = Object.fromEntries(Object.entries(schema).filter(([k]) => !stays.includes(k)).map(([k, v]) => [k, empty && k === 'type' ? types.length === 2 ? types.find(x => x !== 'null') : types.filter(x => x !== 'null') : empty && k === 'enum' ? list_(v).filter(x => x !== null) : v]));
    t.replace(to.pointer, { ...empty ? { anyOf: [{ $ref }, { type: 'null' }] } : { $ref }, ...Object.fromEntries(stays.filter(k => k in schema).map(k => [k, schema[k]])) });
    if (isObject(valueAt(known, list))) t.insert(list, { value: inner }, name); else t.insert('', { value: { [name]: inner } }, list.slice(1));
    const w = t.write(), old = plan.texts.get(from.file);
    plan.texts.set(from.file, old ? { ...w, edits: undefined } : w);
    plan.added.push(list + step(name));
    plan.named.push({ file: from.file, pointer: from.pointer });
  }
}
const list_ = list;
