import { fieldsIn, valuesText } from '../rules';
import { isWhen, type Composition, type Definition, type Element, type Entries, type ObjectType, type Type, type UdmDocument, type Union, type When } from '../formats';
import { elementName, SchemaModel } from '../schema';
import { languageOf, toJson } from './pattern';
import { boundOf, mostWith, stepOfDigits } from './limits';
import { step } from './read';
import { Blocked, LIMITS, type Look, type Place, type Report } from './report';

const NUMBERS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'format'];
/** The limits that stand beside a list of types, by the type that they are for. */
const LIMITS_OF: Record<string, string[] | undefined> = { string: ['minLength', 'maxLength', 'pattern', 'format'], integer: NUMBERS, number: NUMBERS, array: ['items', 'minItems', 'maxItems', 'uniqueItems'], object: ['properties', 'required', 'additionalProperties', 'patternProperties', 'propertyNames', 'oneOf', 'anyOf', 'allOf'] };

// UDM to JSON Schema 2020-12, which is also the language of the schemas in OpenAPI 3.1.

const DRAFT = 'https://json-schema.org/draft/2020-12/schema';
const TYPES: Record<string, Record<string, unknown>> = {
  string: { type: 'string' }, integer: { type: 'integer' }, decimal: { type: 'number' }, float: { type: 'number' }, boolean: { type: 'boolean' }, any: {}, binary: { type: 'string', contentEncoding: 'base64' },
  date: { type: 'string', format: 'date' }, time: { type: 'string', format: 'time' }, dateTime: { type: 'string', format: 'date-time' },
};
const LENGTHS = ['minLength', 'maxLength'], AMOUNTS = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'], NOT_NULL = ['string', 'number', 'boolean', 'object', 'array'];
/** Formats that the import takes as a type. */
const AS_TYPE: Record<string, string> = { date: 'date', time: 'time', 'date-time': 'dateTime' };
type Schema = Record<string, unknown>;

/** What is different between a file that is only a schema, and one that has schemas in it. */
interface Kind { label: string; at: string; /** Signs that a name cannot have. */ not?: RegExp; float: Schema; file: (doc: UdmDocument, said: string, first: string | undefined, schemas: Schema) => Schema }
export const JSON_SCHEMA: Kind = { label: 'JSON Schema', at: '/$defs', float: TYPES.float, file: (_, $comment, first, $defs) => ({ $schema: DRAFT, $comment, ...first !== undefined && { $ref: first }, $defs }) };
export const OPENAPI: Kind = {
  label: 'OpenAPI', at: '/components/schemas', not: /[^\w.-]/g, float: { type: 'number', format: 'double' },
  file: (doc, description, _, schemas) => ({ openapi: '3.1.0', info: { title: doc.name ?? doc.id, version: doc.version, description: `${description} It has only schemas, and describes no interface.` }, components: { schemas } }),
};

/** This name fits these limits for certain. */
function fits(name: string, limits: Schema): boolean {
  const n = [...name].length;
  return Object.entries(limits).every(([k, v]) => k === 'minLength' ? n >= (v as number) : k === 'maxLength' ? n <= (v as number) : k === 'enum' ? (v as unknown[]).includes(name) : k === 'format' || k === 'description' ? true : k === 'pattern' && new RegExp(v as string, 'u').test(name));
}

export const writer = (kind: Kind) => (doc: UdmDocument, start: string | undefined, report: Report) => write(kind, doc, start, report);
function write({ label, at, not, float, file }: Kind, doc: UdmDocument, start: string | undefined, report: Report): string {
  const model = new SchemaModel(doc), all = new Map(doc.definitions.map(d => [d.id, d])), made = new Map<string, unknown>(), wanted: Definition[] = [], listed = new Set<Definition>(), language = languageOf(doc.source?.format);
  const add = (d: Definition) => { if (!listed.has(d)) { listed.add(d); wanted.push(d); } };
  const names = new Map<string, string>(), taken = new Set(doc.definitions.map(d => d.name)), seen = new Set<string>();
  /** The name in the file. */
  const nameOf = (d: Definition) => {
    let name = names.get(d.id);
    if (name === undefined) {
      const base = name = not ? d.name!.replace(not, '_') : d.name!;
      if (name !== d.name) {
        for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
        report.note({ outcome: 'approximated', code: 'renamed', text: `${label} does not allow this name. It becomes "${name}".`, significant: false, at: d.name!, udm: { definition: d.id } });
      }
      taken.add(name); names.set(d.id, name);
    }
    return name;
  };
  /** A reference is an address, so a space and other special signs in a name are written as codes. */
  const refTo = (d: Definition) => `#${at}${encodeURI(step(nameOf(d))).replaceAll('#', '%23')}`;
  report.look(doc as unknown as Schema, { at: doc.name ?? doc.id, external: { pointer: '' } }).skip('udmVersion', 'id', 'version', 'name', 'source', 'definitions');

  /** What a type is in the end, behind its references. */
  function behind(t: Type | undefined): string | undefined {
    const seen = new Set<string>();
    while (t && 'ref' in t && !seen.has(t.ref?.definition)) { seen.add(t.ref?.definition); t = all.get(t.ref?.definition)?.type; }
    return !t || 'ref' in t ? undefined : 'builtin' in t ? t.builtin : 'object' in t ? 'object' : 'union' in t ? 'union' : 'array';
  }

  function type(t: Type | undefined, look: Look, inside: string[]): Schema {
    if (!t) throw new Blocked('no-type', 'It has no type');
    if ('ref' in t) {
      const d = all.get(t.ref?.definition);
      if (!d) throw new Blocked('missing-definition', 'Its type is not in this schema');
      if (d.name) { add(d); return { $ref: refTo(d) }; }
      if (inside.includes(d.id)) throw new Blocked('circle', 'It contains itself, and has no name to refer to');
      return definition(d, look.place.external!.pointer, [...inside, d.id]);
    }
    if (inside.length > LIMITS.depth) throw new Blocked('too-deep', `Types are inside each other more than ${LIMITS.depth} levels deep`);
    if ('object' in t) return object(t.object, look, inside);
    if ('array' in t) {
      const { minItems, maxItems, nullableItems, uniqueItems } = t.array, l = report.look(t.array as unknown as Schema, look.place);
      l.skip('items'); l.take('minItems', 'maxItems', 'nullableItems', 'uniqueItems');
      if (inside.length + 1 > LIMITS.depth) throw new Blocked('too-deep', `Types are inside each other more than ${LIMITS.depth} levels deep`);
      const items = type(t.array.items, look, [...inside, '']);
      return { type: 'array', items: nullableItems === true ? inValue(items, t.array.items, true) : items, ...minItems !== undefined && { minItems }, ...maxItems !== undefined && { maxItems }, ...uniqueItems === true && { uniqueItems } };
    }
    if ('union' in t) return union(t.union, look, inside);
    if (!Object.hasOwn(TYPES, t.builtin)) throw new Blocked('unknown-type', `The type "${t.builtin}" is not known`);
    const remark = (code: string, words: string) => report.note({ outcome: 'approximated', code, text: words, significant: false, ...look.place });
    if (t.builtin === 'float' && !float.format) remark('float', 'JSON Schema does not tell "float" from other numbers');
    if (t.builtin === 'time' || t.builtin === 'dateTime') remark('time-zone', `${label} expects a time zone here. UDM does not say if there is one.`);
    return { ...t.builtin === 'float' ? float : TYPES[t.builtin] };
  }

  /** One of several kinds. "types" becomes a list of types if this says the same, because this is how JSON Schema says it. */
  function union(u: Union, look: Look, inside: string[]): Schema {
    const l = report.look(u as unknown as Schema, look.place), known = u.kind === 'types' || u.kind === 'oneOf' || u.kind === 'anyOf', key = u.kind === 'oneOf' ? 'oneOf' : 'anyOf', { definition: id } = look.place.udm!, made: Schema[] = [], named: [Schema, string, Place][] = [];
    const usual = (o: Union['options'][number]) => {
      let t: Type | undefined = o.type;
      for (let n = 0; t && 'ref' in t && n < LIMITS.depth; n++) { const d = all.get(t.ref?.definition); if (d?.name) return o.name === d.name; t = d?.type; }
      return !t || 'ref' in t || o.name === ('array' in t ? 'list' : 'object' in t ? 'object' : 'union' in t ? 'several kinds' : t.builtin) || ('builtin' in t && o.name === TYPES[t.builtin]?.type);
    };
    if (!known) { l.skip('options'); l.note('kind', 'approximated', 'choice', `The kind of choice "${u.kind}" is not known. Here, at least one of the kinds has to fit.`, true); } else l.take('kind', 'options');
    for (const o of u.options) {
      const place: Place = { at: `${look.place.at} / (as ${o.name})`, external: { pointer: `${look.place.external!.pointer}/${key}/${made.length}` }, udm: { definition: id, element: o.id } };
      report.field();
      report.attempt(place, () => { const x = report.look(o as unknown as Schema, place); x.skip('id', 'name'); x.take('type'); const s = inValue(type(o.type, x, inside), o.type, false); if (!usual(o)) named.push([s, o.name, place]); made.push(s); });
    }
    if (!made.length) throw new Blocked('no-type', 'None of its kinds can be written');
    // A name that is only the one of its type is not written. The next import gives it again.
    const titled = () => made.map(s => { const n = named.find(([x]) => x === s); return n && !('$ref' in s) ? { title: n[1], ...s } : s; }), unnamed = (all: typeof named) => { for (const [, name, place] of all) report.note({ outcome: 'lost', code: 'kind-name', text: `${label} has no place for the name "${name}" of this kind`, significant: false, ...place }); };
    if (u.kind !== 'types') { unnamed(named.filter(([s]) => '$ref' in s)); return { [key]: titled() }; }
    const words = made.flatMap(s => Object.keys(s).filter(k => k !== 'type' && k !== 'enum')), limited = made.filter(s => 'enum' in s).length;
    // A rule for the fields of the object would also be asked about every other kind, and refuse it.
    const rule = made.some(s => ['allOf', 'anyOf', 'oneOf', 'not'].some(k => k in s));
    if (!rule && made.length === u.options.length && made.every(s => typeof s.type === 'string' && s.description === undefined && (s.type === 'string' || !('format' in s))) && new Set(made.map(s => s.type)).size === made.length && new Set(words).size === words.length && (!limited || limited === made.length)) {
      unnamed(named);
      return { ...Object.assign({}, ...made) as Schema, type: made.map(s => s.type), ...limited && { enum: made.flatMap(s => s.enum as unknown[]) } };
    }
    unnamed(named.filter(([s]) => '$ref' in s));
    report.note({ outcome: 'approximated', code: 'types-as-any', text: `${label} says this with "anyOf". It means the same, because no value can be of two of these kinds.`, significant: false, ...look.place });
    return { anyOf: titled() };
  }

  function definition(d: Definition, pointer: string, inside: string[]): Schema {
    const place: Place = { at: model.nameOf(d), external: { pointer }, udm: { definition: d.id } }, look = report.look(d as unknown as Schema, place);
    look.skip('id', 'constraints'); look.take('type', 'name', 'description');
    const out = type(d.type, look, inside), base = behind(d.type), exactly = base === 'integer' || base === 'decimal';
    let total: { l: Look; v: number } | undefined;
    for (const c of d.constraints ?? []) {
      const l = report.look(c as unknown as Schema, place), v = c.value, lost = (code: string, text: string) => { l.skip('kind'); l.note('value', 'lost', code, text, true); };
      const fits = LENGTHS.includes(c.kind) ? ['string', 'binary', 'date', 'time', 'dateTime'].includes(base!) && Number.isInteger(v) && (v as number) >= 0 : AMOUNTS.includes(c.kind) ? ['integer', 'decimal', 'float'].includes(base!) && typeof v === 'number' : c.kind === 'fractionDigits' ? exactly && Number.isInteger(v) && (v as number) >= 0 : c.kind === 'totalDigits' ? exactly && Number.isInteger(v) && (v as number) > 0 : c.kind === 'format' ? typeof v === 'string' && base !== 'object' && base !== 'array' && base !== 'union' && base !== 'boolean' : c.kind === 'enum' ? Array.isArray(v) && v.length > 0 : c.kind === 'pattern' ? ['string', 'binary', 'date', 'time', 'dateTime'].includes(base!) && typeof v === 'string' : undefined;
      if (fits === undefined) lost('unknown-limit', `The limit "${c.kind}" is not known`);
      else if (!fits) lost('bad-limit', `The limit "${c.kind}" does not fit the type`);
      else if (c.kind === 'fractionDigits') {
        // A whole number has no digits after the point, whatever the limit says.
        const step = stepOfDigits(v as number);
        l.skip('kind'); if (step !== undefined || base !== 'decimal') l.take('value');
        if (base === 'decimal' && step === undefined) l.note('value', 'lost', 'too-many-digits', `A step for ${v as number} digits after the point is too small for a number here`, true);
        else if (base === 'decimal') out.multipleOf = Math.max(step!, (out.multipleOf as number) ?? step);
      } else if (c.kind === 'totalDigits') { l.skip('kind'); if (!total || total.v > (v as number)) total = { l, v: v as number }; else l.take('value'); }
      else if (c.kind === 'format') {
        l.skip('kind');
        if (out.format === v) l.take('value');
        else if (out.format !== undefined) l.note('value', 'lost', 'second-format', `${label} has only one format for a value, and here it is already "${out.format as string}"`, false);
        else {
          out.format = v;
          if (base === 'string' && Object.hasOwn(AS_TYPE, v as string)) l.note('value', 'approximated', 'format-type', `An import of the result shows the format "${v as string}" as a type`, false); else l.take('value');
        }
      } else if (c.kind in out) lost('second-limit', `The limit "${c.kind}" is there twice`);
      else if (c.kind === 'pattern') {
        const p = toJson(v as string, language);
        if (!p) { lost('pattern', `It is not certain what this pattern means in ${label}, so it is left out`); continue; }
        out.pattern = p.text; l.skip('kind');
        if (p.differs) l.note('value', 'approximated', 'pattern-signs', `The pattern has signs such as "\\d", "\\s" or "." that can stand for other characters in ${label}`, true); else l.take('value');
      } else { out[c.kind] = v; l.skip('kind'); l.take('value'); }
    }
    if (total) {
      // Without digits after the point, "at most three digits" is the same as "from -999 to 999". Otherwise 12.34 and 1234 are both possible, and 1234.56 is not.
      const most = base === 'integer' || out.multipleOf === 1 ? mostWith(total.v) : undefined;
      if (most === undefined) total.l.note('value', 'lost', 'total-digits', `${label} cannot say how many digits a number has in all`, true);
      else {
        total.l.take('value');
        const [low, high] = [boundOf(out, true), boundOf(out, false)];
        if (!low || low.v < -most) { delete out.exclusiveMinimum; out.minimum = -most; }
        if (!high || high.v > most) { delete out.exclusiveMaximum; out.maximum = most; }
      }
    }
    if (d.description !== undefined) out.description = d.description;
    return out;
  }

  /** The same, and null. */
  function orNull(s: Schema): Schema {
    if ('$ref' in s) return { anyOf: [s, { type: 'null' }] };
    // The cases of an object only speak about its fields, so null would fit all of them. "oneOf" and "not" would then refuse it.
    if (s.type === 'object' && ['oneOf', 'allOf', 'not'].some(k => k in s)) return { anyOf: [s, { type: 'null' }] };
    for (const k of ['oneOf', 'anyOf']) if (!('type' in s) && Array.isArray(s[k])) return { ...s, [k]: [...s[k] as unknown[], { type: 'null' }] };
    return { ...s, ...'type' in s && { type: [s.type, 'null'].flat() }, ...Array.isArray(s.enum) && !s.enum.includes(null) && { enum: [...s.enum, null] } };
  }

  function object(o: ObjectType, look: Look, inside: string[]): Schema {
    const names = new Set<string>(), properties: [string, unknown][] = [], id = look.place.udm!.definition, owner = all.get(id)!, base = look.place.external!.pointer;
    const own = report.look(o as unknown as Schema, look.place);
    own.skip('elements', 'composition', 'entries');
    // A field that belongs to some cases is described there. Beside them, its type would also hold for the other values.
    const inCases = new Set((o.composition ?? []).flatMap(c => isWhen(c) && complete(c, o) ? c.cases.flatMap(x => x.elements ?? []).filter(i => !c.only?.includes(i)) : [])), moved = new Map<string, Schema>();
    for (const e of o.elements) {
      report.field();
      const place: Place = { at: `${model.nameOf(owner)} / ${elementName(e)}`, external: { pointer: inCases.has(e.id) && !o.entries ? base : `${base}/properties${step(e.name)}` }, udm: { definition: id, element: e.id } };
      report.attempt(place, () => {
        const l = report.look(e as unknown as Schema, place);
        l.skip('id'); l.take('name', 'type', 'required', 'nullable', 'description', 'default', 'examples', 'deprecated');
        const access = e.access === 'readOnly' || e.access === 'writeOnly' ? e.access : undefined;
        if (access) l.take('access'); else l.note('access', 'lost', 'access', `"${e.access}" is not known`, true);
        if (e.role === 'property') l.take('role');
        else if (e.role === 'element') l.note('role', 'approximated', 'role-element', 'An XML element becomes a property', false);
        else if (e.role === 'attribute') l.note('role', 'approximated', 'role-attribute', 'An XML attribute becomes a property', true);
        else if (e.role === 'text') l.note('role', 'approximated', 'role-text', 'The text of an XML element becomes a property', true);
        if (e.sensitive === true) l.note('sensitive', 'lost', 'sensitive', `${label} cannot say that a field is sensitive`, true);
        else l.note('sensitive', 'lost', 'not-sensitive', `${label} cannot say that a field is not sensitive`, false);
        if (names.has(e.name)) throw new Blocked('same-name', `Two fields of this object are called "${e.name}". JSON allows only one.`);
        names.add(e.name);
        const out = inValue(type(e.type, l, inside), e.type, e.nullable);
        const content = { ...out, ...e.description !== undefined && { description: e.description }, ...e.default !== undefined && { default: e.default }, ...e.examples?.length && { examples: e.examples }, ...e.deprecated === true && { deprecated: true }, ...access && { [access]: true } };
        if (!inCases.has(e.id)) { properties.push([e.name, content]); return; }
        if (!o.entries) { moved.set(e.id, content); return; }
        // Without a place beside the cases, the rule for fields with any name would hold for it.
        properties.push([e.name, content]);
        report.note({ outcome: 'approximated', code: 'case-described', text: `${label} says what this field is for all values, and not only in its cases, because the object also has dynamic entries`, significant: true, ...place });
      });
    }
    const groups = (o.composition ?? []).flatMap(c => {
      if (isWhen(c) || c.kind !== 'oneOf') return [];
      const l = report.look(c as unknown as Schema, look.place), options = Array.isArray(c.options) ? c.options.map(x => x.map(i => o.elements.find(e => e.id === i))) : [];
      if (options.length < 2 || options.some(x => !x.length || x.includes(undefined))) { l.skip('required', 'options'); l.note('kind', 'lost', 'composition', 'This "oneOf" is not complete', true); return []; }
      l.take('kind', 'required', 'options');
      return [{ from: c, required: c.required, options: options as Element[][] }];
    });
    const grouped = new Set(groups.flatMap(g => g.options.flat())), required = o.elements.filter(e => e.required && !grouped.has(e)).map(e => e.name), rules = (o.composition ?? []).flatMap((c): Schema[] => {
      if (isWhen(c)) return byValue(c, o, look, inside, moved);
      if (c.kind === 'oneOf') return groups.filter(g => g.from === c).map(alternatives);
      if (c.kind === 'anyOf') return atLeast(c, o, look);
      const l = report.look(c as unknown as Schema, look.place);
      l.skip('required', 'options'); l.note('kind', 'lost', 'composition', `The rule "${c.kind}" is not known`, true);
      return [];
    });
    return { type: 'object', properties: Object.fromEntries(properties), ...required.length && { required }, ...rules.length === 1 ? rules[0] : rules.length && { allOf: rules }, ...o.entries && entries(o.entries, o.elements, id, own, inside) };
  }

  /** Fields with any name. A pattern of the names says which fields are meant. Every other limit has to be a rule for all names. */
  function entries({ key, value, ...rest }: Entries, elements: Element[], id: string, own: Look, inside: string[]): Schema {
    const base = own.place.external!.pointer, name = model.nameOf(all.get(id)!), out: Schema = {}, of = (element: string, what: string, at: string): Place => ({ at: `${name} / ${what}`, external: { pointer: base + at }, udm: { definition: id, element } });
    report.look(rest as unknown as Schema, of(rest.id, '(dynamic entries)', '')).skip('id');
    let pattern: string | undefined;
    const sensitive = (l: Look, x: { sensitive?: boolean }) => l.note('sensitive', 'lost', x.sensitive ? 'sensitive' : 'not-sensitive', `${label} cannot say that a field is ${x.sensitive ? '' : 'not '}sensitive`, x.sensitive === true);
    report.attempt(of(key.id, '(name)', ''), () => {
      const l = report.look(key as unknown as Schema, of(key.id, '(name)', '/propertyNames'));
      l.skip('id'); l.take('type');
      sensitive(l, key);
      if (behind(key.type) !== 'string') throw new Blocked('name-type', 'The name of a field is a text, so its type has to be a "string"');
      const { type: _, ...limits } = type(key.type, l, inside), kinds = Object.keys(limits).filter(k => k !== 'format' && k !== 'description'), only = Object.keys(limits).length === kinds.length;
      if (only && kinds.length === 1 && kinds[0] === 'pattern' && key.description === undefined) { pattern = limits.pattern as string; return; }
      l.take('description');
      if (!kinds.length && only && key.description === undefined) return;
      // The fields with a name are allowed too, whatever the others are called.
      const own = { ...limits, ...key.description !== undefined && { description: key.description } }, fixed = elements.map(e => e.name).filter(n => !fits(n, limits));
      out.propertyNames = kinds.length && fixed.length ? { anyOf: [{ enum: fixed }, own] } : own;
      if (kinds.length) report.note({ outcome: 'approximated', code: 'names-closed', text: `The names of the dynamic entries have limits. ${label} then allows no other names, and UDM does not say this.`, significant: true, ...l.place });
    });
    // A pattern would also hold for a field that has a name of its own, and UDM says that it is never an entry.
    const hit = pattern === undefined ? [] : elements.map(e => e.name).filter(n => new RegExp(pattern!, 'u').test(n));
    if (hit.length) {
      pattern = `^(?!(?:${hit.map(n => n.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('|')})$)${pattern!.slice(1)}`;
      report.note({ outcome: 'approximated', code: 'pattern-aside', text: `The pattern of the names also fits ${hit.map(n => `"${n}"`).join(', ')}. The written pattern leaves ${hit.length > 1 ? 'these fields' : 'this field'} out.`, significant: false, ...of(key.id, '(name)', '') });
    }
    const at = pattern === undefined ? '/additionalProperties' : `/patternProperties${step(pattern)}`, place = of(value.id, '(value)', at);
    report.attempt(place, () => {
      report.field();
      const l = report.look(value as unknown as Schema, place);
      l.skip('id'); l.take('type', 'nullable', 'description');
      sensitive(l, value);
      const s = { ...inValue(type(value.type, l, inside), value.type, value.nullable), ...value.description !== undefined && { description: value.description } };
      if (pattern === undefined && !Object.keys(s).length) report.note({ outcome: 'approximated', code: 'any-entries', text: `The entries can contain anything. ${label} allows this for every object, so an import of the result does not show them as dynamic entries.`, significant: true, ...place });
      if (pattern === undefined) out.additionalProperties = s; else out.patternProperties = { [pattern]: s };
    });
    return out;
  }
  /** With or without null, for a type that says nothing about it itself. */
  function inValue(s: Schema, t: Type, nullable: boolean): Schema {
    const any = behind(t) === 'any';
    return nullable ? any && !('$ref' in s) && !('enum' in s) ? s : orNull(s) : any && !('enum' in s) ? { ...s, type: NOT_NULL } : s;
  }

  /** At least one of the groups is complete. */
  function atLeast(c: Exclude<Composition, When>, o: ObjectType, look: Look): Schema[] {
    const l = report.look(c as unknown as Schema, look.place), options = Array.isArray(c.options) ? c.options.map(x => x.map(i => o.elements.find(e => e.id === i)?.name)) : [];
    if (options.length < 2 || options.some(x => !x.length || x.includes(undefined))) { l.skip('required', 'options'); l.note('kind', 'lost', 'composition', 'This "anyOf" is not complete', true); return []; }
    l.take('kind', 'required', 'options');
    return c.required ? [{ anyOf: options.map(required => ({ required })) }] : [];
  }
  /**
   * One alternative for each case, and one for all other values. The value of the field is different in each of them, so exactly
   * one fits. This form is the same in all versions, and an import makes the same rule of it.
   */
  function byValue(c: When, o: ObjectType, look: Look, inside: string[], moved: Map<string, Schema>): Schema[] {
    const l = report.look(c as unknown as Schema, look.place), field = (id: string) => o.elements.find(e => e.id === id), by = field(c.by), all = Array.isArray(c.cases) ? c.cases : [];
    l.skip('by', 'cases', 'only');
    if (!by || !complete(c, o)) { l.note('kind', 'lost', 'composition', 'This "when" is not complete', true); return []; }
    l.take('kind');
    const only = [...new Set(c.only)], none = (ids: string[]) => ids.length ? { not: ids.length === 1 ? { required: [field(ids[0])!.name] } : { anyOf: ids.map(i => ({ required: [field(i)!.name] })) } } : {}, is = (values: unknown[]) => values.length === 1 ? { const: values[0] } : { enum: values };
    const named = all.flatMap(x => x.values), listed = valuesOf(by.type), always = by.required && !by.nullable && listed?.every(v => named.includes(v));
    const made = all.map(x => {
      const kinds = Object.entries(x.options ?? {}).flatMap(([f, option]) => {
        const e = field(f)!, here = moved.get(f), s = kindAt(e, option, look, inside, here !== undefined), remarks = here && Object.fromEntries(Object.entries(here).filter(([k]) => ['description', 'default', 'examples', 'deprecated', 'readOnly', 'writeOnly'].includes(k)));
        if (s) return [[e.name, { ...e.nullable ? orNull(s) : s, ...remarks }] as const];
        report.note({ outcome: 'lost', code: 'case-kind', text: `Of which kind "${e.name}" is if "${by.name}" is ${valuesText(x.values)} cannot be written here`, significant: true, ...look.place });
        return [];
      });
      const own = (x.elements ?? []).flatMap(i => moved.has(i) ? [[field(i)!.name, moved.get(i)!] as const] : []);
      return { properties: { [by.name]: is(x.values), ...Object.fromEntries([...own, ...kinds]) }, required: [...new Set([by.name, ...(x.required ?? []).map(i => field(i)!.name)])], ...none(only.filter(i => !x.elements?.includes(i))) };
    });
    return [{ oneOf: [...made, ...always ? [] : [{ properties: { [by.name]: { not: is(named) } }, ...none(only) }]] }];
  }
  /** All fields of the rule are there, and each case has values. */
  function complete(c: When, o: ObjectType) { return Array.isArray(c.cases) && c.cases.length > 0 && c.cases.every(x => x.values?.length) && [...fieldsIn(c), ...c.only ?? []].every(i => o.elements.some(e => e.id === i)); }
  /** The values that a type has, if they are listed. */
  function valuesOf(t: Type): unknown[] | undefined {
    let out: unknown[] | undefined;
    for (let n = 0, x: Type | undefined = t; x && n < LIMITS.depth; n++) {
      if (!('ref' in x)) return 'builtin' in x && x.builtin === 'boolean' && !out ? [true, false] : out;
      const d = all.get(x.ref.definition), own = d?.constraints?.find(c => c.kind === 'enum')?.value;
      if (Array.isArray(own)) out = out ? out.filter(v => own.includes(v)) : own;
      x = d?.type;
    }
    return out;
  }
  /** One kind of a value, exactly as it stands in the list of its kinds. "alone": nothing else says its limits. */
  function kindAt(e: Element, option: string, look: Look, inside: string[], alone: boolean): Schema | undefined {
    let t: Type | undefined = e.type;
    for (let n = 0; t && 'ref' in t && n < LIMITS.depth; n++) t = all.get(t.ref.definition)?.type;
    if (!t || !('union' in t)) return undefined;
    const u = t.union, i = u.options.findIndex(o => o.id === option);
    // It is written already. This is only to know how, so nothing is reported twice.
    const s = i < 0 ? undefined : report.quietly(() => { try { return union(u, look, inside); } catch (e) { if (e instanceof Blocked) return undefined; throw e; } }), list = s?.anyOf ?? s?.oneOf;
    return Array.isArray(list) && list.length === u.options.length ? list[i] as Schema : Array.isArray(s?.type) && s.type.length === u.options.length ? { type: s.type[i], ...alone && Object.fromEntries(Object.entries(s).filter(([k]) => LIMITS_OF[String((s.type as unknown[])[i])]?.includes(k))) } : undefined;
  }

  /** Exactly one of the groups. Each forbids the fields of the others, because JSON Schema would allow a part of them. */
  function alternatives({ required, options }: { required: boolean; options: Element[][] }): Schema {
    const one = (e: Element) => ({ required: [e.name] }), none = (es: Element[]) => ({ not: es.length === 1 ? one(es[0]) : { anyOf: es.map(one) } });
    const simple = required && options.every(o => o.length === 1);
    return { oneOf: [...options.map(o => {
      const must = o.filter(e => e.required || o.length === 1).map(e => e.name);
      return { ...must.length ? { required: must } : { anyOf: o.map(one) }, ...!simple && none(options.filter(x => x !== o).flat()) };
    }), ...required ? [] : [none(options.flat())]] };
  }

  const first = start === undefined ? undefined : all.get(start);
  if (start !== undefined && !first?.name) throw new Blocked('no-start', 'The definition to start with is not in this schema');
  if (first) add(first);
  else for (const d of doc.definitions) {
    if (d.name) add(d);
    else if (!model.usesOf(d.id).length) report.note({ outcome: 'lost', code: 'not-used', text: 'It has no name and nothing uses it', significant: false, at: model.nameOf(d), udm: { definition: d.id } });
  }
  // The list grows while it is worked on.
  for (const d of wanted) {
    const pointer = at + step(nameOf(d)), place: Place = { at: d.name!, external: { pointer }, udm: { definition: d.id } };
    report.attempt(place, () => {
      if (seen.has(d.name!)) throw new Blocked('same-name', `Two definitions are called "${d.name}"`);
      seen.add(d.name!);
      // The place in the order is kept.
      made.set(nameOf(d), undefined);
      made.set(nameOf(d), definition(d, pointer, [d.id]));
    });
  }
  return `${JSON.stringify(file(doc, `Generated from "${doc.name ?? doc.id}" ${doc.version}. Not the original contract.`, first && refTo(first), Object.fromEntries(made)), null, 2)}\n`;
}
