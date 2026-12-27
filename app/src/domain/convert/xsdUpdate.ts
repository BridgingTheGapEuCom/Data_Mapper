import type { Definition, Element, Type } from '../formats';
import { shapeOf, type Shape } from './jsonReach';
import type { At, Reason } from './jsonUpdate';
import { toXsd } from './patternXsd';
import { Blocked } from './report';
import type { XmlEdit, Fresh } from './xmlEdit';
import type { Node } from './xml';
import { XML_NS } from './xml';
import { tidy } from './xsdRead';
import { child, isXs, type Declaration, type Unclear, type XsdPlaces } from './xsdPlaces';
import { BUILT_IN, valueOf, XSD } from './xsdTypes';
import { TYPES, written } from './xsdWrite';

// The changes of the architect, planned as small changes in one XSD file. Only what is said in one declaration is
// changed, and only if it is certain what this does. A part that others use, a choice, a restriction and everything
// that nobody can follow is refused with its reason. The result is checked again by "xsdResult.ts", which does not know why.

class Refuse extends Error { constructor(readonly reason: Reason) { super(reason.text); } }
const conflict = (text: string, place?: At): never => { throw new Refuse({ kind: 'conflict', text, place }); };
const unsupported = (text: string, place?: At): never => { throw new Refuse({ kind: 'unsupported', text, place }); };

/** One element or attribute of the file, and what is around it. "d" is missing for a reference: what is there is declared somewhere else. */
interface Spot { at: At; node: Node; d?: Declaration; around: Declaration; ref: boolean; attribute: boolean }
/** What is checked again when the new file is read. */
export interface Checks {
  /** These have a default or a fixed value, and their type or the value itself is new. */ presets: Set<string>;
  /** Restrictions with a limit or a value that is new. */ limits: Set<string>;
  /** The type that is meant now, by the element or restriction that names it. */ types: Map<string, { uri: string; local: string }>;
  /** Other names. */ names: Set<string>;
  /** Types whose content has to be clear. */ contents: Set<string>;
}
export interface Touched { at: At; how: 'change' | 'name' | 'reference'; ids: string[] }
export interface XsdPlan { reasons: Map<string, Reason[]>; notes: Map<string, string[]>; touched: Touched[]; checks: Checks }
interface Given { places: XsdPlaces; edit: XmlEdit; links: Record<string, At[]>; was: Definition[]; now: Definition[]; /** The IDs with a change. */ changed: string[] }

const LATER = 'This is a later step';
/** Letters that every program takes in a name. XML 1.0 had a shorter list at first, and many programs still use it. */
const SURE = 'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u0131\\u0134-\\u013E\\u0141-\\u0148\\u014A-\\u017E\\u0386\\u0388-\\u038A\\u038C\\u038E-\\u03A1\\u03A3-\\u03CE\\u0401-\\u040C\\u040E-\\u044F\\u0451-\\u045C\\u045E-\\u0481\\u05D0-\\u05EA\\u0621-\\u063A\\u0641-\\u064A\\u3041-\\u3094\\u30A1-\\u30FA\\u4E00-\\u9FA5\\uAC00-\\uD7A3', NAME = new RegExp(`^[${SURE}_][${SURE}0-9._-]*$`);
const NUMBERS = ['integer', 'decimal', 'float'], PARTICLES = ['element', 'group', 'sequence', 'choice', 'all', 'any'];
const EDGES: Record<string, string> = { minimum: 'minInclusive', exclusiveMinimum: 'minExclusive', maximum: 'maxInclusive', exclusiveMaximum: 'maxExclusive' };
/** Which limits of UDM show a limit of the file. */
const SHOWN: Record<string, string[]> = { length: ['minLength', 'maxLength'], minLength: ['minLength'], maxLength: ['maxLength'], totalDigits: ['totalDigits'], fractionDigits: ['fractionDigits'], pattern: ['pattern'], enumeration: ['enum'], minInclusive: ['minimum'], minExclusive: ['minimum', 'exclusiveMinimum'], maxInclusive: ['maximum'], maxExclusive: ['maximum', 'exclusiveMaximum'] };
const KINDS = ['minLength', 'maxLength', ...Object.keys(EDGES), 'totalDigits', 'fractionDigits', 'enum', 'pattern'];
/** Types with a meaning for the whole message, or for other parts of the schema. */
const BEYOND = new Set(['ID', 'IDREF', 'IDREFS', 'ENTITY', 'ENTITIES', 'NOTATION', 'QName']);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const yes = (v: string | undefined) => /^\s*(true|1)\s*$/.test(v ?? '');
const up = (pointer: string) => pointer.slice(0, pointer.lastIndexOf('/nodes/')), nth = (pointer: string) => Number(pointer.slice(pointer.lastIndexOf('/') + 1));
const some = (all: string[]) => { const l = [...new Set(all)]; return l.length > 3 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '); };

export class XsdPlanner {
  private readonly plan: XsdPlan = { reasons: new Map(), notes: new Map(), touched: [], checks: { presets: new Set(), limits: new Set(), types: new Map(), names: new Set(), contents: new Set() } };
  private readonly before: Map<string, Definition>; private readonly after: Map<string, Definition>;
  private readonly fieldsWere = new Map<string, { e: Element; owner: string }>(); private readonly fieldsNow = new Map<string, { e: Element; owner: string }>();
  /** The fields that come from one place. */ private readonly byPlace = new Map<string, string[]>();
  /** Everything that UDM shows. */ private readonly shown = new Set<string>();
  /** From a definition without a name to the field, or the definition with a name, that it belongs to. */ private readonly holders = new Map<string, string>();
  private readonly file: string;
  constructor(private readonly g: Given) {
    this.before = new Map(g.was.map(d => [d.id, d])); this.after = new Map(g.now.map(d => [d.id, d]));
    for (const [all, fields] of [[g.was, this.fieldsWere], [g.now, this.fieldsNow]] as const) for (const d of all) if ('object' in d.type) for (const e of d.type.object.elements) fields.set(e.id, { e, owner: d.id });
    this.file = g.places.schema.files[0].place;
    for (const [id, all] of Object.entries(g.links)) for (const p of all) { this.shown.add(p.pointer); if (this.fieldsWere.has(id)) { const l = this.byPlace.get(p.pointer); if (l) l.push(id); else this.byPlace.set(p.pointer, [id]); } }
    for (const [all, by] of [[g.was, this.before], [g.now, this.after]] as const) {
      const hold = (t: Type, id: string): void => { const d = 'array' in t ? undefined : 'ref' in t ? by.get(t.ref.definition) : undefined; if ('array' in t) hold(t.array.items, id); else if (d && !d.name && !this.holders.has(d.id)) { this.holders.set(d.id, id); if (!('object' in d.type)) hold(d.type, id); } };
      for (const d of all) { if ('object' in d.type) for (const e of d.type.object.elements) hold(e.type, e.id); else if (d.name) hold(d.type, d.id); }
    }
  }

  run(): XsdPlan {
    for (const d of this.g.was) { const n = this.after.get(d.id); if (n) this.definition(d, n); else if (d.name) this.no(d.id, `A definition cannot be taken out of the original yet. ${LATER}`); }
    for (const d of this.g.now) if (d.name && !this.before.has(d.id)) this.no(d.id, `A new definition cannot be written into the original yet. ${LATER}`);
    for (const id of this.fieldsWere.keys()) if (!this.fieldsNow.has(id)) this.no(id, `A field cannot be taken out of the original yet. ${LATER}`);
    for (const [id, { e, owner }] of this.fieldsNow) { const w = this.fieldsWere.get(id); if (!w) this.no(id, `A new field cannot be written into the original yet. ${LATER}`); else if (w.owner !== owner) this.no(id, `It is in another object now. ${LATER}`); else this.field(w.e, e); }
    // Nothing is given out without a word about it.
    const done = new Set(this.plan.touched.flatMap(t => t.ids));
    for (const id of this.g.changed) if (!done.has(id) && !this.plan.reasons.has(id)) this.no(id, 'The original has no place for this change, or it means the same in XML');
    return this.plan;
  }

  // ---- the frame ----

  private no(id: string, text: string, place?: At) { this.reason(id, { kind: 'unsupported', text, place }); }
  private reason(id: string, r: Reason) { const l = this.plan.reasons.get(id) ?? []; if (!l.some(x => x.text === r.text)) this.plan.reasons.set(id, [...l, r]); }
  private note(id: string, text: string) { const l = this.plan.notes.get(id) ?? []; if (!l.includes(text)) this.plan.notes.set(id, [...l, text]); }
  private attempt(id: string, action: () => void) { try { action(); } catch (e) { if (e instanceof Refuse) this.reason(id, e.reason); else if (e instanceof Blocked) this.no(id, e.message); else throw e; } }
  private touch(id: string, at: At, how: Touched['how'] = 'change') { const t = this.plan.touched.find(t => t.how === how && t.at.pointer === at.pointer); if (!t) this.plan.touched.push({ at, how, ids: [id] }); else if (!t.ids.includes(id)) t.ids.push(id); }
  private get edit() { return this.g.edit; }
  private place(pointer: string): At { return { file: this.file, pointer }; }
  private above(pointer: string): Node[] { const out: Node[] = []; for (let p = pointer; p;) { p = up(p); out.push(this.edit.node(p)!); } return out; }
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
    const own = at && places.length === 1 ? this.g.places.at(at)[0] : undefined;
    if (a.name !== b.name) this.no(id, own ? `This name can be used everywhere in the original, and messages can start with it. Changing it is a later step` : 'This name is made by the import. The original does not have it', at);
    if (!('object' in a.type) || !('object' in b.type)) {
      const [x, y] = [shapeOf(this.before, a.type, a), shapeOf(this.after, b.type, b)];
      if (!same([x.form, x.builtin, x.ref, x.union, [...x.limits].sort()], [y.form, y.builtin, y.ref, y.union, [...y.limits].sort()])) this.no(id, own ? 'This type has a name, so it can be used in several places. Changing it for all of them is a later step' : 'This is a type of XSD itself', at);
    }
    if ((a.description ?? '') === (b.description ?? '')) return;
    this.attempt(id, () => {
      if (!own?.global) return unsupported(at ? 'This definition is made by the import. The original has its description at the field' : 'This is a type of XSD itself. It cannot have a description of its own', at);
      // A field without a description shows the one of the global element that it refers to.
      const show = this.g.places.usesOf(own).filter(u => u.how === 'ref' && !this.words(u.node)).flatMap(u => this.byPlace.get(u.pointer) ?? []).filter(f => this.fieldsNow.has(f) && !same(this.text(this.fieldsNow.get(f)!.e.description), this.text(b.description)));
      if (show.length) unsupported(`${show.length === 1 ? 'A field has' : `${show.length} fields have`} no description in the original, and ${show.length === 1 ? 'shows' : 'show'} this one: ${some(show.map(f => `"${this.fieldsNow.get(f)!.e.name}"`))}. Changing it for all of them is a later step`, at);
      this.describe(id, own.node, b.description);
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
    if (a.description !== b.description && this.text(a.description) !== this.text(b.description)) this.attempt(id, () => { const s = this.spot(id, true); if (this.words(s.node) === undefined && a.description !== undefined && this.text(b.description) === undefined) unsupported('The description belongs to the global element that is used here. Taking it away is a later step', s.at); this.describe(id, s.node, b.description); });
    else if (a.description !== b.description) this.no(id, 'Only the spaces of the description are different. They belong to the layout of the file');
    if (a.name !== b.name) this.attempt(id, () => this.name(id, this.free(id, true), b.name));
    const [x, y] = [this.value(this.before, a.type), this.value(this.after, b.type)];
    if (!x || !y) { if (!same(a.type, b.type)) this.no(id, 'Lists in lists have no place in XML'); return; }
    this.attempt(id, () => this.occurs(id, a, b, x, y));
    this.attempt(id, () => this.nulls(id, a, b, x, y));
    this.attempt(id, () => this.type(id, x, y));
    this.attempt(id, () => this.preset(id, a, b, y));
  }
  /** A type without the list around it. Nothing for a list in a list. */
  private value(all: Map<string, Definition>, t: Type): { shape: Shape; list?: Shape } | undefined {
    const shape = shapeOf(all, t);
    if (shape.form !== 'list') return { shape };
    const inner = shapeOf(all, shape.items);
    return inner.form === 'list' ? undefined : { shape: inner, list: shape };
  }

  /** The place of a field. "text" is for its description, which decides nothing about a message. */
  private spot(id: string, text = false): Spot {
    const places = this.g.links[id] ?? [], [at] = places, node = at && this.edit.node(at.pointer);
    if (!node) return unsupported('It is not known where the original says this');
    if (places.length > 1) return unsupported(`The original describes it in ${places.length} places. All of them would have to change together`, at);
    if (!isXs(node, 'element', 'attribute')) return unsupported('This is the text of an element that has attributes or other elements too. It cannot be changed in the original yet', at);
    const ids = this.byPlace.get(at.pointer) ?? [], [d] = this.g.places.at(at);
    if (d?.global) return unsupported(`"${d.name?.local}" is there because it can take the place of another element. This is only for reading`, at);
    const others = ids.filter(x => x !== id && !(text && same(this.fieldsWere.get(id)?.e.description, this.fieldsWere.get(x)?.e.description) && this.text(this.fieldsNow.get(x)?.e.description) === this.text(this.fieldsNow.get(id)?.e.description)));
    if (others.length) return unsupported(`${ids.length} fields come from this place of the original. Changing it for all of them is a later step`, at);
    let around: Declaration | undefined;
    for (let p = at.pointer; p && !around;) { p = up(p); around = this.g.places.at(this.place(p))[0]; }
    return around ? { at, node, ...d && { d }, around, ref: node.attrs.ref !== undefined, attribute: isXs(node, 'attribute') } : unsupported('It is not known what this belongs to', at);
  }
  /** The place of a field, if a change there concerns nothing else. */
  private free(id: string, name = false): Spot {
    const s = this.spot(id), { places } = this.g, { at } = s;
    for (let x: Declaration | undefined = s.around; x; x = x.in) {
      const uses = places.usesOf(x), called = x.name ? `"${x.name.local}"` : 'this';
      if (x.what === 'group' || x.what === 'attributeGroup') unsupported(`It is in the group ${called}, which others can use. Changing it for all of them is a later step`, at);
      if (x.what === 'complexType') {
        const by = places.derivation(x.node);
        if (by && isXs(by, 'restriction') && child(x.node, 'complexContent')) unsupported('It is in a type that restricts another one. Both would have to change together, so this is only for reading', at);
        if (places.derived(x).length) unsupported(`Other types are made from ${called}: ${some(places.derived(x).map(d => `"${d.name?.local ?? 'a type without a name'}"`))}. Changing it for all of them is a later step`, at);
      }
      if (x.what === 'element' && x.global && (places.members(x).length || places.used(x.node, x.source, 'substitutes').length)) unsupported(`${called} belongs to elements that can take the place of each other. This is only for reading`, at);
      if (!x.global) continue;
      if (uses.length > 1) unsupported(`It is in ${called}, which is used in ${uses.length} places. Changing it for all of them is a later step`, at);
      for (const u of uses) if (!this.shown.has(u.from.pointer) && !this.shown.has(u.pointer)) unsupported(`It is in ${called}, which is also used by a part that was not imported (line ${u.node.line}). Changing it for both is a later step`, at);
    }
    if (s.d) {
      const a = places.affected(s.d);
      if (a.twins.length) unsupported(`"${s.d.name?.local}" is there several times, and all of them need the same type`, at);
      if (a.restated.length) unsupported('Another type says this again, because it restricts this one. This is only for reading', at);
    }
    const [doubt] = this.doubts(s, name);
    if (doubt) unsupported(`It is not certain what else this would change. ${doubt.text}`, this.place(doubt.pointer));
    const { roots } = places.affected(s.d ?? s.around);
    if (roots.length > 1) this.note(id, `Messages that start with ${some(roots.map(r => `"${r.name!.local}"`))} can contain this`);
    this.plan.checks.contents.add(s.around.pointer);
    return s;
  }
  /** What nobody can follow. A note for a program, or a value that is a name, matters only for another name. */
  private doubts(s: Spot, name: boolean): Unclear[] { return this.g.places.affected(s.d ?? s.around).unclear.filter(u => name || (u.kind !== 'addition' && u.kind !== 'value')); }
  /** The paths of keys that end at this place, or go through it. */
  private keys(s: Spot) { return s.d ? this.g.places.affected(s.d).steps : this.g.places.used(s.node, s.around.source, 'ref').flatMap(u => u.to ? this.g.places.affected(u.to).steps : []); }
  private inField(s: Spot) { return this.keys(s).find(k => k.rule.fields.some(f => f.includes(k.path))); }
  private rule(k: { rule: { rule: Declaration } }) { return `the rule "${k.rule.rule.name?.local ?? ''}" (${k.rule.rule.what}, line ${k.rule.rule.node.line})`; }

  // ---- names ----

  private name(id: string, s: Spot, name: string) {
    if (s.ref || !s.d) return unsupported('The name belongs to the global part that is used here. Changing it is a later step', s.at);
    if (!NAME.test(name)) conflict(`"${name}" is not a name that every XML program takes. It can have letters, digits, ".", "-" and "_", and starts with a letter or "_"`, s.at);
    if (s.attribute && name === 'xmlns') conflict('An attribute cannot be called "xmlns"', s.at);
    const rules = new Set<string>();
    for (const k of this.keys(s)) {
      const at = { file: k.path.file, pointer: k.path.pointer }, ways = k.rule.selector.includes(k.path) ? k.rule.selector : k.rule.fields.find(f => f.includes(k.path)) ?? [];
      if (ways.length > 1 || k.path.unclear.length || k.path.steps.some(x => x.kind === 'any' || x.kind === 'any-of')) unsupported(`It is not certain what the path "${k.path.text}" of ${this.rule(k)} means after this`, at);
      if (k.path.open) unsupported(`The path "${k.path.text}" of ${this.rule(k)} can also lead to elements that the files do not describe. With another name, it would not find them any more`, at);
      if (k.others.length || k.step.perhaps.length) unsupported(`The path "${k.path.text}" of ${this.rule(k)} leads to several elements with this name. If only one of them gets another name, the rule loses the others`, at);
      const { to, name: old } = k.step;
      this.edit.word(at.pointer, 'xpath', { from: to - old!.local.length, to }, name);
      this.touch(id, at, 'reference'); rules.add(this.rule(k));
    }
    this.edit.set(s.at.pointer, 'name', name); this.touch(id, s.at, 'name'); this.plan.checks.names.add(s.at.pointer);
    const old = s.d.name!;
    this.note(id, this.g.places.takes(s.around, old.uri, s.attribute) ? `Messages with the name "${old.local}" can still fit, because the original takes other names here too. But they are not read as this field, and it can be that nobody checks the value` : `Messages with the name "${old.local}" do not fit any more`);
    if (rules.size) this.note(id, `The new name is written into the paths of ${[...rules].join(' and ')} too`);
  }

  // ---- how often ----

  private occurs(id: string, a: Element, b: Element, x: { list?: Shape }, y: { list?: Shape }) {
    const times = (e: Element, l?: Shape): [number, number] => { const low = l?.limits.get('minItems') as number | undefined ?? 0; return l ? [e.required ? Math.max(1, low) : low, l.limits.get('maxItems') as number | undefined ?? Infinity] : [e.required ? 1 : 0, 1]; };
    if (y.list?.unique && !x.list?.unique) unsupported('XSD cannot say here that no entry is there twice', this.g.links[id]?.[0]);
    if (y.list?.words && !same(x.list?.words?.text, y.list.words.text)) unsupported('A list has no description of its own in XSD', this.g.links[id]?.[0]);
    const [low, high] = times(b, y.list), was = times(a, x.list);
    if (y.list && !b.required && low > 1) unsupported(`XSD cannot say that this can be left out, but has at least ${low} entries if it is there`, this.g.links[id]?.[0]);
    const min = y.list && !b.required ? 0 : low;
    if (min === was[0] && high === was[1]) return;
    const s = this.free(id), { node, at } = s;
    if (!Number.isInteger(min) || (high !== Infinity && !Number.isInteger(high)) || high < 1 || min > high) conflict(`It cannot be there from ${min} to ${high} times`, at);
    const field = this.inField(s);
    if (field && (high > 1 || min < was[0])) conflict(high > 1 ? `${this.rule(field)[0].toUpperCase()}${this.rule(field).slice(1)} needs one value here, and not a list` : `Messages without this would still be refused by ${this.rule(field)}. This needs a decision, which is a later step`, at);
    if (min < was[0]) for (const k of new Set(this.keys(s).map(k => this.rule(k)))) this.note(id, `Messages without this fit here, but ${k} still counts for them`);
    if (s.attribute) {
      if (high > 1) conflict('An attribute can be there only once', at);
      if (min && node.attrs.default !== undefined && b.default !== undefined) conflict('An attribute with a default cannot be required', at);
      this.edit.set(at.pointer, 'use', min ? 'required' : 'optional');
    } else {
      for (const n of this.above(at.pointer)) {
        if (!isXs(n, ...PARTICLES)) break;
        const where = this.place(n.pointer);
        if (isXs(n, 'choice')) unsupported('It is one of several alternatives. How often it is there would change the whole choice, which is only for reading', where);
        if ((n.attrs.minOccurs ?? '1').trim() !== '1' || (n.attrs.maxOccurs ?? '1').trim() !== '1') unsupported('It is in a group of elements that can be left out or repeated. UDM only knows both together, so it is not certain which of them should change', where);
        if (isXs(n, 'all') && high > 1) conflict('It is in "xs:all", where each element can be there only once', where);
      }
      const now = [node.attrs.minOccurs ?? '1', node.attrs.maxOccurs ?? '1'].map(v => v.trim() === 'unbounded' ? Infinity : Number(v));
      if (!same(now.map(String), was.map(String))) unsupported('The original says this in more than one place', at);
      if (min !== was[0]) this.edit.set(at.pointer, 'minOccurs', String(min));
      if (high !== was[1]) this.edit.set(at.pointer, 'maxOccurs', high === Infinity ? 'unbounded' : String(high));
      if (min && y.list && !((y.list.limits.get('minItems') as number | undefined) ?? 0)) this.note(id, 'In XML, an empty list and no list are the same. So a required list needs at least one entry');
      if (high === 1 && y.list) unsupported('A list with one entry at most looks like a single element in XML', at);
    }
    this.touch(id, at);
  }

  private nulls(id: string, a: Element, b: Element, x: { list?: Shape }, y: { list?: Shape }) {
    if (y.list && b.nullable && !(x.list && a.nullable)) unsupported('A whole list cannot be null in XML', this.g.links[id]?.[0]);
    const was = x.list ? Boolean(x.list.nulls) : a.nullable, now = y.list ? Boolean(y.list.nulls) : b.nullable;
    if (was === now) return;
    const s = this.free(id);
    if (s.attribute) conflict('An attribute cannot be null', s.at);
    if (s.ref) unsupported('If it can be null belongs to the global element that is used here. Changing it is a later step', s.at);
    if (now && s.node.attrs.fixed !== undefined) conflict('It always has the same value, so it cannot be null', s.at);
    const field = this.inField(s);
    if (field) conflict(`Its value counts for ${this.rule(field)}, so it is not changed if it can be null`, s.at);
    this.edit.set(s.at.pointer, 'nillable', String(now)); this.touch(id, s.at);
    if (now) this.note(id, 'In a message, null is written as xsi:nil="true"');
  }

  // ---- types and limits ----

  private type(id: string, { shape: x }: { shape: Shape }, { shape: y }: { shape: Shape }) {
    const limits = (s: Shape) => new Map([...s.limits].filter(([k]) => k !== 'minItems' && k !== 'maxItems')), [had, want] = [limits(x), limits(y)], other = x.form !== y.form || x.builtin !== y.builtin || x.ref !== y.ref || x.object?.id !== y.object?.id || !same(x.union, y.union);
    if (!same(x.words?.text, y.words?.text)) unsupported('A type without a name has no description of its own in UDM and XSD', this.g.links[id]?.[0]);
    const changed = [...new Set([...had.keys(), ...want.keys()])].filter(k => !same(had.get(k), want.get(k)));
    if (!other && !changed.length) return;
    const s = this.free(id), { node, at } = s;
    if (s.ref) return unsupported('The type belongs to the global part that is used here. Changing it is a later step', at);
    if (x.form === 'object' || y.form === 'object' || x.form === 'none' || y.form === 'none') return unsupported('A single value cannot become an object in the original, and an object no single value', at);
    if (x.form === 'union' || y.form === 'union') return unsupported('A value of several kinds is only for reading in an XSD', at);
    const field = this.inField(s);
    if (field && other) conflict(`${this.rule(field)[0].toUpperCase()}${this.rule(field).slice(1)} compares this value with others. With another type, they could be different`, at);
    if (node.attrs.fixed !== undefined) { this.fixed(id, s, other, changed, had, want); return; }
    const inner = child(node, 'complexType', 'simpleType'), restriction = inner && isXs(inner, 'simpleType') ? child(inner, 'restriction') : undefined, prefix = this.prefix(at.pointer);
    if (inner ? !restriction : node.attrs.type === undefined) unsupported(inner ? 'The type here is a list in one text, one of several types, or has fields of its own. This is only for reading' : 'The original says no type here', at);
    const old = this.meaning(restriction ?? node, restriction ? 'base' : 'type');
    if (!restriction) {
      if (old.to?.what === 'complexType') unsupported('This element has fields or attributes. It cannot become a single value', at);
      const end = old.to ? this.g.places.limitsOf(old.to).end : { builtIn: old.name.local };
      if (!('builtIn' in end) || BUILT_IN[end.builtIn]?.list) unsupported('The type here is a list in one text, or one of several types. This is only for reading', at);
      else if (other && BEYOND.has(end.builtIn)) unsupported(`The original has "${end.builtIn}" here. This has to do with other parts of a message or the schema, which UDM does not know`, at);
    }
    const target = other ? this.wanted(y, at) : undefined, builtin = this.builtin(y);
    if (!builtin || builtin === 'any') return unsupported('Every value would be allowed here. This is not written into the original', at);
    for (const k of changed) if (!KINDS.includes(k)) unsupported(k === 'format' ? 'XSD has no place for a "format"' : `XSD cannot say "${k}"`, at);
    if (target && !target.builtIn && restriction) unsupported('This place has a type of its own, with rules that UDM may not know. Another type with a name would take them away', at);
    if (restriction) {
      const own = this.g.places.at(this.place(inner!.pointer))[0], end = own && this.g.places.limitsOf(own).end;
      if (!end || !('builtIn' in end) || BUILT_IN[end.builtIn]?.list) unsupported('The type here is a list in one text, or one of several types. This is only for reading', at);
      if (target) {
        const known = new Set(['length', 'minLength', 'maxLength', 'pattern', 'enumeration', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive', 'totalDigits', 'fractionDigits', 'annotation']);
        if (!old.builtIn || BEYOND.has(old.name.local) || restriction.nodes.some(f => !isXs(f, ...known))) unsupported('The type here is made from another type with rules of its own, so it is not certain what another type would mean', at);
        const unseen = restriction.nodes.find(f => !isXs(f, 'annotation') && !(SHOWN[f.local] ?? []).some(k => had.has(k)));
        if (unseen) unsupported(`The original has "${unseen.local}" here, and UDM could not show it. With another type, nobody would have decided about it`, this.place(unseen.pointer));
        this.edit.set(restriction.pointer, 'base', `${prefix}${target.local}`); this.plan.checks.types.set(restriction.pointer, target);
        this.lost(id, old.name.local, builtin);
      }
      this.facets(restriction, changed, had, want, builtin);
      this.plan.checks.limits.add(restriction.pointer);
    } else {
      const type = target ? this.called(target, at.pointer) : node.attrs.type.trim();
      if (target) { this.plan.checks.types.set(at.pointer, target); if (old.builtIn) this.lost(id, old.name.local, builtin); }
      // What the named type says itself is not written again.
      const own = new Map([...want].filter(([k, v]) => target || !same(had.get(k), v)));
      if (!target && [...had.keys()].some(k => !want.has(k))) unsupported('This limit belongs to the type that is used here', at);
      if (own.size) {
        if (own.has('pattern') && !target?.builtIn && (target ?? !old.builtIn) && this.g.places.limitsOf((target ? this.g.places.declarations.find(d => d.global && d.what === 'simpleType' && d.name?.uri === target.uri && d.name.local === target.local) : old.to)!).steps.some(t => t.facets.some(f => f.local === 'pattern'))) unsupported('The type that is used here has a pattern too. Both have to fit, and UDM knows only one', at);
        const facets = this.fresh(own, builtin, at), first = child(node, 'annotation'), index = first ? nth(first.pointer) + 1 : 0;
        this.edit.drop(at.pointer, 'type'); this.edit.add(at.pointer, index, { local: 'simpleType', nodes: [{ local: 'restriction', attrs: { base: type }, nodes: facets }] });
        this.plan.checks.limits.add(at.pointer);
        this.note(id, `The element gets a small type of its own, which is made from "${type}"`.replace('element', s.attribute ? 'attribute' : 'element'));
        if (y.form === 'ref') this.note(id, 'If the result is imported again, the field has a type of its own with all of the limits');
      } else this.edit.set(at.pointer, 'type', type);
    }
    this.plan.checks.presets.add(at.pointer);
    this.touch(id, at);
  }
  /** The type of XSD said more than UDM knows. */
  private lost(id: string, was: string, builtin: string) { if (was !== TYPES[builtin] && BUILT_IN[was]?.says) this.note(id, `Until now, the type was "${was}". What it says and UDM does not know goes with it`); }
  /** The type of XSD behind a value, over all definitions. */
  private builtin(s: Shape): string | undefined { let x = s; for (let i = 0; x.form === 'ref' && i < 100; i++) x = shapeOf(this.after, undefined, this.after.get(x.ref!)); return x.form === 'builtin' ? x.builtin : undefined; }
  /** What a type name of the file means. */
  private meaning(node: Node, key: string): { name: { uri: string; local: string }; to?: Declaration; builtIn: boolean } {
    const [u] = this.g.places.uses.filter(u => u.pointer === node.pointer && u.attribute === key);
    if (!u) { if (key === 'base' && child(node, 'simpleType')) return { name: { uri: '', local: '' }, builtIn: false }; return unsupported('It is not known which type this is', this.place(node.pointer)); }
    if (u.state !== 'known' && u.state !== 'built-in') return unsupported(u.why ?? 'It is not known which type this is', this.place(node.pointer));
    return { name: u.name!, ...u.to && { to: u.to }, builtIn: u.state === 'built-in' };
  }
  private wanted(y: Shape, at: At): { uri: string; local: string; builtIn: boolean } {
    if (y.form === 'builtin') { const local = Object.hasOwn(TYPES, y.builtin!) ? TYPES[y.builtin!] : unsupported(`XSD has no type "${y.builtin}"`, at); return { uri: XSD, local, builtIn: true }; }
    const d = this.before.get(y.ref!), [place, ...more] = this.g.links[y.ref!] ?? [];
    if (!d) return unsupported('The type is new, and it cannot be written into the original yet', at);
    if (!place) return d.name && Object.hasOwn(BUILT_IN, d.name) ? { uri: XSD, local: d.name, builtIn: true } : unsupported(`It is not known what "${d.name}" is in the original`, at);
    const [to] = this.g.places.at(place);
    if (more.length || !to?.global || !to.name) return unsupported(`"${d.name}" has no name of its own in the original`, at);
    return to.what === 'simpleType' ? { uri: to.name.uri, local: to.name.local, builtIn: false } : unsupported(to.what === 'complexType' ? 'A single value cannot become an object in the original' : `"${d.name}" is an element in the original, and no type`, at);
  }
  private prefix(pointer: string) { const t = this.edit.text, n = t.slice(t.at(pointer)!.name); return n.includes(':') ? `${n.split(':')[0]}:` : ''; }
  /** The name of a type with the prefix that is valid at this place. */
  private called({ uri, local }: { uri: string; local: string }, pointer: string): string {
    if (uri === XSD) return `${this.prefix(pointer)}${local}`;
    const { scope } = this.edit.node(pointer)!, prefixes = Object.keys(scope).filter(p => scope[p] === uri).sort((a, b) => Number(!a) - Number(!b));
    if (!uri) return scope[''] ? unsupported(`"${local}" has no namespace, and it cannot be named here`, this.place(pointer)) : local;
    return prefixes.length ? `${prefixes[0] ? `${prefixes[0]}:` : ''}${local}` : unsupported(`The file has no prefix for the namespace of "${local}" here`, this.place(pointer));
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
  private facets(by: Node, changed: string[], had: Map<string, unknown>, want: Map<string, unknown>, builtin: string) {
    const at = this.place(by.pointer), { edit } = this, own = (...k: string[]) => by.nodes.filter(f => isXs(f, ...k)), last = by.nodes.length, inherited = (k: string): never => unsupported(`"${k}" comes from the type that this one is made from. It can only be made stricter here`, at);
    const above = this.g.places.at(this.place(up(by.pointer)))[0], steps = above ? this.g.places.limitsOf(above).steps.slice(1) : [];
    const locked = (...k: string[]) => { if (steps.some(s => s.facets.some(f => k.includes(f.local) && yes(f.attrs.fixed)))) conflict('The type that this one is made from does not allow another limit here ("fixed")', at); };
    // The application could not show it, so nobody has decided about it.
    const hidden = (k: string, ...names: string[]) => { if (!had.has(k) && own(...names).length) unsupported(`The original has "${own(...names)[0].local}" here already, and UDM could not show it`, this.place(own(...names)[0].pointer)); };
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
        if (f && !had.has(closed) && !had.has(open)) unsupported(`The original has "${f.local}" here already, and UDM could not show it`, this.place(f.pointer));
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
        if (all.length > 1) unsupported('The original has several patterns here, and one of them has to fit. They are only for reading', this.place(all[0].pointer));
        if (steps.some(s => s.facets.some(f => f.local === 'pattern'))) unsupported('The type that this one is made from has a pattern too. Both have to fit, and UDM knows only one', at);
        if (want.get(k) === undefined) edit.remove(all[0].pointer); else if (all.length) edit.set(all[0].pointer, 'value', this.pattern(want.get(k), at)); else put(k, this.pattern(want.get(k), at));
      } else if (k === 'enum') this.values(by, own('enumeration'), had.get(k) as unknown[] | undefined, want.get(k), builtin, at, inherited);
    }
  }
  /** Only the values that are different go or come, so the others keep their descriptions. */
  private values(by: Node, own: Node[], had: unknown[] | undefined, want: unknown, builtin: string, at: At, inherited: (k: string) => never) {
    const read = own.map(f => valueOf(f.attrs.value ?? '', builtin)?.value);
    if (read.some(v => v === undefined) || (own.length && !had)) unsupported('Some of the allowed values cannot be read for this type', at);
    if (want === undefined) { if (!own.length) inherited('enum'); own.forEach(f => this.edit.remove(f.pointer)); return; }
    const all = this.list(want, at), last = by.nodes.length;
    if (!own.length) { for (const v of all) this.edit.add(by.pointer, last, { local: 'enumeration', attrs: { value: this.raw(v, builtin, at) } }); return; }
    const kept = all.filter(v => read.includes(v)), before = [...new Set(read)].filter(v => all.includes(v));
    if (!same(kept, before)) unsupported('The order of the allowed values has no meaning in XSD, and is not changed in the original', at);
    if (new Set(all).size < all.length) conflict('An allowed value is there twice', at);
    own.forEach((f, i) => { if (!all.includes(read[i])) this.edit.remove(f.pointer); });
    let index = nth(own[0].pointer);
    for (const v of all) { const i = read.lastIndexOf(v); if (i >= 0) index = nth(own[i].pointer) + 1; else this.edit.add(by.pointer, index, { local: 'enumeration', attrs: { value: this.raw(v, builtin, at) } }); }
  }

  // ---- defaults and fixed values ----

  private fixed(id: string, s: Spot, other: boolean, changed: string[], had: Map<string, unknown>, want: Map<string, unknown>) {
    const [a, b] = [had, want].map(l => l.get('enum') as unknown[] | undefined), builtin = this.builtin(this.value(this.after, this.fieldsNow.get(id)!.e.type)!.shape);
    if (other || !same(changed, ['enum']) || a?.length !== 1 || b?.length !== 1 || had.size > 1 || !builtin) return unsupported('The original says that this always has the same value ("fixed"). Only this value can be changed', s.at);
    this.edit.set(s.at.pointer, 'fixed', this.raw(b[0], builtin, s.at)); this.plan.checks.presets.add(s.at.pointer); this.touch(id, s.at);
    this.note(id, 'Messages with the old value do not fit any more');
  }
  private preset(id: string, a: Element, b: Element, y: { shape: Shape; list?: Shape }) {
    if (same(a.default, b.default)) return;
    const s = this.free(id), { node, at } = s, builtin = this.builtin(y.shape);
    if (s.ref) unsupported('The default belongs to the global part that is used here. Changing it is a later step', at);
    if (y.list) unsupported('A list has no default in XSD', at);
    if (node.attrs.fixed !== undefined) conflict('It always has the same value ("fixed"), so it has no default', at);
    if (a.default === undefined && node.attrs.default !== undefined) unsupported('The original has a default here already, and UDM could not show it', at);
    if (b.default === undefined) { this.edit.drop(at.pointer, 'default'); this.touch(id, at); return; }
    if (!builtin || builtin === 'any') return unsupported('Only a single value with a certain type can have a default', at);
    if (s.attribute && b.required) conflict('An attribute with a default cannot be required', at);
    this.edit.set(at.pointer, 'default', this.raw(b.default, builtin, at)); this.plan.checks.presets.add(at.pointer); this.touch(id, at);
    this.note(id, s.attribute ? 'The default counts if the attribute is left out' : 'In XML, the default of an element counts if the element is empty, not if it is left out');
  }

  // ---- descriptions ----

  private text(d: string | undefined): string | undefined { return tidy((d ?? '').replaceAll('\r\n', '\n')) || undefined; }
  private words(n: Node) { return n.nodes.filter(x => isXs(x, 'annotation')).flatMap(a => a.nodes.filter(x => isXs(x, 'documentation'))).some(d => d.text.trim()) || undefined; }
  private describe(id: string, n: Node, description: string | undefined) {
    const notes = n.nodes.filter(x => isXs(x, 'annotation')), all = notes.flatMap(a => a.nodes.filter(x => isXs(x, 'documentation'))), filled = all.filter(d => d.text.trim()), text = this.text(description), at = this.place(n.pointer), { edit } = this;
    if (all.length > 1) unsupported(new Set(all.map(d => d.attrs[`{${XML_NS}}lang`])).size > 1 ? 'The original has descriptions in several languages here. UDM has them as one text' : `The original has ${all.length} descriptions here. UDM has them as one text`, this.place(all[0].pointer));
    const [d] = filled.length ? filled : all, inside = d && edit.text.content(d.pointer), pieces = inside ? edit.text.spans.pieces.filter(p => p.inside === d.pointer && p.kind !== 'text' && p.kind !== 'cdata') : [];
    if (d && (d.nodes.length || pieces.length)) unsupported('The description in the original contains elements or comments. They would be lost', this.place(d.pointer));
    if (text === undefined) {
      if (!d) return;
      const around = edit.node(up(d.pointer))!, whole = around.nodes.length === 1 && !Object.keys(around.attrs).length && !edit.text.spans.pieces.some(p => p.inside === around.pointer && p.kind !== 'text');
      if (!Object.keys(d.attrs).length) edit.remove(whole ? around.pointer : d.pointer); else unsupported('The description in the original has more than its text, such as its language or its source', this.place(d.pointer));
    } else if (d) edit.content(d.pointer, text);
    else if (notes.length) edit.add(notes[0].pointer, notes[0].nodes.length, { local: 'documentation', text });
    else edit.add(n.pointer, 0, { local: 'annotation', nodes: [{ local: 'documentation', text }] });
    this.touch(id, at);
  }
}
