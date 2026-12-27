import type { Definition, Element, ObjectType, Type, Union } from '../formats';
import { Origins } from './adapter';
import { fileName } from '../project';
import { READING } from './jsonRead';
import { boundOf, nextWhole, nothingBetween, tighter } from './limits';
import { step } from './read';
import { Blocked, LIMITS, Look, Report, type Alternatives, type Place } from './report';
import type { Component, File, Schema } from './xsd';
import { XML_NS, type Node } from './xml';
import { BUILT_IN, valueOf, XSD } from './xsdTypes';

// XSD to UDM. What a type contains is first collected as a list of fields with how often each can occur, and as the
// choices between them. Where UDM cannot say the same, this is noted at the step where it is lost.

type Limits = Map<string, unknown>;
/** A simple value. "of" is its definition, if it says all of it. */
interface Simple { builtin: string; limits: Limits; list?: boolean; of?: () => Type; /** Its name in the file. */ name?: string; /** It is one of these. "builtin" is then "any". */ kinds?: { kind: string; options: { name: string; simple: Simple }[]; at: Node; file: File } }
interface Where { label: string; path: string; holder: string; udm: Place['udm']; depth: number }
/** A field that can occur between min and max times. */
interface Field { /** Its place in the order of the file. */ nr?: number; role: 'element' | 'attribute' | 'text'; name: string; uri: string; min: number; max: number; node: Node; file: File; /** Its descriptions in several alternatives. */ versions?: Field[]; /** All other places that describe it. */ also?: { node: Node; file: File }[]; choice?: Alternatives; /** For a text: what it is. */ simple?: (w: Where) => Type; /** For the names of XML itself. */ fixed?: Type }
interface Choice { required: boolean; options: Field[][] }
/** What is in an object. A field is in "fields", or in one option of one choice. */
interface Group { fields: Field[]; choices: Choice[] }
interface Shape extends Group { mixed: boolean }

const isXs = (n: Node, ...names: string[]) => n.uri === XSD && (!names.length || names.includes(n.local));
const child = (n: Node, ...names: string[]) => n.nodes.find(x => isXs(x, ...names));
const PARTICLES = ['element', 'sequence', 'choice', 'all', 'group', 'any'], ATTRIBUTES = ['attribute', 'attributeGroup', 'anyAttribute'], IDENTITY = ['unique', 'key', 'keyref'];
const OCCURS = ['minOccurs', 'maxOccurs'], RULED = ['block', 'final'];
/** Two things with the same name in one object are the same field. */
const same = (a: Field, b: Field) => a.role === b.role && a.name === b.name && a.uri === b.uri;
const all = (g: Group) => [...g.fields, ...g.choices.flatMap(c => c.options.flat())];
const canBeEmpty = (g: Group) => g.fields.every(f => !f.min) && g.choices.every(c => !c.required);
/** The elements that an alternative starts from, as they are written. */
const mentioned = (n: Node): string[] => isXs(n, 'element', 'group') ? [n.attrs.name ?? n.attrs.ref?.split(':').at(-1) ?? ''] : isXs(n, 'any') ? ['any element'] : n.nodes.filter(x => isXs(x, ...PARTICLES)).flatMap(mentioned);
const names = (fs: { name: string }[]) => { const all = [...new Set(fs.map(f => f.name))]; return all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', '); };
const equal = (a: Node, b: Node): boolean => a === b || (a.uri === b.uri && a.local === b.local && a.text === b.text && a.nodes.length === b.nodes.length && Object.keys(a.attrs).length === Object.keys(b.attrs).length
  && Object.entries(a.attrs).every(([k, v]) => b.attrs[k] === v) && a.nodes.every((n, i) => equal(n, b.nodes[i])));

/** A description as UDM has it: the spaces at the start of each line belong to the layout of the file. */
export const tidy = (text: string) => text.split('\n').map(l => l.trim()).join('\n').trim();

export class XsdReader {
  readonly origins = new Origins();
  private count = 0;
  private readonly definitions: Definition[] = [];
  private readonly byId = new Map<string, Definition>();
  private readonly known = new Map<string, string>();
  private readonly names = new Set<string>();
  private readonly open: { definition: Definition; place: Place; make: (w: Where) => Type }[] = [];
  private readonly seen = new Map<Node, Look>();
  private readonly said = new Map<Node, Set<string>>();
  /** What is looked at again was reported the first time. */
  private readonly again = new Report(k => k);
  /** The files that say in which order elements have to be. */
  private readonly ordered = new Map<string, Place[]>();
  private readonly following: unknown[] = [];
  private readonly defaults: { element: Element; raw: string; place: Place; node: Node }[] = [];
  private readonly members = new Map<Component, Component[]>();
  private readonly derived = new Map<Component, Component[]>();
  private readonly endless = new Map<Node, boolean>();

  constructor(private readonly schema: Schema, private readonly report: Report, private readonly picked: Record<string, number>, private readonly reading = READING) {
    const link = (map: Map<Component, Component[]>, c: Component, kind: 'element' | 'type', name: string | undefined, at: Node) => {
      // A name that leads nowhere is reported where it is used.
      try { if (name) { const to = schema.find(kind, schema.name(name, at, c.file)); map.set(to, [...map.get(to) ?? [], c]); } } catch (e) { if (!(e instanceof Blocked)) throw e; }
    };
    for (const c of schema.every('element')) link(this.members, c, 'element', c.node.attrs.substitutionGroup, c.node);
    for (const c of schema.every('type')) { const by = this.derivation(c.node); if (by) link(this.derived, c, 'type', by.attrs.base, by); }
  }

  run(tops: Component[]): Definition[] {
    this.header();
    for (const c of tops) this.definition(c, true);
    for (let x = this.open.shift(); x; x = this.open.shift()) {
      const { definition: d, place, make } = x, name = d.name!;
      this.report.attempt(place, () => { d.type = make({ label: name, path: step(name), holder: d.id, udm: place.udm, depth: 0 }); });
    }
    for (const [place, each] of this.ordered) this.report.note({ outcome: 'lost', code: 'order', text: 'UDM does not say in which order elements have to be. This file does.', significant: true, at: fileName(place), external: { file: place, pointer: '' }, each });
    this.checkDefaults();
    return this.definitions;
  }
  /** What is said about whole files. */
  private header() {
    const spaces = [...new Set(this.schema.files.map(f => f.uri).filter(Boolean))], [first] = this.schema.files;
    if (spaces.length) this.report.note({ outcome: 'lost', code: 'namespaces', text: `UDM does not keep namespaces: ${spaces.join(', ')}`, significant: true, at: fileName(first.place), external: { file: first.place, pointer: '' } });
    for (const f of this.schema.files) {
      const w: Where = { label: fileName(f.place), path: '', holder: '', udm: undefined, depth: 0 }, look = this.look(f.root, f, w, ['targetNamespace', 'elementFormDefault', 'attributeFormDefault', 'xpathDefaultNamespace', '<include>', '<import>', '<redefine>', '<override>', '<element>', '<complexType>', '<simpleType>', '<attribute>', '<group>', '<attributeGroup>']);
      for (const k of ['version', 'finalDefault', 'blockDefault', '<notation>']) look.note(k, 'lost', 'remark', `UDM has no place for "${k.replace(/[<>]/g, '')}"`, false);
    }
  }

  // ---- reporting ----

  private at(n: Node, f: File, w: Pick<Where, 'label' | 'udm'>): Place { return { at: w.label, external: { file: f.place, pointer: n.pointer }, udm: w.udm }; }
  /** Something about one place of the file is said once, however often this place is used. */
  private say(n: Node, f: File, w: Pick<Where, 'label' | 'udm'>, outcome: 'approximated' | 'lost', code: string, text: string, significant = true, alternatives?: Alternatives) {
    const there = this.said.get(n) ?? new Set();
    if (there.has(code + text)) return;
    there.add(code + text); this.said.set(n, there);
    this.report.note({ outcome, code, text, significant, ...alternatives && { alternatives }, ...this.at(n, f, w) });
  }
  /** Looks at an element of the file. "known" is what is dealt with; elements are written as <name>. Everything else is reported at the end. */
  private look(n: Node, f: File, w: Pick<Where, 'label' | 'udm'>, known: string[], own = false): Look {
    const value: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const k of Object.keys(n.attrs)) value[k] = n.attrs[k];
    for (const c of n.nodes) value[c.uri === XSD ? `<${c.local}>` : `<{${c.uri}}${c.local}>`] = true;
    const first = !this.seen.has(n), place = this.at(n, f, w), look = first ? this.report.look(value, place) : new Look(this.again, value, place);
    if (first) this.seen.set(n, look);
    look.take(...known); look.skip('id', '<annotation>');
    for (const k of look.rest().filter(k => k.startsWith('{'))) {
      if (k.startsWith('{http://www.w3.org/2007/XMLSchema-versioning}')) look.note(k, 'lost', 'version', 'It only counts for some versions of XSD. Here it always counts.', true);
      else look.note(k, 'lost', 'extension', `"${k.replace(/^\{[^}]*\}/, '')}" is an addition to the standard`, false);
    }
    if (first) for (const a of n.nodes.filter(x => isXs(x, 'annotation'))) {
      if (a.nodes.some(x => isXs(x, 'appinfo'))) this.say(a, f, w, 'lost', 'remark', 'UDM has no place for "appinfo"', false);
      if (new Set(a.nodes.map(x => x.attrs[`{${XML_NS}}lang`]).filter(Boolean)).size > 1) this.say(a, f, w, 'lost', 'languages', 'The languages of the descriptions are not kept', false);
      if (!own && this.words(n)) this.say(a, f, w, 'lost', 'inner-description', 'Only the description of the field itself is kept', false);
    }
    return look;
  }
  private words(n: Node): string | undefined {
    const text = n.nodes.filter(x => isXs(x, 'annotation')).flatMap(a => a.nodes.filter(x => isXs(x, 'documentation'))).map(d => tidy(d.text)).filter(Boolean).join('\n\n');
    return text || undefined;
  }
  /** Follows something that can lead back to itself. */
  private inside<T>(x: unknown, what: string, action: () => T): T {
    if (this.following.includes(x)) throw new Blocked('circle', `${what} is made of itself, so it has no end`);
    if (this.following.length > LIMITS.depth) throw new Blocked('too-deep', `Types are built on each other more than ${LIMITS.depth} times`);
    this.following.push(x);
    try { return action(); } finally { this.following.pop(); }
  }

  // ---- definitions ----

  private free(wanted: string) { let name = wanted; for (let n = 2; this.names.has(name); n++) name = `${wanted} ${n}`; this.names.add(name); return name; }
  private add(key: string, wanted: string, place: Omit<Place, 'udm'>, make: (w: Where) => Type, own = wanted): string {
    const there = this.known.get(key);
    if (there !== undefined) return there;
    const name = this.free(wanted), d: Definition = { id: `def ${step(name)}`, name, type: { builtin: 'any' } }, udm = { definition: d.id };
    this.known.set(key, d.id);
    // A type of XSD itself is in no file.
    this.origins.link(d.id, place.external?.file === undefined ? [] : [{ file: place.external.file, pointer: place.external.pointer }]);
    if (name !== own) this.report.note({ outcome: 'approximated', code: 'renamed', text: `Two things are called "${own}". This one becomes "${name}".`, significant: false, ...place, at: name, udm });
    this.definitions.push(d); this.byId.set(d.id, d);
    this.open.push({ definition: d, place: { ...place, at: name, udm }, make });
    return d.id;
  }
  /** The definition for something with a name. It is converted once, however often it is used. */
  private definition(c: Component, top = false): string {
    // An element and a type can have the same name. The type gives way, also if the element is not taken over, so that a newer version has the same names.
    const name = c.kind === 'type' && this.schema.has('element', c.uri, c.local) ? `${c.local} type` : c.local;
    return this.add(`${c.kind} {${c.uri}}${c.local}`, name, { at: name, external: { file: c.file.place, pointer: c.node.pointer } }, w => {
      if (c.kind === 'type') return this.typeOf(c, w);
      const { node: n, file: f } = c;
      this.element(n, f, w);
      this.describe(n, f, w);
      if (top && n.attrs.nillable && valueOf(n.attrs.nillable, 'boolean')?.value) this.say(n, f, w, 'lost', 'type-null', 'It can be null. UDM can only say this about a field that uses it.');
      for (const k of ['default', 'fixed']) if (top && n.attrs[k] !== undefined) this.say(n, f, w, 'lost', 'type-default', `UDM has "${k}" only for a field`, k === 'fixed');
      return this.contentOf(n, f, w, true);
    }, c.local);
  }
  private describe(n: Node, f: File, w: Where) {
    const text = this.words(n);
    if (text === undefined) return;
    if (this.reading > 4) this.byId.get(w.holder)!.description = text; else this.say(n, f, w, 'lost', 'type-description', 'UDM has no description of a definition', false);
  }
  private typeOf(c: Component, w: Where): Type {
    const { node: n, file: f } = c;
    this.describe(n, f, w);
    if (isXs(n, 'simpleType')) return this.whole(this.simple(n, f, w), w);
    return this.complex(n, f, w, c);
  }

  /** A type with limits in a definition that is there already. */
  private whole(s: Simple, w: Where): Type {
    const d = this.byId.get(w.holder)!;
    if (s.of) return s.of();
    if (s.kinds) return this.kinds(s.kinds, w);
    if (s.limits.size) d.constraints = [...s.limits].map(([kind, value]) => ({ kind, value }));
    return { builtin: s.builtin };
  }
  /** A type for one place. With limits, it needs a definition that belongs to this place only. */
  private own(type: Type, limits: Limits, id: string): Type {
    this.definitions.push({ id, type, ...limits.size && { constraints: [...limits].map(([kind, value]) => ({ kind, value })) } });
    return { ref: { definition: id } };
  }
  private value(s: Simple, w: Where): Type { return s.of ? s.of() : s.kinds ? this.own(this.kinds(s.kinds, w), new Map(), w.holder) : s.limits.size ? this.own({ builtin: s.builtin }, s.limits, w.holder) : { builtin: s.builtin }; }

  private kinds({ kind, options, at, file }: NonNullable<Simple['kinds']>, w: Where): { union: Union } {
    return { union: { kind, options: options.map(o => {
      const path = `${w.path}${step(o.name)}`, id = `opt ${path}`;
      this.report.field(); this.report.preserved++;
      for (const x of [id, `def ${path}`]) this.origins.link(x, [{ file: file.place, pointer: at.pointer }]);
      return { id, name: o.name, type: this.value(o.simple, { ...w, label: `${w.label} / (as ${o.name})`, path, holder: `def ${path}`, udm: { definition: w.holder, element: id } }) };
    }) } };
  }

  // ---- the type of an element or attribute ----

  /** What an element says about itself, other than its type and how often it occurs. */
  private element(n: Node, f: File, w: Where) {
    const look = this.look(n, f, w, ['name', 'ref', 'type', ...OCCURS, 'nillable', 'default', 'fixed', 'abstract', 'substitutionGroup', 'form', 'targetNamespace', '<complexType>', '<simpleType>'], true);
    for (const k of RULED) look.note(k, 'lost', 'derivation', `UDM cannot say "${k}": which other types or elements can take its place`, false);
    look.note('<alternative>', 'lost', 'alternative', 'Its type depends on its attributes. Here it has only its first type.', true);
    look.skip(...IDENTITY.map(k => `<${k}>`));
    for (const i of n.nodes.filter(x => isXs(x, ...IDENTITY))) this.say(i, f, w, 'lost', 'identity', `The rule "${i.attrs.name ?? i.attrs.ref}" (${i.local}) is not kept. It says which values have to be different, or have to be there somewhere else.`);
  }
  private find(kind: 'element' | 'type' | 'attribute' | 'group' | 'attributeGroup', name: string, n: Node, f: File) { return this.schema.find(kind, this.schema.name(name, n, f)); }

  /** "whole" is a definition of its own, which is filled. */
  private contentOf(n: Node, f: File, w: Where, whole = false): Type {
    const { type } = n.attrs, inner = child(n, 'complexType', 'simpleType');
    if (type !== undefined && inner) throw new Blocked('not-a-schema', 'It has two types');
    if (type !== undefined) return this.use(type, n, f, w);
    if (inner && isXs(inner, 'simpleType')) { const s = this.simple(inner, f, w); return whole ? this.whole(s, w) : this.value(s, w); }
    if (inner && !whole && this.leadsBack(inner, f)) {
      const at = { at: n.attrs.name ?? w.label, external: { file: f.place, pointer: n.pointer } };
      this.say(n, f, w, 'approximated', 'recursive', `It contains itself, so it becomes a definition called "${at.at}"`, false);
      return { ref: { definition: this.add(`inside ${f.place}#${inner.pointer}`, at.at, at, w => this.complex(inner, f, w)) } };
    }
    if (inner) {
      if (whole) return this.complex(inner, f, w);
      const d: Definition = { id: w.holder, type: { builtin: 'any' } };
      this.definitions.push(d);
      d.type = this.complex(inner, f, w);
      return { ref: { definition: d.id } };
    }
    if (n.attrs.substitutionGroup !== undefined) { const head = this.find('element', n.attrs.substitutionGroup, n, f); return this.inside(head, `"${head.local}"`, () => head.node.attrs.type !== undefined || !child(head.node, 'complexType', 'simpleType') ? this.contentOf(head.node, head.file, w, whole) : { ref: { definition: this.definition(head) } }); }
    return { builtin: 'any' };
  }
  /** A type without a name that contains itself, through groups. Copied into itself, it would have no end. */
  private leadsBack(type: Node, f: File): boolean {
    const known = this.endless.get(type);
    if (known !== undefined) return known;
    const seen = new Set<Node>(), open: [Node, File][] = [[type, f]];
    let back = false;
    for (let x = open.pop(); x && !back; x = open.pop()) {
      const [n, file] = x;
      back = n.nodes.includes(type);
      open.push(...n.nodes.map((c): [Node, File] => [c, file]));
      if (!isXs(n, 'group') || n.attrs.ref === undefined) continue;
      // A name that leads nowhere is reported where it is used.
      try { const g = this.find('group', n.attrs.ref, n, file); if (!seen.has(g.node)) { seen.add(g.node); open.push([g.node, g.file]); } } catch (e) { if (!(e instanceof Blocked)) throw e; }
    }
    this.endless.set(type, back);
    return back;
  }
  /** A type by its name. */
  private use(name: string, n: Node, f: File, w: Where): Type {
    const q = this.schema.name(name, n, f);
    if (q.uri === XSD) return this.value(this.builtIn(q.local, n, f, w), w);
    return { ref: { definition: this.definition(this.schema.find('type', q)) } };
  }

  // ---- simple values ----

  private builtIn(local: string, n: Node, f: File, w: Where): Simple {
    if (!Object.hasOwn(BUILT_IN, local)) throw new Blocked('missing-definition', `XSD has no type "${local}"`);
    const { type, min, max, says, significant, list } = BUILT_IN[local], limits: Limits = new Map();
    if (says) this.say(n, f, w, 'approximated', 'built-in', says, significant);
    let inexact = '';
    for (const [k, v] of [['minimum', min], ['maximum', max]] as const) if (v !== undefined) { const x = valueOf(v, 'integer')!; limits.set(k, x.value); if (x.inexact) inexact = v; }
    if (!limits.size) return { builtin: type, limits, list };
    // It is used in many places, so it is one definition.
    return { builtin: type, limits, of: () => ({ ref: { definition: this.add(`built-in ${local}`, local, { at: local }, w => {
      if (inexact) this.report.note({ outcome: 'approximated', code: 'number', text: `${inexact} is too long for an exact number here`, significant: true, at: local, udm: w.udm });
      return this.whole({ builtin: type, limits }, w);
    }) } }) };
  }
  private named(name: string, n: Node, f: File, w: Where): Simple {
    const q = this.schema.name(name, n, f);
    if (q.uri === XSD) return this.builtIn(q.local, n, f, w);
    const c = this.schema.find('type', q);
    if (!isXs(c.node, 'simpleType')) throw new Blocked('not-a-schema', `"${name}" is not a simple type`);
    // What it says is reported where it is described.
    return { ...this.inside(c, `"${c.local}"`, () => this.simple(c.node, c.file, { ...w, label: c.local, udm: undefined })), name: c.local, of: () => ({ ref: { definition: this.definition(c) } }) };
  }
  private simple(n: Node, f: File, w: Where): Simple {
    const look = this.look(n, f, w, ['name', '<restriction>', '<list>', '<union>'], Boolean(n.attrs.name));
    look.note('final', 'lost', 'derivation', 'UDM cannot say "final": which other types can be made from it', false);
    const by = child(n, 'restriction', 'list', 'union');
    if (!by) throw new Blocked('not-a-schema', 'This simple type says nothing');
    const inner = by.nodes.filter(x => isXs(x, 'simpleType')), base = (name: string | undefined) => name !== undefined ? this.named(name, by, f, w) : inner[0] ? this.simple(inner[0], f, w) : (() => { throw new Blocked('not-a-schema', 'It does not say which type it starts from'); })();
    if (isXs(by, 'restriction')) return this.facets(base(by.attrs.base), by, f, w, ['base', '<simpleType>']);
    if (isXs(by, 'list')) {
      this.look(by, f, w, ['itemType', '<simpleType>']);
      base(by.attrs.itemType);
      this.say(by, f, w, 'approximated', 'list-in-text', 'It is a list in one text, with spaces between its entries. UDM only says that it is a text.');
      return { builtin: 'string', limits: new Map(), list: true };
    }
    this.look(by, f, w, ['memberTypes', '<simpleType>']);
    const each = [...(by.attrs.memberTypes ?? '').split(/\s+/).filter(Boolean).map(m => this.named(m, by, f, w)), ...inner.map(i => this.simple(i, f, w))];
    if (!each.length) throw new Blocked('not-a-schema', 'This union has no types');
    return this.oneOf(each, by, f, w);
  }
  /** Any of several simple values. */
  private oneOf(all: Simple[], n: Node, f: File, w: Where, kind = 'anyOf'): Simple {
    const each = all.flatMap(s => s.kinds ? s.kinds.options.map(o => o.simple) : [s]), [first] = each;
    if (all.length === 1) return all[0];
    const types = new Set(each.map(s => s.builtin)), free = each.find(s => !s.limits.size && !s.list), list = each.some(s => s.list);
    if (types.size === 1) {
      const values = each.map(s => s.limits.size === 1 ? s.limits.get('enum') as unknown[] | undefined : undefined);
      if (values.every(v => v)) return { builtin: first.builtin, limits: new Map([['enum', [...new Set(values.flatMap(v => v!))]]]) };
      if (free) this.say(n, f, w, 'approximated', 'union', 'It allows several types, and one of them allows all that the others do. Only this one is kept.', false);
      else this.say(n, f, w, 'approximated', 'union', 'It allows several types with different limits. The limits are not kept.');
      return { builtin: first.builtin, limits: new Map(), list };
    }
    if ([...types].every(t => t === 'integer' || t === 'decimal')) { this.say(n, f, w, 'approximated', 'union', 'It allows whole and other numbers. The limits are not kept.', !free || free.builtin !== 'decimal'); return { builtin: 'decimal', limits: new Map() }; }
    if (this.reading > 3 && !types.has('any')) {
      // One option for each type. What is there several times is one, like a union of only these.
      const sort = (s: Simple) => s.builtin === 'integer' && types.has('decimal') ? 'decimal' : s.builtin, names = new Set<string>();
      const options = [...Map.groupBy(each, sort)].map(([builtin, list]) => {
        const wanted = (list.length === 1 && list[0].name) || builtin;
        let name = wanted;
        for (let i = 2; names.has(name); i++) name = `${wanted} ${i}`;
        names.add(name);
        return { name, simple: this.oneOf(list, n, f, w) };
      });
      return { builtin: 'any', limits: new Map(), kinds: { kind, options, at: n, file: f } };
    }
    this.say(n, f, w, 'approximated', 'union', `It can be ${[...types].join(' or ')}. UDM has only "any" for this.`);
    return { builtin: 'any', limits: new Map() };
  }

  private facets(base: Simple, n: Node, f: File, w: Where, known: string[]): Simple {
    const kept = ['length', 'minLength', 'maxLength', 'pattern', 'enumeration', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive', 'totalDigits', 'fractionDigits', 'whiteSpace', 'explicitTimezone', 'assertion'];
    this.look(n, f, w, [...known, ...kept.map(k => `<${k}>`)]);
    const own = n.nodes.filter(x => isXs(x, ...kept)), { builtin, list } = base, limits: Limits = new Map(base.limits), number = ['integer', 'decimal', 'float'].includes(builtin);
    // With nothing of its own, it is its base.
    if (!own.length) return base;
    const stricter = (k: string, v: number) => { const now = limits.get(k) as number | undefined; limits.set(k, now === undefined ? v : tighter(k, now, v)!); };
    const lost = (x: Node, text: string, significant = true) => this.say(x, f, w, 'lost', `no-${x.local}`, text, significant), read = (x: Node, type = builtin) => {
      const v = valueOf(x.attrs.value ?? '', type);
      if (v?.inexact) this.say(x, f, w, 'approximated', 'number', `${x.attrs.value} is too long for an exact number here`);
      if (!v) lost(x, `The value "${x.attrs.value ?? ''}" of "${x.local}" cannot be kept`);
      return v?.value;
    };
    for (const x of own) this.look(x, f, w, ['value', 'fixed', 'test', 'xpathDefaultNamespace']);
    const values = own.filter(x => isXs(x, 'enumeration')), patterns = own.filter(x => isXs(x, 'pattern'));
    if (values.length) { const v = values.map(x => read(x)).filter(v => v !== undefined); if (v.length) limits.set('enum', v.filter((x, i) => v.indexOf(x) === i)); }
    if (patterns.length) {
      // Several patterns in one step are alternatives. Those of several steps all have to fit.
      const p = patterns.map(x => x.attrs.value ?? '').join('|');
      if (builtin !== 'string' || list) lost(patterns[0], 'UDM has a pattern only for a text');
      else if (limits.has('pattern') && limits.get('pattern') !== p) lost(patterns[0], 'UDM has only one pattern for a value. The one of the type that this is made from is kept.');
      else limits.set('pattern', p);
    }
    for (const x of own) {
      const k = x.local;
      if (k === 'length' || k === 'minLength' || k === 'maxLength') {
        if (builtin !== 'string' || list) { lost(x, `"${k}" ${list ? 'counts the entries of a list' : 'does not count characters'} here, which UDM cannot say`); continue; }
        const v = read(x, 'integer') as number | undefined;
        if (v !== undefined) for (const to of k === 'length' ? ['minLength', 'maxLength'] : [k]) stricter(to, v);
      } else if (/^(min|max)(In|Ex)clusive$/.test(k)) {
        if (!number) { lost(x, `UDM has "${k}" only for numbers`); continue; }
        const v = read(x) as number | undefined, low = k.startsWith('min'), to = low ? 'minimum' : 'maximum';
        if (v === undefined) continue;
        if (k.endsWith('Inclusive')) stricter(to, v);
        else if (builtin === 'integer') { const n = nextWhole(v, low); if (n === undefined) this.say(x, f, w, 'approximated', 'number', `The whole number after ${v} is too long for an exact number here`); stricter(to, n ?? v); }
        else if (this.reading > 4) stricter(low ? 'exclusiveMinimum' : 'exclusiveMaximum', v);
        else { stricter(to, v); if (limits.get(to) === v) this.say(x, f, w, 'approximated', 'exclusive', `It has to be ${low ? 'more' : 'less'} than ${v}. UDM also allows ${v}.`); }
      } else if (k === 'whiteSpace') lost(x, 'UDM does not say what happens to spaces', false);
      else if (this.reading > 4 && (k === 'totalDigits' || k === 'fractionDigits')) {
        if (builtin !== 'integer' && builtin !== 'decimal') { lost(x, `UDM has "${k}" only for exact numbers`); continue; }
        const v = read(x, 'integer') as number | undefined;
        if (v === undefined) continue;
        if (v < (k === 'totalDigits' ? 1 : 0)) lost(x, `The value "${v}" of "${k}" is not possible`);
        // A whole number never has digits after the point.
        else if (builtin === 'decimal' || k === 'totalDigits') stricter(k, v);
      } else if (k === 'totalDigits' || k === 'fractionDigits') lost(x, `UDM cannot say how many digits a number has ("${k}")`);
      else if (k === 'explicitTimezone' || k === 'assertion') lost(x, `UDM cannot say "${k}"`);
    }
    const [low, high] = [limits.get('minimum') as number | undefined, limits.get('maximum') as number | undefined], [short, long] = [limits.get('minLength') as number | undefined, limits.get('maxLength') as number | undefined];
    if (nothingBetween(boundOf(limits, true), boundOf(limits, false)) || (low ?? -Infinity) > (high ?? Infinity) || (short ?? 0) > (long ?? Infinity)) throw new Blocked('contradiction', 'Its limits contradict each other, so nothing is allowed');
    return limits.size === base.limits.size && [...limits].every(([k, v]) => base.limits.get(k) === v) ? base : { builtin, limits, list };
  }

  // ---- what is in a type ----

  private derivation(n: Node): Node | undefined { const c = child(n, 'simpleContent', 'complexContent'); return c && child(c, 'extension', 'restriction'); }

  private complex(n: Node, f: File, w: Where, c?: Component): Type {
    const later = c ? this.variants(c) : [], isAbstract = (n: Node) => valueOf(n.attrs.abstract ?? 'false', 'boolean')?.value === true;
    let g: Group;
    if (isAbstract(n)) {
      const real = later.filter(v => !isAbstract(v.node));
      if (!real.length) throw new Blocked('abstract', 'It is abstract, and the files have no type that can take its place');
      g = this.merge(real.map(v => this.loose(this.shape(v.node, v.file, w, v))), undefined);
      if (real.length > 20 && !g.fields.some(x => x.min)) throw new Blocked('too-many-alternatives', `${real.length} types can take its place, and they have no field in common that is always there`);
      this.say(n, f, w, 'approximated', 'abstract', `It is abstract. One of these takes its place ("xsi:type"): ${real.map(v => v.local).join(', ')}. Their fields are in one object, and what only one of them requires is optional.`);
    } else {
      g = this.shape(n, f, w, c);
      if (later.length) this.say(n, f, w, 'lost', 'derived', 'A type that is made from it can take its place ("xsi:type"). Here, it only has its own fields.');
    }
    return { object: this.object(g, w) };
  }
  /** All types that are made from one, over any number of steps. */
  private variants(c: Component, all = new Set<Component>()): Component[] { for (const d of this.derived.get(c) ?? []) if (!all.has(d)) { all.add(d); this.variants(d, all); } return [...all]; }

  private shape(n: Node, f: File, w: Where, self: unknown = n): Shape { return this.inside(self, `"${n.attrs.name ?? w.label}"`, () => this.shapeOf(n, f, w)); }
  private shapeOf(n: Node, f: File, w: Where): Shape {
    const look = this.look(n, f, w, ['name', 'abstract', 'mixed', '<simpleContent>', '<complexContent>', ...[...PARTICLES, ...ATTRIBUTES].map(k => `<${k}>`)], Boolean(n.attrs.name));
    for (const k of RULED) look.note(k, 'lost', 'derivation', `UDM cannot say "${k}": which other types can take its place`, false);
    look.skip('defaultAttributesApply');
    const mixed = (n: Node) => valueOf(n.attrs.mixed ?? 'false', 'boolean')?.value === true, content = child(n, 'simpleContent', 'complexContent'), by = this.derivation(n);
    if (!content) return this.finish({ ...this.particle(n, f, w), mixed: mixed(n) }, this.attributes(n, f, w), n, f, w);
    if (!by) throw new Blocked('not-a-schema', `"${content.local}" says nothing`);
    this.look(content, f, w, ['mixed', '<extension>', '<restriction>']);
    if (by.attrs.base === undefined) throw new Blocked('not-a-schema', 'It does not say which type it starts from');
    const q = this.schema.name(by.attrs.base, by, f), base = q.uri === XSD ? undefined : this.schema.find('type', q), below = base && isXs(base.node, 'complexType') ? this.shape(base.node, base.file, { ...w, label: base.local, udm: undefined }, base) : undefined, restricts = isXs(by, 'restriction');
    if (below) this.say(by, f, w, 'lost', 'copied', `What "${base!.local}" says is copied here`, false);
    const attributes = this.attributes(by, f, w, below?.fields.filter(x => x.role === 'attribute'));
    if (isXs(content, 'simpleContent')) {
      const known = ['base', '<simpleType>', ...ATTRIBUTES.map(k => `<${k}>`)];
      // The text between elements has no type. So a type of only a text cannot start from it, unless it says which one it has.
      if (below && (below.mixed || !below.fields.some(x => x.role === 'text')) && !(restricts && child(by, 'simpleType'))) throw new Blocked('not-a-schema', `"${by.attrs.base}" has no text with a type. A type with only a text can be made from it only with a <simpleType> that says what the text is`);
      const start = (w: Where): Simple => below ? this.textOf(base!, w) : this.named(by.attrs.base, by, f, w), inner = child(by, 'simpleType');
      const simple = (w: Where): Simple => restricts ? this.facets(inner ? this.simple(inner, f, w) : start(w), by, f, w, known) : start(w);
      if (!restricts) this.look(by, f, w, known);
      return { fields: [...attributes, { role: 'text', name: 'value', uri: '', min: 1, max: 1, node: by, file: f, simple: w => this.value(simple(w), w) }], choices: [], mixed: false };
    }
    this.look(by, f, w, ['base', ...[...PARTICLES, ...ATTRIBUTES].map(k => `<${k}>`)]);
    if (q.uri === XSD && q.local !== 'anyType') throw new Blocked('not-a-schema', `"${by.attrs.base}" has only a text, so nothing can be added in this way`);
    if (base && !below) throw new Blocked('not-a-schema', `"${by.attrs.base}" is a simple type`);
    if (below?.fields.some(x => x.role === 'text' && !below.mixed)) throw new Blocked('not-yet', `"${by.attrs.base}" has a text, and this type has elements`);
    // A restriction says all of its elements again, an extension only what is new.
    const now = this.particle(by, f, w), before: Group = restricts || !below ? { fields: [], choices: [] } : { fields: below.fields.filter(x => x.role === 'element'), choices: below.choices };
    const m = mixed(n) || mixed(content) || (!restricts && Boolean(below?.mixed));
    return this.finish({ ...this.join([before, now], by, f, w), mixed: m }, attributes, n, f, w);
  }
  /** The text of a type that has attributes too. */
  private textOf(c: Component, w: Where): Simple {
    const by = this.derivation(c.node)!, q = this.schema.name(by.attrs.base, by, c.file), base = q.uri === XSD ? undefined : this.schema.find('type', q), inner = child(by, 'simpleType');
    const start = inner ? this.simple(inner, c.file, w) : base && isXs(base.node, 'complexType') ? this.inside(base.node, `"${base.local}"`, () => this.textOf(base, w)) : this.named(by.attrs.base, by, c.file, w);
    return isXs(by, 'restriction') ? this.facets(start, by, c.file, w, ['base', '<simpleType>', ...ATTRIBUTES.map(k => `<${k}>`)]) : start;
  }
  private finish(g: Shape, attributes: Field[], n: Node, f: File, w: Where): Shape {
    if (g.mixed) this.say(n, f, w, 'approximated', 'mixed', 'It can have text between its elements. Here this is one text, without its places.');
    return { ...g, fields: [...attributes, ...g.fields, ...g.mixed ? [{ role: 'text' as const, name: 'text', uri: '', min: 0, max: 1, node: n, file: f, simple: () => ({ builtin: 'string' }) }] : []] };
  }

  private attributes(n: Node, f: File, w: Where, before: Field[] = []): Field[] {
    let out = [...before];
    for (const x of n.nodes) {
      if (isXs(x, 'anyAttribute')) { this.look(x, f, w, ['namespace', 'processContents', 'notNamespace', 'notQName']); this.say(x, f, w, 'lost', 'any-attribute', 'It can have other attributes with any name. Their type is not known, so UDM does not describe them.'); }
      if (isXs(x, 'attributeGroup')) {
        this.look(x, f, w, ['ref']);
        const g = this.find('attributeGroup', x.attrs.ref ?? '', x, f);
        this.look(g.node, g.file, { label: g.local, udm: undefined }, ['name', ...ATTRIBUTES.map(k => `<${k}>`)]);
        this.say(x, f, w, 'lost', 'copied', `What "${g.local}" says is copied here`, false);
        out = this.inside(g, `"${g.local}"`, () => this.attributes(g.node, g.file, w, out));
      }
      if (!isXs(x, 'attribute')) continue;
      const { ref, use = 'optional' } = x.attrs, q = ref === undefined ? undefined : this.schema.name(ref, x, f), base = { role: 'attribute' as const, min: use === 'required' ? 1 : 0, max: 1, node: x, file: f };
      const own: Field = !q ? { ...base, name: x.attrs.name, uri: '' } : q.uri === XML_NS ? { ...base, name: `xml:${q.local}`, uri: q.uri, fixed: { builtin: 'string' } } : { ...base, name: q.local, uri: q.uri };
      if (!own.name) throw new Blocked('not-a-schema', 'An attribute has no name');
      const there = out.findIndex(o => same(o, own));
      if (use === 'prohibited') { if (there >= 0) out.splice(there, 1); this.look(x, f, w, Object.keys(x.attrs)); } else if (there >= 0) out[there] = own; else out.push(own);
    }
    return out;
  }

  // ---- elements, and how often they occur ----

  /** The elements in a type or a group. */
  private particle(n: Node, f: File, w: Where): Group {
    const p = n.nodes.filter(x => isXs(x, ...PARTICLES));
    if (p.length > 1) throw new Blocked('not-a-schema', 'It has more than one list of elements');
    return p[0] ? this.group(p[0], f, w) : { fields: [], choices: [] };
  }
  private occurs(n: Node): [number, number] {
    const { minOccurs: a = '1', maxOccurs: b = '1' } = n.attrs, min = valueOf(a, 'integer')?.value as number | undefined, max = b.trim() === 'unbounded' ? Infinity : valueOf(b, 'integer')?.value as number | undefined;
    if (min === undefined || max === undefined || min < 0 || max < min) throw new Blocked('not-a-schema', `It cannot occur from "${a}" to "${b}" times`);
    return [min, max];
  }
  private group(n: Node, f: File, w: Where): Group {
    if (n.pointer.length > LIMITS.nesting * 10) throw new Blocked('too-deep', 'This is nested too deep');
    const [min, max] = this.occurs(n), g = max === 0 ? { fields: [], choices: [] } : this.once(n, f, w);
    if (max === 0) this.look(n, f, w, Object.keys(n.attrs).concat(n.nodes.map(x => `<${x.local}>`)));
    return this.repeat(g, min, max, n, f, w);
  }
  private once(n: Node, f: File, w: Where): Group {
    if (isXs(n, 'any')) {
      this.look(n, f, w, [...OCCURS, 'namespace', 'processContents', 'notNamespace', 'notQName']);
      this.say(n, f, w, 'lost', 'any', 'It can have other elements with any name. Their type is not known, so UDM does not describe them.');
      return { fields: [], choices: [] };
    }
    if (isXs(n, 'group')) {
      this.look(n, f, w, ['ref', ...OCCURS]);
      const g = this.find('group', n.attrs.ref ?? '', n, f);
      this.look(g.node, g.file, { label: g.local, udm: undefined }, ['name', ...PARTICLES.map(k => `<${k}>`)]);
      this.say(n, f, w, 'lost', 'copied', `What "${g.local}" says is copied here`, false);
      return this.inside(g, `"${g.local}"`, () => this.particle(g.node, g.file, w));
    }
    if (isXs(n, 'element')) {
      const { ref, name } = n.attrs, one = (name: string, uri: string, node = n, file = f): Group => ({ fields: [{ nr: ++this.count, role: 'element', name, uri, min: 1, max: 1, node, file }], choices: [] });
      if (ref === undefined) { if (!name) throw new Blocked('not-a-schema', 'An element has no name'); return one(name, (n.attrs.form ?? f.root.attrs.elementFormDefault) === 'qualified' ? f.uri : ''); }
      const head = this.find('element', ref, n, f), can = (c: Component) => valueOf(c.node.attrs.abstract ?? 'false', 'boolean')?.value !== true, instead = this.instead(head), options = [head, ...instead].filter(can);
      if (!options.length) throw new Blocked('abstract', `"${head.local}" is abstract, and the files have no element that can take its place`);
      if (options.length === 1 && options[0] === head) return one(head.local, head.uri);
      this.look(n, f, w, ['ref', ...OCCURS]);
      this.say(n, f, w, 'approximated', 'substitution', `Another element can take the place of "${head.local}". There is a field for each one in the files: ${options.map(o => o.local).join(', ')}. Other files could add more.`);
      return this.either(options.map(o => one(o.local, o.uri, o.node, o.file)), n, f, w, options.map(o => o.local));
    }
    this.look(n, f, w, [...OCCURS, ...PARTICLES.map(k => `<${k}>`)]);
    const each = n.nodes.filter(x => isXs(x, ...PARTICLES));
    if (isXs(n, 'choice')) {
      // An alternative that can never occur is none.
      const left = each.filter(x => this.occurs(x)[1] > 0), key = `${f.place}#${n.pointer}`, pick = this.picked[key], titles = left.map(x => names(mentioned(x).map(name => ({ name }))) || 'nothing');
      if (pick !== undefined && left[pick]) {
        this.say(n, f, w, 'approximated', 'one-alternative', `Only the alternative "${titles[pick]}" was taken over`, true, { key, options: titles, picked: pick });
        return this.group(left[pick], f, w);
      }
      return this.either(left.map(x => this.group(x, f, w)), n, f, w, titles, key);
    }
    const g = this.join(each.map(x => this.group(x, f, w)), n, f, w);
    if (isXs(n, 'sequence') && each.length > 1) this.ordered.set(f.place, [...this.ordered.get(f.place) ?? [], this.at(n, f, w)]);
    return g;
  }
  private instead(head: Component, all = new Set<Component>()): Component[] { for (const m of this.members.get(head) ?? []) if (!all.has(m) && m !== head) { all.add(m); this.instead(m, all); } return [...all]; }

  /** One after the other. */
  private join(groups: Group[], n: Node, f: File, w: Where): Group {
    let out: Group = { fields: [], choices: [] };
    for (let g of groups) {
      const twice = all(g).filter(x => all(out).some(o => same(o, x)));
      // A field that is there several times cannot be in a choice too.
      if (twice.length) {
        const alone = ({ fields, choices }: Group): Group => {
          const no = choices.filter(c => c.options.flat().some(x => twice.some(t => same(t, x))));
          for (const c of no) this.say(n, f, w, 'approximated', 'choice-and-field', `${names(twice)} is in a choice, and somewhere else too. The choice between ${names(c.options.flat())} is not kept.`);
          return { fields: [...fields, ...no.flatMap(c => c.options.flat()).map(x => ({ ...x, min: 0 }))], choices: choices.filter(c => !no.includes(c)) };
        };
        out = alone(out); g = alone(g);
      }
      for (const x of g.fields) {
        const there = out.fields.findIndex(o => same(o, x));
        if (there < 0) { out.fields.push(x); continue; }
        const o = out.fields[there];
        this.say(n, f, w, 'approximated', 'several-times', `"${x.name}" is there several times. Here it is one list, so its place between the other elements is not kept.`, false);
        out.fields[there] = { ...this.together([o, x]), min: o.min + x.min, max: o.max + x.max };
      }
      out.choices.push(...g.choices);
    }
    return out;
  }
  /** The same field with several descriptions. */
  private together(fs: Field[], choice?: Alternatives): Field {
    const each = fs.flatMap(x => x.versions ?? [x]), different = each.filter((x, i) => !each.slice(0, i).some(y => y.node === x.node || (x.file === y.file && equal({ ...x.node, attrs: { ...x.node.attrs, minOccurs: '', maxOccurs: '', use: '' } }, { ...y.node, attrs: { ...y.node.attrs, minOccurs: '', maxOccurs: '', use: '' } }))));
    return { ...fs[0], also: fs.flatMap((x, i) => [...i ? [{ node: x.node, file: x.file }] : [], ...x.also ?? []]), versions: different.length > 1 ? different : undefined, choice: choice ?? fs.find(x => x.choice)?.choice };
  }
  /** Fields without the choices between them. */
  private loose(g: Group): Group { return { fields: [...g.fields, ...g.choices.flatMap(c => c.options.flat()).map(x => ({ ...x, min: 0 }))], choices: [] }; }
  /** The fields of several alternatives in one object. Only what all of them require is required. */
  private merge(groups: Group[], choice?: Alternatives): Group {
    const fields: Field[] = [];
    for (const x of groups.flatMap(g => g.fields)) {
      if (fields.some(o => same(o, x))) continue;
      const each = groups.map(g => g.fields.find(o => same(o, x))), there = each.filter(o => o !== undefined);
      fields.push({ ...this.together(there, choice), min: there.length < each.length ? 0 : Math.min(...there.map(o => o.min)), max: Math.max(...there.map(o => o.max)) });
    }
    return { fields, choices: [] };
  }

  /** Exactly one of them. */
  private either(groups: Group[], n: Node, f: File, w: Where, titles: string[], key?: string): Group {
    let empty = false;
    const options: Field[][] = [], choice = key === undefined ? undefined : { key, options: titles };
    for (const g of groups) {
      if (canBeEmpty(g)) empty = true;
      // A choice in a choice is one longer choice.
      if (!g.fields.length && g.choices.length === 1) { options.push(...g.choices[0].options); continue; }
      if (g.choices.length) this.say(n, f, w, 'approximated', 'choice-inside', `One of the alternatives has a choice of its own: ${names(g.choices.flatMap(c => c.options.flat()))}. UDM only says which fields there are.`);
      const { fields } = this.loose(g);
      if (fields.length) options.push(fields);
    }
    if (!options.length) return { fields: [], choices: [] };
    const every = options.flat(), shared = every.filter((x, i) => every.some((y, j) => i !== j && same(x, y)));
    const common: Field[] = [];
    if (shared.length) {
      // What all alternatives have in the same way is not part of the choice.
      for (const x of options[0]) { const each = options.map(o => o.find(y => same(x, y))); if (!empty && each.every(y => y && y.min === x.min && y.max === x.max && y.min > 0) && !this.together(each as Field[]).versions) common.push({ ...x, also: this.together(each as Field[]).also }); }
      const left = options.map(o => o.filter(x => !common.some(c => same(c, x))));
      if (left.flat().some((x, i, a) => a.some((y, j) => i !== j && same(x, y)))) {
        this.say(n, f, w, 'approximated', 'choice', `One of these is there: ${titles.join('; ')}. Their fields are in one object, and what only one of them requires is optional.`);
        const g = this.merge([...options.map(fields => ({ fields, choices: [] })), ...empty ? [{ fields: [], choices: [] }] : []], choice);
        if (options.length > 20 && !g.fields.some(x => options.every(o => o.some(y => same(x, y))))) throw new Blocked('too-many-alternatives', `These are ${options.length} alternatives without a common field. One object with all of them would only be a list of unrelated fields.`, choice);
        return g;
      }
      if (left.some(o => !o.some(x => x.min))) empty = true;
      options.splice(0, options.length, ...left.filter(o => o.length));
    }
    if (!options.length) return { fields: common, choices: [] };
    if (options.length > 1) return { fields: common, choices: [{ required: !empty, options }] };
    const only: Group = { fields: options[0], choices: [] };
    const g = empty ? this.repeat(only, 0, 1, n, f, w) : only;
    return { fields: [...common, ...g.fields], choices: g.choices };
  }

  /** The whole of it between min and max times. */
  private repeat(g: Group, min: number, max: number, n: Node, f: File, w: Where): Group {
    if ((min === 1 && max === 1) || !all(g).length) return g;
    const times = (a: number, b: number) => a === 0 || b === 0 ? 0 : a * b, say = (code: string, text: string) => this.say(n, f, w, 'approximated', code, text);
    if (g.fields.length === 1 && !g.choices.length) {
      const [x] = g.fields, k = Math.max(min, 1);
      // Three pairs are six, but four or five are possible in a list from two to six.
      if (max > min && ((!min && x.min > 1) || (max > k && (k + 1) * x.min > times(k, x.max) + 1))) say('steps', `"${x.name}" can only be there in certain numbers. UDM only says the lowest and the highest.`);
      return { fields: [{ ...x, min: times(min, x.min), max: times(max, x.max) }], choices: [] };
    }
    if (max === 1) {
      if (canBeEmpty(g)) return g;
      if (!g.fields.length && g.choices.length === 1) return { fields: [], choices: [{ ...g.choices[0], required: false }] };
      say('together', `These are there together, or not at all: ${names(all(g))}. Here each of them is optional.`);
      return { fields: g.fields.map(x => ({ ...x, min: 0 })), choices: g.choices.map(c => ({ ...c, required: false })) };
    }
    say('repeats', `This repeats as a whole: ${names(all(g))}. Here each of them is a list of its own, so it is not kept which entries belong together.`);
    return { fields: [...g.fields.map(x => ({ ...x, min: times(min, x.min), max: times(max, x.max) })), ...g.choices.flatMap(c => c.options.flat()).map(x => ({ ...x, min: 0, max: times(max, x.max) }))], choices: [] };
  }

  // ---- objects ----

  private object(g: Group, w: Where): ObjectType {
    if (w.depth >= LIMITS.depth) throw new Blocked('too-deep', `Types are inside each other more than ${LIMITS.depth} levels deep`);
    const elements: Element[] = [], ids = new Map<Field, string>(), rank = (x: Field) => x.role === 'attribute' ? 0 : x.role === 'text' ? 2 : 1, fields = all(g).sort((a, b) => rank(a) - rank(b) || (a.nr ?? 0) - (b.nr ?? 0));
    for (const x of fields) {
      this.report.field();
      const twice = fields.slice(0, fields.indexOf(x)).filter(y => y.name === x.name && y.role === x.role).length, own = step(`${x.role === 'attribute' ? '@' : ''}${x.name}${twice ? ` ${twice + 1}` : ''}`);
      const label = `${w.label} / ${x.name}`, path = w.path + own, id = `el ${path}`, udm = { definition: w.holder, element: id };
      const e: Element = { id, name: x.name, role: x.role, required: x.min > 0, nullable: false, type: { builtin: 'any' } }, inner: Where = { label, path, holder: `def ${path}`, udm, depth: w.depth + 1 };
      elements.push(e); ids.set(x, id);
      const places = [x, ...x.also ?? []], at = (inner: boolean) => places.map(p => ({ file: p.file.place, pointer: ((inner && child(p.node, 'complexType', 'simpleType')) || p.node).pointer }));
      this.origins.link(id, at(false));
      // A definition without a name belongs to this place. That it is a list is said at the element.
      this.origins.link(inner.holder, at(x.max <= 1)); this.origins.link(`${inner.holder} item`, at(true));
      this.report.preserved++;
      if (twice) this.say(x.node, x.file, inner, 'approximated', 'same-field', `There is another "${x.name}" in another namespace. UDM does not keep namespaces, so both have the same name.`);
      this.report.attempt(this.at(x.node, x.file, inner), () => { this.fill(e, x, inner); });
    }
    const composition = g.choices.map(c => ({ kind: 'oneOf', required: c.required, options: c.options.map(o => o.map(x => ids.get(x)!)) }));
    return { elements, ...composition.length && { composition } };
  }

  private fill(e: Element, x: Field, w: Where) {
    const { node: n, file: f } = x, list = x.max > 1;
    if (x.simple) { e.type = x.simple(w); return; }
    // The description, default and null of a global element count where it is used.
    const ref = n.attrs.ref !== undefined && !x.fixed ? this.find(x.role as 'element' | 'attribute', n.attrs.ref, n, f) : undefined, target = ref?.node ?? n, from = ref?.file ?? f;
    if (x.role === 'attribute') { for (const y of new Set([n, target])) this.look(y, f, w, ['name', 'ref', 'type', 'use', 'default', 'fixed', 'form', 'targetNamespace', '<simpleType>', 'inheritable'], true); } else for (const y of new Set([n, target])) this.element(y, y === n ? f : from, w);
    const text = this.words(n) ?? (ref && this.words(target));
    if (text !== undefined) e.description = text;
    e.nullable = valueOf(target.attrs.nillable ?? 'false', 'boolean')?.value === true;
    let inner = w, id = '', holder: Definition | undefined;
    if (list) {
      id = w.holder; inner = { ...w, path: `${w.path} item`, holder: `def ${w.path} item` };
      this.definitions.push({ id, type: { array: { items: { builtin: 'any' }, ...x.min > 0 && { minItems: x.min }, ...x.max < Infinity && { maxItems: x.max } } } });
      holder = this.definitions.at(-1)!;
      if (e.nullable && this.reading > 3 && holder && 'array' in holder.type) { e.nullable = false; holder.type.array.nullableItems = true; } else if (e.nullable) { e.nullable = false; this.say(n, f, w, 'lost', 'null-in-list', 'The entries of the list can be null. UDM can only say this about a field.'); }
    }
    const fixed = n.attrs.fixed ?? target.attrs.fixed, preset = n.attrs.default ?? target.attrs.default;
    let type = x.fixed ?? (x.versions ? this.several(x, inner) : fixed !== undefined ? this.constant(fixed, target, from, inner, x) : undefined);
    if (!type) type = ref && child(target, 'complexType', 'simpleType') ? { ref: { definition: this.definition(ref) } } : this.contentOf(target, from, inner);
    if (holder && 'array' in holder.type) { holder.type.array.items = type; e.type = { ref: { definition: id } }; } else e.type = type;
    if (preset !== undefined) {
      if (list) this.say(n, f, w, 'lost', 'type-default', 'UDM has a default only for a field', false);
      else this.defaults.push({ element: e, raw: preset, place: this.at(n, f, w), node: n });
      if (x.role === 'element' && list) this.emptyDefault(this.at(n, f, w), false);
    }
  }
  /** The simple value of an element or attribute. Nothing if it is not simple. */
  private simpleOf(n: Node, f: File, w: Where): Simple | undefined {
    const inner = child(n, 'simpleType', 'complexType'), { type } = n.attrs;
    if (type !== undefined) { const q = this.schema.name(type, n, f); return q.uri === XSD || isXs(this.schema.find('type', q).node, 'simpleType') ? this.named(type, n, f, w) : undefined; }
    return inner ? isXs(inner, 'simpleType') ? this.simple(inner, f, w) : undefined : { builtin: 'any', limits: new Map() };
  }
  /** Only one value is allowed. */
  private constant(raw: string, n: Node, f: File, w: Where, x: Field): Type | undefined {
    const s = this.simpleOf(n, f, w), v = s && s.builtin !== 'any' ? valueOf(raw, s.builtin) : undefined;
    if (!v) { this.say(n, f, w, 'lost', 'fixed', `It always has the value "${raw}". This cannot be kept for its type.`); return undefined; }
    if (v.inexact) this.say(n, f, w, 'approximated', 'number', `${raw} is too long for an exact number here`);
    if (x.role === 'element' || !x.min) this.say(n, f, w, 'approximated', 'fixed', `It always has the value "${raw}", also if it is ${x.role === 'element' ? 'empty' : 'left out'}. UDM only says that no other value is allowed.`);
    return this.own({ builtin: s!.builtin }, new Map([['enum', [v.value]]]), w.holder);
  }
  /** A field that has different types in the alternatives. */
  private several(x: Field, w: Where): Type {
    const each = x.versions!.map(v => {
      const ref = v.node.attrs.ref === undefined ? undefined : this.find(v.role as 'element' | 'attribute', v.node.attrs.ref, v.node, v.file);
      if (v !== x.versions![0]) { if (v.role === 'element') this.element(v.node, v.file, w); else this.look(v.node, v.file, w, Object.keys(v.node.attrs).concat('<simpleType>')); }
      return this.simpleOf(ref?.node ?? v.node, ref?.file ?? v.file, w);
    });
    // The same type with another description, or another default.
    const type = (v: Field) => v.node.attrs.type !== undefined && ((q = this.schema.name(v.node.attrs.type, v.node, v.file)) => `${q.uri} ${q.local}`)(), [first] = x.versions!;
    if (type(first) && x.versions!.every(v => type(v) === type(first))) return this.use(first.node.attrs.type, first.node, first.file, w);
    if (each.some(s => !s)) throw new Blocked('several-kinds', `"${x.name}" has another type in each alternative, and not all of them are simple values. A mapping could not say which of them it fills.`, x.choice);
    return this.value(this.oneOf(each as Simple[], x.node, x.file, w, 'types'), w);
  }

  /** An empty element is then allowed, even if its type is not a text. */
  private emptyDefault(place: Place, significant: boolean) {
    this.report.note({ outcome: 'approximated', code: 'empty-default', text: `In XML, the default of an element is used if the element is empty, not if it is missing${significant ? '. UDM does not say that it can be empty.' : ''}`, significant, ...place });
  }
  /** The type can lead to another definition, so this comes last. */
  private checkDefaults() {
    const all = new Map(this.definitions.map(d => [d.id, d]));
    for (const { element: e, raw, place } of this.defaults) {
      let t = e.type;
      const values: unknown[][] = [], seen = new Set<string>();
      let limited = false;
      while ('ref' in t && !seen.has(t.ref.definition)) { seen.add(t.ref.definition); const d = all.get(t.ref.definition)!; limited ||= Boolean(d.constraints?.length); values.push(...(d.constraints ?? []).filter(c => c.kind === 'enum').map(c => c.value as unknown[])); t = d.type; }
      // Of several types, the first one that it fits counts.
      if ('union' in t) for (const o of t.union.options) {
        let x = o.type;
        const own: unknown[][] = [];
        while ('ref' in x && !seen.has(x.ref.definition)) { seen.add(x.ref.definition); const d = all.get(x.ref.definition)!; own.push(...(d.constraints ?? []).filter(c => c.kind === 'enum').map(c => c.value as unknown[])); x = d.type; }
        const v = 'builtin' in x && x.builtin !== 'any' ? valueOf(raw, x.builtin) : undefined;
        if (v && own.every(l => l.includes(v.value))) { t = x; values.push(...own); break; }
      }
      if (e.role === 'element') this.emptyDefault(place, 'builtin' in t && (t.builtin !== 'string' || limited));
      const v = 'builtin' in t && t.builtin !== 'any' ? valueOf(raw, t.builtin) : undefined;
      if (v && values.every(l => l.includes(v.value))) { e.default = v.value; this.report.preserved++; } else this.report.note({ outcome: 'lost', code: 'default', text: `The default "${raw.slice(0, 60)}" does not fit, or is no simple value`, significant: false, ...place });
    }
  }
}
