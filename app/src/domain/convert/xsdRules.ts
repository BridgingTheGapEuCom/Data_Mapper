import { toJson } from './pattern';
import type { Node } from './xml';
import type { File } from './xsd';
import { child, isXs, sameName, type Declaration, type Moved, type Name, type Place, type XsdPlaces } from './xsdPlaces';
import { BUILT_IN, valueOf } from './xsdTypes';

// The rules of XSD that a small change can break. This is no validator: other mistakes are not found, and that nothing
// is found does not prove that the file is right. Where it is not certain, nothing is claimed. Files that somebody else
// wrote can have such a mistake from the start, so what counts is only what is new, see "newProblems".

export type Rule = 'ambiguous' | 'two-types' | 'attribute-twice' | 'looser' | 'empty' | 'value' | 'default' | 'all' | 'key-field' | 'substitute' | 'restriction' | 'name-twice' | 'wrong-kind' | 'circle' | 'too-large';
export interface Problem extends Place { rule: Rule; text: string }
type Type = ReturnType<XsdPlaces['typeOf']>;

/** What each type of XSD is made from. */
const PARENT: Record<string, string> = { normalizedString: 'string', token: 'normalizedString', language: 'token', NMTOKEN: 'token', Name: 'token', NCName: 'Name', ID: 'NCName', IDREF: 'NCName', ENTITY: 'NCName', integer: 'decimal', nonPositiveInteger: 'integer', negativeInteger: 'nonPositiveInteger', long: 'integer', int: 'long', short: 'int', byte: 'short', nonNegativeInteger: 'integer', unsignedLong: 'nonNegativeInteger', unsignedInt: 'unsignedLong', unsignedShort: 'unsignedInt', unsignedByte: 'unsignedShort', positiveInteger: 'nonNegativeInteger', anySimpleType: 'anyType' };
const parent = (b: string) => PARENT[b] ?? (b === 'anyType' ? undefined : 'anySimpleType');
const NAME = '[\\p{L}_][\\p{L}\\p{M}\\p{N}._\\u00B7-]*', NC = new RegExp(`^${NAME}$`, 'u');
/** If a day and a time exist. Nothing for what programs read in different ways, such as the year 0, years with more than four digits, and 24:00. */
function inCalendar(v: string, b: string): boolean | undefined {
  const m = /^(?:(-?\d{4,})-(\d\d)-(\d\d))?(?:(T?)(\d\d):(\d\d):(\d\d)(?:\.\d+)?)?(?:Z|[+-](\d\d):(\d\d))?$/.exec(v), day = m?.[1] !== undefined, clock = m?.[5] !== undefined;
  if (!m || day !== (b !== 'time') || clock !== (b !== 'date') || (m[4] === 'T') !== (b === 'dateTime')) return false;
  const [year, month, date, hour, minute, second, zone, part] = [1, 2, 3, 5, 6, 7, 8, 9].map(i => Number(m[i] ?? 0)), leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  if (day && (month < 1 || month > 12 || date < 1 || date > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])) return false;
  if (minute > 59 || second > 60 || hour > 24 || zone > 14 || part > 59 || (zone === 14 && part > 0)) return false;
  if ((day && (year < 1 || year > 9999)) || hour === 24 || second === 60) return undefined;
  return !(day && month === 2 && date === 29 && !leap);
}
const FORMS: Record<string, RegExp> = { NCName: NC, ID: NC, IDREF: NC, ENTITY: NC, Name: new RegExp(`^[:\\p{L}_][\\p{L}\\p{M}\\p{N}:._\\u00B7-]*$`, 'u'), NMTOKEN: /^[\p{L}\p{M}\p{N}:._\u00B7-]+$/u, language: /^[a-zA-Z]{1,8}(-[a-zA-Z0-9]{1,8})*$/, QName: new RegExp(`^(${NAME}:)?${NAME}$`, 'u'), date: /^-?\d{4,}-\d\d-\d\d(Z|[+-]\d\d:\d\d)?$/, time: /^\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)?$/, dateTime: /^-?\d{4,}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)?$/, hexBinary: /^([\da-f]{2})*$/i };
/** If a type of XSD can have a limit. */
function possible(limit: string, b: string): boolean {
  const t = BUILT_IN[b], text = !t || t.type === 'string' || t.type === 'binary', ordered = t !== undefined && ['integer', 'decimal', 'float', 'date', 'time', 'dateTime'].includes(t.type);
  const sized = text && !/^(duration|.*Duration|g[A-Z].*)$/.test(b);
  if (/ength$/.test(limit)) return sized;
  if (/clusive$/.test(limit)) return ordered || (text && !sized);
  if (limit.endsWith('Digits')) return t?.type === 'integer' || t?.type === 'decimal';
  return limit !== 'enumeration' || b !== 'boolean';
}
/** As XSD reads the spaces of a value. */
const collapse = (s: string) => s.replace(/[\t\n\r ]+/g, ' ').replace(/^ | $/g, '');

/** Compares two numbers by their digits, because JavaScript cannot hold all of them. Nothing if one of them is no such number. */
export function compareNumbers(a: string, b: string): number | undefined {
  const parts = [a, b].map(s => /^([+-]?)(\d*)\.?(\d*)$/.exec(s.trim()));
  if (parts.some(m => !m || !(m[2] + m[3]))) return undefined;
  const digits = Math.max(...parts.map(m => m![3].length)), [x, y] = parts.map(m => BigInt(m![2] + m![3].padEnd(digits, '0')) * (m![1] === '-' ? -1n : 1n));
  return x < y ? -1 : x > y ? 1 : 0;
}

/** One place in the content where an element can be. Repeated content has the same "particle" at several places. */
interface Spot { particle: string; label: string; names?: Name[]; any?: { node: Node; file: File }; next: Set<Spot> }
interface Part { empty: boolean; first: Spot[]; last: Spot[] }
const MOST_SPOTS = 4000;

class Rules {
  readonly found: Problem[] = [];
  private spots = 0;
  constructor(private readonly p: XsdPlaces) {}
  private say(rule: Rule, at: Place, text: string) { if (!this.found.some(f => f.rule === rule && f.file === at.file && f.pointer === at.pointer && f.text === text)) this.found.push({ rule, file: at.file, pointer: at.pointer, text }); }

  run(): Problem[] {
    for (const d of this.p.declarations) {
      if (d.what === 'complexType') { this.ambiguous(d); this.twoTypes(d); this.attributes(d); this.restriction(d); this.all(d); }
      if (d.what === 'attributeGroup') this.attributes(d);
      if (d.what === 'simpleType' || d.what === 'complexType') this.limits(d);
      if (d.what === 'element' || d.what === 'attribute') { this.defaults(d.node, d.source, d); if (d.what === 'element') this.substitute(d); }
    }
    for (const u of this.p.uses) if (u.how === 'ref' && u.to && (u.to.what === 'element' || u.to.what === 'attribute')) this.defaults(u.node, u.from.source, u.to);
    this.keys(); this.names(); this.kinds();
    return this.found;
  }

  // ---- values ----

  private same(a: Type, b: Type): boolean { return a === b || (a !== undefined && b !== undefined && 'builtIn' in a && 'builtIn' in b && a.builtIn === b.builtIn) || (!a && b !== undefined && 'builtIn' in b && b.builtIn === 'anyType') || (!b && a !== undefined && 'builtIn' in a && a.builtIn === 'anyType'); }
  /** If a type is made from another one, over any number of steps. Nothing if it is not known. */
  private from(a: Type, b: Type): boolean | undefined {
    if (!b || this.same(a, b) || ('builtIn' in b && b.builtIn === 'anyType')) return true;
    if (!a) return false;
    if ('unknown' in a || 'unknown' in b) return undefined;
    // Each member of a union can take its place. This is not followed here.
    if ('id' in b && b.what === 'simpleType' && child(b.node, 'union')) return undefined;
    const seen = new Set<Declaration>();
    for (let x: Type = a; x;) {
      if (this.same(x, b)) return true;
      if ('unknown' in x) return undefined;
      if ('builtIn' in x) { const up = parent(x.builtIn); x = up ? { builtIn: up } : undefined; continue; }
      if (seen.has(x)) return undefined;
      seen.add(x);
      const by: Node | undefined = x.what === 'simpleType' ? child(x.node, 'restriction', 'list', 'union') : this.p.derivation(x.node);
      if (!by) { x = { builtIn: 'anyType' }; continue; }
      if (isXs(by, 'list', 'union')) { x = { builtIn: 'anySimpleType' }; continue; }
      const [u] = this.p.used(by, x.source), inner: Node | undefined = child(by, 'simpleType');
      x = u ? u.to ?? (u.state === 'built-in' ? { builtIn: u.name!.local } : { unknown: '' }) : inner ? this.p.own(inner, x.source) : { unknown: '' };
    }
    return false;
  }
  /** If a value is one of a type. Nothing if it is not certain. */
  fits(raw: string, type: Type): boolean | undefined {
    if (!type) return true;
    if ('unknown' in type) return undefined;
    if ('builtIn' in type) return this.fitsBuiltIn(raw, type.builtIn);
    const { steps, end } = this.p.limitsOf(type);
    if ('other' in end) return this.fitsSeveral(raw, steps.at(-1)?.of ?? type, steps.length > 0);
    if (!('builtIn' in end)) return undefined;
    let sure = this.fitsBuiltIn(raw, end.builtIn);
    const number = this.isNumber(end.builtIn), spaces = steps.flatMap(s => s.facets).find(f => f.local === 'whiteSpace')?.attrs.value ?? (end.builtIn === 'string' ? 'preserve' : end.builtIn === 'normalizedString' ? 'replace' : 'collapse'), v = spaces === 'collapse' ? collapse(raw) : spaces === 'replace' ? raw.replace(/[\t\n\r]/g, ' ') : raw;
    for (const s of steps) {
      const values = s.facets.filter(f => f.local === 'enumeration'), patterns = s.facets.filter(f => f.local === 'pattern');
      if (values.length && !values.some(f => { const x = f.attrs.value ?? ''; return number ? compareNumbers(x, v) === 0 : (spaces === 'collapse' ? collapse(x) : x) === v; })) { if (number || BUILT_IN[end.builtIn]?.type === 'string') return false; sure = undefined; }
      if (patterns.length) { const all = patterns.map(f => toJson(f.attrs.value ?? '', 'xsd')); if (all.some(p => !p || p.differs)) sure &&= undefined; else if (!all.some(p => new RegExp(p!.text, 'u').test(v))) return false; }
      for (const f of s.facets) {
        const x = f.attrs.value ?? '', c = number ? compareNumbers(v, x) : undefined, size = /ength$/.test(f.local) ? BUILT_IN[end.builtIn]?.type === 'string' && !BUILT_IN[end.builtIn].list ? [...v].length : undefined : undefined;
        if (c !== undefined && ((f.local === 'minInclusive' && c < 0) || (f.local === 'maxInclusive' && c > 0) || (f.local === 'minExclusive' && c <= 0) || (f.local === 'maxExclusive' && c >= 0))) return false;
        if (size !== undefined && ((f.local === 'length' && size !== Number(x)) || (f.local === 'minLength' && size < Number(x)) || (f.local === 'maxLength' && size > Number(x)))) return false;
        if ((/clusive$/.test(f.local) && c === undefined) || (/ength$/.test(f.local) && size === undefined)) sure &&= undefined;
        if (f.local.endsWith('Digits')) { const [, whole = '', part = ''] = /^[+-]?0*(\d*)\.?(\d*?)0*$/.exec(v.trim()) ?? []; if (part.length > Number(x) || (f.local === 'totalDigits' && whole.length + part.length > Number(x))) return false; }
      }
    }
    return sure;
  }
  /** A list, or one of several types. Limits of the whole list are not looked at. */
  private fitsSeveral(raw: string, from: Declaration, limited: boolean): boolean | undefined {
    let d: Declaration | undefined = from;
    for (let i = 0; d && i < 200 && !child(d.node, 'list', 'union'); i++) { const by: Node | undefined = child(d.node, 'restriction') ?? this.p.derivation(d.node), inner: Node | undefined = by && child(by, 'simpleType'); d = by && (inner ? this.p.own(inner, d.source) : this.p.used(by, d.source)[0]?.to); }
    const by = d && child(d.node, 'list', 'union');
    if (!d || !by) return undefined;
    const f = d.source, types: Type[] = [...this.p.used(by, f).map((u): Type => u.to ?? (u.state === 'built-in' ? { builtIn: u.name!.local } : { unknown: '' })), ...by.nodes.filter(x => isXs(x, 'simpleType')).map(x => this.p.own(x, f))];
    const all = isXs(by, 'list') ? collapse(raw).split(' ').filter(Boolean).map(w => this.fits(w, types[0])) : types.map(t => this.fits(raw, t));
    if (isXs(by, 'list') ? all.includes(false) : all.length > 0 && all.every(x => x === false)) return false;
    return !limited && (isXs(by, 'list') ? all.every(x => x === true) : all.includes(true)) ? true : undefined;
  }
  private isNumber(b: string) { return ['integer', 'decimal'].includes(BUILT_IN[b]?.type ?? ''); }
  private fitsBuiltIn(raw: string, b: string): boolean | undefined {
    const t = BUILT_IN[b];
    if (!t) return undefined;
    if (this.isNumber(b)) return valueOf(raw, t.type) !== undefined || raw.trim().length > 300 ? (t.min === undefined || compareNumbers(raw, t.min)! >= 0) && (t.max === undefined || compareNumbers(raw, t.max)! <= 0) : false;
    if (t.type === 'boolean') return valueOf(raw, 'boolean') !== undefined;
    if (t.type === 'float') return raw.trim() === '+INF' ? undefined : /^([+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?|-?INF|NaN)$/i.test(raw.trim());
    if (['string', 'normalizedString', 'token', 'anySimpleType', 'anyType'].includes(b)) return true;
    if (['date', 'time', 'dateTime'].includes(b)) return inCalendar(collapse(raw), b);
    // The form is right, which is not all: an ID can be there only once, and a prefix has to mean something.
    return Object.hasOwn(FORMS, b) && !FORMS[b].test(collapse(raw)) ? false : ['Name', 'NCName', 'NMTOKEN'].includes(b) ? true : undefined;
  }
  private limits(d: Declaration) {
    const { steps, end } = this.p.limitsOf(d), [own] = steps;
    // Each type is looked at once, where its own limits are.
    if (!own?.facets.length || own.of !== d || !('builtIn' in end)) return;
    const by = own.node, inner = child(by, 'simpleType'), [u] = this.p.used(by, d.source), base: Type = inner ? this.p.own(inner, d.source) : u?.to ?? { builtIn: end.builtIn }, number = this.isNumber(end.builtIn), at = { file: own.file, pointer: own.pointer }, value = (n: Node, ...k: string[]) => n.nodes.find(f => isXs(f, ...k))?.attrs.value;
    if (end.builtIn === 'anyType' || end.builtIn === 'anySimpleType') return;
    for (const f of own.facets) if (isXs(f, 'enumeration') && this.fits(f.attrs.value ?? '', base) === false) this.say('value', { file: d.file, pointer: f.pointer }, `The value "${f.attrs.value ?? ''}" is not allowed by the type that this is made from`);
      else if (isXs(f, 'enumeration') && this.fits(f.attrs.value ?? '', d) === false) this.say('value', { file: d.file, pointer: f.pointer }, `The value "${f.attrs.value ?? ''}" is not allowed by another limit of the same type`);
    for (const f of own.facets) if (!possible(f.local, end.builtIn)) this.say('value', { file: d.file, pointer: f.pointer }, `"${f.local}" is not possible for "${end.builtIn}"`);
      else if (/clusive$/.test(f.local) && this.fitsBuiltIn(f.attrs.value ?? '', end.builtIn) === false) this.say('value', { file: d.file, pointer: f.pointer }, `The limit "${f.attrs.value ?? ''}" is no value of this type`);
    if (number) for (const low of [true, false]) {
      const k = low ? ['minInclusive', 'minExclusive'] : ['maxInclusive', 'maxExclusive'], v = value(by, ...k), open = value(by, k[1]) !== undefined;
      if (v === undefined) continue;
      for (const s of steps.slice(1)) {
        const b = value(s.node, ...k), c = b === undefined ? undefined : compareNumbers(v, b), closed = value(s.node, k[1]) !== undefined;
        if (c !== undefined && ((low ? c < 0 : c > 0) || (c === 0 && closed && !open))) this.say('looser', at, `The limit ${v} allows more than the type that this is made from, which has ${b}`);
      }
    }
    const [min, max] = [value(by, 'minInclusive', 'minExclusive'), value(by, 'maxInclusive', 'maxExclusive')], c = number && min !== undefined && max !== undefined ? compareNumbers(min, max) : undefined;
    if (c !== undefined && c > 0) this.say('empty', at, `Nothing is between ${min} and ${max}`);
    const sizes = (n: Node) => ({ min: value(n, 'length', 'minLength'), max: value(n, 'length', 'maxLength') }), mine = sizes(by);
    if (mine.min !== undefined && mine.max !== undefined && Number(mine.min) > Number(mine.max)) this.say('empty', at, `No text is at least ${mine.min} and at most ${mine.max} long`);
    for (const s of steps.slice(1)) {
      const b = sizes(s.node);
      if (mine.max !== undefined && b.max !== undefined && Number(mine.max) > Number(b.max)) this.say('looser', at, `The length ${mine.max} is more than the type that this is made from allows, which is ${b.max}`);
      if (mine.min !== undefined && b.min !== undefined && Number(mine.min) < Number(b.min)) this.say('looser', at, `The length ${mine.min} is less than the type that this is made from allows, which is ${b.min}`);
      for (const k of ['totalDigits', 'fractionDigits']) { const x = value(by, k), y = value(s.node, k); if (x !== undefined && y !== undefined && Number(x) > Number(y)) this.say('looser', at, `${x} for "${k}" is more than the type that this is made from allows, which is ${y}`); }
    }
  }
  private defaults(n: Node, f: File, d: Declaration) {
    const { default: preset, fixed } = n.attrs, at = { file: f.place, pointer: n.pointer };
    if (preset !== undefined && fixed !== undefined) this.say('default', at, 'It has a default and a fixed value');
    if (preset !== undefined && n.attrs.use !== undefined && n.attrs.use.trim() !== 'optional') this.say('default', at, 'It has a default, so it cannot be required');
    const t = this.p.typeOf(d), v = preset ?? fixed;
    if (v === undefined) return;
    if (this.from(t, { builtIn: 'ID' }) === true) this.say('default', at, 'It is an ID, so it cannot have a default or a fixed value');
    if (t && 'id' in t && t.what === 'complexType' && !child(t.node, 'simpleContent')) { if (d.what === 'element' && !this.mixed(t)) this.say('default', at, 'It has a default, and its type has no text'); return; }
    if (this.fits(v, t) === false) this.say('default', at, `The ${preset !== undefined ? 'default' : 'fixed'} value "${v}" does not fit its type`);
  }
  private mixed(t: Declaration, depth = 0): boolean {
    const yes = (n?: Node) => /^\s*(true|1)\s*$/.test(n?.attrs.mixed ?? ''), by = this.p.derivation(t.node), [u] = by ? this.p.used(by, t.source) : [];
    // A restriction says it again, an extension takes it over.
    return yes(t.node) || yes(child(t.node, 'complexContent')) || (by !== undefined && isXs(by, 'extension') && ((depth < 100 && u?.to?.what === 'complexType' && this.mixed(u.to, depth + 1)) || u?.name?.local === 'anyType'));
  }

  // ---- what is in a type ----

  private times(n: Node): [number, number] { const a = Number(n.attrs.minOccurs ?? 1), b = n.attrs.maxOccurs?.trim() === 'unbounded' ? Infinity : Number(n.attrs.maxOccurs ?? 1); return [a, b]; }
  private spot(s: Omit<Spot, 'next'>): Part { if (++this.spots > MOST_SPOTS) throw new RangeError(); const x: Spot = { ...s, next: new Set() }; return { empty: false, first: [x], last: [x] }; }
  private then(a: Part, b: Part): Part { for (const x of a.last) for (const y of b.first) x.next.add(y); return { empty: a.empty && b.empty, first: a.empty ? [...a.first, ...b.first] : a.first, last: b.empty ? [...a.last, ...b.last] : b.last }; }
  private repeat(make: () => Part, min: number, max: number): Part {
    const none: Part = { empty: true, first: [], last: [] };
    if (max === 0) return none;
    let all = none;
    // Two of them are enough: what can follow the second one can follow each later one.
    for (let i = 0; i < Math.min(min, 2); i++) all = this.then(all, make());
    if (max === Infinity) { const x = make(); this.then(x, x); return this.then(all, { ...x, empty: true }); }
    for (let i = 0; i < Math.min(max - min, 2); i++) all = this.then(all, { ...make(), empty: true });
    return all;
  }
  private part(n: Node, f: File, open: Declaration[]): Part {
    const [min, max] = this.times(n), none: Part = { empty: true, first: [], last: [] }, particle = `${f.place}#${n.pointer} {${f.uri}}`;
    if (isXs(n, 'any')) return this.repeat(() => this.spot({ particle, label: 'an "xs:any"', any: { node: n, file: f } }), min, max);
    if (isXs(n, 'element')) {
      const d = this.p.own(n, f) ?? this.p.used(n, f, 'ref')[0]?.to, names = d?.name ? [d.name, ...(n.attrs.ref !== undefined ? this.p.members(d) : []).flatMap(m => m.name ? [m.name] : [])] : [];
      return this.repeat(() => this.spot({ particle, label: `"${names[0]?.local ?? ''}"`, names }), min, max);
    }
    if (isXs(n, 'group')) { const to = this.p.used(n, f, 'ref')[0]?.to; return !to || open.includes(to) ? none : this.repeat(() => this.inside(to.node, to.source, [...open, to]), min, max); }
    const parts = n.nodes.filter(x => isXs(x, 'element', 'group', 'sequence', 'choice', 'all', 'any')), make = () => {
      const each = parts.map(x => this.part(x, f, open));
      if (isXs(n, 'sequence')) return each.reduce((a, b) => this.then(a, b), none);
      if (isXs(n, 'all')) for (const a of each) for (const b of each) if (a !== b) for (const x of a.last) for (const y of b.first) x.next.add(y);
      return { empty: isXs(n, 'choice') ? each.some(e => e.empty) || !each.length : each.every(e => e.empty), first: each.flatMap(e => e.first), last: each.flatMap(e => e.last) };
    };
    return this.repeat(make, min, max);
  }
  private inside(n: Node, f: File, open: Declaration[]): Part { return n.nodes.filter(x => isXs(x, 'group', 'sequence', 'choice', 'all')).map(x => this.part(x, f, open)).reduce((a, b) => this.then(a, b), { empty: true, first: [], last: [] }); }
  private whole(d: Declaration, open: Declaration[] = []): Part {
    const by = this.p.derivation(d.node), [u] = by ? this.p.used(by, d.source) : [];
    const own = this.inside(by ?? d.node, d.source, []);
    return by && isXs(by, 'extension') && u?.to?.what === 'complexType' && !open.includes(d) ? this.then(this.whole(u.to, [...open, d]), own) : own;
  }
  private overlap(a: Spot, b: Spot): boolean {
    if (a.any && b.any) { const list = (w: { node: Node; file: File }) => { const v = (w.node.attrs.namespace ?? '##any').trim().split(/\s+/); return v.some(x => x === '##any' || x === '##other') || w.node.attrs.notNamespace !== undefined ? undefined : v.map(x => x === '##targetNamespace' ? w.file.uri : x === '##local' ? '' : x); }, x = list(a.any), y = list(b.any); return x ? x.some(u => this.p.admits(b.any!, u)) : y ? y.some(u => this.p.admits(a.any!, u)) : true; }
    if (a.any || b.any) { const [w, n] = a.any ? [a.any, b.names!] : [b.any!, a.names!]; return n.some(x => this.p.admits(w, x.uri)); }
    return a.names!.some(x => b.names!.some(y => sameName(x, y)));
  }
  /** For each element of a message, it has to be clear which place of the schema it belongs to, without looking further. */
  private ambiguous(d: Declaration) {
    this.spots = 0;
    let all: Part;
    try { all = this.whole(d); } catch (e) { if (!(e instanceof RangeError)) throw e; this.say('too-large', d, 'This type is too large to check if it is always clear what an element belongs to'); return; }
    const seen = new Set<Spot>(), open = [...all.first], clash = (l: Iterable<Spot>) => {
      const names = new Map<string, Spot>(), any: Spot[] = [];
      for (const s of l) {
        const hit = any.find(x => x.particle !== s.particle && this.overlap(x, s)) ?? (s.any ? [...names.values()].find(x => this.overlap(x, s)) : s.names!.map(n => names.get(`{${n.uri}}${n.local}`)).find(x => x && x.particle !== s.particle));
        if (hit) { this.say('ambiguous', d, `It is not clear whether an element belongs to ${hit.label === s.label ? `one ${s.label.replace(/^an /, '')} or to the other` : [hit.label, s.label].sort().join(' or to ')}`); return; }
        if (s.any) any.push(s); else for (const n of s.names!) names.set(`{${n.uri}}${n.local}`, s);
      }
    };
    clash(all.first);
    for (let s = open.pop(); s; s = open.pop()) if (!seen.has(s)) { seen.add(s); clash(s.next); open.push(...s.next); }
  }
  private twoTypes(d: Declaration) {
    for (const same of Map.groupBy(this.p.contentOf(d).elements, e => `{${e.name?.uri}}${e.name?.local}`).values()) {
      const types = same.map(e => this.p.typeOf(e)).filter(t => !t || !('unknown' in t));
      if (types.some(t => !this.same(t, types[0]))) this.say('two-types', d, `"${same[0].name?.local}" is there several times with different types`);
    }
  }
  private attributes(d: Declaration) {
    const all: Name[] = [], twice = (n?: Name) => { if (!n) return; if (all.some(x => sameName(x, n))) this.say('attribute-twice', d, `The attribute "${n.local}" is there twice`); else all.push(n); };
    const go = (n: Node, f: File, open: Declaration[]) => { for (const x of n.nodes) { const [u] = this.p.used(x, f, 'ref'); if (isXs(x, 'attribute')) { if (x.attrs.use?.trim() !== 'prohibited') twice(this.p.own(x, f)?.name ?? u?.name); } else if (isXs(x, 'attributeGroup') && u?.to && !open.includes(u.to)) go(u.to.node, u.to.source, [...open, u.to]); } };
    const by = this.p.derivation(d.node), [u] = by ? this.p.used(by, d.source) : [];
    if (by && isXs(by, 'extension') && u?.to?.what === 'complexType') all.push(...this.p.contentOf(u.to).attributes.flatMap(a => a.name ? [a.name] : []));
    go(by ?? d.node, d.source, []);
    if (this.p.contentOf(d).attributes.filter(a => this.from(this.p.typeOf(a), { builtIn: 'ID' }) === true).length > 1) this.say('attribute-twice', d, 'It has more than one ID');
  }
  private all(d: Declaration) {
    const go = (n: Node) => { for (const x of n.nodes) { if (isXs(n, 'all') && isXs(x, 'element') && this.times(x)[1] > 1) this.say('all', { file: d.file, pointer: x.pointer }, 'In "xs:all", an element can be there only once'); if (isXs(x, 'sequence', 'choice', 'all', 'complexContent', 'extension', 'restriction', 'group')) go(x); } };
    go(d.node);
  }
  /** How often each element can be there, over everything around it. */
  private counts(d: Declaration): Map<string, { d: Declaration; min: number; max: number }> {
    const out = new Map<string, { d: Declaration; min: number; max: number }>(), go = (n: Node, f: File, a: number, b: number, open: Declaration[]) => {
      for (const x of n.nodes) {
        if (!isXs(x, 'element', 'group', 'sequence', 'choice', 'all')) continue;
        const [min, max] = this.times(x), inChoice = isXs(n, 'choice') && n.nodes.filter(y => isXs(y, 'element', 'group', 'sequence', 'choice', 'any')).length > 1, low = inChoice ? 0 : a * min, high = b && max ? b * max : 0, to = this.p.own(x, f) ?? this.p.used(x, f, 'ref')[0]?.to;
        if (isXs(x, 'element')) { if (to?.name) { const k = `{${to.name.uri}}${to.name.local}`, c = out.get(k); out.set(k, { d: to, min: (c?.min ?? 0) + low, max: (c?.max ?? 0) + high }); } } else if (isXs(x, 'group')) { if (to && !open.includes(to)) go(to.node, to.source, low, high, [...open, to]); } else go(x, f, low, high, open);
      }
    };
    const chain: Declaration[] = [];
    for (let t: Declaration | undefined = d; t && !chain.includes(t);) { chain.push(t); const by: Node | undefined = this.p.derivation(t.node), to: Declaration | undefined = by && this.p.used(by, t.source)[0]?.to; go(by ?? t.node, t.source, 1, 1, []); t = by && isXs(by, 'extension') && to?.what === 'complexType' ? to : undefined; }
    return out;
  }
  /** A type that restricts another one says everything again, and has to stay inside of it. */
  private restriction(d: Declaration) {
    const by = this.p.derivation(d.node), content = child(d.node, 'complexContent'), [u] = by && isXs(by, 'restriction') ? this.p.used(by, d.source) : [], base = u?.to;
    if (!by || base?.what !== 'complexType') return;
    const say = (text: string) => this.say('restriction', d, `It restricts "${base.name?.local}", but ${text}`), a = this.p.contentOf(d), b = this.p.contentOf(base), yes = (n: Node) => /^\s*(true|1)\s*$/.test(n.attrs.nillable ?? '');
    if (content && !b.any.length && !b.unknown.length) {
      const mine = this.counts(d), theirs = this.counts(base);
      for (const [k, x] of mine) {
        const y = theirs.get(k), name = x.d.name!.local;
        // A member of a substitution group can take the place of its head.
        if (!y) { if (!b.elements.some(e => sameName(e.name, x.d.name)) && x.max) say(`"${name}" is not in it`); continue; }
        if (x.min < y.min) say(`"${name}" is required there`); if (x.max > y.max) say(`"${name}" can be there more often`);
        if (this.from(this.p.typeOf(x.d), this.p.typeOf(y.d)) === false) say(`"${name}" has another type`);
        if (yes(x.d.node) && !yes(y.d.node)) say(`"${name}" cannot be null there`);
      }
      for (const [k, y] of theirs) if (y.min > 0 && !mine.has(k) && !this.p.members(y.d).some(m => mine.has(`{${m.name?.uri}}${m.name?.local}`))) say(`"${y.d.name!.local}" is required there, and is missing`);
    }
    const own = new Set(by.nodes.filter(x => isXs(x, 'attribute')).map(x => this.p.own(x, d.source) ?? this.p.used(x, d.source, 'ref')[0]?.to)), any = (t: Declaration) => t.node.nodes.concat(this.p.derivation(t.node)?.nodes ?? []).some(x => isXs(x, 'anyAttribute', 'attributeGroup'));
    for (const x of a.attributes) if (own.has(x)) { const y = b.attributes.find(e => sameName(e.name, x.name)); if (!y) { if (!any(base) && !b.unknown.length) say(`the attribute "${x.name?.local}" is not in it`); } else { if (this.from(this.p.typeOf(x), this.p.typeOf(y)) === false) say(`the attribute "${x.name?.local}" has another type`); if (y.node.attrs.use?.trim() === 'required' && x.in === d && x.node.attrs.use?.trim() !== 'required') say(`the attribute "${x.name?.local}" is required there`); } }
  }

  // ---- between declarations ----

  private names() {
    const kind = (d: Declaration) => d.what === 'complexType' || d.what === 'simpleType' ? 'type' : d.what === 'key' || d.what === 'keyref' || d.what === 'unique' ? 'rule' : d.what;
    for (const same of Map.groupBy(this.p.declarations.filter(d => d.name && (d.global || kind(d) === 'rule')), d => `${kind(d)} {${d.name!.uri}}${d.name!.local}`).values()) if (same.length > 1) this.say('name-twice', same.at(-1)!, `There is more than one ${kind(same[0])} "${same[0].name!.local}"`);
  }
  /** A name can lead to something, and it is not the right kind of thing. */
  private kinds() {
    for (const u of this.p.uses) {
      const { to } = u, complex = to?.what === 'complexType', builtIn = u.state === 'built-in' ? u.name!.local : undefined, say = (text: string) => this.say('wrong-kind', u, `"${u.written}" ${text}`);
      if (!to && builtIn === undefined) continue;
      if (u.how === 'item' || u.how === 'member' || (u.how === 'type' && isXs(u.node, 'attribute')) || (u.how === 'restricts' && u.from.what === 'simpleType')) { if (complex || builtIn === 'anyType') say('is not a simple type'); } else if (u.how === 'extends' || u.how === 'restricts') {
        const simple = Boolean(child(u.from.node, 'simpleContent')), text = complex && (this.hasText(to) || (u.how === 'restricts' && child(u.node, 'simpleType') && this.mixed(to)));
        if (simple && (complex ? !text : u.how === 'restricts' || builtIn === 'anyType')) say('has no text that this could start from'); else if (!simple && (complex ? this.hasText(to) : builtIn !== 'anyType')) say('has only a text');
      }
    }
    for (const d of this.p.declarations) if (d.global) { const seen = new Set<Declaration>(), how = d.what === 'element' ? ['substitutes'] : ['extends', 'restricts']; for (let x: Declaration | undefined = d; x; ) { if (seen.has(x)) { if (x === d) this.say('circle', d, `"${d.name?.local}" is made of itself`); break; } seen.add(x); const n: Node | undefined = x.what === 'element' ? x.node : x.what === 'simpleType' ? child(x.node, 'restriction') : this.p.derivation(x.node); x = n && this.p.used(n, x.source).find(u => how.includes(u.how))?.to; } }
  }
  private hasText(d: Declaration): boolean { return child(d.node, 'simpleContent') !== undefined; }

  private substitute(d: Declaration) {
    const [u] = this.p.used(d.node, d.source, 'substitutes');
    if (u?.to && this.from(this.p.typeOf(d), this.p.typeOf(u.to)) === false) this.say('substitute', d, `"${d.name?.local}" can take the place of "${u.to.name?.local}", so its type has to be made from the same one`);
  }
  private keys() {
    for (const c of this.p.constraints) c.fields.forEach((ways, i) => {
      for (const p of ways) for (const d of p.steps.at(-1)?.leads ?? []) {
        const t = this.p.typeOf(d), text = `Field ${i + 1} of the rule "${c.rule.name?.local}"`;
        if (d.what === 'element' && c.rule.what === 'key' && /^\s*(true|1)\s*$/.test(d.node.attrs.nillable ?? '')) this.say('key-field', c.rule, `${text} can be null`);
        // XSD allows this, but a message without it is then refused.
        if (c.rule.what === 'key' && ways.length === 1 && (d.what === 'element' ? !d.global && this.times(d.node)[0] === 0 : !d.global && d.node.attrs.use?.trim() !== 'required')) this.say('key-field', c.rule, `${text} can be missing`);
        if (t && 'id' in t && t.what === 'complexType' && !child(t.node, 'simpleContent')) this.say('key-field', c.rule, `${text} has more than a value`);
      }
    });
  }
}

export const problems = (places: XsdPlaces): Problem[] => new Rules(places).run();
/** If a value is one of a type. Nothing if it is not certain. */
export const fits = (places: XsdPlaces, raw: string, type: Type) => new Rules(places).fits(raw, type);
/** What is wrong now, and was not before. */
export function newProblems(before: XsdPlaces, after: XsdPlaces, moved: Moved = p => p): Problem[] {
  const old = new Set(problems(before).map(p => { const m = moved(p); return `${p.rule} ${m.file}#${m.pointer} ${p.text}`; }));
  return problems(after).filter(p => !old.has(`${p.rule} ${p.file}#${p.pointer} ${p.text}`));
}
