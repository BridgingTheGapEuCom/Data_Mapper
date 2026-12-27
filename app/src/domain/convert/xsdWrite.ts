import { isWhen, type Definition, type Element, type ObjectType, type Type, type UdmDocument, type Union } from '../formats';
import { elementName, SchemaModel } from '../schema';
import { boundOf, digitsIn, nothingBetween } from './limits';
import { inner, languageOf, toJson } from './pattern';
import { toXsd, xmlText } from './patternXsd';
import { Blocked, LIMITS, Stop, type Look, type Place, type Report } from './report';
import { XSD } from './xsdTypes';

// UDM to XSD 1.0. What no other definition uses becomes an element, because a message has to start with one. The other
// definitions become types.

interface Tag { tag: string; attrs?: Record<string, string | undefined>; kids?: Tag[]; text?: string }
const tag = (name: string, attrs: Tag['attrs'] = {}, kids: (Tag | undefined | false)[] = []): Tag => ({ tag: `xs:${name}`, attrs, kids: kids.filter(k => !!k) });
const escaped = (s: string) => s.replace(/[&<>"\t\n\r]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? `&#${c.charCodeAt(0)};`);
function print({ tag: name, attrs = {}, kids = [], text }: Tag, out: string[], indent = ''): void {
  const start = `${indent}<${name}${Object.entries(attrs).map(([k, v]) => v === undefined ? '' : ` ${k}="${escaped(v)}"`).join('')}`;
  if (text !== undefined) out.push(`${start}>${escaped(text).replaceAll('&#10;', '\n').replaceAll('&quot;', '"')}</${name}>`);
  else if (!kids.length) out.push(`${start}/>`);
  else { out.push(`${start}>`); for (const k of kids) print(k, out, `${indent}  `); out.push(`${indent}</${name}>`); }
}

/** What a type of UDM is called in XSD. */
export const TYPES: Record<string, string> = { string: 'string', integer: 'integer', decimal: 'decimal', float: 'double', boolean: 'boolean', date: 'date', time: 'time', dateTime: 'dateTime', binary: 'base64Binary', any: 'anyType' };
const FACETS: Record<string, string> = { minLength: 'minLength', maxLength: 'maxLength', minimum: 'minInclusive', maximum: 'maxInclusive', exclusiveMinimum: 'minExclusive', exclusiveMaximum: 'maxExclusive' }, NUMBERS = ['integer', 'decimal', 'float'], TEXTS = ['string', 'binary', 'date', 'time', 'dateTime'];
const NAME = /^[\p{L}_][\p{L}\p{Nd}\p{Mn}\p{Mc}._-]*$/u;

/** A number without an exponent, which only "double" can have. */
function digits(n: number): string {
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(String(n));
  if (!m) return String(n);
  const [, sign, first, more = '', e] = m, all = first + more, at = 1 + Number(e);
  return sign + (at <= 0 ? `0.${'0'.repeat(-at)}${all}` : all.padEnd(at, '0'));
}
const DAY = '(\\d{4})-(\\d\\d)-(\\d\\d)', CLOCK = '([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(\\.\\d+)?', ZONE = '(Z|[+-](0\\d|1[0-3]):[0-5]\\d)?';
const FORMS: Record<string, RegExp> = { date: new RegExp(`^${DAY}${ZONE}$`), time: new RegExp(`^${CLOCK}${ZONE}$`), dateTime: new RegExp(`^${DAY}T${CLOCK}${ZONE}$`), binary: /^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/ };
/** A value as XSD writes it. Nothing if the type does not have it. */
export function written(v: unknown, type: string): string | undefined {
  if (NUMBERS.includes(type)) return typeof v !== 'number' || !Number.isFinite(v) || (type === 'integer' && !Number.isInteger(v)) ? undefined : type === 'float' ? String(v) : digits(v);
  if (type === 'boolean') return typeof v === 'boolean' ? String(v) : undefined;
  if (typeof v !== 'string' || !xmlText(v)) return undefined;
  if (type === 'string') return v;
  const m = FORMS[type]?.exec(v);
  if (!m) return undefined;
  if (type.startsWith('date')) { const [y, month, d] = m.slice(1, 4).map(Number); if (y < 1 || month < 1 || month > 12 || d < 1 || d > new Date(Date.UTC(2000 + y % 400, month, 0)).getUTCDate()) return undefined; }
  return v;
}

/** What a value has to be, over all the definitions that it is made from. Only what could be written counts. */
interface Limits { minLength?: number; maxLength?: number; minimum?: number; maximum?: number; exclusiveMinimum?: number; exclusiveMaximum?: number; fractionDigits?: number; totalDigits?: number; enum?: unknown[]; patterns: string[] }
interface Plan { facets: Tag[]; all: Limits; notes: { outcome?: 'approximated' | 'lost'; code: string; text: string; significant: boolean }[] }

export function write(doc: UdmDocument, start: string | undefined, report: Report, namespace = ''): string {
  const ns = namespace.trim(), model = new SchemaModel(doc), all = new Map(doc.definitions.map(d => [d.id, d])), language = languageOf(doc.source?.format), here = { at: doc.name ?? doc.id };
  if (/\s/.test(ns) || !xmlText(ns)) throw new Stop('namespace', 'A namespace is an address or a name without spaces');
  if (/^http:\/\/www\.w3\.org\/(2001\/XMLSchema(-instance)?|XML\/1998\/namespace|2000\/xmlns\/)$/.test(ns)) throw new Stop('namespace', 'This namespace belongs to XML itself. Choose another one.');
  report.look(doc as unknown as Record<string, unknown>, here).skip('udmVersion', 'id', 'version', 'name', 'source', 'definitions');
  const placeOf = (d: Definition): Place => ({ at: model.nameOf(d), udm: { definition: d.id } });
  let ordered = false, closed = false, formats = false;

  // ---- what a type is ----

  /** Behind its references. "way" are the definitions on the way. */
  function behind(t: Type | undefined): { type: Exclude<Type, { ref: unknown }>; way: Definition[] } {
    const way: Definition[] = [];
    while (t && 'ref' in t) {
      const d = all.get(t.ref?.definition);
      if (!d) throw new Blocked('missing-definition', 'Its type is not in this schema');
      if (way.includes(d)) throw new Blocked('circle', 'Its type leads back to itself');
      way.push(d); t = d.type;
    }
    if (!t) throw new Blocked('no-type', 'It has no type');
    if ('builtin' in t && !Object.hasOwn(TYPES, t.builtin)) throw new Blocked('unknown-type', `The type "${t.builtin}" is not known`);
    return { type: t, way };
  }
  /** Several kinds of simple values are a value too. With an object or a list among them, XSD has no type for it. */
  const kindOf = (t: Type | undefined, seen: Type[] = []): 'object' | 'array' | 'any' | 'value' => {
    const { type } = behind(t);
    if ('union' in type) return !seen.includes(type) && type.union.options.length && type.union.options.every(o => kindOf(o.type, [...seen, type]) === 'value') ? 'value' : 'any';
    return 'object' in type ? 'object' : 'array' in type ? 'array' : type.builtin === 'any' ? 'any' : 'value';
  };
  /** The simple types that a value can have, one after the other. */
  const simplest = (t: Type): Type[] => { const { type } = behind(t); return 'union' in type ? type.union.options.flatMap(o => simplest(o.type)) : [t]; };
  /** A default as XSD writes it. Nothing if it does not fit, or if this is not certain. */
  const asDefault = (v: unknown, t: Type) => { for (const x of simplest(t)) { const { type } = behind(x), out = 'builtin' in type && fits(v, limitsOf(x)) ? written(v, type.builtin) : undefined; if (out !== undefined) return out; } return undefined; };
  const canBeEmpty = (t: Type) => simplest(t).some(x => { const { type } = behind(x); return 'builtin' in type && type.builtin === 'string' && fits('', limitsOf(x)) === true; });

  /** If a value fits. Nothing if that is not certain. */
  const fits = (v: unknown, l: Limits): boolean | undefined => {
    const n = v as number, size = typeof v === 'string' ? [...v].length : 0;
    if ((l.enum && !l.enum.includes(v)) || n < l.minimum! || n > l.maximum! || n <= l.exclusiveMinimum! || n >= l.exclusiveMaximum! || size < l.minLength! || size > l.maxLength!) return false;
    if (typeof v === 'number' && ((x = digitsIn(v)) => x && (x.fraction > l.fractionDigits! || x.total > l.totalDigits!))()) return false;
    const each = l.patterns.map(p => {
      const j = language === 'json' ? { text: `^(?:${inner(p) ?? p})$`, differs: false } : toJson(p, language), s = String(v);
      return j && (!j.differs || /^[A-Za-z0-9]*$/.test(s)) ? new RegExp(j.text, 'u').test(s) : undefined;
    });
    return each.includes(false) ? false : each.includes(undefined) ? undefined : true;
  };
  const plans = new Map<string, Plan>();
  function planOf(d: Definition): Plan {
    const there = plans.get(d.id);
    if (there) return there;
    const { type } = behind(d.type), b = 'builtin' in type ? type.builtin : '', base: Limits = 'ref' in d.type ? planOf(all.get(d.type.ref.definition)!).all : { patterns: [] };
    const p: Plan = { facets: [], all: { ...base, patterns: [...base.patterns] }, notes: [] }, done = new Set<string>();
    let fewer = false;
    // For each end of a range, XSD takes only one facet: the one that counts.
    const ends = new Map<boolean, Tag>();
    const facet = (name: string, value: string) => { const t = tag(name, { value }); p.facets.push(t); return t; }, note = (code: string, text: string, significant = true, outcome: 'approximated' | 'lost' = 'lost') => { p.notes.push({ outcome, code, text, significant }); };
    // The allowed values come last, because each of them has to fit the other limits.
    for (const { kind, value: v } of (d.constraints ?? []).toSorted((a, b) => Number(a.kind === 'enum') - Number(b.kind === 'enum'))) {
      const length = kind === 'minLength' || kind === 'maxLength', amount = Object.hasOwn(FACETS, kind) && !length, digit = kind === 'fractionDigits' || kind === 'totalDigits';
      if (kind === 'format') { note('format', `XSD has no format "${String(v)}"`, false); continue; }
      if (!length && !amount && !digit && kind !== 'enum' && kind !== 'pattern') { note('unknown-limit', `The limit "${kind}" is not known`); continue; }
      if (!(length ? TEXTS.includes(b) && Number.isInteger(v) && (v as number) >= 0 : amount ? NUMBERS.includes(b) && Number.isFinite(v) : digit ? (b === 'integer' || b === 'decimal') && Number.isInteger(v) && (v as number) >= (kind === 'totalDigits' ? 1 : 0) : kind === 'enum' ? b && b !== 'any' && Array.isArray(v) : TEXTS.includes(b) && typeof v === 'string')) { note('bad-limit', `The limit "${kind}" does not fit the type`); continue; }
      if (done.has(kind)) { note('second-limit', `The limit "${kind}" is there twice`); continue; }
      done.add(kind);
      if (digit) {
        // In XSD, a number never has more digits after the point than it has in all, and a whole number has none.
        const n = v as number, now = p.all[kind];
        if ((kind === 'fractionDigits' && b === 'integer') || (now !== undefined && n >= now)) continue;
        p.all[kind] = n;
        if (base.enum) { fewer = true; continue; }
        facet(kind, String(n));
      } else if (amount) {
        const low = /min/i.test(kind), open = kind.startsWith('ex'), whole = b === 'integer', n = !whole ? v as number : low !== open ? Math.ceil(v as number) : Math.floor(v as number), now = boundOf(p.all, low), next = { v: n, open };
        if (n !== v) note('rounded', `The limit ${v as number} becomes ${n}, which is the same for whole numbers`, false, 'approximated');
        // The type that it is made from already says this, or another limit here.
        const looser = (k: string) => note('looser-limit', `The limit "${k}" is left out, because another one here is stricter, and XSD takes only one for each end`, false);
        if (now && ((low ? n < now.v : n > now.v) || (n === now.v && (now.open || !open)))) { if (ends.has(low)) looser(kind); continue; }
        const other = boundOf(p.all, !low);
        if (low ? nothingBetween(next, other) : nothingBetween(other, next)) { note('contradiction', `The limit "${kind}" contradicts another one, so nothing would be allowed`); continue; }
        if (((x = digitsIn(n)) => x && (x.fraction > base.fractionDigits! || x.total > base.totalDigits!))()) { note('limit-digits', `XSD does not allow the limit ${n} here, because it has more digits than the type that this is made from`); continue; }
        p.all[kind as 'minimum'] = n;
        // XSD only takes a limit that is itself an allowed value. The ones that are left say the same.
        if (base.enum) { fewer = true; continue; }
        const there = ends.get(low);
        if (there) { p.facets.splice(p.facets.indexOf(there), 1); looser(open ? kind.replace('exclusiveM', 'm') : kind.replace('m', 'exclusiveM')); }
        ends.set(low, facet(FACETS[kind], b === 'float' ? String(n + 0) : digits(n + 0)));
      } else if (length) {
        if (b !== 'string') { note('length', `XSD cannot limit how many characters a "${b}" has`); continue; }
        const low = kind === 'minLength', n = v as number, now = p.all[kind], other = p.all[low ? 'maxLength' : 'minLength'];
        // The type that it is made from already says this.
        if (now !== undefined && (low ? n <= now : n >= now)) continue;
        if (other !== undefined && (low ? n > other : n < other)) { note('contradiction', `The limit "${kind}" contradicts another one, so nothing would be allowed`); continue; }
        p.all[kind] = n;
        facet(kind, digits(n + 0));
      } else if (kind === 'enum') {
        const all = v as unknown[], good = [...new Set(all.filter(x => written(x, b) !== undefined && fits(x, p.all) !== false))];
        if (good.some(x => fits(x, p.all) === undefined)) { note('values', 'It is not certain that the allowed values fit the pattern, so they are left out'); continue; }
        if (!good.length) { note('bad-limit', 'None of the allowed values fits the type and its limits'); continue; }
        if (good.length < all.length) note('values', 'Some of the allowed values do not fit the type or its limits, or are there twice. They are left out.', false, 'approximated');
        p.all.enum = good;
        // XSD has no list of values for this type.
        if (b === 'boolean') facet('pattern', good.map(x => x ? 'true|1' : 'false|0').join('|')); else for (const x of good) facet('enumeration', written(x, b)!);
      } else {
        const x = toXsd(v as string, language);
        if (!x) { note('pattern', 'It is not certain what this pattern means in XSD, so it is left out'); continue; }
        if (x.differs) note('pattern-signs', 'The pattern has signs such as "\\d", "\\s" or "." that can stand for other characters in XSD', true, 'approximated');
        p.all.patterns.push(v as string); facet('pattern', x.text);
      }
    }
    if (fewer && p.all.enum === base.enum) {
      const left = base.enum!.filter(x => fits(x, p.all));
      if (!left.length) note('contradiction', 'None of the allowed values fits the limits, so nothing would be allowed');
      else { p.all.enum = left; for (const x of left) facet('enumeration', written(x, b)!); }
    }
    plans.set(d.id, p);
    return p;
  }
  const limitsOf = (t: Type): Limits => 'ref' in t ? planOf(all.get(t.ref.definition)!).all : { patterns: [] };

  // ---- names ----

  const named = doc.definitions.filter(d => d.name), taken = new Set(named.map(d => d.name!)), names = new Map<string, string>(), counts = Map.groupBy(named, d => d.name), wanted = new Set<Definition>(), extra: Tag[] = [];
  const free = (base: string) => { let name = base; for (let n = 2; taken.has(name); n++) name = `${base}_${n}`; taken.add(name); return name; };
  const asName = (s: string) => s.replace(/[^\p{L}\p{Nd}._-]+/gu, '_').replace(/^(?![\p{L}_])/u, '_');
  const nameOf = (d: Definition) => {
    let name = names.get(d.id);
    if (name === undefined) names.set(d.id, name = NAME.test(d.name!) ? d.name! : free(asName(d.name!)));
    return name;
  };
  const refTo = (d: Definition) => { wanted.add(d); return `${ns ? 'tns:' : ''}${nameOf(d)}`; };

  /** What is said about a definition is said once, however often it is written. */
  const told = new Set<string>(), described = new Map<string, Tag>(), wordsWritten = new Set<string>();
  /** With the description of the definition, which comes first. */
  const wordsOf = (d: Definition) => { const words = described.get(d.id); if (words) wordsWritten.add(d.id); return words; }, withWords = (d: Definition, t: Tag): Tag => { const words = wordsOf(d); return words ? { ...t, kids: [words, ...t.kids ?? []] } : t; };
  function tell(d: Definition) {
    if (told.has(d.id)) return;
    told.add(d.id);
    const place = placeOf(d), look = report.look(d as unknown as Record<string, unknown>, place);
    look.skip('id', 'constraints'); look.take('type', 'name');
    const words = about(d, look);
    if (words) described.set(d.id, words);
    if ('union' in d.type) {
      const { kind, options } = d.type.union;
      if (kindOf(d.type) === 'any') report.note({ outcome: 'lost', code: 'several-kinds', text: `It can be ${options.map(o => o.name).join(' or ')}. XSD has only one content for an element, so here it can be anything.`, significant: true, ...place });
      else report.note({ outcome: 'approximated', code: 'first-kind', text: `In XML, every value is a text, and the first of these types that it fits counts: ${byForm(d.type.union).map(o => o.name).join(', ')}`, significant: kind !== 'anyOf', ...place });
    }
    const { notes } = planOf(d);
    report.preserved += Math.max(0, (d.constraints?.length ?? 0) - notes.length);
    for (const n of notes) report.note({ outcome: 'lost', ...n, ...place });
  }

  // ---- types ----

  /** The type as a name, or as what is written in place. */
  type Written = { type: string } | { inline: Tag };
  /** The order counts. A text comes last, because everything is a text. What was made from an XSD has its order already. */
  const byForm = (u: Union) => u.kind === 'anyOf' ? u.options : u.options.toSorted((a, b) => Number(canBeText(a.type)) - Number(canBeText(b.type)));
  const canBeText = (t: Type) => simplest(t).some(x => { const { type } = behind(x); return 'builtin' in type && type.builtin === 'string'; });
  function simple(t: Type, inside: string[]): Written {
    if ('builtin' in t) { if (['date', 'time', 'dateTime'].includes(t.builtin)) formats = true; return { type: `xs:${TYPES[t.builtin]}` }; }
    if ('union' in t) {
      const each = byForm(t.union).map(o => simple(o.type, inside)), names = each.flatMap(x => 'type' in x ? [x.type] : []);
      // The names come first in XSD. If the order counts, they are written like the others.
      const last = each.findLastIndex(x => 'type' in x), mixed = each.findIndex(x => 'inline' in x) < last && names.length < each.length;
      return { inline: tag('simpleType', {}, [mixed ? tag('union', {}, each.map(x => 'inline' in x ? x.inline : tag('simpleType', {}, [tag('restriction', { base: x.type })]))) : tag('union', { memberTypes: names.length ? names.join(' ') : undefined }, each.map(x => 'inline' in x && x.inline))]) };
    }
    const d = all.get((t as { ref: { definition: string } }).ref.definition)!;
    if (d.name) return { type: refTo(d) };
    tell(d);
    const { facets } = planOf(d);
    return facets.length ? { inline: withWords(d, tag('simpleType', {}, [restriction(d, inside)])) } : simple(d.type, inside);
  }
  const restriction = (d: Definition, inside: string[]) => { const base = simple(d.type, inside); return tag('restriction', { base: 'type' in base ? base.type : undefined }, ['inline' in base && base.inline, ...planOf(d).facets]); };

  /** The type of an element. A list is not one. */
  function content(t: Type, inside: string[]): Written {
    if (inside.length > LIMITS.depth) throw new Blocked('too-deep', `Types are inside each other more than ${LIMITS.depth} levels deep`);
    const kind = kindOf(t);
    if (kind === 'array') throw new Blocked('list-in-list', 'A list directly in a list needs a name for the inner one in XML');
    if (kind === 'value') return simple(t, inside);
    if (kind === 'any') { through(t); return { type: 'xs:anyType' }; }
    const d = all.get('ref' in t ? t.ref.definition : '');
    if (!d) throw new Blocked('no-definition', 'An object has to be a definition of its own');
    if (d.name) return { type: refTo(d) };
    if (inside.includes(d.id)) throw new Blocked('circle', 'It contains itself, and has no name to refer to');
    tell(d);
    return 'ref' in d.type ? content(d.type, [...inside, d.id]) : { inline: withWords(d, complex(d, (d.type as { object: ObjectType }).object, inside)) };
  }
  /** Definitions that XSD has no type for, so they are written where they are used. */
  function through(t: Type) {
    for (const d of behind(t).way) {
      if (d.name && !told.has(d.id)) report.note({ outcome: 'approximated', code: 'in-place', text: 'XSD has no type for this. It is written in each place that uses it.', significant: false, ...placeOf(d) });
      tell(d);
    }
  }
  const only = (o: ObjectType, role: string) => o.elements.filter(e => e.role === role), isText = (o: ObjectType) => only(o, 'text').length > 0, isMixed = (o: ObjectType) => isText(o) && o.elements.some(e => e.role !== 'text' && e.role !== 'attribute');

  const typeOf = (d: Definition): Tag => withWords(d, typeWith(d));
  function typeWith(d: Definition): Tag {
    const name = nameOf(d);
    if (kindOf(d.type) === 'value') return 'union' in d.type ? { ...(simple(d.type, [d.id]) as { inline: Tag }).inline, attrs: { name } } : tag('simpleType', { name }, [restriction(d, [d.id])]);
    if ('object' in d.type) return { ...complex(d, d.type.object, []), attrs: { name, mixed: isMixed(d.type.object) ? 'true' : undefined } };
    // Another name for the same.
    const c = content(d.type, [d.id]), o = (behind(d.type).type as { object: ObjectType }).object, mixed = isMixed(o) ? 'true' : undefined;
    return 'inline' in c ? { ...c.inline, attrs: { ...c.inline.attrs, name } } : tag('complexType', { name, mixed }, [tag(isText(o) && !mixed ? 'simpleContent' : 'complexContent', {}, [tag('extension', { base: c.type })])]);
  }

  function complex(d: Definition, o: ObjectType, before: string[]): Tag {
    const inside = [...before, d.id], own = report.look(o as unknown as Record<string, unknown>, placeOf(d)), attributes: Tag[] = [], parts = new Map<Element, Tag>(), used = new Set<string>(), mixed = isMixed(o);
    own.skip('elements', 'composition');
    own.note('entries', 'lost', 'dynamic-entries', 'XSD cannot describe elements by a type if their names are not known. The dynamic entries are left out.', true);
    closed = true;
    let base: string | undefined;
    // First the rules between the fields, because they say what has to be there.
    const grouped = new Set<string>(), loose = new Set<string>(), groups = (o.composition ?? []).flatMap(c => {
      if (isWhen(c) || c.kind === 'anyOf') {
        const l = report.look(c as unknown as Record<string, unknown>, own.place), by = isWhen(c) && o.elements.find(e => e.id === c.by)?.name;
        l.skip('by', 'cases', 'required', 'options');
        l.note('kind', 'lost', isWhen(c) ? 'case-rule' : 'any-of', isWhen(c) ? `XSD 1.0 cannot say that other fields depend on the value of "${by || 'a field'}". They can all be there, and all be left out.` : 'XSD cannot say that at least one of several fields has to be there, if more of them can be there. They can all be left out.', true);
        return [];
      }
      const l = report.look(c as unknown as Record<string, unknown>, own.place), options = c.kind === 'oneOf' && Array.isArray(c.options) ? c.options.map(x => x.map(i => o.elements.find(e => e.id === i))) : [], members = options.flat();
      const lost = (code: string, text: string) => { l.skip('required', 'options'); l.note('kind', 'lost', code, text, true); for (const e of members) if (e) loose.add(e.id); return []; };
      if (options.length < 2 || options.some(x => !x.length || x.includes(undefined))) return lost('composition', c.kind === 'oneOf' ? 'This "oneOf" is not complete' : `The rule "${c.kind}" is not known`);
      if (members.some(e => e!.role === 'attribute' || e!.role === 'text')) return lost('choice-role', 'XSD can only choose between elements, and here one option has an attribute or a text. All of these fields can be left out.');
      if (members.some((e, i) => grouped.has(e!.id) || members.indexOf(e) !== i)) return lost('composition', 'A field is in several options');
      for (const e of members) grouped.add(e!.id);
      l.take('kind', 'required', 'options');
      if (c.required && options.some(x => x.length > 1 && !x.some(e => e!.required))) report.note({ outcome: 'approximated', code: 'empty-option', text: 'One option has only fields that can be left out. XSD then also allows none of the options.', significant: true, ...own.place });
      return [{ required: c.required, options: options as Element[][] }];
    });
    const alone = new Set(groups.flatMap(g => g.options.filter(x => x.length === 1).flat()));
    for (const e of o.elements) {
      report.field();
      const place: Place = { at: `${model.nameOf(d)} / ${elementName(e)}`, udm: { definition: d.id, element: e.id } };
      report.attempt(place, () => {
        const l = report.look(e as unknown as Record<string, unknown>, place), must = (e.required && !loose.has(e.id)) || alone.has(e), text = e.role === 'text', attribute = e.role === 'attribute';
        l.skip('id'); l.take('name', 'type', 'required');
        if (e.role === 'property') l.note('role', 'approximated', 'role-property', 'A field that is not for XML becomes an element', true);
        else if (text || attribute || e.role === 'element') l.take('role'); else l.note('role', 'lost', 'role', `The role "${e.role}" is not known. It becomes an element.`, true);
        for (const k of ['examples', 'deprecated'] as const) l.note(k, 'lost', 'remark', `XSD has no place for "${k}"`, false);
        l.note('access', 'lost', 'access', `XSD cannot say that a field is ${e.access === 'writeOnly' ? 'only for requests' : 'only for responses'}`, true);
        if (e.sensitive === true) l.note('sensitive', 'lost', 'sensitive', 'XSD cannot say that a field is sensitive', true);
        else l.note('sensitive', 'lost', 'not-sensitive', 'XSD cannot say that a field is not sensitive', false);
        const key = text ? 'text' : `${attribute ? '@' : ''}${e.name}`;
        if (used.has(key)) throw new Blocked('same-name', text ? 'An object can have only one text' : `Two ${attribute ? 'attributes' : 'elements'} of this object are called "${e.name}"`);
        used.add(key);
        if (!text && (!NAME.test(e.name ?? '') || (attribute && e.name === 'xmlns'))) throw new Blocked('name', `XML does not allow the name "${e.name}"`);
        const { type } = behind(e.type), kind = kindOf(e.type), notes = [about(e, l)];
        if (text || attribute) {
          if (e.nullable) l.note('nullable', 'lost', 'null', `${text ? 'A text' : 'An attribute'} cannot be null in XML`, true); else l.take('nullable');
          if (kind === 'object' || kind === 'array') throw new Blocked('no-value', `${text ? 'The text of an element' : 'An attribute'} cannot be ${kind === 'object' ? 'an object' : 'a list'}`);
          if (kind === 'any') through(e.type);
        }
        if (text) {
          l.note('default', 'lost', 'default', 'A text has no default in XSD', false);
          if (mixed) {
            report.note({ outcome: 'approximated', code: 'mixed', text: `There are elements beside it, so text can be anywhere between them. Its type${e.required ? ', its limits, and that it has to be there, are' : ' and its limits are'} not kept.`, significant: true, ...place });
            return;
          }
          const s = kind === 'any' ? { type: 'xs:anySimpleType' } : simple(e.type, inside);
          if (!e.required) {
            const free = kind === 'any' || canBeEmpty(e.type);
            report.note({ outcome: 'approximated', code: 'text-required', text: `In XML, a text that is missing is an empty text${free ? '' : ', and here it has to fit its type'}`, significant: !free, ...place });
          }
          if ('type' in s) base = s.type;
          else {
            // Here, a type can only be named.
            const name = free(`${asName(model.nameOf(d))}_text`);
            extra.push({ ...s.inline, attrs: { name } }); base = `${ns ? 'tns:' : ''}${name}`;
            report.note({ outcome: 'approximated', code: 'added-type', text: `XSD needs a type with a name here. It is called "${name}".`, significant: false, ...place });
          }
          return;
        }
        if (attribute) {
          const s = kind === 'any' ? { type: 'xs:anySimpleType' } : simple(e.type, inside), value = !must && kind === 'value' ? asDefault(e.default, e.type) : undefined;
          if (value !== undefined) l.take('default'); else l.note('default', 'lost', 'default', must ? 'An attribute that has to be there has no default in XSD' : 'The default does not fit the type, or this is not certain', false);
          attributes.push(tag('attribute', { name: e.name, type: 'type' in s ? s.type : undefined, use: must ? 'required' : undefined, default: value }, [...notes, 'inline' in s && s.inline]));
          return;
        }
        if ('array' in type) { parts.set(e, list(e, type.array, must, l, notes, inside)); return; }
        const s = content(e.type, inside), value = kind === 'value' && e.default !== undefined ? asDefault(e.default, e.type) : undefined;
        if (value !== undefined) l.note('default', 'approximated', 'empty-default', 'In XSD, the default of an element counts when it is empty, not when it is left out. So it can also be empty.', value !== '' && !canBeEmpty(e.type));
        else l.note('default', 'lost', 'default', 'The default does not fit the type, or this is not certain', false);
        l.take('nullable');
        parts.set(e, tag('element', { name: e.name, type: 'type' in s ? s.type : undefined, minOccurs: must ? undefined : '0', nillable: e.nullable ? 'true' : undefined, default: value }, [...notes, 'inline' in s && s.inline]));
      });
    }
    if (parts.size > 1) ordered = true;
    const body: Tag[] = [], put = new Set<unknown>(), of = (es: Element[]) => es.flatMap(e => parts.get(e) ?? []);
    for (const e of o.elements) {
      const g = groups.find(g => g.options.some(x => x.includes(e)));
      if (!g) { body.push(...of([e])); continue; }
      if (put.has(g)) continue;
      put.add(g);
      body.push(tag('choice', { minOccurs: g.required ? undefined : '0' }, g.options.map(x => { const p = of(x); return x.length === 1 ? p[0] : tag('sequence', {}, p); })));
    }
    if (base) return tag('complexType', {}, [tag('simpleContent', {}, [tag('extension', { base }, attributes)])]);
    return tag('complexType', { mixed: mixed ? 'true' : undefined }, [body.length > 0 && tag('sequence', {}, body), ...attributes]);
  }
  function about(e: Element | Definition, l: Look): Tag | undefined {
    if (e.description === undefined) return undefined;
    if ('role' in e && e.role === 'text') { l.note('description', 'lost', 'description', 'XSD has no place for the description of a text', false); return undefined; }
    const good = xmlText(e.description);
    if (good) l.take('description'); else l.note('description', 'approximated', 'characters', 'The description has characters that XML does not allow. They are left out.', false);
    return tag('annotation', {}, [{ tag: 'xs:documentation', text: good ? e.description : [...e.description].filter(xmlText).join('') }]);
  }
  /** A list is an element that repeats. */
  function list(e: Element, a: { items: Type; minItems?: number; maxItems?: number; nullableItems?: boolean; uniqueItems?: boolean }, must: boolean, l: Look, notes: (Tag | undefined)[], inside: string[]): Tag {
    through(e.type);
    const look = report.look(a as unknown as Record<string, unknown>, l.place), low = a.minItems ?? 0, s = content(a.items, inside);
    look.skip('items'); look.take('minItems', 'nullableItems');
    if (a.uniqueItems === true) look.note('uniqueItems', 'lost', 'unique', 'XSD cannot say here that no entry is there twice', true); else look.skip('uniqueItems');
    if (e.nullable) l.note('nullable', 'lost', 'null', 'A whole list cannot be null in XML', true); else l.take('nullable');
    l.note('default', 'lost', 'default', 'A list has no default in XSD', false);
    if (a.maxItems !== undefined && a.maxItems < low) look.note('maxItems', 'lost', 'contradiction', 'It allows fewer entries than it needs', true); else look.take('maxItems');
    const high = a.maxItems === undefined || a.maxItems < low ? 'unbounded' : digits(a.maxItems);
    if (high === '1' || high === '0') report.note({ outcome: 'approximated', code: 'short-list', text: 'A list with one entry at most looks like a single element in XML', significant: false, ...l.place });
    if (must && !low) report.note({ outcome: 'approximated', code: 'empty-list', text: 'In XML, an empty list and no list are the same. So it can be left out.', significant: true, ...l.place });
    const one = tag('element', { name: e.name, type: 'type' in s ? s.type : undefined, minOccurs: must && low === 1 ? undefined : !must && low === 1 ? '0' : digits(low), maxOccurs: high === '1' ? undefined : high, nillable: a.nullableItems === true || (language === 'json' && 'type' in s && s.type === 'xs:anyType') ? 'true' : undefined }, [...notes, 'inline' in s && s.inline]);
    // It can be left out, but if it is there, it needs its entries. One entry is always there with the element itself.
    return !must && low > 1 ? tag('sequence', { minOccurs: '0' }, [one]) : one;
  }

  // ---- the file ----

  /** The named definitions that a definition uses, also through others without a name. */
  function uses(d: Definition): Set<Definition> {
    const found = new Set<Definition>(), seen = new Set<Definition>(), next: (Type | undefined)[] = [d.type];
    for (let t; next.length;) {
      t = next.pop();
      if (!t) continue;
      if ('array' in t) next.push(t.array.items);
      else if ('object' in t) next.push(...t.object.elements.map(e => e.type));
      else if ('union' in t) next.push(...t.union.options.map(o => o.type));
      else if ('ref' in t) { const x = all.get(t.ref?.definition); if (x?.name) found.add(x); else if (x && !seen.has(x)) { seen.add(x); next.push(x.type); } }
    }
    return found;
  }
  const first = start === undefined ? undefined : all.get(start);
  if (start !== undefined && !first?.name) throw new Blocked('no-start', 'The definition to start with is not in this schema');
  /** Everything that some definitions lead to, one by one. */
  const reach = (from: Definition[]) => { const found = new Set<Definition>(), next = [...from]; for (let d; (d = next.pop());) for (const x of uses(d)) if (!found.has(x)) { found.add(x); next.push(x); } return found; };
  const itself = new Set<Definition>(), others = new Set<Definition>();
  if (first) { if (reach([first]).has(first)) itself.add(first); } else for (const d of named) for (const x of uses(d)) (x === d ? itself : others).add(x);
  /** As a type, if there can be one. */
  const want = (d: Definition) => { if (!['array', 'any'].includes(kindOf(d.type))) refTo(d); };
  const elements: Tag[] = [], types: Tag[] = [], renamed = new Set<Definition>();
  const rename = (d: Definition, element: boolean) => {
    if (counts.get(d.name)!.length > 1) throw new Blocked('same-name', `Two definitions are called "${d.name}"`);
    if (nameOf(d) === d.name || renamed.has(d)) return;
    renamed.add(d);
    report.note({ outcome: 'approximated', code: 'renamed', text: `XML does not allow this name. It becomes "${nameOf(d)}".`, significant: element, ...placeOf(d) });
  };
  for (const d of first ? [first] : doc.definitions) report.attempt(placeOf(d), () => {
    if (!d.name) { if (!model.usesOf(d.id).length) report.note({ outcome: 'lost', code: 'not-used', text: 'It has no name and nothing uses it', significant: false, ...placeOf(d) }); return; }
    if (others.has(d)) return;
    const kind = kindOf(d.type), root = d === first || kind === 'object' || kind === 'any';
    if (kind === 'array') {
      const says = 'A list needs an element around it in XML, and this one has none';
      if (first) throw new Blocked('list-alone', says);
      tell(d);
      report.note({ outcome: 'lost', code: 'list-alone', text: says, significant: true, ...placeOf(d) });
      for (const x of uses(d)) want(x);
      return;
    }
    if (!root) { refTo(d); return; }
    rename(d, true); tell(d);
    // A type that is used again inside needs a name.
    if (itself.has(d)) elements.push(tag('element', { name: nameOf(d), type: refTo(d) }));
    else {
      const t = kind === 'any' ? undefined : kind === 'object' && 'ref' in d.type ? content(d.type, [d.id]) : { inline: typeWith(d) };
      if (t && 'inline' in t) t.inline = { ...t.inline, attrs: { ...t.inline.attrs, name: undefined } };
      elements.push(tag('element', { name: nameOf(d), type: !t ? 'xs:anyType' : 'type' in t ? t.type : undefined }, [wordsOf(d), t && 'inline' in t && t.inline]));
    }
  });
  // Definitions that only use each other: none of them is the start.
  if (!first) {
    const reached = reach(named.filter(d => !others.has(d)));
    for (const d of named) if (others.has(d) && !reached.has(d)) report.attempt(placeOf(d), () => want(d));
  }
  // The list grows while it is worked on.
  for (const d of wanted) report.attempt(placeOf(d), () => { rename(d, false); tell(d); types.push(typeOf(d)); });
  if (!elements.length && !first) report.note({ outcome: 'approximated', code: 'no-element', text: 'The file has only types, and a message needs an element. Choose a definition to start with, if the file is for messages.', significant: false, ...here });
  for (const id of described.keys()) if (!wordsWritten.has(id)) report.note({ outcome: 'lost', code: 'description', text: 'XSD has no type for this, so there is no place for its description', significant: false, ...placeOf(all.get(id)!) });
  // A validator for JSON Schema only looks at "format" if it is told to.
  if (formats && language === 'json') report.note({ outcome: 'approximated', code: 'format-checked', text: 'XSD always checks dates and times. In JSON Schema, "format" can be only a remark, so a message with another text can fit there and not here.', significant: true, ...here });
  if (ordered) report.note({ outcome: 'approximated', code: 'order', text: 'XSD needs an order of the elements, and UDM does not know one. The order of the fields is used.', significant: true, ...here });
  if (closed) report.note({ outcome: 'approximated', code: 'closed', text: 'XSD only allows the fields that are described. UDM does not say if there can be others.', significant: true, ...here });

  const out = ['<?xml version="1.0" encoding="UTF-8"?>', `<!-- ${[...`Generated from "${doc.name ?? doc.id}" ${doc.version}. Not the original contract.`].filter(xmlText).join('').replace(/-(?=-)/g, '- ')} -->`];
  print(tag('schema', { 'xmlns:xs': XSD, 'xmlns:tns': ns || undefined, targetNamespace: ns || undefined, elementFormDefault: ns ? 'qualified' : undefined }, [...elements, ...types, ...extra]), out);
  return `${out.join('\n')}\n`;
}
