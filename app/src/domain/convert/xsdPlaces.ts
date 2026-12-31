import { Blocked } from './report';
import type { Sources } from './sources';
import { XML_NS, type Node } from './xml';
import { Schema, type File, type Kind } from './xsd';
import { pathOf, type Step, type Way } from './xsdPaths';
import { BUILT_IN, XSD } from './xsdTypes';

// Who uses what in an XSD, over all of its files. It is made from the originals each time and never stored, and it is
// no model of the data: it only knows places in the files, and what one of them has to do with another.
//
// Two rules: something is known by its place, never by its name, because two things can have the same name. And what
// cannot be followed is said ("unclear"), because a change that breaks it would not be noticed by anybody.

export type What = 'element' | 'attribute' | 'complexType' | 'simpleType' | 'group' | 'attributeGroup' | 'notation' | 'key' | 'keyref' | 'unique';
export interface Name { uri: string; local: string }
export interface Place { file: string; pointer: string }
/** Something that a file declares. A file that counts for several namespaces declares it once for each of them. */
export interface Declaration extends Place { id: string; what: What; /** With the namespace that it has in a message. */ name?: Name; global: boolean; /** The declaration around it. */ in?: Declaration; node: Node; source: File }
export type How = 'type' | 'ref' | 'extends' | 'restricts' | 'item' | 'member' | 'substitutes' | 'refers';
/** A name in a file that means a declaration. "index" is the word in a list of names. */
export interface Use extends Place {
  how: How; from: Declaration; attribute: string; index: number; /** As it is written, with its prefix. */ written: string; name?: Name; node: Node;
  /** "built-in" is a part of XSD or XML itself. */ state: 'known' | 'built-in' | 'missing' | 'ambiguous' | 'invalid';
  to?: Declaration; why?: string; /** The file does not import the namespace, so other programs can refuse this. */ notImported?: true;
}
export type Doubt = 'missing-file' | 'unread-file' | 'reference' | 'path' | 'condition' | 'addition' | 'value' | 'unsupported' | 'circle';
/** Something that can have to do with other places, and nobody can say it for certain. */
export interface Unclear extends Place { kind: Doubt; text: string; /** All words that could be names. */ words?: Set<string>; /** It concerns what is in this. Without this and without words, it can concern everything. */ within?: Declaration; /** Only what is directly in it. */ near?: true }

export interface PathStep extends Step { meaning?: Name; /** What it leads to. */ leads: Declaration[]; /** The same, but only for messages with "xsi:type". */ perhaps: Declaration[] }
export interface Path extends Place { /** The alternative in the text. */ way: number; text: string; deep: boolean; steps: PathStep[]; /** It can also lead to elements that no file describes, because of "xs:any". */ open: boolean; unclear: string[] }
export interface Constraint { rule: Declaration; host: Declaration; /** For a keyref. */ refers?: Use; selector: Path[]; /** For each field, its alternatives. */ fields: Path[][]; unclear: string[] }

/** What can be in an element: its own content, over groups and base types. */
interface Content { elements: Declaration[]; attributes: Declaration[]; any: Node[]; unknown: string[] }
/** One step of how a value is limited, the last one first. */
export interface Limits extends Place { node: Node; facets: Node[]; of?: Declaration }
export interface Affected {
  /** Names in the files that mean it. */ uses: Use[];
  /** Steps in the paths of keys that lead to it. "others" are led to by the same step, so another name there would lose them. */ steps: { rule: Constraint; path: Path; step: PathStep; others: Declaration[] }[];
  /** Has the same name in the same content, so XSD wants the same type for it. */ twins: Declaration[];
  /** Says it again in a restriction, or is what this one restricts. */ restated: Declaration[];
  /** What a message can start with that contains it. "perhaps": only with "xsi:type". */ roots: Declaration[]; perhaps: Declaration[];
  /** An "xs:any" that allows it. */ wildcards: Place[];
  unclear: Unclear[];
}

/** A place as one text. The pointers of XML have no "#", and the name of a file can. */
export const keyAt = (p: Place) => `${p.file}#${p.pointer}`;
export const placeAt = (key: string): Place => { const i = key.lastIndexOf('#'); return { file: key.slice(0, i), pointer: key.slice(i + 1) }; };

export const isXs = (n: Node, ...names: string[]) => n.uri === XSD && (!names.length || names.includes(n.local));
export const child = (n: Node, ...names: string[]) => n.nodes.find(x => isXs(x, ...names));
const DECLARES = new Set<string>(['element', 'attribute', 'complexType', 'simpleType', 'group', 'attributeGroup', 'notation', 'key', 'keyref', 'unique']);
const PARTICLES = ['element', 'group', 'sequence', 'choice', 'all', 'any'];
const NOT_FACETS = ['annotation', 'simpleType', 'attribute', 'attributeGroup', 'anyAttribute'];
/** Not a part of XSD 1.0, or something that changes other files. */
const UNSUPPORTED: Record<string, string> = { redefine: 'changes types of another file', override: 'changes types of another file', openContent: 'allows elements that are described somewhere else', defaultOpenContent: 'allows elements that are described somewhere else' };
const words = (s: string) => new Set(s.match(/[\p{L}_][\p{L}\p{M}\p{N}._\u00B7-]*/gu) ?? []);
const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
const uniq = <T>(l: T[]) => [...new Set(l)];
export const sameName = (a?: Name, b?: Name) => a !== undefined && b !== undefined && a.uri === b.uri && a.local === b.local;

export class XsdPlaces {
  readonly schema: Schema;
  readonly declarations: Declaration[] = [];
  readonly uses: Use[] = [];
  readonly constraints: Constraint[] = [];
  readonly unclear: Unclear[] = [];
  private readonly byPlace = new Map<string, Declaration[]>();
  private readonly byNode = new Map<File, Map<Node, Declaration>>();
  private readonly usesTo = new Map<Declaration, Use[]>();
  private readonly usesAt = new Map<File, Map<Node, Use[]>>();
  private readonly wildcards: { node: Node; file: File }[] = [];
  private readonly contents = new Map<Declaration, Content>();
  private readonly making = new Set<Declaration>();
  private readonly twins = new Map<Declaration, Declaration[]>();
  private readonly restated = new Map<Declaration, Declaration[]>();
  private readonly stepsTo = new Map<Declaration, Affected['steps']>();

  constructor(sources: Sources) {
    this.schema = new Schema(sources);
    const { files, missing } = this.schema;
    for (const f of files) { this.byNode.set(f, new Map()); this.usesAt.set(f, new Map()); }
    for (const f of files) this.declare(f.root, f, undefined);
    for (const f of files) this.follow(f.root, f, undefined);
    for (const m of missing) this.unclear.push({ kind: 'missing-file', file: m.file, pointer: m.pointer, text: `A part of the schema is missing${m.uri ? ` ("${m.uri}")` : ''}, and it could use everything here. ${m.text}` });
    for (const f of files) if (f.uri === XSD || f.uri === XML_NS) this.unclear.push({ kind: 'unsupported', file: f.place, pointer: '', text: `This describes ${f.uri === XSD ? 'XSD' : 'XML'} itself. Its own names are not followed, because every schema has them.` });
    for (const f of sources.unused()) this.unclear.push({ kind: 'unread-file', file: f, pointer: '', text: `${f} was chosen, but the main file does not lead to it. It could use what is here.` });
    for (const u of this.uses) if (u.state !== 'known' && u.state !== 'built-in') this.unclear.push({ kind: 'reference', file: u.file, pointer: u.pointer, text: u.why!, words: words(u.written), within: u.from, near: true });
    for (const d of this.declarations) if (d.what === 'complexType') this.compare(d);
    for (const d of this.declarations) if (d.what === 'key' || d.what === 'keyref' || d.what === 'unique') this.constrain(d);
  }

  // ---- what is declared, and which names mean it ----

  private nameOf(n: Node, f: File, what: What, global: boolean): Name | undefined {
    const local = n.attrs.name?.trim();
    if (local === undefined) return undefined;
    if (global || (what !== 'element' && what !== 'attribute')) return { uri: f.uri, local };
    if (n.attrs.targetNamespace !== undefined) return { uri: n.attrs.targetNamespace, local };
    return { uri: (n.attrs.form ?? f.root.attrs[what === 'element' ? 'elementFormDefault' : 'attributeFormDefault'])?.trim() === 'qualified' ? f.uri : '', local };
  }
  private declare(n: Node, f: File, around: Declaration | undefined) {
    let inside = around;
    // A reference declares nothing: what is there is what it refers to.
    if (n.uri === XSD && DECLARES.has(n.local) && n.attrs.ref === undefined) {
      const what = n.local as What, global = !around, place = `${f.place}#${n.pointer}`, there = this.byPlace.get(place) ?? [], name = this.nameOf(n, f, what, global);
      inside = { id: there.length ? `${place} {${f.uri}}` : place, what, ...name && { name }, global, ...around && { in: around }, node: n, source: f, file: f.place, pointer: n.pointer };
      this.declarations.push(inside); push(this.byPlace, place, inside); this.byNode.get(f)!.set(n, inside);
    }
    if (isXs(n, 'annotation')) return;
    for (const c of n.nodes) this.declare(c, f, inside);
  }
  private find(how: How, name: Name): { state: Use['state']; to?: Declaration; why?: string } {
    const { uri, local } = name, kind: Kind = how === 'substitutes' ? 'element' : how === 'ref' ? 'element' : 'type';
    if (uri === XSD && kind === 'type' && (Object.hasOwn(BUILT_IN, local) || local === 'anyType')) return { state: 'built-in' };
    return this.component(kind, name);
  }
  private component(kind: Kind, name: Name): { state: Use['state']; to?: Declaration; why?: string } {
    if (name.uri === XML_NS) return { state: 'built-in' };
    try { const c = this.schema.find(kind, name); return { state: 'known', to: this.byNode.get(c.file)!.get(c.node)! }; } catch (e) {
      if (!(e instanceof Blocked)) throw e;
      return { state: e.code === 'same-name' ? 'ambiguous' : 'missing', why: e.message };
    }
  }
  private one(all: Declaration[], what: string, name: Name): { state: Use['state']; to?: Declaration; why?: string } {
    return all.length === 1 ? { state: 'known', to: all[0] } : all.length ? { state: 'ambiguous', why: `There are ${all.length} descriptions of the ${what} "${name.local}"` } : { state: 'missing', why: `Nothing describes the ${what} "${name.local}"` };
  }
  private use(how: How, from: Declaration, n: Node, f: File, attribute: string) {
    const all = (n.attrs[attribute] ?? '').split(/\s+/).filter(Boolean);
    if (how !== 'member' && all.length !== 1) all.splice(0, all.length, (n.attrs[attribute] ?? '').trim());
    all.forEach((written, index) => {
      let name: Name | undefined, found: { state: Use['state']; to?: Declaration; why?: string };
      if (!/^[^\s:]+(:[^\s:]+)?$/.test(written)) found = { state: 'invalid', why: `"${written}" is not a name` };
      else try {
        name = this.schema.name(written, n, f);
        const meant = name;
        found = how === 'refers' ? this.one(this.declarations.filter(d => (d.what === 'key' || d.what === 'unique') && sameName(d.name, meant)), 'key', meant)
          : how === 'ref' && !isXs(n, 'element') ? isXs(n, 'attribute', 'group', 'attributeGroup') ? this.component(n.local as Kind, meant) : this.one(this.declarations.filter(d => d.what === n.local && sameName(d.name, meant)), n.local, meant)
          : this.find(how, meant);
      } catch (e) { if (!(e instanceof Blocked)) throw e; found = { state: 'invalid', why: e.message }; }
      const wants = name && name.uri !== f.uri && name.uri !== XSD && name.uri !== XML_NS && !f.root.nodes.some(x => isXs(x, 'import') && (x.attrs.namespace ?? '') === name.uri);
      const u: Use = { how, from, file: f.place, pointer: n.pointer, attribute, index, written, node: n, ...name && { name }, ...found, ...wants && { notImported: true as const } };
      this.uses.push(u); push(this.usesAt.get(f)!, n, u);
      if (u.to) push(this.usesTo, u.to, u);
    });
  }
  private follow(n: Node, f: File, around: Declaration | undefined) {
    const own = this.byNode.get(f)!.get(n), holder = own ?? around, at = { file: f.place, pointer: n.pointer }, doubt = (kind: Doubt, text: string, more: Partial<Unclear> = {}) => this.unclear.push({ kind, text, ...at, ...more });
    if (n.uri !== XSD) return;
    for (const [k, v] of Object.entries(n.attrs)) if (k.startsWith('{') && !k.startsWith(`{${XML_NS}}`)) {
      if (k.startsWith('{http://www.w3.org/2007/XMLSchema-versioning}')) doubt('unsupported', 'It only counts for some versions of XSD', { within: holder });
      else if (/[\p{L}_]/u.test(v)) doubt('addition', `"${k.replace(/^\{[^}]*\}/, '')}" is an addition to the standard. It is not known if it means something here.`, { words: words(v) });
    }
    if (isXs(n, 'annotation')) { for (const a of n.nodes) if (isXs(a, 'appinfo')) this.appinfo(a, f); return; }
    if (Object.hasOwn(UNSUPPORTED, n.local)) doubt('unsupported', `"xs:${n.local}" ${UNSUPPORTED[n.local]}, which is not supported`, holder && { within: holder });
    if (isXs(n, 'schema') && n.attrs.defaultAttributes !== undefined) doubt('unsupported', '"defaultAttributes" adds attributes to every type, which is not supported');
    if (isXs(n, 'assert', 'assertion', 'alternative') && n.attrs.test !== undefined) doubt('condition', `"xs:${n.local}" has a condition that is not followed: ${n.attrs.test}`, { words: words(n.attrs.test) });
    if (isXs(n, 'any')) this.wildcards.push({ node: n, file: f });
    if (holder) {
      const has = (k: string) => n.attrs[k] !== undefined;
      if (isXs(n, 'element', 'attribute', 'alternative') && has('type')) this.use('type', holder, n, f, 'type');
      if (has('ref') && DECLARES.has(n.local)) this.use('ref', holder, n, f, 'ref');
      if (isXs(n, 'element') && has('substitutionGroup')) this.use('substitutes', holder, n, f, 'substitutionGroup');
      if (isXs(n, 'extension', 'restriction') && has('base')) this.use(n.local === 'extension' ? 'extends' : 'restricts', holder, n, f, 'base');
      if (isXs(n, 'list') && has('itemType')) this.use('item', holder, n, f, 'itemType');
      if (isXs(n, 'union') && has('memberTypes')) this.use('member', holder, n, f, 'memberTypes');
      if (isXs(n, 'keyref') && has('refer')) this.use('refers', holder, n, f, 'refer');
    }
    for (const c of n.nodes) this.follow(c, f, holder);
    // A value can be a name too. Only the type says so, and the name can mean anything.
    if (isXs(n, 'restriction') && n.nodes.some(x => isXs(x, 'enumeration')) && ['QName', 'NOTATION'].includes(this.builtIn(n, f) ?? '')) for (const x of n.nodes) if (isXs(x, 'enumeration')) this.unclear.push({ kind: 'value', file: f.place, pointer: x.pointer, text: `The value "${x.attrs.value ?? ''}" is a name, and it is not known what it means`, words: words(x.attrs.value ?? '') });
  }
  /** Notes for programs. They often have paths and names of what is in the schema. */
  private appinfo(a: Node, f: File) {
    const all = new Set<string>(), go = (n: Node) => { for (const v of Object.values(n.attrs)) for (const w of words(v)) all.add(w); n.nodes.forEach(go); };
    go(a); for (const w of words(a.text)) all.add(w);
    if (all.size) this.unclear.push({ kind: 'addition', file: f.place, pointer: a.pointer, text: '"xs:appinfo" is a note for a program. It is not known if it means something here.', words: all });
  }

  // ---- looking up ----

  /** What is declared at a place, once for each namespace that the file counts for. */
  at({ file, pointer }: Place): Declaration[] { return this.byPlace.get(`${file}#${pointer}`) ?? []; }
  /** The same thing, once for each namespace that its file counts for. Nearly always it is alone. */
  forms(d: Declaration): Declaration[] { return this.byPlace.get(keyAt(d)) ?? [d]; }
  /** Such as "line 7", with the file if there are several. */
  lineOf(p: { file: string; node: Node }): string { return this.schema.files.some(f => f.place !== p.file) ? `line ${p.node.line} of ${p.file}` : `line ${p.node.line}`; }
  usesOf(d: Declaration): Use[] { return this.usesTo.get(d) ?? []; }
  /** The names that are written at an element of a file. */
  used(n: Node, f: File, how?: How) { return this.usesAt.get(f)!.get(n)?.filter(u => !how || u.how === how) ?? []; }
  /** What is declared by an element of a file. */
  own(n: Node, f: File) { return this.byNode.get(f)!.get(n); }

  // ---- types ----

  /** The type of an element or attribute. Nothing if it can be everything. */
  typeOf(d: Declaration, seen = new Set<Declaration>()): Declaration | { builtIn: string } | { unknown: string } | undefined {
    const [u] = this.used(d.node, d.source, 'type'), inner = child(d.node, 'complexType', 'simpleType');
    if (u) return u.to ?? (u.state === 'built-in' ? { builtIn: u.name!.local } : { unknown: u.why! });
    if (inner) return this.own(inner, d.source);
    const [s] = this.used(d.node, d.source, 'substitutes');
    if (!s || seen.has(d)) return undefined;
    return s.to ? this.typeOf(s.to, seen.add(d)) : { unknown: s.why! };
  }
  /** Every step that limits a value, from the type itself to what it starts from. "end" is the type of XSD, a list, a union, or a reason. */
  limitsOf(d: Declaration): { steps: Limits[]; end: { builtIn: string } | { other: 'list' | 'union' } | { unknown: string } } {
    const steps: Limits[] = [], seen = new Set<Declaration>();
    for (let t: Declaration = d; ;) {
      if (seen.has(t)) return { steps, end: { unknown: 'It is made of itself' } };
      seen.add(t);
      const by: Node | undefined = t.what === 'simpleType' ? child(t.node, 'restriction', 'list', 'union') : this.derivation(t.node);
      if (!by) return { steps, end: { unknown: 'It has no value' } };
      if (isXs(by, 'list', 'union')) return { steps, end: { other: by.local as 'list' | 'union' } };
      if (isXs(by, 'restriction')) steps.push({ file: t.file, pointer: by.pointer, node: by, facets: by.nodes.filter(x => isXs(x) && !NOT_FACETS.includes(x.local)), of: t });
      const inner: Node | undefined = child(by, 'simpleType'), [u] = this.usesAt.get(t.source)!.get(by) ?? [];
      const next = inner ? this.own(inner, t.source) : u?.to;
      if (!next) return { steps, end: u?.state === 'built-in' ? { builtIn: u.name!.local } : { unknown: u?.why ?? 'It does not say which type it starts from' } };
      t = next;
    }
  }
  private builtIn(by: Node, f: File): string | undefined {
    const [u] = this.used(by, f, 'restricts');
    if (!u) { const inner = child(by, 'simpleType'), d = inner && this.own(inner, f); return d && this.endOf(d); }
    if (u.state === 'built-in') return u.name!.local;
    if (u.to) return this.endOf(u.to);
    // While the files are read, a type further down is not followed yet.
    return undefined;
  }
  private endOf(d: Declaration, depth = 0): string | undefined {
    const by = child(d.node, 'restriction'), name = by?.attrs.base;
    if (!by || depth > 200) return undefined;
    if (name === undefined) { const inner = child(by, 'simpleType'), i = inner && this.own(inner, d.source); return i && this.endOf(i, depth + 1); }
    try { const n = this.schema.name(name, by, d.source), found = this.find('restricts', n); return found.state === 'built-in' ? n.local : found.to && this.endOf(found.to, depth + 1); } catch (e) { if (!(e instanceof Blocked)) throw e; return undefined; }
  }
  derivation(n: Node): Node | undefined { const c = child(n, 'simpleContent', 'complexContent'); return c && child(c, 'extension', 'restriction'); }
  /** It can have text between its elements. */
  mixed(t: Declaration, depth = 0): boolean {
    const yes = (n?: Node) => /^\s*(true|1)\s*$/.test(n?.attrs.mixed ?? ''), by = this.derivation(t.node), [u] = by ? this.used(by, t.source) : [];
    // A restriction says it again, an extension takes it over.
    return yes(t.node) || yes(child(t.node, 'complexContent')) || (by !== undefined && isXs(by, 'extension') && ((depth < 100 && u?.to?.what === 'complexType' && this.mixed(u.to, depth + 1)) || u?.name?.local === 'anyType'));
  }
  /** All types that are made from this one. */
  derived(d: Declaration): Declaration[] {
    const all = new Set<Declaration>(), open = [d];
    for (let x = open.pop(); x; x = open.pop()) for (const u of this.usesOf(x)) if ((u.how === 'extends' || u.how === 'restricts') && !all.has(u.from) && u.from !== d) { all.add(u.from); open.push(u.from); }
    return [...all];
  }
  /** All elements that can take the place of this one. */
  members(d: Declaration): Declaration[] {
    const all = new Set<Declaration>(), open = [d];
    for (let x = open.pop(); x; x = open.pop()) for (const u of this.usesOf(x)) if (u.how === 'substitutes' && !all.has(u.from) && u.from !== d) { all.add(u.from); open.push(u.from); }
    return [...all];
  }

  /** The elements whose place this one can take. */
  private heads(d: Declaration): Declaration[] {
    const all = new Set<Declaration>();
    for (let x: Declaration | undefined = d; x;) { const to: Declaration | undefined = this.used(x.node, x.source, 'substitutes')[0]?.to; if (!to || all.has(to) || to === d) break; all.add(to); x = to; }
    return [...all];
  }

  // ---- what is in a type ----

  contentOf(d: Declaration): Content {
    const there = this.contents.get(d);
    if (there) {
      const text = `"${d.name?.local ?? ''}" is made of itself, so it has no end`;
      // XSD does not allow this, and what is in it is not complete.
      if (this.making.has(d) && !there.unknown.includes(text)) { there.unknown.push(text); this.unclear.push({ kind: 'circle', file: d.file, pointer: d.pointer, text }); }
      return there;
    }
    const c: Content = { elements: [], attributes: [], any: [], unknown: [] };
    this.contents.set(d, c); this.making.add(d);
    const add = (o: Content, attributes = true) => { c.elements.push(...o.elements); if (attributes) c.attributes.push(...o.attributes); c.any.push(...o.any); c.unknown.push(...o.unknown); };
    const by = d.what === 'complexType' ? this.derivation(d.node) : undefined;
    if (by) {
      const [u] = this.usesAt.get(d.source)!.get(by) ?? [];
      if (u?.to?.what === 'complexType') { const base = this.contentOf(u.to); if (isXs(by, 'extension')) add(base); else { c.attributes.push(...base.attributes); c.unknown.push(...base.unknown); } } else if (u && !u.to && u.state !== 'built-in') c.unknown.push(u.why!);
      // Everything is allowed that "xs:anyType" allows.
      else if (u?.name?.local === 'anyType' && isXs(by, 'extension')) c.any.push(by);
    }
    this.collect(by ?? d.node, d.source, c, add);
    c.elements = uniq(c.elements); c.any = uniq(c.any); c.unknown = uniq(c.unknown); c.attributes = uniq(c.attributes);
    this.making.delete(d);
    return c;
  }
  private collect(n: Node, f: File, c: Content, add: (o: Content, attributes?: boolean) => void) {
    for (const x of n.nodes) {
      if (!isXs(x)) continue;
      const own = this.own(x, f), [ref] = this.used(x, f, 'ref');
      if (isXs(x, 'attribute')) {
        const d = own ?? ref?.to, name = own?.name ?? ref?.name;
        // It takes the place of the one from the base type.
        c.attributes = c.attributes.filter(a => !sameName(a.name, name));
        if (d && x.attrs.use?.trim() !== 'prohibited') c.attributes.push(d); else if (ref && !ref.to && ref.state !== 'built-in') c.unknown.push(ref.why!);
        continue;
      }
      if (!isXs(x, ...PARTICLES, 'attributeGroup') || x.attrs.maxOccurs?.trim() === '0') continue;
      if (isXs(x, 'any')) { c.any.push(x); continue; }
      if (isXs(x, 'element')) { const d = own ?? ref?.to; if (d) c.elements.push(d, ...ref ? this.members(d) : []); else if (ref) c.unknown.push(ref.why!); continue; }
      if (isXs(x, 'group', 'attributeGroup')) { if (ref?.to) add(this.contentOf(ref.to)); else if (ref) c.unknown.push(ref.why!); continue; }
      this.collect(x, f, c, add);
    }
  }
  /** What has to agree with each other: the same name in one content, and a restriction with its base. */
  private compare(d: Declaration) {
    const c = this.contentOf(d), key = (x: Declaration) => `${x.what} {${x.name?.uri}}${x.name?.local}`, link = (m: Map<Declaration, Declaration[]>, a: Declaration, b: Declaration) => { if (a !== b && !m.get(a)?.includes(b)) push(m, a, b); };
    for (const same of Map.groupBy(c.elements, key).values()) if (same.length > 1) for (const a of same) for (const b of same) link(this.twins, a, b);
    const by = this.derivation(d.node), [u] = by && isXs(by, 'restriction') ? this.used(by, d.source, 'restricts') : [];
    if (u?.to?.what !== 'complexType') return;
    const base = Map.groupBy([...this.contentOf(u.to).elements, ...this.contentOf(u.to).attributes], key);
    for (const a of [...c.elements, ...c.attributes]) for (const b of base.get(key(a)) ?? []) { link(this.restated, a, b); link(this.restated, b, a); }
  }

  // ---- keys ----

  /** The elements in an element, with those that are only there with "xsi:type". */
  private below(d: Declaration, attributes: boolean): { sure: Declaration[]; perhaps: Declaration[]; open: boolean; unknown: string[] } {
    const t = this.typeOf(d);
    if (!t) return { sure: [], perhaps: [], open: true, unknown: [] };
    if (!('id' in t)) return { sure: [], perhaps: [], open: 'builtIn' in t && t.builtIn === 'anyType', unknown: 'unknown' in t ? [t.unknown] : [] };
    const own = this.contentOf(t), more = this.derived(t).filter(x => x.what === 'complexType').map(x => this.contentOf(x)), of = (c: Content) => attributes ? c.attributes : c.elements, sure = new Set(of(own));
    return { sure: [...sure], perhaps: uniq(more.flatMap(of)).filter(x => !sure.has(x)), open: attributes ? false : own.any.length > 0 || more.some(m => m.any.length), unknown: uniq([own, ...more].flatMap(c => c.unknown)) };
  }
  private walk(way: Way, i: number, at: Node, f: File, starts: Declaration[]): { path: Path; ends: Declaration[] } {
    const text = at.attrs.xpath, path: Path = { file: f.place, pointer: at.pointer, way: i, text, deep: way.deep, steps: [], open: false, unclear: [] }, doubt = (t: string) => { if (!path.unclear.includes(t)) path.unclear.push(t); };
    let now = new Map<Declaration, boolean>(starts.map(s => [s, true]));
    const inside = (from: Map<Declaration, boolean>, attributes: boolean) => {
      const next = new Map<Declaration, boolean>();
      for (const [d, sure] of from) {
        const b = this.below(d, attributes);
        if (b.open) path.open = true;
        for (const u of b.unknown) doubt(`It leads through something that is not known. ${u}`);
        for (const x of b.sure) next.set(x, sure || next.get(x) === true);
        for (const x of b.perhaps) if (!next.has(x)) next.set(x, false);
      }
      return next;
    };
    // Itself, and everything inside of it.
    if (way.deep) for (let open = now; open.size;) { const next = new Map([...inside(open, false)].filter(([d, sure]) => !now.has(d) || (sure && !now.get(d)))); for (const [d, sure] of next) now.set(d, sure); open = next; }
    for (const s of way.steps) {
      const step: PathStep = { ...s, leads: [], perhaps: [] };
      path.steps.push(step);
      if (s.kind === 'self') { step.leads = [...now].filter(([, sure]) => sure).map(([d]) => d); step.perhaps = [...now].filter(([, sure]) => !sure).map(([d]) => d); continue; }
      if (s.name) {
        const { prefix, local } = s.name;
        if (prefix && prefix !== 'xml' && !Object.hasOwn(at.scope, prefix)) { doubt(`The prefix "${prefix}" is not defined`); now = new Map(); continue; }
        // Without a prefix it means a name without a namespace, whatever the default is. XSD 1.1 can say something else.
        if (!prefix && !s.attribute && (at.attrs.xpathDefaultNamespace ?? f.root.attrs.xpathDefaultNamespace) !== undefined) { doubt('"xpathDefaultNamespace" is a part of XSD 1.1, and others do not know it'); }
        step.meaning = { uri: prefix === 'xml' ? XML_NS : prefix ? at.scope[prefix] : '', local };
      }
      if (s.kind !== 'name') doubt(`"${text.slice(s.from, s.to)}" stands for all names`);
      const all = inside(now, s.attribute), fits = (d: Declaration) => s.kind === 'any' || (s.kind === 'any-of' ? d.name?.uri === step.meaning!.uri : sameName(d.name, step.meaning));
      now = new Map([...all].filter(([d]) => fits(d)));
      step.leads = [...now].filter(([, sure]) => sure).map(([d]) => d); step.perhaps = [...now].filter(([, sure]) => !sure).map(([d]) => d);
      if (!now.size && step.meaning?.uri !== XML_NS) { const near = [...all.keys()].find(d => d.name?.local === s.name?.local); doubt(`"${text.slice(s.from, s.to)}" leads to nothing that the files describe${near ? `. There is "${near.name!.local}"${near.name!.uri ? ` of "${near.name!.uri}"` : ' without a namespace'}` : ''}`); }
    }
    return { path, ends: [...now.keys()] };
  }
  private constrain(rule: Declaration) {
    const host = rule.in, f = rule.source, unclear: string[] = [], [refers] = this.used(rule.node, f, 'refers');
    if (!host || host.what !== 'element') { this.unclear.push({ kind: 'unsupported', file: rule.file, pointer: rule.pointer, text: `The rule "${rule.name?.local ?? ''}" is not in an element` }); return; }
    const paths = (n: Node | undefined, field: boolean, starts: Declaration[]) => {
      const ways = n?.attrs.xpath === undefined ? undefined : pathOf(n.attrs.xpath, field);
      if (!ways) { unclear.push(`The path "${n?.attrs.xpath ?? ''}" is not understood`); return []; }
      return ways.map((w, i) => this.walk(w, i, n!, f, starts));
    };
    const selected = paths(child(rule.node, 'selector'), false, [host]), ends = uniq(selected.flatMap(s => s.ends)), fields = rule.node.nodes.filter(x => isXs(x, 'field')).map(x => paths(x, true, ends).map(p => p.path));
    if (!fields.length) unclear.push('It has no field');
    const c: Constraint = { rule, host, ...refers && { refers }, selector: selected.map(s => s.path), fields, unclear: uniq([...unclear, ...[...selected.map(s => s.path), ...fields.flat()].flatMap(p => p.unclear)]) };
    this.constraints.push(c);
    for (const path of [...c.selector, ...c.fields.flat()]) for (const step of path.steps) if (step.kind === 'name') { const all = [...step.leads, ...step.perhaps]; for (const d of all) push(this.stepsTo, d, { rule: c, path, step, others: all.filter(o => o !== d) }); }
    for (const text of c.unclear) this.unclear.push({ kind: 'path', file: rule.file, pointer: rule.pointer, text: `The rule "${rule.name?.local ?? ''}": ${text}`, within: host });
  }

  // ---- what a change can reach ----

  /** What contains it, over everything that uses it. */
  private containers(d: Declaration, perhaps: boolean): Set<Declaration> {
    const all = new Set<Declaration>([d]), open = [d];
    for (let x = open.pop(); x; x = open.pop()) {
      const next: Declaration[] = x.in ? [x.in] : [];
      for (const u of this.usesOf(x)) if (u.how !== 'refers' && (u.how !== 'substitutes' || (u.node.attrs.type === undefined && !child(u.node, 'complexType', 'simpleType')))) next.push(u.from);
      // It can stand where the head of its group stands. The head itself does not contain it.
      if (x.what === 'element') for (const h of this.heads(x)) next.push(...this.usesOf(h).filter(v => v.how === 'ref').map(v => v.from));
      if (perhaps && (x.what === 'complexType' || x.what === 'simpleType')) { const by = x.what === 'complexType' ? this.derivation(x.node) : child(x.node, 'restriction'); for (const u of by ? this.usesAt.get(x.source)!.get(by) ?? [] : []) if (u.to) next.push(u.to); }
      for (const n of next) if (!all.has(n)) { all.add(n); open.push(n); }
    }
    return all;
  }
  /** If an "xs:any" allows a namespace. */
  admits(w: { node: Node; file: File }, uri: string): boolean {
    const { namespace = '##any' } = w.node.attrs, own = w.file.uri, words = namespace.trim().split(/\s+/);
    if (w.node.attrs.notNamespace !== undefined) return true;
    return words.includes('##any') || (words.includes('##other') ? uri !== own && uri !== '' : words.some(x => (x === '##targetNamespace' ? own : x === '##local' ? '' : x) === uri));
  }
  /** If a type also takes an element or an attribute that nobody has described, and that has this namespace. */
  takes(type: Declaration, uri: string, attribute: boolean, seen = new Set<Declaration>()): boolean {
    if (seen.has(type)) return false;
    seen.add(type);
    const by = this.derivation(type.node), [base] = by ? this.used(by, type.source) : [];
    if (base?.to?.what === 'complexType' && isXs(by!, 'extension') && this.takes(base.to, uri, attribute, seen)) return true;
    if (by && base?.name?.local === 'anyType' && base.state === 'built-in' && isXs(by, 'extension')) return true;
    const go = (n: Node): boolean => n.nodes.some(x => {
      if (isXs(x, attribute ? 'anyAttribute' : 'any')) return x.attrs.maxOccurs?.trim() !== '0' && this.admits({ node: x, file: type.source }, uri);
      if (!isXs(x) || isXs(x, 'element', 'attribute', 'annotation', 'simpleType')) return false;
      if (isXs(x, 'group', 'attributeGroup')) { const [ref] = this.used(x, type.source, 'ref'); return ref?.to ? this.takes(ref.to, uri, attribute, seen) : false; }
      return go(x);
    });
    return go(by ?? type.node);
  }
  /** Steps in the paths of keys that lead to it. */
  stepsOf(d: Declaration): Affected['steps'] { return this.stepsTo.get(d) ?? []; }
  /** Everything that a change of this declaration has to do with, and everything where nobody can say it. */
  affected(d: Declaration): Affected {
    const near = new Set<Declaration>(), sure = this.containers(d, false), all = this.containers(d, true), roots = (s: Set<Declaration>) => [...s].filter(x => x.global && x.what === 'element'), name = d.name?.local, concerns = (u: Unclear) => (!u.within && !u.words) || (u.within !== undefined && (u.near ? near : all).has(u.within)) || (u.words !== undefined && name !== undefined && u.words.has(name));
    for (let x: Declaration | undefined = d; x; x = x.in) near.add(x);
    return {
      uses: this.usesOf(d), steps: this.stepsTo.get(d) ?? [], twins: this.twins.get(d) ?? [], restated: this.restated.get(d) ?? [], roots: roots(sure), perhaps: roots(all).filter(r => !sure.has(r)),
      wildcards: d.global && d.name && d.what === 'element' ? this.wildcards.filter(w => this.admits(w, d.name!.uri)).map(w => ({ file: w.file.place, pointer: w.node.pointer })) : [],
      unclear: this.unclear.filter(concerns),
    };
  }
}

// ---- comparing two states of the same files ----

/** Where something is afterwards. Without a change of the order or the number of elements, it is the same place. */
export type Moved = (p: Place) => Place;

/** References that lead to something else than before, or nowhere. A name that is right can still mean the wrong thing. */
export function referencesChanged(before: XsdPlaces, after: XsdPlaces, moved: Moved = p => p): { was: Use; now?: Use }[] {
  const at = (u: Use, p: Place) => `${keyAt(p)} ${u.attribute} ${u.index} {${u.from.source.uri}}`, means = (u: Use, m: Moved) => u.to ? `${keyAt(m(u.to))} {${u.to.source.uri}}` : `${u.state} {${u.name?.uri}}${u.name?.local}`, now = new Map(after.uses.map(u => [at(u, u), u]));
  return before.uses.flatMap(was => { const n = now.get(at(was, moved(was))); return n && means(was, moved) === means(n, p => p) ? [] : [{ was, ...n && { now: n } }]; });
}
/** Rules whose paths do not find the same elements and attributes any more. A validator accepts such a file, and the rule has no effect. */
export function rulesChanged(before: XsdPlaces, after: XsdPlaces, moved: Moved = p => p): { was: Constraint; now?: Constraint; /** The path that is different. */ path?: Path }[] {
  const id = (c: Constraint, m: Moved) => `${keyAt(m(c.rule))} {${c.rule.source.uri}}`, ends = (p: Path | undefined, m: Moved) => p && JSON.stringify([p.open, p.steps.map(s => [s.leads, s.perhaps].map(l => l.map(d => `${keyAt(m(d))} {${d.source.uri}}`).sort())), p.unclear.length]);
  const now = new Map(after.constraints.map(c => [id(c, p => p), c]));
  return before.constraints.flatMap(was => {
    const n = now.get(id(was, moved)), a = [was.selector, ...was.fields], b = n ? [n.selector, ...n.fields] : [];
    if (!n || a.length !== b.length) return [{ was, ...n && { now: n } }];
    const path = a.flatMap((l, i) => l.length === b[i].length ? l.filter((p, j) => ends(p, moved) !== ends(b[i][j], x => x)) : l)[0];
    return path || was.unclear.length !== n.unclear.length ? [{ was, now: n, ...path && { path } }] : [];
  });
}
