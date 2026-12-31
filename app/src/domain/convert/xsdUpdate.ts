import type { Definition, Element, Type } from '../formats';
import { shapeOf, type Shape } from './jsonReach';
import type { At, Reason, Way } from './jsonUpdate';
import { toXsd } from './patternXsd';
import { Blocked } from './report';
import type { Fresh, XmlEdit, XmlEdits } from './xmlEdit';
import type { Node } from './xml';
import { XML_NS } from './xml';
import { tidy } from './xsdRead';
import { child, isXs, keyAt, placeAt, sameName, type Constraint, type Declaration, type Unclear, type Use, type XsdPlaces } from './xsdPlaces';
import { holdersOf, reachOf, ruleName, title, topOf, valueChain, valueUsers } from './xsdReach';
import { roomFor, typeAt, type Room } from './xsdRoom';
import { BUILT_IN, valueOf, XSD } from './xsdTypes';
import { TYPES, written } from './xsdWrite';

// The changes of the architect, planned as small changes in the files of an XSD, each one where the original says it. Only what is said in one declaration is
// changed, and only if it is certain what this does. A choice, a restriction and everything that nobody can follow is
// refused with its reason. A new field needs a place that is certain, see "xsdRoom.ts". If others use a place too, its global name changes, or a key gets another effect, somebody has
// to agree to it, with a list of what else changes. The result is checked again by "xsdResult.ts", which does not know why.

class Refuse extends Error { constructor(readonly reason: Reason) { super(reason.text); } }
const conflict = (text: string, place?: At): never => { throw new Refuse({ kind: 'conflict', text, place }); };
const unsupported = (text: string, place?: At): never => { throw new Refuse({ kind: 'unsupported', text, place }); };

/** One element or attribute of the file, and what is around it. "d" is missing for a reference: what is there is declared somewhere else. */
interface Spot { at: At; node: Node; d?: Declaration; around: Declaration; ref: boolean; attribute: boolean; /** A reference that becomes a declaration of its own. "node" is then what it says afterwards, and "d" the global part. */ copy?: true }
/** What is checked again when the new files are read. Each place is one text, see "keyAt". */
export interface Checks {
  /** These have a default or a fixed value, and their type or the value itself is new. */ presets: Set<string>;
  /** Restrictions with a limit or a value that is new. */ limits: Set<string>;
  /** The type that is meant now, by the element or restriction that names it. */ types: Map<string, { uri: string; local: string }>;
  /** Other names. */ names: Set<string>; /** A global element can be null now. */ nulls?: true;
  /** Types whose content has to be clear. */ contents: Set<string>;
  /** References that are declarations of their own now, with the global part that they were. */ copies: Map<string, { of: string; name: string; type?: true }>;
  /** New elements of the files, with the type that each one names. */ fresh: { file: string; node: Fresh; what: 'element' | 'attribute' | 'type' | 'restriction' | 'ref'; type?: { uri: string; local: string } }[];
  /** Where a new field is in its object: after and before these. */ order: { id: string; after?: string; before?: string }[];
}
/** "fresh" is what is new at this place, and "near" is the element next to it. */
export interface Touched { at: At; how: 'change' | 'name' | 'reference' | 'new' | 'gone'; ids: string[]; fresh?: Fresh; near?: At }
export interface XsdPlan { reasons: Map<string, Reason[]>; notes: Map<string, string[]>; touched: Touched[]; checks: Checks; /** With a decision for everything that uses a place, and what it was about. */ leads: Map<string, Way[]> }
interface Given { places: XsdPlaces; edits: XmlEdits; links: Record<string, At[]>; was: Definition[]; now: Definition[]; /** The IDs with a change. */ changed: string[]; /** What the architect has decided about a place. */ decided: (id: string, key: string, rule: string) => string | undefined }

/** Letters that every program takes in a name. XML 1.0 had a shorter list at first, and many programs still use it. */
const SURE = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u0131\\u0134-\\u013E\\u0141-\\u0148\\u014A-\\u017E\\u0386\\u0388-\\u038A\\u038C\\u038E-\\u03A1\\u03A3-\\u03CE\\u0401-\\u040C\\u040E-\\u044F\\u0451-\\u045C\\u045E-\\u0481\\u05D0-\\u05EA\\u0621-\\u063A\\u0641-\\u064A\\u3041-\\u3094\\u30A1-\\u30FA\\u4E00-\\u9FA5\\uAC00-\\uD7A3', NAME = new RegExp(`^[${SURE}_][${SURE}0-9._-]*$`);
const NUMBERS = ['integer', 'decimal', 'float'], PARTICLES = ['element', 'group', 'sequence', 'choice', 'all', 'any'];
const EDGES: Record<string, string> = { minimum: 'minInclusive', exclusiveMinimum: 'minExclusive', maximum: 'maxInclusive', exclusiveMaximum: 'maxExclusive' };
/** Which limits of UDM show a limit of the file. */
const SHOWN: Record<string, string[]> = { length: ['minLength', 'maxLength'], minLength: ['minLength'], maxLength: ['maxLength'], totalDigits: ['totalDigits'], fractionDigits: ['fractionDigits'], pattern: ['pattern'], enumeration: ['enum'], minInclusive: ['minimum'], minExclusive: ['minimum', 'exclusiveMinimum'], maxInclusive: ['maximum'], maxExclusive: ['maximum', 'exclusiveMaximum'] };
const KINDS = ['minLength', 'maxLength', ...Object.keys(EDGES), 'totalDigits', 'fractionDigits', 'enum', 'pattern'];
/** Types with a meaning for the whole message, or for other parts of the schema. */
const BEYOND = new Set(['ID', 'IDREF', 'IDREFS', 'ENTITY', 'ENTITIES', 'NOTATION', 'QName']);
/** What of a field or definition is different. A limit is said by its side, because the file can say both sides in one. */
type Aspect = 'new' | 'gone' | 'name' | 'text' | 'occurs' | 'null' | 'type' | 'default' | `limit ${string}`;
const limitOf = (k: string): Aspect => `limit ${/Length$/.test(k) ? 'length' : /imum$/.test(k) ? /min/i.test(k) ? 'low' : 'high' : k}`, isValue = (a: Aspect) => a === 'type' || a.startsWith('limit ');
const AGREED = ['shared', 'name', 'key'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const yes = (v: string | undefined) => /^\s*(true|1)\s*$/.test(v ?? '');
const up = (pointer: string) => pointer.slice(0, pointer.lastIndexOf('/nodes/')), nth = (pointer: string) => Number(pointer.slice(pointer.lastIndexOf('/') + 1));
const some = (all: string[]) => { const l = [...new Set(all)]; return l.length > 3 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '); };

/** A new type, and the file that gets it. */
interface Made { file: string; uri: string; local: string; complex: boolean }

export class XsdPlanner {
  private readonly plan: XsdPlan = { reasons: new Map(), notes: new Map(), touched: [], checks: { presets: new Set(), limits: new Set(), types: new Map(), names: new Set(), contents: new Set(), copies: new Map(), fresh: [], order: [] }, leads: new Map() };
  private readonly before: Map<string, Definition>; private readonly after: Map<string, Definition>;
  private readonly fieldsWere = new Map<string, { e: Element; owner: string }>(); private readonly fieldsNow = new Map<string, { e: Element; owner: string }>();
  /** The places of everything that UDM shows. */ private readonly shown = new Set<string>();
  /** From a definition without a name to the field, or the definition with a name, that it belongs to. */ private readonly holders = new Map<string, string>();
  /** What a field only gets because another one was decided for everything that uses the place. */ private readonly follows = new Map<string, Set<Aspect>>();
  private readonly aspects = new Map<string, Aspect[]>(); private readonly chains = new Map<string, Set<Declaration>>(); private readonly copied = new Map<string, Spot>(); private readonly usesAt: Map<string, Use[]>;
  private readonly rooms = new Map<string, Room | Refuse>(); private readonly made = new Map<string, Made | Refuse>(); /** What is taken out, with everything in it. */ private readonly out = new Set<string>(); /** From a new field to the one that it comes with. */ private readonly leaders = new Map<string, string>();
  constructor(private readonly g: Given) {
    this.before = new Map(g.was.map(d => [d.id, d])); this.after = new Map(g.now.map(d => [d.id, d]));
    for (const [all, fields] of [[g.was, this.fieldsWere], [g.now, this.fieldsNow]] as const) for (const d of all) if ('object' in d.type) for (const e of d.type.object.elements) fields.set(e.id, { e, owner: d.id });
    this.usesAt = Map.groupBy(g.places.uses, keyAt);
    for (const all of Object.values(g.links)) for (const p of all) this.shown.add(keyAt(p));
    for (const [all, by] of [[g.was, this.before], [g.now, this.after]] as const) {
      const hold = (t: Type, id: string): void => { const d = 'array' in t ? undefined : 'ref' in t ? by.get(t.ref.definition) : undefined; if ('array' in t) hold(t.array.items, id); else if (d && !d.name && !this.holders.has(d.id)) { this.holders.set(d.id, id); if (!('object' in d.type)) hold(d.type, id); } };
      for (const d of all) { if ('object' in d.type) for (const e of d.type.object.elements) hold(e.type, e.id); else if (d.name) hold(d.type, d.id); }
    }
  }

  run(): XsdPlan {
    const gone = [...this.fieldsWere].filter(([id, w]) => !this.fieldsNow.has(id) && this.after.has(w.owner)).map(([id]) => id), ended = this.g.was.filter(d => d.name && !this.after.has(d.id));
    for (const id of [...gone, ...ended.map(d => d.id)]) for (const p of this.g.links[id] ?? []) this.out.add(keyAt(p));
    this.lead();
    for (const d of this.g.was) { const n = this.after.get(d.id); if (n) this.definition(d, n); }
    for (const id of gone) this.attempt(id, () => this.without(id));
    for (const d of ended) this.attempt(d.id, () => this.ended(d));
    for (const [id, { e, owner }] of this.fieldsNow) {
      const w = this.fieldsWere.get(id);
      // What is in a new object is written together with it.
      if (!w) { if (this.before.has(owner)) this.attempt(id, () => this.added(id)); } else if (w.owner !== owner) this.no(id, 'It is in another object now. The original cannot be changed in this way. A field can be taken out here, and be added there as a new one'); else this.field(w.e, e);
    }
    for (const d of this.g.now) if (d.name && !this.before.has(d.id)) this.attempt(d.id, () => this.defined(d));
    for (const [id, by] of this.leaders) if (!this.plan.reasons.has(id)) for (const t of this.plan.touched) if (t.fresh && t.ids.includes(by) && !t.ids.includes(id)) t.ids.push(id);
    // Nothing is given out without a word about it.
    for (const [id, l] of this.follows) if (this.g.changed.includes(id) && !this.plan.reasons.has(id) && this.aspectsOf(id).some(a => l.has(a))) for (const t of this.plan.touched) if (t.ids.some(x => this.plan.leads.get(x)?.some(w => keyAt(w.place) === keyAt(t.at))) && !t.ids.includes(id) && this.aspectsOf(id).some(a => l.has(a) && a !== 'new' && (this.target(id, a) === keyAt(t.at) || isValue(a)))) t.ids.push(id);
    const done = new Set(this.plan.touched.flatMap(t => t.ids));
    for (const id of this.g.changed) if (!done.has(id) && !this.plan.reasons.has(id)) this.no(id, 'The original has no place for this change, or it means the same in XML');
    return this.plan;
  }

  // ---- the frame ----

  private no(id: string, text: string, place?: At) { this.reason(id, { kind: 'unsupported', text, place }); }
  private reason(id: string, r: Reason) { const l = this.plan.reasons.get(id) ?? []; if (!l.some(x => x.text === r.text)) this.plan.reasons.set(id, [...l, r]); }
  private note(id: string, text: string) { const l = this.plan.notes.get(id) ?? []; if (!l.includes(text)) this.plan.notes.set(id, [...l, text]); }
  private attempt(id: string, action: () => void) { try { action(); } catch (e) { if (e instanceof Refuse) this.reason(id, e.reason); else if (e instanceof Blocked) this.no(id, e.message); else throw e; } }
  private touch(id: string, at: At, how: Exclude<Touched['how'], 'new'> = 'change') { const t = this.plan.touched.find(t => t.how === how && keyAt(t.at) === keyAt(at)); if (!t) this.plan.touched.push({ at, how, ids: [id] }); else if (!t.ids.includes(id)) t.ids.push(id); }
  /** The changes of the file that something is in. */
  private edit({ file }: { file: string }): XmlEdit { return this.g.edits.of(file); }
  private node(at: At): Node | undefined { return this.g.edits.node(at); }
  private above({ file, pointer }: At): (At & { node: Node })[] { const out: (At & { node: Node })[] = []; for (let p = pointer; p;) { p = up(p); out.push({ file, pointer: p, node: this.node({ file, pointer: p })! }); } return out; }
  private holder(id: string): string { let x = id; for (let i = 0; i < 100 && this.holders.has(x); i++) x = this.holders.get(x)!; return x; }

  // ---- definitions ----

  private definition(a: Definition, b: Definition) {
    const id = this.holder(a.id), places = this.g.links[a.id] ?? [], [at] = places;
    if ('object' in a.type && 'object' in b.type) {
      const [x, y] = [a.type.object, b.type.object];
      if (!same(x.composition ?? [], y.composition ?? [])) this.attempt(id, () => unsupported('Which fields exclude each other cannot be changed in the original. The choices of an XSD are only for reading', at));
      if (!same(x.entries, y.entries)) this.attempt(id, () => unsupported('XSD has no fields with free names', at));
    }
    if (!a.name) return;
    const own = at && places.length === 1 ? this.g.places.at(at)[0] : undefined, todo = (x: Aspect, action: () => void) => { if (this.aspectsOf(id).includes(x) && !this.follows.get(id)?.has(x)) this.attempt(id, action); };
    if (!own) { if (a.name !== b.name) this.no(id, at ? 'This name is made by the import. The original does not have it' : 'This is a type of XSD itself. It has no other name', at); if (this.aspectsOf(id).some(isValue)) this.no(id, 'This is a type of XSD itself', at); }
    else {
      todo('name', () => { if (own.name?.local !== a.name) unsupported('This name is made by the import. The original does not have it', at); this.name(id, this.where(id, 'name'), b.name!); });
      if (this.aspectsOf(id).some(x => isValue(x) && !this.follows.get(id)?.has(x))) this.attempt(id, () => this.type(id, { shape: shapeOf(this.before, a.type, a) }, { shape: shapeOf(this.after, b.type, b) }));
    }
    if ((a.description ?? '') === (b.description ?? '') || this.follows.get(id)?.has('text')) return;
    if (this.text(a.description) === this.text(b.description)) return this.no(id, 'Only the spaces of the description are different. They belong to the layout of the file');
    this.attempt(id, () => {
      if (!own?.global) return unsupported(at ? 'This definition is made by the import. The original has its description at the field' : 'This is a type of XSD itself. It cannot have a description of its own', at);
      const s = this.where(id, 'text'); this.describe(id, s.at, s.node, b.description);
    });
  }

  // ---- fields ----

  private field(a: Element, b: Element) {
    const { id } = a, known = (e: Element) => { const { name, role, required, nullable, type, description, default: preset, sensitive, examples, deprecated, access, ...rest } = e; void [name, role, required, nullable, type, description, preset, sensitive, examples, deprecated, access]; return rest; };
    if (a.role !== b.role) this.no(id, 'If it is an element, an attribute or a text cannot be changed in the original', this.g.links[id]?.[0]);
    if (!same(a.examples ?? [], b.examples ?? [])) this.no(id, 'XSD has no place for examples');
    if (Boolean(a.deprecated) !== Boolean(b.deprecated)) this.no(id, 'XSD cannot say that something is deprecated');
    if (a.access !== b.access) this.no(id, 'XSD cannot say that something is only for requests or only for responses');
    if (!same((known(a) as { constraints?: unknown }).constraints, (known(b) as { constraints?: unknown }).constraints)) this.no(id, 'This limit has no place in the original');
    const todo = (x: Aspect, action: () => void) => { if (!this.follows.get(id)?.has(x)) this.attempt(id, action); };
    if (a.description !== b.description && this.text(a.description) !== this.text(b.description)) todo('text', () => { const s = this.where(id, 'text'); if (this.words(s.node) === undefined && a.description !== undefined && this.text(b.description) === undefined) unsupported('The description belongs to the global part that is used here. It can be taken away there', s.at); this.describe(id, s.at, s.node, b.description); });
    else if (a.description !== b.description) this.no(id, 'Only the spaces of the description are different. They belong to the layout of the file');
    if (a.name !== b.name) todo('name', () => this.name(id, this.where(id, 'name'), b.name));
    const [x, y] = [this.value(this.before, a.type), this.value(this.after, b.type)];
    if (!x || !y) { if (!same(a.type, b.type)) this.no(id, 'Lists in lists have no place in XML'); return; }
    todo('occurs', () => this.occurs(id, a, b, x, y));
    todo('null', () => this.nulls(id, a, b, x, y));
    todo('type', () => this.type(id, x, y));
    todo('default', () => this.preset(id, a, b, y));
  }
  /** A type without the list around it. Nothing for a list in a list. */
  private value(all: Map<string, Definition>, t: Type): { shape: Shape; list?: Shape } | undefined {
    const shape = shapeOf(all, t);
    if (shape.form !== 'list') return { shape };
    const inner = shapeOf(all, shape.items);
    return inner.form === 'list' ? undefined : { shape: inner, list: shape };
  }

  // ---- places, and who else uses them ----

  private useAt(at: At, attribute: string): Use | undefined { return this.usesAt.get(keyAt(at))?.find(u => u.attribute === attribute); }
  /** How often a field is there, from the smallest to the largest number. */
  private times(e: Element, l?: Shape): [number, number] { const low = l?.limits.get('minItems') as number | undefined ?? 0; return l ? [e.required ? Math.max(1, low) : low, l.limits.get('maxItems') as number | undefined ?? Infinity] : [e.required ? 1 : 0, 1]; }
  private limits(s: Shape) { return new Map([...s.limits].filter(([k]) => k !== 'minItems' && k !== 'maxItems')); }
  private otherType(x: Shape, y: Shape) { return x.form !== y.form || x.builtin !== y.builtin || x.ref !== y.ref || x.object?.id !== y.object?.id || !same(x.union, y.union); }
  private aspectsOf(id: string): Aspect[] {
    const there = this.aspects.get(id);
    if (there) return there;
    const out: Aspect[] = [], w = this.fieldsWere.get(id)?.e, n = this.fieldsNow.get(id)?.e, d = this.before.get(id), e = this.after.get(id), value = (x: Shape, y: Shape) => { const [p, q] = [this.limits(x), this.limits(y)]; if (this.otherType(x, y)) out.push('type'); for (const k of new Set([...p.keys(), ...q.keys()])) if (!same(p.get(k), q.get(k)) && !out.includes(limitOf(k))) out.push(limitOf(k)); };
    if (w && n) {
      if (w.name !== n.name) out.push('name');
      if (this.text(w.description) !== this.text(n.description)) out.push('text');
      if (!same(w.default, n.default)) out.push('default');
      const [x, y] = [this.value(this.before, w.type), this.value(this.after, n.type)];
      if (x && y) { if (w.required !== n.required || !same(this.times(w, x.list).map(String), this.times(n, y.list).map(String))) out.push('occurs'); if ((x.list ? Boolean(x.list.nulls) : w.nullable) !== (y.list ? Boolean(y.list.nulls) : n.nullable)) out.push('null'); value(x.shape, y.shape); }
    } else if (d && e) {
      if (d.name !== e.name) out.push('name');
      if (this.text(d.description) !== this.text(e.description)) out.push('text');
      if (!('object' in d.type) || !('object' in e.type)) value(shapeOf(this.before, d.type, d), shapeOf(this.after, e.type, e));
    } else if ((w && this.after.has(this.fieldsWere.get(id)!.owner)) || d?.name) out.push('gone'); else if (n && this.before.has(this.fieldsNow.get(id)!.owner)) out.push('new');
    this.aspects.set(id, out);
    return out;
  }
  /** Where the original decides about something: at the field itself, or at the global part that it refers to. */
  private target(id: string, a: Aspect): string | undefined {
    if (a === 'new') { const r = this.room(id); return r instanceof Refuse ? undefined : keyAt(r.holder); }
    const [at, ...more] = this.g.links[id] ?? [], ref = at && this.useAt(at, 'ref');
    if (!at || more.length) return undefined;
    return !ref || a === 'occurs' || a === 'gone' || a === 'text' || this.g.decided(id, keyAt(at), 'copy') === 'only-here' ? keyAt(at) : ref.to && keyAt(ref.to);
  }
  private chain(at: At): Set<Declaration> {
    const key = keyAt(at), there = this.chains.get(key), all = there ?? new Set<Declaration>(), { places } = this.g, own = places.at(at);
    if (!there) { for (const d of own) valueChain(places, d, all); if (!own.length) for (const u of this.usesAt.get(key) ?? []) if (u.to) valueChain(places, u.to, all); this.chains.set(key, all); }
    return all;
  }
  /** Everything of UDM that gets something from this place. For a value, only what repeats it: what names the type stays as it is. */
  private sharing(key: string, a: Aspect): string[] {
    const own = this.g.places.at(placeAt(key)), refs = new Set(a !== 'occurs' && a !== 'gone' ? own.filter(d => d.global).flatMap(d => this.g.places.usesOf(d)).filter(u => u.how === 'ref' && (a !== 'text' || !this.words(u.node))).map(keyAt) : []), out = new Set<string>();
    for (const [id, all] of Object.entries(this.g.links)) if (all.some(p => keyAt(p) === key || refs.has(keyAt(p)) || (own.length && isValue(a) && this.repeats(id) && own.some(d => this.chain(p).has(d))))) out.add(this.holder(id));
    return [...out];
  }
  private repeats(id: string): boolean { const e = this.fieldsWere.get(id)?.e, d = this.before.get(id); return e ? this.value(this.before, e.type)?.shape.form !== 'ref' : d !== undefined && !('object' in d.type) && shapeOf(this.before, d.type, d).form !== 'ref'; }
  /** What was decided for everything that uses a place. The others get the same, and nobody has to say it for each of them. */
  private lead() {
    for (const id of this.g.changed) for (const a of this.aspectsOf(id)) {
      const at = this.target(id, a);
      if (at === undefined || this.follows.get(id)?.has(a) || !AGREED.some(r => this.g.decided(id, at, r) === 'for-all')) continue;
      if (!this.plan.leads.has(id)) this.plan.leads.set(id, []);
      if (a === 'new') {
        const { e, owner } = this.fieldsNow.get(id)!, others = this.owners(this.room(id) as Room);
        for (const [x, n] of this.fieldsNow) if (x !== id && !this.fieldsWere.has(x) && n.owner !== owner && others.includes(n.owner) && n.e.name === e.name && n.e.role === e.role) { this.follows.set(x, new Set(['new'])); this.leaders.set(x, id); }
        continue;
      }
      for (const x of this.sharing(at, a)) if (x !== id) { const l = this.follows.get(x) ?? new Set(); l.add(a); this.follows.set(x, l); }
    }
  }

  /** The place of a field or definition. */
  private spot(id: string): Spot {
    const places = this.g.links[id] ?? [], [at] = places, node = at && this.node(at), [d] = at ? this.g.places.at(at) : [];
    if (!node) return unsupported('It is not known where the original says this');
    if (places.length > 1) return unsupported(`The original describes it in ${places.length} places. All of them would have to change together`, at);
    if (this.before.has(id)) return d ? { at, node, d, around: d, ref: false, attribute: d.what === 'attribute' } : unsupported('This definition is made by the import', at);
    if (!isXs(node, 'element', 'attribute')) return unsupported('This is the text of an element that has attributes or other elements too. It cannot be changed in the original yet', at);
    if (d?.global) return unsupported(`"${d.name?.local}" is there because it can take the place of another element. This is only for reading`, at);
    let around: Declaration | undefined;
    for (const x of this.above(at)) if ((around = this.g.places.at(x)[0])) break;
    return around ? { at, node, ...d && { d }, around, ref: node.attrs.ref !== undefined, attribute: isXs(node, 'attribute') } : unsupported('It is not known what this belongs to', at);
  }
  /** The place where something is changed. It is certain what this does, and who has to agree to it has agreed. */
  private where(id: string, a: Aspect): Spot {
    const s = this.spot(id), use = s.ref ? this.useAt(s.at, 'ref') : undefined, g = use?.to;
    if (a === 'text') { this.agree(id, s, s.at); return s; }
    if (!s.ref || a === 'occurs') { this.bound(id, s, a === 'name'); this.agree(id, s, s.at); return s; }
    if (!g) return unsupported('This belongs to a part that is described somewhere else', s.at);
    if (new Set(this.usesAt.get(keyAt(s.at))!.filter(u => u.attribute === 'ref').map(u => u.to && keyAt(u.to))).size > 1) unsupported('This file counts for several namespaces, and the reference leads to another part in each of them', s.at);
    if (this.g.decided(id, keyAt(s.at), 'copy') === 'only-here') { this.bound(id, s, true); this.agree(id, s, s.at); return this.copy(id, s, g); }
    const at: At = { file: g.file, pointer: g.pointer }, t: Spot = { at, node: this.node(at)!, d: g, around: g, ref: false, attribute: s.attribute };
    this.bound(id, t, a === 'name'); this.agree(id, t, s.at);
    return t;
  }
  /** What nobody can agree to, because it is not certain what it would do, or because the original has rules here that only a person can change. */
  private bound(id: string, s: Spot, name: boolean) {
    const { places } = this.g, { at } = s, takes = (x: Declaration) => places.members(x).length || this.useAt(x, 'substitutionGroup');
    for (const x of new Set(places.forms(s.around).flatMap(f => holdersOf(places, f)))) {
      const by = places.derivation(x.node), called = x.name ? `"${x.name.local}"` : 'This';
      if (by && isXs(by, 'restriction') && child(x.node, 'complexContent')) unsupported(`It is in a type that restricts another one${x.name ? ` (${called})` : ''}. Both would have to change together, so this is only for reading`, at);
      const strict = places.usesOf(x).find(u => u.how === 'restricts');
      if (strict) unsupported(`${called} is restricted by ${title(strict.from)} (${places.lineOf(strict)}). Both would have to change together, so this is only for reading`, at);
      const group = places.usesOf(x).filter(u => u.how === 'type').map(u => u.from).find(takes) ?? (x.in?.what === 'element' && takes(x.in) ? x.in : undefined);
      if (group) unsupported(`${title(group)[0].toUpperCase()}${title(group).slice(1)} belongs to elements that can take the place of each other. This is only for reading`, at);
      this.plan.checks.contents.add(keyAt(x));
    }
    for (const f of places.forms(s.d ?? s.around)) for (let x: Declaration | undefined = f; x; x = x.in) if (x.what === 'element' && x.global && takes(x)) unsupported(`"${x.name!.local}" belongs to elements that can take the place of each other. This is only for reading`, at);
    if (s.d) for (const f of places.forms(s.d)) {
      const a = places.affected(f);
      if (a.twins.length) unsupported(`"${s.d.name?.local}" is there several times, and all of them need the same type`, at);
      if (a.restated.length) unsupported('Another type says this again, because it restricts this one. This is only for reading', at);
    }
    const [doubt] = this.doubts(s, name);
    if (doubt) unsupported(`It is not certain what else this would change. ${doubt.text}`, { file: doubt.file, pointer: doubt.pointer });
    void id;
  }
  /** If others get it too, if messages have the name, or if a key gets another effect, somebody has to agree. */
  private agree(id: string, s: Spot, from: At) {
    const { places } = this.g, key = keyAt(s.at), forms = places.forms(s.d ?? s.around), mine = this.aspectsOf(id).filter(a => this.target(id, a) === key), real = mine.filter(a => a !== 'text'), own = this.fieldsNow.get(id)?.owner, others = [...new Set(mine.flatMap(a => a === 'new' ? this.owners(this.room(id) as Room).filter(o => o !== own).map(o => this.holder(o)) : this.sharing(key, a)))].filter(x => x !== id), wants = (x: string, a: Aspect) => a === 'text' && this.aspectsOf(x).includes('text') && same(this.said(x), this.said(id));
    if (!real.length && others.every(x => wants(x, 'text'))) { for (const x of others) this.follows.set(x, (this.follows.get(x) ?? new Set()).add('text')); if (others.length) this.touch(id, s.at); for (const x of others) this.touch(x, s.at); return; }
    const e = this.fieldsWere.get(id)?.e, n = this.fieldsNow.get(id)?.e, least = (x: Element, all: Map<string, Definition>) => x.required ? this.times(x, this.value(all, x.type)?.list)[0] : 0, optional = real.includes('occurs') && e && n ? least(n, this.after) < least(e, this.before) : false, more = real.includes('occurs') && e && n ? this.times(n, this.value(this.after, n.type)?.list)[1] > this.times(e, this.value(this.before, e.type)?.list)[1] : false;
    const name = real.includes('name') ? n?.name ?? this.after.get(id)?.name : undefined, refers = s.ref ? this.useAt(s.at, 'ref')?.to : undefined;
    const left = real.includes('gone'), { reach, usages: uses, direct: over } = reachOf(places, s.d, s.around, this.shown, { ...name !== undefined && { name }, optional, more, value: real.some(isValue) });
    // What is taken out together with it does not use it any more.
    const usages = left ? uses.filter(u => !this.isOut(u)) : uses, direct = left ? over.map(x => ({ ...x, uses: x.uses.filter(u => !this.isOut(u)) })) : over;
    // A reference has no paths of its own. The ones of the global part go through it.
    if (refers && (optional || more)) reach.rules.push(...reachOf(places, refers, refers, this.shown, { optional, more }).reach.rules);
    const needs = optional && this.keys(s).find(k => k.rule.rule.what === 'key' && k.rule.fields.some(f => f.includes(k.path)));
    // Agreeing to it would not help: UDM would say that it can be left out, and the original would go on refusing it.
    if (needs) conflict(`Messages without this would still be refused by ${this.rule(needs)}`, s.at);
    const apart = reach.rules.some(x => x.apart), field = apart ? this.keys(s)[0] ?? this.keyOf(s) : optional || more ? this.inField(s) ?? this.keys(s)[0] : undefined, many = direct.filter(x => x.uses.length > 1), global = (name !== undefined || left) && s.d?.global === true && !s.ref;
    const rule = !real.length || others.length || many.length || usages.length || forms.length > 1 ? 'shared' : global ? 'name' : field ? 'key' : undefined;
    if (!rule) {
      if (reach.roots.length > 1) this.note(id, `Messages that start with ${some(reach.roots.map(r => `"${r.name}"`))} can contain this`);
      return;
    }
    if (global) reach.named = [...new Set(places.forms(s.d!).flatMap(d => this.named(d, left)))];
    if (s.d?.global && s.d.what === 'element' && real.includes('null')) reach.named.push(`Messages that start with "${s.d.name!.local}" get this too. The schema cannot show it, because UDM only has null for a field`);
    const why = [...others.length ? [`${others.length === 1 ? 'Another part of this schema comes' : `${others.length} other parts of this schema come`} from the same place of the original`] : [], ...many.length ? [many[0].of === s.d ? `"${s.d!.name!.local}" is used in ${many[0].uses.length} places` : `It is in "${many[0].of.name!.local}", which is used in ${many[0].uses.length} places`] : [], ...usages.length ? [`${usages.length === 1 ? 'A use' : `${usages.length} uses`} of it ${usages.length === 1 ? 'is' : 'are'} not in this schema (${places.lineOf({ file: usages[0].file, node: this.node(usages[0])! })})`] : [], ...forms.length > 1 ? [`Its file has no namespace, and counts for ${forms.length} of them`] : [], ...global ? ['Messages and other files can use this name'] : [], ...field ? [`${this.rule(field)[0].toUpperCase()}${this.rule(field).slice(1)} ${!field.rule.fields.some(f => f.includes(field.path)) ? 'looks for its entries here' : !apart && field.rule.rule.what === 'key' ? 'needs this value' : 'compares this value'}`] : []].join('. ');
    const g = s.ref || this.fieldsWere.get(id) === undefined || keyAt(from) === key ? undefined : s.d, copy = g ? this.alone(g, from) : undefined;
    reach.single = g ? copy : this.single(s);
    const values = [...new Set([...others, ...real.some(isValue) && s.d ? Object.entries(this.g.links).filter(([, all]) => all.some(p => places.forms(s.d!).some(d => this.chain(p).has(d)))).map(([x]) => this.holder(x)).filter(x => x !== id) : []])];
    const ways: Way[] = [{ choice: 'for-all', rule, place: s.at, shared: { values, usages, unsure: [], line: s.node.line, xsd: reach } }, ...g && !copy ? [{ choice: 'only-here' as const, rule: 'copy', place: from }] : []];
    if (this.g.decided(id, key, rule) === 'for-all') {
      this.plan.leads.set(id, [...(this.plan.leads.get(id) ?? []).filter(w => keyAt(w.place) !== key || w.rule !== rule), ...ways]);
      if (rule === 'shared') this.note(id, 'It is changed for everything that uses this place of the original');
      return;
    }
    throw new Refuse({ kind: 'confirm', text: why, place: s.at, ways });
  }
  private said(id: string) { return this.text((this.fieldsNow.get(id)?.e ?? this.after.get(id))?.description); }
  /** What a new name of a global part means, beside its references. */
  private named(d: Declaration, gone = false): string[] {
    const { wildcards } = this.g.places.affected(d), old = d.name!.local, word = gone ? 'this' : 'the old';
    return [...d.what === 'element' ? [`Messages that start with "${old}" do not fit any more`, ...wildcards.length ? [`It can also be where any element is allowed (${this.g.places.lineOf({ file: wildcards[0].file, node: this.node(wildcards[0])! })}). Such messages can have ${word} name, and it is not certain what happens to them`] : []] : d.what === 'attribute' ? [] : [`Messages that name the type "${old}" with "xsi:type" do not fit any more`], `Files that were not chosen and use ${word} name do not work any more`];
  }
  /** Why a change for one use only is not offered, and what it would lead to. */
  private single(s: Spot): string | undefined {
    if (s.d?.global && s.d.what === 'simpleType') return `To change it for one field only, take this change back, and give that field limits of its own in the schema. The original then gets a small type there, which is made from "${s.d.name!.local}" and can only be stricter`;
    const top = topOf(s.d ?? s.around), holder = holdersOf(this.g.places, s.around).find(x => x.name) ?? top;
    return holder.name && (s.d ?? s.around) !== holder ? `For one use only, the original would need a second copy of ${title(holder)}. In this schema, that copy would be a new part with new IDs. Mappings that use it there would still lead to the old one, so they would have to be changed too. This is not done here` : undefined;
  }
  /** Why a reference to a global part cannot become a declaration of its own. Nothing if it can. */
  private alone(g: Declaration, from: At): string | undefined {
    const { places } = this.g, uses = this.usesAt.get(keyAt(from))!.filter(u => u.attribute === 'ref'), type = places.typeOf(g);
    if (type && 'id' in type && type.what === 'complexType') return `For one use only, the original would need a second copy of ${title(type)}. In this schema, that copy would be a new part with new IDs. Mappings that use it there would still lead to the old one, so they would have to be changed too. This is not done here`;
    if (g.node.attrs.type === undefined || !type) return `It cannot be changed for one use only, because the type of "${g.name!.local}" has no name that another place could use`;
    if (places.stepsOf(g).length) return `It cannot be changed for one use only, because ${ruleName(places, places.stepsOf(g)[0].rule)} looks for "${g.name!.local}" in all of its places`;
    if (yes(g.node.attrs.abstract)) return 'It cannot be changed for one use only, because the global element stands for others';
    // Only a global part can have the namespace of another file. A file that counts for several namespaces has one text for all of them.
    if (uses.length > 1) return 'It cannot be changed for one use only, because the file of this use counts for several namespaces';
    if (g.name!.uri && g.name!.uri !== uses[0].from.source.uri) return `It cannot be changed for one use only. "${g.name!.local}" has the namespace "${g.name!.uri}", and in the file of this use, a part of its own could not have it`;
    return undefined;
  }
  /** The reference becomes a declaration with the same name, the same namespace, and everything that the global part says. */
  private copy(id: string, s: Spot, g: Declaration): Spot {
    const there = this.copied.get(id), why = this.alone(g, s.at), { pointer } = s.at, edit = this.edit(s.at);
    if (there) return there;
    if (why) unsupported(why, s.at);
    const { name, uri } = { name: g.name!.local, uri: g.name!.uri }, root = s.around.source, byDefault = root.root.attrs[s.attribute ? 'attributeFormDefault' : 'elementFormDefault']?.trim() === 'qualified' ? root.uri : '', { ref: _, ...kept } = s.node.attrs, attrs: Record<string, string> = { ...kept, name };
    void _;
    if (uri !== byDefault) attrs.form = uri ? 'qualified' : 'unqualified';
    attrs.type = this.called(this.meaning(g, g.node, 'type').name, s.at);
    for (const k of ['nillable', 'default', 'fixed', 'block']) if (g.node.attrs[k] !== undefined && kept[k] === undefined) attrs[k] = g.node.attrs[k];
    edit.drop(pointer, 'ref');
    for (const [k, v] of Object.entries(attrs)) if (kept[k] !== v) edit.set(pointer, k, v);
    const words = this.words(s.node) ? undefined : this.text(this.fieldsNow.get(id)!.e.description);
    if (words !== undefined && !this.aspectsOf(id).includes('text')) this.describe(id, s.at, s.node, words);
    const spot: Spot = { ...s, node: { ...s.node, attrs }, d: g, ref: false, copy: true };
    this.copied.set(id, spot); this.plan.checks.copies.set(keyAt(s.at), { of: keyAt(g), name }); this.plan.checks.presets.add(keyAt(s.at)); this.touch(id, s.at);
    this.note(id, `This use does not refer to the global ${s.attribute ? 'attribute' : 'element'} "${name}" any more. It says the same itself, with the same name and namespace in messages`);
    return spot;
  }
  /** What nobody can follow. A note for a program, or a value that is a name, matters only for another name. */
  private doubts(s: Spot, name: boolean): Unclear[] { return this.g.places.forms(s.d ?? s.around).flatMap(f => this.g.places.affected(f).unclear).filter(u => name || (u.kind !== 'addition' && u.kind !== 'value')); }
  /** The paths of keys that end at this place, or go through it. */
  private keys(s: Spot) { return s.d ? this.g.places.forms(s.d).flatMap(f => this.g.places.stepsOf(f)) : this.usesAt.get(keyAt(s.at))?.flatMap(u => u.how === 'ref' && u.to ? this.g.places.stepsOf(u.to) : []) ?? []; }
  private inField(s: Spot) { return this.keys(s).find(k => k.rule.fields.some(f => f.includes(k.path))); }
  /** The rule that compares a value of this type, if the type is not in its path itself. */
  private keyOf(s: Spot) { return s.d && this.users(s.d).flatMap(d => this.g.places.stepsOf(d))[0]; }
  private users(d: Declaration): Declaration[] { const { places } = this.g, forms = places.forms(d); return [...new Set(forms.flatMap(f => valueUsers(places, f)))].filter(x => !forms.includes(x)); }
  private rule(k: { rule: Constraint }) { return ruleName(this.g.places, k.rule); }

  // ---- new fields ----

  /** Where a new field is in the original. It is only certain with the fields around it that the original has already. */
  private room(id: string): Room | Refuse {
    const there = this.rooms.get(id);
    if (there) return there;
    const { e, owner } = this.fieldsNow.get(id)!, places = this.g.links[owner] ?? [], type = places.length === 1 ? typeAt(this.g.places, places[0]) : undefined, all = (this.after.get(owner)!.type as { object: { elements: Element[] } }).object.elements, i = all.findIndex(x => x.id === id);
    const known = (x: Element) => this.fieldsWere.get(x.id)?.owner === owner && x.role === e.role, near = (l: Element[]) => l.filter(known).map(x => ({ keys: (this.g.links[x.id] ?? []).map(keyAt), name: this.fieldsWere.get(x.id)!.e.name }));
    let r: Room | Refuse;
    if (e.role !== 'element' && e.role !== 'attribute') r = new Refuse({ kind: 'unsupported', text: e.role === 'text' ? 'The text of an element cannot be added to the original as a field' : 'In XML, a field is an element or an attribute. Choose one of them for this field' });
    else if (!type) r = new Refuse({ kind: 'unsupported', text: places.length > 1 ? `The original describes this object in ${places.length} places. All of them would have to change together` : 'It is not known which type of the original this object is', place: places[0] });
    else { const found = roomFor(this.g.places, type, e.role === 'attribute', near(all.slice(0, i)), near(all.slice(i + 1))); r = 'no' in found ? new Refuse({ kind: 'unsupported', text: found.no, place: found.at }) : found; }
    this.rooms.set(id, r);
    return r;
  }
  /** The objects of UDM that have the fields of a type or a group. */
  private owners({ holder }: Room): string[] {
    const { places } = this.g, all = new Set(places.forms(holder).flatMap(f => holdersOf(places, f)).map(keyAt));
    return this.g.was.filter(d => 'object' in d.type && (this.g.links[d.id] ?? []).some(p => places.at(p).some(x => { const t = x.what === 'element' ? typeAt(places, x) : x; return t && all.has(keyAt(t)); }))).map(d => d.id);
  }
  /** An abstract type of this schema that has the fields of the types that can take its place, and one of these gets something new. */
  private shownBy(holder: Declaration): Declaration | undefined {
    const { places } = this.g, all = new Set(places.forms(holder).flatMap(f => holdersOf(places, f)));
    return this.g.was.flatMap(d => (this.g.links[d.id] ?? []).flatMap(p => places.at(p))).map(x => x.what === 'element' ? places.typeOf(x) : x).find((t): t is Declaration => t !== undefined && 'node' in t && t.what === 'complexType' && /^\s*(true|1)\s*$/.test(t.node.attrs.abstract ?? '') && !all.has(t) && places.derived(t).some(x => all.has(x)));
  }
  private added(id: string) {
    // It comes with a field of another object, from the same place of the original. So it needs no place of its own.
    if (this.follows.get(id)?.has('new')) return;
    const r = this.room(id), { e, owner } = this.fieldsNow.get(id)!;
    if (r instanceof Refuse) throw r;
    const { holder } = r, s: Spot = { at: { file: holder.file, pointer: holder.pointer }, node: holder.node, around: holder, ref: false, attribute: e.role === 'attribute' }, node = this.declared(e, r.at, r.list), others = this.owners(r).length > 1 || this.g.places.forms(holder).length > 1;
    if (others && this.value(this.after, e.type)?.shape.form === 'object') unsupported('Several parts of this schema would get this field, with an object that has no name. Give the object a name first, so that all of them can have the same one', r.at);
    const shown = this.shownBy(holder);
    if (shown) unsupported(`The type "${shown.name?.local ?? ''}" is abstract. In UDM, it has the fields of all types that can take its place, so it would get this one too. This is not written into the original yet`, shown.node.pointer ? { file: shown.file, pointer: shown.node.pointer } : r.at);
    this.bound(id, s, true); if (!s.attribute) this.inGroups(holder, s.at);
    // This comes first, because somebody who is asked has to know the place too.
    const all = (this.after.get(owner)!.type as { object: { elements: Element[] } }).object.elements.filter(x => x.role === e.role), i = all.findIndex(x => x.id === id), [prior, next] = [all[i - 1], all[i + 1]], where = [prior && `after "${prior.name}"`, next && `before "${next.name}"`].filter(Boolean).join(' and ');
    if (!s.attribute) this.plan.checks.order.push({ id, ...prior && { after: prior.id }, ...next && { before: next.id } });
    this.note(id, `It is new in ${title(holder).replace(/^the type of /, '')}${s.attribute ? '. The order of attributes has no meaning' : `${where ? `, ${where}` : ''}. ${r.list === 'all' ? 'The order has no meaning there' : 'In messages, it has to be in this place'}`}`);
    this.note(id, this.times(e, this.value(this.after, e.type)?.list)[0] && e.required ? 'Messages without it do not fit any more' : 'Messages without it still fit');
    this.space(id, holder, s.attribute, node);
    this.agree(id, s, s.at);
    this.edit(r.at).add(r.at.pointer, r.index, r.makes ? { local: 'sequence', nodes: [node] } : node);
    this.plan.touched.push({ at: s.at, how: 'new', ids: [id], fresh: node, near: { file: r.at.file, pointer: (r.near ?? holder.node).pointer } });
  }
  /** Which namespace it has in messages. The file says it for all of its own elements, and the ones around it can be different. */
  private space(id: string, { source, file }: Declaration, attribute: boolean, node: Fresh) {
    if (node.attrs!.ref !== undefined) return;
    const uris = this.g.places.schema.files.filter(f => f.place === file).map(f => f.uri), qualified = source.root.attrs[attribute ? 'attributeFormDefault' : 'elementFormDefault']?.trim() === 'qualified';
    if (qualified) this.note(id, `In messages, it has the namespace ${uris.map(u => `"${u}"`).join(' or ')}, as the file says for all of its own ${attribute ? 'attributes' : 'elements'}`); else if (!attribute && uris.some(Boolean)) this.note(id, 'In messages, it has no namespace, as the file says for all of its own elements');
  }
  /** A new element or attribute, with everything that UDM says about it. */
  private declared(e: Element, at: At, list?: 'sequence' | 'all', depth = 0): Fresh {
    const { id: _, name, role, required, nullable, type, description, default: preset, sensitive, examples, deprecated, access, ...rest } = e, attribute = role === 'attribute', v = this.value(this.after, type), attrs: Record<string, string> = {}, nodes: Fresh[] = [], text = this.text(description);
    void [_, sensitive];
    if (role !== 'element' && !attribute) unsupported(role === 'text' ? 'A new element with a text and other fields cannot be written into the original' : `In XML, "${name}" is an element or an attribute. Choose one of them`, at);
    if (!NAME.test(name)) conflict(`"${name}" is not a name that every XML program takes. It can have letters, digits, ".", "-" and "_", and starts with a letter or "_"`, at);
    if (attribute && name === 'xmlns') conflict('An attribute cannot be called "xmlns"', at);
    if (examples?.length) unsupported('XSD has no place for examples', at);
    if (deprecated) unsupported('XSD cannot say that something is deprecated', at);
    if (access !== undefined) unsupported('XSD cannot say that something is only for requests or only for responses', at);
    if ((rest as { constraints?: unknown[] }).constraints?.length) unsupported('This limit has no place in the original', at);
    if (depth > 50) unsupported('The new objects are too deep inside each other', at);
    if (!v) return unsupported('Lists in lists have no place in XML', at);
    const { shape: y } = v, low = v.list?.limits.get('minItems') as number | undefined ?? 0, [least, high] = this.times(e, v.list), min = v.list && !required ? 0 : least, nulls = v.list ? Boolean(v.list.nulls) : nullable;
    if (v.list?.unique) unsupported('XSD cannot say here that no entry is there twice', at);
    if (v.list?.words || y.words) unsupported('A type without a name has no description of its own in UDM and XSD', at);
    if (v.list && nullable) unsupported('A whole list cannot be null in XML', at);
    if (v.list && !required && low > 1) unsupported(`XSD cannot say that this can be left out, but has at least ${low} entries if it is there`, at);
    if (!Number.isInteger(min) || (high !== Infinity && !Number.isInteger(high)) || high < 1 || min > high) conflict(`It cannot be there from ${min} to ${high} times`, at);
    if (high === 1 && v.list) unsupported('A list with one entry at most looks like a single element in XML', at);
    if (attribute && high > 1) conflict('An attribute can be there only once', at);
    if (list === 'all' && high > 1) conflict('It is in "xs:all", where each element can be there only once', at);
    if (attribute && nulls) conflict('An attribute cannot be null', at);
    if (text !== undefined) nodes.push({ local: 'annotation', nodes: [{ local: 'documentation', text }] });
    const out: Fresh = { local: attribute ? 'attribute' : 'element', attrs, nodes }, own: Checks['fresh'][number] = { file: at.file, node: out, what: attribute ? 'attribute' : 'element' }, target = y.form === 'object' ? undefined : this.parts(y, at), builtin = this.builtin(y);
    if ((y.form === 'object' || target?.complex) && attribute) conflict('An attribute has a single value, and no fields', at);
    if ((y.form === 'object' || target?.complex) && preset !== undefined) conflict('An object has no default', at);
    if (target?.element) {
      if (target.local !== name || attribute) unsupported(`"${target.local}" is an element in the original, and no type. A new field can only refer to it if it has the same name`, at);
      if (nulls) unsupported(`"${name}" is described at another place of the original. If it can be null is said there`, at);
      attrs.ref = this.called(target, at, true); own.what = 'ref'; own.type = target;
    } else attrs.name = name;
    if (y.form === 'object') nodes.push(this.object(y.object!, at, undefined, depth + 1)); else if (target && !target.element) this.typed(out, y, target, at, own);
    if (attribute) { if (min) attrs.use = 'required'; } else { if (min !== 1) attrs.minOccurs = String(min); if (high !== 1) attrs.maxOccurs = high === Infinity ? 'unbounded' : String(high); if (nulls) attrs.nillable = 'true'; }
    if (preset !== undefined) {
      if (v.list) unsupported('A list has no default in XSD', at);
      if (attribute && required) conflict('An attribute with a default cannot be required', at);
      attrs.default = this.raw(preset, builtin!, at);
    }
    this.plan.checks.fresh.push(own);
    return out;
  }
  /** What a new element or type is made from: something of XSD, of the original, or something that is new too. */
  private parts(y: Shape, at: At): { uri: string; local: string; builtIn: boolean; complex?: boolean; element?: true } {
    const d = y.form === 'ref' ? this.before.get(y.ref!) : undefined, [place, ...more] = this.g.links[y.ref ?? ''] ?? [], to = place && !more.length ? this.g.places.at(place)[0] : undefined;
    if (y.form !== 'ref' && y.form !== 'builtin') return unsupported(y.form === 'union' ? 'A value of several kinds is only for reading in an XSD' : 'This type has no place in the original', at);
    if (y.form === 'ref' && !d) { const m = this.create(y.ref!); return { ...m, builtIn: false }; }
    if (to?.global && to.name && d && !this.after.has(d.id)) return conflict(`"${to.name.local}" is taken out of the original`, at);
    // A name that changes now is written with the new one.
    const local = d && to?.name && d.name === to.name.local ? this.after.get(d.id)!.name! : to?.name?.local;
    if (to?.global && local !== undefined && local !== to.name!.local) return unsupported(`"${to.name!.local}" gets another name at the same time. Export this first, and add what uses it after that`, at);
    if (to?.global && to.what === 'complexType') return { uri: to.name!.uri, local: to.name!.local, builtIn: false, complex: true };
    if (to?.global && to.what === 'element' && 'object' in d!.type) return this.g.places.members(to).length || this.useAt(to, 'substitutionGroup') || yes(to.node.attrs.abstract) ? unsupported(`"${to.name!.local}" belongs to elements that can take the place of each other. This is only for reading`, at) : { uri: to.name!.uri, local: to.name!.local, builtIn: false, complex: true, element: true };
    return this.wanted(y, at);
  }
  /** The type of something new: by its name, or as a small type with limits of its own. */
  private typed(out: Fresh, y: Shape, target: { uri: string; local: string; builtIn: boolean; complex?: boolean }, at: At, own: Checks['fresh'][number]) {
    const name = this.called(target, at), limits = this.limits(y);
    if (target.complex) { if (limits.size) unsupported('An object has no such limits in XSD', at); out.attrs!.type = name; own.type = target; return; }
    const by = this.restricted(y, target, name, at, false);
    if (by) out.nodes!.push({ local: 'simpleType', nodes: [by] }); else { out.attrs!.type = name; own.type = target; }
  }
  private restricted(y: Shape, target: { uri: string; local: string; builtIn: boolean }, base: string, at: At, always: boolean): Fresh | undefined {
    const builtin = this.builtin(y), limits = this.limits(y);
    if (!builtin || builtin === 'any') return unsupported('Every value would be allowed here. This is not written into the original', at);
    for (const k of limits.keys()) if (!KINDS.includes(k)) unsupported(k === 'format' ? 'XSD has no place for a "format"' : `XSD cannot say "${k}"`, at);
    if (!limits.size && !always) return undefined;
    this.open(limits, target, target.builtIn ? undefined : this.g.places.declarations.find(d => d.global && d.what === 'simpleType' && sameName(d.name, target)), y, at);
    const by: Fresh = { local: 'restriction', attrs: { base }, nodes: this.fresh(limits, builtin, at) };
    this.plan.checks.fresh.push({ file: at.file, node: by, what: 'restriction', type: target });
    return by;
  }
  /** A new object: its elements in their order, and then its attributes. */
  private object(d: Definition, at: At, name?: string, depth = 0): Fresh {
    const { elements, composition, entries } = (d.type as { object: { elements: Element[]; composition?: unknown[]; entries?: unknown } }).object, text = this.text(d.description), twice = elements.find((e, i) => elements.findIndex(x => x.role === e.role && x.name === e.name) < i);
    if (composition?.length) unsupported('Fields that exclude each other cannot be written into the original as something new', at);
    if (entries) unsupported('XSD has no fields with free names', at);
    if (d.constraints?.length) unsupported('An object has no such limits in XSD', at);
    if (twice) conflict(`"${twice.name}" is there twice`, at);
    const parts = elements.filter(e => e.role !== 'attribute').map(e => this.declared(e, at, 'sequence', depth)), attributes = elements.filter(e => e.role === 'attribute').map(e => this.declared(e, at, undefined, depth));
    return { local: 'complexType', attrs: name === undefined ? {} : { name }, nodes: [...name !== undefined && text !== undefined ? [{ local: 'annotation', nodes: [{ local: 'documentation', text }] }] : [], ...parts.length ? [{ local: 'sequence', nodes: parts }] : [], ...attributes] };
  }

  // ---- new definitions ----

  /** The files that something is written in: the one of the field, or of the object that it is new in. */
  private filesOf(id: string, seen: Set<string>): string[] {
    for (let x = id, i = 0; i < 100; i++) {
      const [at] = this.g.links[x] ?? [], f = this.fieldsNow.get(x);
      if (at) return [at.file];
      if (!f) return this.after.get(x)?.name ? this.homes(x, seen) : [];
      if (this.before.has(f.owner)) { const r = this.room(x); return r instanceof Refuse ? (this.g.links[f.owner] ?? []).map(p => p.file) : [r.at.file]; }
      if (this.after.get(f.owner)?.name) return this.homes(f.owner, seen);
      const up = this.holders.get(f.owner);
      if (up === undefined) return [];
      x = up;
    }
    return [];
  }
  /** The files that would use a new definition. */
  private homes(def: string, seen = new Set<string>()): string[] {
    if (seen.has(def)) return [];
    seen.add(def);
    const uses = (s: Shape | undefined) => s?.form === 'ref' && s.ref === def, by = [...[...this.fieldsNow].filter(([, { e }]) => uses(this.value(this.after, e.type)?.shape)).map(([x]) => x), ...this.g.now.filter(d => d.name && !('object' in d.type) && uses(shapeOf(this.after, d.type, d))).map(d => d.id)];
    return [...new Set(by.flatMap(x => !this.fieldsNow.has(x) && !this.before.has(x) ? this.homes(x, seen) : this.filesOf(x, seen)))];
  }
  /** The name and the file of a new definition. All files that use it have to lead to that one already. */
  private create(id: string): Made {
    const there = this.made.get(id);
    if (there instanceof Refuse) throw there;
    if (there) return there;
    try {
      const d = this.after.get(id), { schema, declarations, unclear } = this.g.places, main = schema.files[0].place;
      if (!d?.name) return unsupported('It is not known which type this is');
      if (!NAME.test(d.name)) conflict(`"${d.name}" is not a name that every XML program takes. It can have letters, digits, ".", "-" and "_", and starts with a letter or "_"`);
      const all = this.homes(id), file = all.length ? [main, ...all].find(f => all.every(u => u === f || this.leads(u).has(f))) : main;
      if (file === undefined) return unsupported(`${some(all)} would use it, and there is no file that all of them include or import already. A new reference to another file is not written`);
      const forms = schema.files.filter(f => f.place === file), lost = unclear.find(u => u.kind === 'missing-file'), other = declarations.find(x => x.global && (x.what === 'simpleType' || x.what === 'complexType') && sameName(x.name, { uri: forms[0].uri, local: d.name! }) && !this.out.has(keyAt(x)));
      if (forms.length > 1) return unsupported(`${file} has no namespace, and counts for ${forms.length} of them. A new type there would be there once for each of them`);
      if (lost) return unsupported(`It is not certain that this name is free. ${lost.text}`, { file: lost.file, pointer: lost.pointer });
      if (other) return conflict(`There is another "${d.name}" in the original already`, { file: other.file, pointer: other.pointer });
      const m: Made = { file, uri: forms[0].uri, local: d.name, complex: 'object' in d.type };
      this.made.set(id, m);
      return m;
    } catch (e) { if (e instanceof Refuse) this.made.set(id, e); throw e; }
  }
  private defined(d: Definition) {
    const m = this.create(d.id), root = this.node({ file: m.file, pointer: '' })!, at: At = { file: m.file, pointer: '' }, s = shapeOf(this.after, d.type, d), text = this.text(d.description), known = Object.keys(d).find(k => !['id', 'name', 'description', 'type', 'constraints'].includes(k));
    if (known) unsupported(`XSD has no place for "${known}"`);
    let node: Fresh;
    if ('object' in d.type) node = this.object(d, at, d.name);
    else {
      if (s.words) unsupported('A type without a name has no description of its own in UDM and XSD', at);
      if (s.form === 'list') unsupported('XSD has no type for a list. The list belongs to the field that has it', at);
      const target = this.parts(s, at);
      if (target.complex) return unsupported('XSD has no second name for an object', at);
      node = { local: 'simpleType', attrs: { name: d.name! }, nodes: [...text !== undefined ? [{ local: 'annotation', nodes: [{ local: 'documentation', text }] }] : [], this.restricted(s, target, this.called(target, at), at, true)!] };
    }
    this.edit(at).add('', root.nodes.length, node);
    this.plan.checks.fresh.push({ file: m.file, node, what: 'type' });
    this.plan.touched.push({ at, how: 'new', ids: [d.id], fresh: node, near: { file: m.file, pointer: (root.nodes.at(-1) ?? root).pointer } });
    this.note(d.id, `It is a new type at the end of ${m.file}`);
  }

  // ---- what is taken out ----

  /** If something is in an element that is taken out. */
  private isOut({ file, pointer }: At): boolean { for (let p = pointer; p; p = up(p)) if (this.out.has(keyAt({ file, pointer: p }))) return true; return false; }
  /** No key may lose what it compares, or be lost itself. */
  private unkeyed(id: string, s: Spot) {
    const { places } = this.g, inside = (x: At) => x.file === s.at.file && (x.pointer === s.at.pointer || x.pointer.startsWith(`${s.at.pointer}/`));
    const [k] = this.keys(s).concat(places.declarations.filter(inside).flatMap(d => places.stepsOf(d))), own = places.constraints.find(c => inside(c.rule));
    if (own) conflict(`${ruleName(places, own)[0].toUpperCase()}${ruleName(places, own).slice(1)} is in it, and would be lost`, own.rule);
    if (k) conflict(`${this.rule(k)[0].toUpperCase()}${this.rule(k).slice(1)} ${k.rule.fields.some(f => f.includes(k.path)) ? 'needs this value' : 'looks for its entries here'}`, s.at);
    void id;
  }
  private take(id: string, s: Spot) {
    this.edit(s.at).remove(s.at.pointer); this.touch(id, s.at, 'gone');
    const { text } = this.edit(s.at), from = text.at(s.at.pointer)!.from;
    if (/-->\s*$/.test(text.text.slice(Math.max(0, from - 200), from))) this.note(id, 'The comment above it stays in the file');
  }
  private without(id: string) {
    const s = this.spot(id), { e } = this.fieldsWere.get(id)!, ref = s.ref ? this.useAt(s.at, 'ref')?.to : undefined;
    if (this.follows.get(id)?.has('gone')) return;
    if (ref && this.g.places.members(ref).length) unsupported(`Other elements can take the place of "${e.name}" here. This is only for reading`, s.at);
    if (!s.attribute) for (const { node: n, ...where } of this.above(s.at)) { if (!isXs(n, ...PARTICLES)) break; if (isXs(n, 'choice')) unsupported('It is one of several alternatives. A choice is only for reading', where); }
    this.unkeyed(id, s); this.bound(id, s, true); if (!s.attribute) this.inGroups(s.around, s.at);
    this.agree(id, s, s.at); this.take(id, s);
    const { name } = s.d ?? ref ?? {}, attribute = s.attribute;
    this.note(id, name && this.g.places.takes(s.around, name.uri, attribute) ? `Messages with "${e.name}" can still fit, because the original takes other names here too. But nobody checks the value any more` : `Messages with "${e.name}" do not fit any more`);
    if (ref) this.note(id, `Only this use is taken out. The global ${attribute ? 'attribute' : 'element'} "${e.name}" stays`);
  }
  private ended(d: Definition) {
    const [at] = this.g.links[d.id] ?? [], own = at && this.g.places.at(at)[0];
    // A type of XSD itself, or something inside of a field: it goes with what used it.
    if (!at) { const t = this.plan.touched[0]; if (t) t.ids.push(d.id); else this.no(d.id, 'This is a type of XSD itself. The original does not have it as a part of its own'); return; }
    if (!own?.global) { const by = this.above(at).find(x => this.out.has(keyAt(x))); if (by) return this.touch(d.id, { file: by.file, pointer: by.pointer }, 'gone'); return unsupported('This definition is made by the import. The original has it at the field that uses it', at); }
    const s = this.spot(d.id), use = this.g.places.forms(own).flatMap(f => this.g.places.usesOf(f)).find(u => !this.isOut(u));
    if (use) conflict(`${title(use.from)[0].toUpperCase()}${title(use.from).slice(1)} still uses it (${this.g.places.lineOf(use)})`, use);
    this.unkeyed(d.id, s); this.bound(d.id, s, true); this.agree(d.id, s, s.at); this.take(d.id, s);
    for (const t of this.g.places.forms(own).flatMap(f => this.named(f, true))) this.note(d.id, t);
  }

  // ---- names ----

  private name(id: string, s: Spot, name: string) {
    if (!s.d) return unsupported('It is not known where the original says this name', s.at);
    if (!NAME.test(name)) conflict(`"${name}" is not a name that every XML program takes. It can have letters, digits, ".", "-" and "_", and starts with a letter or "_"`, s.at);
    if (s.d.global && [...this.before.keys()].filter(x => this.g.links[x]?.some(p => keyAt(p) === keyAt(s.at))).length > 1) unsupported(`This file counts for several namespaces, and the schema has a part of its own for each of them. All of them would get the name "${name}", and in UDM, only one can have it`, s.at);
    if (s.attribute && name === 'xmlns') conflict('An attribute cannot be called "xmlns"', s.at);
    const rules = new Set<string>();
    if (!s.copy) for (const k of this.keys(s)) {
      const at = { file: k.path.file, pointer: k.path.pointer }, ways = k.rule.selector.includes(k.path) ? k.rule.selector : k.rule.fields.find(f => f.includes(k.path)) ?? [];
      if (ways.length > 1 || k.path.unclear.length || k.path.steps.some(x => x.kind === 'any' || x.kind === 'any-of')) unsupported(`It is not certain what the path "${k.path.text}" of ${this.rule(k)} means after this`, at);
      if (k.path.open) unsupported(`The path "${k.path.text}" of ${this.rule(k)} can also lead to elements that the files do not describe. With another name, it would not find them any more`, at);
      if (k.others.length || k.step.perhaps.length) unsupported(`The path "${k.path.text}" of ${this.rule(k)} leads to several elements with this name. If only one of them gets another name, the rule loses the others`, at);
      const { to, name: old } = k.step;
      this.edit(at).word(at.pointer, 'xpath', { from: to - old!.local.length, to }, name);
      this.touch(id, at, 'reference'); rules.add(this.rule(k));
    }
    this.edit(s.at).set(s.at.pointer, 'name', name); this.touch(id, s.at, 'name'); this.plan.checks.names.add(keyAt(s.at));
    const old = s.d.name!;
    if (s.copy) { const c = this.plan.checks.copies.get(keyAt(s.at))!; c.name = name; }
    // Everything that names a global part says the new name, with the prefix that it has there.
    if (s.d.global && !s.copy) {
      const uses = [...new Map(this.g.places.forms(s.d).flatMap(f => this.g.places.usesOf(f)).map(u => [`${keyAt(u)} ${u.attribute} ${u.index}`, u])).values()], files = new Set(uses.map(u => u.file).filter(f => f !== s.at.file));
      for (const u of uses) { const word = [...u.node.attrs[u.attribute].matchAll(/\S+/g)][u.index], to = word.index + word[0].length; this.edit(u).word(u.pointer, u.attribute, { from: to - old.local.length, to }, name); this.touch(id, { file: u.file, pointer: u.pointer }, 'reference'); }
      if (uses.length) this.note(id, `The new name is written into ${uses.length === 1 ? 'its reference' : `its ${uses.length} references`} too${files.size ? `, also in ${some([...files])}` : ''}`);
      for (const t of this.g.places.forms(s.d).flatMap(f => this.named(f))) this.note(id, t);
    } else this.note(id, this.g.places.takes(s.around, old.uri, s.attribute) ? `Messages with the name "${old.local}" can still fit, because the original takes other names here too. But they are not read as this field, and it can be that nobody checks the value` : `Messages with the name "${old.local}" do not fit any more`);
    if (rules.size) this.note(id, `The new name is written into the paths of ${[...rules].join(' and ')} too`);
  }

  // ---- how often ----

  private occurs(id: string, a: Element, b: Element, x: { list?: Shape }, y: { list?: Shape }) {
    if (y.list?.unique && !x.list?.unique) unsupported('XSD cannot say here that no entry is there twice', this.g.links[id]?.[0]);
    if (y.list?.words && !same(x.list?.words?.text, y.list.words.text)) unsupported('A list has no description of its own in XSD', this.g.links[id]?.[0]);
    const [low, high] = this.times(b, y.list), was = this.times(a, x.list);
    if (y.list && !b.required && low > 1) unsupported(`XSD cannot say that this can be left out, but has at least ${low} entries if it is there`, this.g.links[id]?.[0]);
    const min = y.list && !b.required ? 0 : low;
    if (min === was[0] && high === was[1]) return;
    const s = this.where(id, 'occurs'), { node, at } = s;
    if (!Number.isInteger(min) || (high !== Infinity && !Number.isInteger(high)) || high < 1 || min > high) conflict(`It cannot be there from ${min} to ${high} times`, at);
    const field = this.inField(s);
    if (field && high > 1) conflict(`${this.rule(field)[0].toUpperCase()}${this.rule(field).slice(1)} needs one value here, and not a list`, at);
    if (min < was[0]) for (const [t, k] of new Map(this.keys(s).map(k => [this.rule(k), k]))) this.note(id, !k.rule.fields.some(f => f.includes(k.path)) || k.rule.rule.what === 'key' ? `Messages without this fit here, but ${t} still counts for them` : `Entries without this are not compared by ${t} any more`);
    this.inGroups(s.around, at);
    if (s.attribute) {
      if (high > 1) conflict('An attribute can be there only once', at);
      if (min && node.attrs.default !== undefined && b.default !== undefined) conflict('An attribute with a default cannot be required', at);
      this.edit(at).set(at.pointer, 'use', min ? 'required' : 'optional');
    } else {
      for (const { node: n, ...where } of this.above(at)) {
        if (!isXs(n, ...PARTICLES)) break;
        if (isXs(n, 'choice')) unsupported('It is one of several alternatives. How often it is there would change the whole choice, which is only for reading', where);
        if ((n.attrs.minOccurs ?? '1').trim() !== '1' || (n.attrs.maxOccurs ?? '1').trim() !== '1') unsupported('It is in a group of elements that can be left out or repeated. UDM only knows both together, so it is not certain which of them should change', where);
        if (isXs(n, 'all') && high > 1) conflict('It is in "xs:all", where each element can be there only once', where);
      }
      const now = [node.attrs.minOccurs ?? '1', node.attrs.maxOccurs ?? '1'].map(v => v.trim() === 'unbounded' ? Infinity : Number(v));
      if (!same(now.map(String), was.map(String))) unsupported('The original says this in more than one place', at);
      if (min !== was[0]) this.edit(at).set(at.pointer, 'minOccurs', String(min));
      if (high !== was[1]) this.edit(at).set(at.pointer, 'maxOccurs', high === Infinity ? 'unbounded' : String(high));
      if (min && y.list && !((y.list.limits.get('minItems') as number | undefined) ?? 0)) this.note(id, 'In XML, an empty list and no list are the same. So a required list needs at least one entry');
      if (high === 1 && y.list) unsupported('A list with one entry at most looks like a single element in XML', at);
    }
    this.touch(id, at);
  }

  /** A group that is one of several alternatives: if it can be empty now, the whole choice can be. */
  private inGroups(around: Declaration, at: At, seen = new Set<Declaration>()) {
    if (around.what !== 'group' || seen.has(around)) return;
    seen.add(around);
    for (const u of this.g.places.forms(around).flatMap(f => this.g.places.usesOf(f))) { if (this.above(u).some(n => isXs(n.node, 'choice'))) unsupported(`The group "${around.name!.local}" is one of several alternatives in ${title(u.from)} (${this.g.places.lineOf(u)}). How often this is there could change the whole choice, which is only for reading`, at); this.inGroups(u.from, at, seen); }
  }

  private nulls(id: string, a: Element, b: Element, x: { list?: Shape }, y: { list?: Shape }) {
    if (y.list && b.nullable && !(x.list && a.nullable)) unsupported('A whole list cannot be null in XML', this.g.links[id]?.[0]);
    const was = x.list ? Boolean(x.list.nulls) : a.nullable, now = y.list ? Boolean(y.list.nulls) : b.nullable;
    if (was === now) return;
    const [own] = this.g.links[id] ?? [], n = own && this.node(own);
    if (n && isXs(n, 'attribute')) conflict('An attribute cannot be null', own);
    const s = this.where(id, 'null');
    if (now && s.node.attrs.fixed !== undefined) conflict('It always has the same value, so it cannot be null', s.at);
    const field = this.inField(s);
    if (field) conflict(`Its value counts for ${this.rule(field)}, so it is not changed if it can be null`, s.at);
    this.edit(s.at).set(s.at.pointer, 'nillable', String(now)); this.touch(id, s.at);
    if (now) this.note(id, 'In a message, null is written as xsi:nil="true"');
    if (now && s.d?.global && !s.copy) this.plan.checks.nulls = true;
  }

  // ---- types and limits ----

  private type(id: string, { shape: x }: { shape: Shape }, { shape: y }: { shape: Shape }) {
    const [had, want] = [this.limits(x), this.limits(y)], follows = this.follows.get(id), other = this.otherType(x, y) && !follows?.has('type'), whole = this.before.get(id);
    if (!whole && !same(x.words?.text, y.words?.text)) unsupported('A type without a name has no description of its own in UDM and XSD', this.g.links[id]?.[0]);
    const changed = [...new Set([...had.keys(), ...want.keys()])].filter(k => !same(had.get(k), want.get(k)) && !follows?.has(limitOf(k)) && !(follows?.has('type') && this.otherType(x, y)));
    if (!other && !changed.length) return;
    if (x.form === 'object' || y.form === 'object' || x.form === 'none' || y.form === 'none') return unsupported('A single value cannot become an object in the original, and an object no single value', this.g.links[id]?.[0]);
    if (x.form === 'union' || y.form === 'union') return unsupported('A value of several kinds is only for reading in an XSD', this.g.links[id]?.[0]);
    const s = this.where(id, 'type'), { node, at } = s, users = s.d && !s.copy ? this.users(s.d) : [], edit = this.edit(s.at), field = this.inField(s) ?? users.flatMap(u => this.g.places.stepsOf(u)).find(k => k.rule.fields.some(f => f.includes(k.path)));
    if (field && other) conflict(`${this.rule(field)[0].toUpperCase()}${this.rule(field).slice(1)} compares this value with others. With another type, they could be different`, at);
    if (node.attrs.fixed !== undefined) { this.fixed(id, s, other, changed, had, want, this.builtin(y)); return; }
    const inner = isXs(node, 'simpleType') ? node : child(node, 'complexType', 'simpleType'), restriction = inner && isXs(inner, 'simpleType') ? child(inner, 'restriction') : undefined, prefix = this.prefix(at);
    if (inner ? !restriction : node.attrs.type === undefined) unsupported(inner ? 'The type here is a list in one text, one of several types, or has fields of its own. This is only for reading' : 'The original says no type here', at);
    const old = s.copy && !restriction ? this.meaning(s.d!, s.d!.node, 'type') : this.meaning(at, restriction ?? node, restriction ? 'base' : 'type');
    if (!restriction) {
      if (old.to?.what === 'complexType') unsupported('This element has fields or attributes. It cannot become a single value', at);
      const end = old.to ? this.g.places.limitsOf(old.to).end : { builtIn: old.name.local };
      if (!('builtIn' in end) || BUILT_IN[end.builtIn]?.list) unsupported('The type here is a list in one text, or one of several types. This is only for reading', at);
      else if (other && BEYOND.has(end.builtIn)) unsupported(`The original has "${end.builtIn}" here. This has to do with other parts of a message or the schema, which UDM does not know`, at);
    }
    const target = other ? this.wanted(y, at) : undefined, builtin = this.builtin(y), first = target?.builtIn ? { builtIn: target.local } : (d => d && this.g.places.limitsOf(d).end)(target ? undefined : restriction ? this.g.places.at({ file: at.file, pointer: inner!.pointer })[0] : old.to) ?? { builtIn: old.name.local };
    if ('builtIn' in first && ['QName', 'NOTATION'].includes(first.builtIn) && changed.some(k => /Length$/.test(k) && want.has(k))) conflict(`A length has no effect on the type "${first.builtIn}". XSD takes every length there`, at);
    if (!builtin || builtin === 'any') return unsupported('Every value would be allowed here. This is not written into the original', at);
    for (const k of changed) if (!KINDS.includes(k)) unsupported(k === 'format' ? 'XSD has no place for a "format"' : `XSD cannot say "${k}"`, at);
    if (target && !target.builtIn && restriction) unsupported('This place has a type of its own, with rules that UDM may not know. Another type with a name would take them away', at);
    if (restriction) {
      const own = this.g.places.at({ file: at.file, pointer: inner!.pointer })[0], within = { file: at.file, pointer: restriction.pointer }, end = own && this.g.places.limitsOf(own).end;
      if (!end || !('builtIn' in end) || BUILT_IN[end.builtIn]?.list) unsupported('The type here is a list in one text, or one of several types. This is only for reading', at);
      if (target) {
        const known = new Set(['length', 'minLength', 'maxLength', 'pattern', 'enumeration', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive', 'totalDigits', 'fractionDigits', 'annotation']);
        if (!old.builtIn || BEYOND.has(old.name.local) || restriction.nodes.some(f => !isXs(f, ...known))) unsupported('The type here is made from another type with rules of its own, so it is not certain what another type would mean', at);
        const unseen = restriction.nodes.find(f => !isXs(f, 'annotation') && !(SHOWN[f.local] ?? []).some(k => had.has(k)));
        if (unseen) unsupported(`The original has "${unseen.local}" here, and UDM could not show it. With another type, nobody would have decided about it`, { file: at.file, pointer: unseen.pointer });
        edit.set(restriction.pointer, 'base', `${prefix}${target.local}`); this.plan.checks.types.set(keyAt(within), target);
        this.lost(id, old.name.local, builtin);
      }
      this.facets(at.file, restriction, changed, had, want, builtin);
      this.plan.checks.limits.add(keyAt(within));
    } else {
      const type = target ? this.called(target, at) : node.attrs.type.trim();
      if (target) { this.plan.checks.types.set(keyAt(at), target); if (old.builtIn) this.lost(id, old.name.local, builtin); }
      // What the named type says itself is not written again.
      const own = new Map([...want].filter(([k, v]) => target || !same(had.get(k), v)));
      if (!target && [...had.keys()].some(k => !want.has(k))) unsupported('This limit belongs to the type that is used here', at);
      if (own.size) {
        this.open(own, target, target ? this.g.places.declarations.find(d => d.global && d.what === 'simpleType' && sameName(d.name, target)) : old.to, y, at);
        const facets = this.fresh(own, builtin, at), first = child(node, 'annotation'), index = first ? nth(first.pointer) + 1 : 0;
        edit.drop(at.pointer, 'type'); edit.add(at.pointer, index, { local: 'simpleType', nodes: [{ local: 'restriction', attrs: { base: type }, nodes: facets }] });
        this.plan.checks.limits.add(keyAt(at));
        this.note(id, `The element gets a small type of its own, which is made from "${type}"`.replace('element', s.attribute ? 'attribute' : 'element'));
        if (y.form === 'ref') this.note(id, 'If the result is imported again, the field has a type of its own with all of the limits');
      } else edit.set(at.pointer, 'type', type);
    }
    this.plan.checks.presets.add(keyAt(at));
    if (s.copy && target) this.plan.checks.copies.get(keyAt(at))!.type = true;
    // Their defaults and their own limits have to fit the new ones too.
    for (const u of users) { if (u.what === 'element' || u.what === 'attribute') this.plan.checks.presets.add(keyAt(u)); const by = u.what === 'simpleType' ? child(u.node, 'restriction') : undefined; if (by) this.plan.checks.limits.add(keyAt({ file: u.file, pointer: by.pointer })); }
    this.touch(id, at);
  }
  /** If a small type with own limits can be made from a type. */
  private open(own: Map<string, unknown>, target: { builtIn: boolean } | undefined, base: Declaration | undefined, y: Shape, at: At) {
    const has = (id: string | undefined): boolean => { const d = id === undefined || this.before.has(id) ? undefined : this.after.get(id); if (!d) return false; const s = shapeOf(this.after, d.type, d); return s.limits.has('pattern') || has(s.ref); };
    if (own.has('pattern') && !target?.builtIn && (base ? this.g.places.limitsOf(base).steps.some(t => t.facets.some(f => f.local === 'pattern')) : has(y.ref))) unsupported('The type that is used here has a pattern too. Both have to fit, and UDM knows only one', at);
    const final = base && (base.node.attrs.final ?? base.source.root.attrs.finalDefault);
    if (final && /#all|\brestriction\b/.test(final)) unsupported(`The type "${base.name!.local}" does not allow other types to be made from it ("final"), so this field cannot have limits of its own`, at);
  }
  /** The type of XSD said more than UDM knows. */
  private lost(id: string, was: string, builtin: string) { if (was !== TYPES[builtin] && BUILT_IN[was]?.says) this.note(id, `Until now, the type was "${was}". What it says and UDM does not know goes with it`); }
  /** The type of XSD behind a value, over all definitions. */
  private builtin(s: Shape): string | undefined { let x = s; for (let i = 0; x.form === 'ref' && i < 100; i++) x = shapeOf(this.after, undefined, this.after.get(x.ref!)); return x.form === 'builtin' ? x.builtin : undefined; }
  /** What a type name of the file means. */
  private meaning({ file }: { file: string }, node: Node, key: string): { name: { uri: string; local: string }; to?: Declaration; builtIn: boolean } {
    const at = { file, pointer: node.pointer }, all = (this.usesAt.get(keyAt(at)) ?? []).filter(u => u.attribute === key), [u] = all;
    if (!u) { if (key === 'base' && child(node, 'simpleType')) return { name: { uri: '', local: '' }, builtIn: false }; return unsupported('It is not known which type this is', at); }
    const bad = all.find(u => u.state !== 'known' && u.state !== 'built-in');
    if (bad) return unsupported(bad.why ?? 'It is not known which type this is', at);
    if (all.some(x => (x.to && keyAt(x.to)) !== (u.to && keyAt(u.to)))) return unsupported('This file counts for several namespaces, and the type is another one in each of them', at);
    return { name: u.name!, ...u.to && { to: u.to }, builtIn: u.state === 'built-in' };
  }
  private wanted(y: Shape, at: At): { uri: string; local: string; builtIn: boolean } {
    if (y.form === 'builtin') { const local = Object.hasOwn(TYPES, y.builtin!) ? TYPES[y.builtin!] : unsupported(`XSD has no type "${y.builtin}"`, at); return { uri: XSD, local, builtIn: true }; }
    const d = this.before.get(y.ref!), [place, ...more] = this.g.links[y.ref!] ?? [];
    if (!d) { const m = this.create(y.ref!); return m.complex ? unsupported('A single value cannot become an object in the original', at) : { uri: m.uri, local: m.local, builtIn: false }; }
    if (!place) return d.name && Object.hasOwn(BUILT_IN, d.name) ? { uri: XSD, local: d.name, builtIn: true } : unsupported(`It is not known what "${d.name}" is in the original`, at);
    const [to] = this.g.places.at(place);
    if (more.length || !to?.global || !to.name) return unsupported(`"${d.name}" has no name of its own in the original`, at);
    return to.what === 'simpleType' ? { uri: to.name.uri, local: to.name.local, builtIn: false } : unsupported(to.what === 'complexType' ? 'A single value cannot become an object in the original' : `"${d.name}" is an element in the original, and no type`, at);
  }
  private prefix(at: At) { const t = this.edit(at).text, n = t.slice(t.at(at.pointer)!.name); return n.includes(':') ? `${n.split(':')[0]}:` : ''; }
  /** The name of a type with the prefix that is valid at this place. */
  private called({ uri, local }: { uri: string; local: string }, at: At, element = false): string {
    if (uri === XSD) return `${this.prefix(at)}${local}`;
    const { scope } = this.node(at)!, { places } = this.g, forms = places.schema.files.filter(f => f.place === at.file), [f] = forms;
    // A name without a prefix means the namespace of the file that includes this one.
    const own = f.root.attrs.targetNamespace === undefined && !scope[''], prefixes = Object.keys(scope).filter(p => scope[p] === uri).sort((a, b) => Number(!a) - Number(!b)), made = element ? undefined : [...this.made.values()].find((m): m is Made => !(m instanceof Refuse) && sameName(m, { uri, local })), to = made ? undefined : places.declarations.find(d => d.global && (element ? d.what === 'element' : d.what === 'simpleType' || d.what === 'complexType') && sameName(d.name, { uri, local })), home = made?.file ?? to?.file;
    // The file has to lead to the other one, or to use something of it already. Otherwise it would not work any more without the main file.
    if (home !== undefined && home !== at.file && !this.leads(at.file).has(home) && !places.uses.some(u => u.file === at.file && u.to?.file === home)) return unsupported(`"${local}" is in ${home}, and ${at.file} neither includes nor imports that file. A new reference to another file is not written`, at);
    if (uri !== f.uri && !f.root.nodes.some(n => isXs(n, 'import') && (n.attrs.namespace ?? '') === uri)) return unsupported(`${at.file} does not import the namespace of "${local}"`, at);
    if (own && made && forms.length === 1 && uri === f.uri) return local;
    if (own && forms.every(x => places.declarations.some(d => d.global && to && keyAt(d) === keyAt(to) && sameName(d.name, { uri: x.uri, local })))) return local;
    if (forms.length > 1 && uri === f.uri) return unsupported(`This file counts for several namespaces, and "${local}" is not there in each of them`, at);
    if (!uri) return scope[''] || f.uri ? unsupported(`"${local}" has no namespace, and it cannot be named here`, at) : local;
    return prefixes.length ? `${prefixes[0] ? `${prefixes[0]}:` : ''}${local}` : unsupported(`The file has no prefix for the namespace of "${local}" here`, at);
  }
  /** The files that a file includes or imports, and what these include. */
  private leads(file: string): Set<string> {
    const { edges } = this.g.places.schema, out = new Set<string>();
    const go = (from: string, imports: boolean) => { for (const e of edges) if (e.from === from && (imports || !e.import) && !out.has(e.to)) { out.add(e.to); go(e.to, false); } };
    go(file, true);
    return out;
  }

  // ---- limits ----

  private raw(v: unknown, builtin: string, at: At): string { return written(v, builtin) ?? conflict(`${JSON.stringify(v)} is no value of the type "${TYPES[builtin] ?? builtin}"`, at); }
  private size(v: unknown, k: string, at: At): string { return Number.isSafeInteger(v) && (v as number) >= (k === 'totalDigits' ? 1 : 0) ? String(v) : conflict(`"${k}" cannot be ${JSON.stringify(v)}`, at); }
  private pattern(v: unknown, at: At): string { const p = typeof v === 'string' ? toXsd(v, 'xsd') : undefined; return p?.text === v ? v as string : conflict('This pattern is not possible in XSD, or it is not certain what it means there', at); }
  private check(k: string, builtin: string, at: At) {
    if ((k === 'minLength' || k === 'maxLength' || k === 'pattern') && builtin !== 'string') conflict(`"${k}" is only for texts`, at);
    if (/imum$/.test(k) && !NUMBERS.includes(builtin)) conflict(`"${k}" is only for numbers`, at);
    if (k.endsWith('Digits') && builtin !== 'decimal' && !(builtin === 'integer' && k === 'totalDigits')) conflict(`"${k}" is only for exact numbers${k === 'fractionDigits' ? ' that are not whole' : ''}`, at);
    if (k === 'enum' && builtin === 'boolean') conflict('XSD has no list of allowed values for yes and no', at);
  }
  /** All limits as new elements. */
  private fresh(want: Map<string, unknown>, builtin: string, at: At): Fresh[] {
    const out: Fresh[] = [], add = (local: string, value: string) => out.push({ local, attrs: { value } });
    for (const k of want.keys()) this.check(k, builtin, at);
    for (const [a, b] of [['minimum', 'exclusiveMinimum'], ['maximum', 'exclusiveMaximum']]) if (want.has(a) && want.has(b)) conflict(`XSD cannot have "${a}" and "${b}" at the same time`, at);
    if (want.has('minLength') && want.get('minLength') === want.get('maxLength')) add('length', this.size(want.get('minLength'), 'length', at));
    else for (const k of ['minLength', 'maxLength']) if (want.has(k)) add(k, this.size(want.get(k), k, at));
    for (const [k, local] of Object.entries(EDGES)) if (want.has(k)) add(local, this.raw(want.get(k), builtin, at));
    for (const k of ['totalDigits', 'fractionDigits']) if (want.has(k)) add(k, this.size(want.get(k), k, at));
    if (want.has('enum')) for (const v of this.list(want.get('enum'), at)) add('enumeration', this.raw(v, builtin, at));
    if (want.has('pattern')) add('pattern', this.pattern(want.get('pattern'), at));
    return out;
  }
  private list(v: unknown, at: At): unknown[] { return Array.isArray(v) && v.length ? v as unknown[] : conflict('A list of allowed values needs at least one', at); }
  /** Changes the limits where they are written. */
  private facets(file: string, by: Node, changed: string[], had: Map<string, unknown>, want: Map<string, unknown>, builtin: string) {
    const at: At = { file, pointer: by.pointer }, within = (n: Node): At => ({ file, pointer: n.pointer }), edit = this.edit(at), own = (...k: string[]) => by.nodes.filter(f => isXs(f, ...k)), last = by.nodes.length, inherited = (k: string): never => unsupported(`"${k}" comes from the type that this one is made from. It can only be made stricter here`, at);
    const above = this.g.places.at({ file, pointer: up(by.pointer) })[0], steps = above ? this.g.places.limitsOf(above).steps.slice(1) : [];
    const locked = (...k: string[]) => { if (steps.some(s => s.facets.some(f => k.includes(f.local) && yes(f.attrs.fixed)))) conflict('The type that this one is made from does not allow another limit here ("fixed")', at); };
    // The application could not show it, so nobody has decided about it.
    const hidden = (k: string, ...names: string[]) => { if (!had.has(k) && own(...names).length) unsupported(`The original has "${own(...names)[0].local}" here already, and UDM could not show it`, within(own(...names)[0])); };
    const put = (local: string, value: string) => edit.add(by.pointer, last, { local, attrs: { value } }), done = new Set<string>();
    for (const k of changed) {
      if (want.has(k)) this.check(k, builtin, at);
      if (k === 'minLength' || k === 'maxLength') {
        if (done.has('length')) continue;
        done.add('length'); locked('length', 'minLength', 'maxLength'); hidden(k, k, 'length');
        const [low, high] = [want.get('minLength'), want.get('maxLength')], [both] = own('length');
        if (both) {
          if (low === undefined && high === undefined) edit.remove(both.pointer);
          else if (low === high) edit.set(both.pointer, 'value', this.size(low, 'length', at));
          else { const first = low !== undefined ? 'minLength' : 'maxLength'; edit.rename(both.pointer, first); edit.set(both.pointer, 'value', this.size(low ?? high, first, at)); if (low !== undefined && high !== undefined) edit.add(by.pointer, nth(both.pointer) + 1, { local: 'maxLength', attrs: { value: this.size(high, 'maxLength', at) } }); }
          continue;
        }
        for (const [name, v] of [['minLength', low], ['maxLength', high]] as const) if (!same(had.get(name), v)) { const [f] = own(name); if (v === undefined) { if (f) edit.remove(f.pointer); else inherited(name); } else if (f) edit.set(f.pointer, 'value', this.size(v, name, at)); else put(name, this.size(v, name, at)); }
      } else if (/imum$/.test(k)) {
        const low = /min/i.test(k), side = low ? 'low' : 'high', [closed, open] = low ? ['minimum', 'exclusiveMinimum'] : ['maximum', 'exclusiveMaximum'];
        if (done.has(side)) continue;
        done.add(side); locked(EDGES[closed], EDGES[open]);
        if (want.has(closed) && want.has(open)) conflict(`It is not certain which of "${closed}" and "${open}" should count`, at);
        const [f] = own(EDGES[closed], EDGES[open]), kind = want.has(closed) ? closed : want.has(open) ? open : undefined;
        if (f && !had.has(closed) && !had.has(open)) unsupported(`The original has "${f.local}" here already, and UDM could not show it`, within(f));
        if (!kind) { if (f) edit.remove(f.pointer); else inherited(k); continue; }
        const v = want.get(kind), local = EDGES[kind];
        if (!f) { put(local, this.raw(v, builtin, at)); continue; }
        // Less than 11 and at most 10 are the same for whole numbers. The way in which the file says it stays.
        const step = low ? -1 : 1, next = typeof v === 'number' ? v + step : NaN, keep = builtin === 'integer' && kind === closed && f.local === EDGES[open] && Number.isSafeInteger(v) && Number.isSafeInteger(next);
        if (!keep && f.local !== local) edit.rename(f.pointer, local);
        edit.set(f.pointer, 'value', this.raw(keep ? next : v, builtin, at));
      } else if (k.endsWith('Digits')) {
        locked(k); hidden(k, k);
        const [f] = own(k), v = want.get(k);
        if (v === undefined) { if (f) edit.remove(f.pointer); else inherited(k); } else if (f) edit.set(f.pointer, 'value', this.size(v, k, at)); else put(k, this.size(v, k, at));
      } else if (k === 'pattern') {
        const all = own('pattern');
        hidden(k, 'pattern');
        if (all.length > 1) unsupported('The original has several patterns here, and one of them has to fit. They are only for reading', within(all[0]));
        if (steps.some(s => s.facets.some(f => f.local === 'pattern'))) unsupported('The type that this one is made from has a pattern too. Both have to fit, and UDM knows only one', at);
        if (want.get(k) === undefined) edit.remove(all[0].pointer); else if (all.length) edit.set(all[0].pointer, 'value', this.pattern(want.get(k), at)); else put(k, this.pattern(want.get(k), at));
      } else if (k === 'enum') this.values(by, own('enumeration'), had.get(k) as unknown[] | undefined, want.get(k), builtin, at, inherited);
    }
  }
  /** Only the values that are different go or come, so the others keep their descriptions. */
  private values(by: Node, own: Node[], had: unknown[] | undefined, want: unknown, builtin: string, at: At, inherited: (k: string) => never) {
    const edit = this.edit(at), read = own.map(f => valueOf(f.attrs.value ?? '', builtin)?.value);
    if (read.some(v => v === undefined) || (own.length && !had)) unsupported('Some of the allowed values cannot be read for this type', at);
    if (want === undefined) { if (!own.length) inherited('enum'); own.forEach(f => edit.remove(f.pointer)); return; }
    const all = this.list(want, at), last = by.nodes.length;
    if (!own.length) { for (const v of all) edit.add(by.pointer, last, { local: 'enumeration', attrs: { value: this.raw(v, builtin, at) } }); return; }
    const kept = all.filter(v => read.includes(v)), before = [...new Set(read)].filter(v => all.includes(v));
    if (!same(kept, before)) unsupported('The order of the allowed values has no meaning in XSD, and is not changed in the original', at);
    if (new Set(all).size < all.length) conflict('An allowed value is there twice', at);
    own.forEach((f, i) => { if (!all.includes(read[i])) edit.remove(f.pointer); });
    let index = nth(own[0].pointer);
    for (const v of all) { const i = read.lastIndexOf(v); if (i >= 0) index = nth(own[i].pointer) + 1; else edit.add(by.pointer, index, { local: 'enumeration', attrs: { value: this.raw(v, builtin, at) } }); }
  }

  // ---- defaults and fixed values ----

  private fixed(id: string, s: Spot, other: boolean, changed: string[], had: Map<string, unknown>, want: Map<string, unknown>, builtin: string | undefined) {
    const [a, b] = [had, want].map(l => l.get('enum') as unknown[] | undefined);
    if (other || !same(changed, ['enum']) || a?.length !== 1 || b?.length !== 1 || had.size > 1 || !builtin) return unsupported('The original says that this always has the same value ("fixed"). Only this value can be changed', s.at);
    this.edit(s.at).set(s.at.pointer, 'fixed', this.raw(b[0], builtin, s.at)); this.plan.checks.presets.add(keyAt(s.at)); this.touch(id, s.at);
    this.note(id, 'Messages with the old value do not fit any more');
  }
  private preset(id: string, a: Element, b: Element, y: { shape: Shape; list?: Shape }) {
    if (same(a.default, b.default)) return;
    const s = this.where(id, 'default'), { node, at } = s, builtin = this.builtin(y.shape);
    if (y.list) unsupported('A list has no default in XSD', at);
    if (node.attrs.fixed !== undefined) conflict('It always has the same value ("fixed"), so it has no default', at);
    if (a.default === undefined && node.attrs.default !== undefined) unsupported('The original has a default here already, and UDM could not show it', at);
    if (b.default === undefined) { this.edit(at).drop(at.pointer, 'default'); this.touch(id, at); return; }
    if (!builtin || builtin === 'any') return unsupported('Only a single value with a certain type can have a default', at);
    if (s.attribute && b.required) conflict('An attribute with a default cannot be required', at);
    this.edit(at).set(at.pointer, 'default', this.raw(b.default, builtin, at)); this.plan.checks.presets.add(keyAt(at)); this.touch(id, at);
    this.note(id, s.attribute ? 'The default counts if the attribute is left out' : 'In XML, the default of an element counts if the element is empty, not if it is left out');
  }

  // ---- descriptions ----

  private text(d: string | undefined): string | undefined { return tidy((d ?? '').replaceAll('\r\n', '\n')) || undefined; }
  private words(n: Node) { return n.nodes.filter(x => isXs(x, 'annotation')).flatMap(a => a.nodes.filter(x => isXs(x, 'documentation'))).some(d => d.text.trim()) || undefined; }
  private describe(id: string, at: At, n: Node, description: string | undefined) {
    const notes = n.nodes.filter(x => isXs(x, 'annotation')), all = notes.flatMap(a => a.nodes.filter(x => isXs(x, 'documentation'))), filled = all.filter(d => d.text.trim()), text = this.text(description), within = (n: Node): At => ({ file: at.file, pointer: n.pointer }), edit = this.edit(at);
    if (all.length > 1) unsupported(new Set(all.map(d => d.attrs[`{${XML_NS}}lang`])).size > 1 ? 'The original has descriptions in several languages here. UDM has them as one text' : `The original has ${all.length} descriptions here. UDM has them as one text`, within(all[0]));
    const [d] = filled.length ? filled : all, inside = d && edit.text.content(d.pointer), pieces = inside ? edit.text.spans.pieces.filter(p => p.inside === d.pointer && p.kind !== 'text' && p.kind !== 'cdata') : [];
    if (d && (d.nodes.length || pieces.length)) unsupported('The description in the original contains elements or comments. They would be lost', within(d));
    if (text === undefined) {
      if (!d) return;
      const around = edit.node(up(d.pointer))!, whole = around.nodes.length === 1 && !Object.keys(around.attrs).length && !edit.text.spans.pieces.some(p => p.inside === around.pointer && p.kind !== 'text');
      if (!Object.keys(d.attrs).length) edit.remove(whole ? around.pointer : d.pointer); else unsupported('The description in the original has more than its text, such as its language or its source', within(d));
    } else if (d) edit.content(d.pointer, text);
    else if (notes.length) edit.add(notes[0].pointer, notes[0].nodes.length, { local: 'documentation', text });
    else edit.add(n.pointer, 0, { local: 'annotation', nodes: [{ local: 'documentation', text }] });
    this.touch(id, at);
  }
}
