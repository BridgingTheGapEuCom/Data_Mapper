import type { Definition, Element, ObjectType, Type, UdmDocument } from '../formats';
import { fileName } from '../project';
import { elementName, SchemaModel } from '../schema';
import type { Adapter, Choice } from './adapter';
import { isObject, step, steps, valueAt } from './read';
import { Blocked, LIMITS, type Look, type Place, type Report } from './report';
import type { Sources, Target } from './sources';

// A small part of JSON Schema, in both directions: objects, simple types, descriptions and references. It is here to
// prove the shared parts. Everything else is reported, as "not understood" or as blocking, until the full adapter is made.

const DRAFT = 'https://json-schema.org/draft/2020-12/schema';
const LISTS = ['$defs', 'definitions'];
/** Says something about the file, and nothing about a message. */
const REMARKS = ['title', '$comment', 'examples'];
const text = (x: unknown) => typeof x === 'string' ? x : undefined;

const references = (value: unknown): string[] => {
  const found: string[] = [], open = [value];
  for (let x = open.pop(); x !== undefined; x = open.pop()) {
    if (typeof x !== 'object' || x === null) continue;
    if (isObject(x) && Object.hasOwn(x, '$ref') && typeof x.$ref === 'string') found.push(x.$ref);
    open.push(...Object.values(x).filter(v => v !== undefined));
  }
  return found;
};

// ---- reading ----

const SIMPLE: Record<string, string> = { string: 'string', integer: 'integer', number: 'decimal', boolean: 'boolean' };
const FORMATS: Record<string, string> = { date: 'date', time: 'time', 'date-time': 'dateTime' };
/** The start of a file that only refers to one of its definitions is not a definition of its own. */
const onlyRefers = (v: unknown) => isObject(v) && typeof v.$ref === 'string' && Object.keys(v).every(k => ['$schema', '$id', 'id', '$ref', ...LISTS, ...REMARKS].includes(k));
const describes = (v: unknown) => isObject(v) && Object.keys(v).some(k => !['$schema', '$id', 'id', ...LISTS, ...REMARKS, 'description'].includes(k));
const nameAt = (t: Target) => steps(t.pointer).at(-1) ?? ((isObject(t.value) && text(t.value.title)?.trim()) || fileName(t.place).replace(/(\.schema)?\.[^.]*$/, ''));

function choices(sources: Sources): Choice[] {
  const root = sources.placed.get(sources.main)!.parsed.value;
  if (!isObject(root)) return [];
  const own = describes(root) && !onlyRefers(root) ? [{ key: '', label: nameAt({ place: sources.main, pointer: '', value: root }) }] : [];
  return [...own, ...LISTS.flatMap(l => isObject(root[l]) ? Object.keys(root[l]).map(k => ({ key: step(l) + step(k), label: k })) : [])];
}

class Reader {
  readonly definitions: Definition[] = [];
  private readonly known = new Map<string, string>();
  private readonly names = new Set<string>();
  private readonly open: { target: Target; definition: Definition }[] = [];
  constructor(private readonly sources: Sources, private readonly report: Report) {}

  /** The definition for a target, which is converted once however often it is used. */
  definition(target: Target): string {
    const key = `${target.place}#${target.pointer}`, there = this.known.get(key);
    if (there !== undefined) return there;
    const wanted = nameAt(target);
    let name = wanted;
    for (let n = 2; this.names.has(name); n++) name = `${wanted} ${n}`;
    this.names.add(name);
    const definition: Definition = { id: `def ${step(name)}`, name, type: { builtin: 'any' } };
    this.known.set(key, definition.id);
    if (name !== wanted) this.report.note({ outcome: 'approximated', code: 'renamed', text: `Two things are called "${wanted}". This one becomes "${name}".`, significant: false, ...this.place(target, name, { definition: definition.id }) });
    this.definitions.push(definition);
    this.open.push({ target, definition });
    return definition.id;
  }
  private place(t: { place: string; pointer: string }, at: string, udm?: Place['udm']): Place { return { at, external: { file: t.place, pointer: t.pointer }, udm }; }

  run() {
    // Definitions wait in a list, so a long chain of references needs no depth.
    for (let x = this.open.shift(); x; x = this.open.shift()) {
      const { target, definition } = x, place = this.place(target, definition.name!, { definition: definition.id });
      this.report.attempt(place, () => {
        if (target.value === true) { this.report.preserved++; return; }
        if (!isObject(target.value)) throw new Blocked('not-a-schema', target.value === false ? 'Nothing is allowed here, so there is nothing to map' : 'This is not a schema');
        const look = this.report.look(target.value, place);
        look.note('description', 'lost', 'type-description', 'UDM has no description of a definition', false);
        definition.type = this.type(look, target, definition.name!, step(definition.name!), 0);
      });
    }
    this.circles();
  }

  private type(look: Look, at: { place: string; pointer: string }, name: string, path: string, depth: number): Type {
    look.skip(...LISTS);
    if (at.pointer === '') look.skip('$schema');
    for (const k of ['$id', 'id']) look.note(k, 'lost', 'address', 'UDM does not keep the address of a schema', false);
    for (const k of REMARKS) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
    const ref = look.get('$ref'), type = look.get('type');
    if (typeof ref === 'string') { const definition = this.definition(this.sources.target(at.place, ref)); look.take('$ref'); return { ref: { definition } }; }
    if (type === 'object') { look.take('type'); return { object: this.object(look, at, name, path, depth) }; }
    if (type === undefined && look.get('properties') !== undefined) throw new Blocked('no-type', 'It has "properties", but does not say that it is an object. This cannot be imported yet.');
    if (type === undefined) return { builtin: 'any' };
    const simple = typeof type === 'string' && Object.hasOwn(SIMPLE, type) ? SIMPLE[type] : undefined;
    if (!simple) throw new Blocked('not-yet', `The type ${JSON.stringify(type)} cannot be imported yet`);
    look.take('type');
    const format = look.get('format');
    if (simple === 'string' && typeof format === 'string' && Object.hasOwn(FORMATS, format)) { look.take('format'); return { builtin: FORMATS[format] }; }
    return { builtin: simple };
  }

  private object(look: Look, at: { place: string; pointer: string }, name: string, path: string, depth: number): ObjectType {
    if (depth >= LIMITS.depth) throw new Blocked('too-deep', `Objects are inside each other more than ${LIMITS.depth} levels deep`);
    const properties = look.get('properties') ?? {}, required = look.get('required') ?? [];
    if (!isObject(properties)) throw new Blocked('not-a-schema', '"properties" is not an object');
    if (!Array.isArray(required)) throw new Blocked('not-a-schema', '"required" is not a list');
    look.skip('properties'); look.take('required');
    for (const r of required.filter(r => !Object.hasOwn(properties, r))) this.report.note({ outcome: 'lost', code: 'required-unknown', text: `"${r}" is required, but it is not described`, significant: true, ...look.place });
    const elements: Element[] = [];
    for (const [key, value] of Object.entries(properties)) {
      this.report.field();
      const here = { place: at.place, pointer: `${at.pointer}/properties${step(key)}` }, label = `${name} / ${key}`, element: Element = { id: `el ${path}${step(key)}`, name: key, role: 'property', required: required.includes(key), nullable: false, type: { builtin: 'any' } };
      elements.push(element);
      this.report.preserved++;
      const place = this.place(here, label, { definition: look.place.udm!.definition, element: element.id });
      this.report.attempt(place, () => {
        if (value === true) return;
        if (!isObject(value)) throw new Blocked('not-a-schema', value === false ? 'Nothing is allowed here, so there is nothing to map' : 'This is not a schema');
        const inner = this.report.look(value, place), description = text(inner.get('description'));
        if (description !== undefined) { inner.take('description'); element.description = description; }
        if (inner.get('type') !== 'object' || typeof inner.get('$ref') === 'string') { element.type = this.type(inner, here, label, path + step(key), depth + 1); return; }
        // An object that is written inside a field belongs to this field only.
        const own: Definition = { id: `def ${path}${step(key)}`, type: { builtin: 'any' } };
        this.definitions.push(own);
        element.type = { ref: { definition: own.id } };
        const within = this.report.look(value, { ...place, udm: { definition: own.id } });
        within.skip('description');
        inner.skip(...inner.rest());
        own.type = this.type(within, here, label, path + step(key), depth + 1);
      });
    }
    return { elements };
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
}

function read(sources: Sources, chosen: Set<string>, report: Report): Definition[] {
  const reader = new Reader(sources, report), place = sources.main, root = sources.placed.get(place)!.parsed.value;
  for (const c of choices(sources)) if (chosen.has(c.key)) reader.definition({ place, pointer: c.key, value: valueAt(root, c.key) });
  if (onlyRefers(root)) {
    const at: Place = { at: fileName(place), external: { file: place, pointer: '' } };
    report.attempt(at, () => {
      const look = report.look(root as Record<string, unknown>, at);
      look.skip('$schema', '$ref', ...LISTS);
      for (const k of ['$id', 'id']) look.note(k, 'lost', 'address', 'UDM does not keep the address of a schema', false);
      for (const k of REMARKS) look.note(k, 'lost', 'remark', `UDM has no place for "${k}"`, false);
    });
  }
  reader.run();
  return reader.definitions;
}

// ---- writing ----

const TYPES: Record<string, object> = {
  string: { type: 'string' }, integer: { type: 'integer' }, decimal: { type: 'number' }, float: { type: 'number' }, boolean: { type: 'boolean' }, any: {},
  date: { type: 'string', format: 'date' }, time: { type: 'string', format: 'time' }, dateTime: { type: 'string', format: 'date-time' },
};

function write(doc: UdmDocument, start: string | undefined, report: Report): string {
  const model = new SchemaModel(doc), all = new Map(doc.definitions.map(d => [d.id, d])), made = new Map<string, unknown>(), wanted: Definition[] = [];
  const add = (d: Definition) => { if (!wanted.includes(d)) wanted.push(d); };
  const own = report.look(doc as unknown as Record<string, unknown>, { at: doc.name ?? doc.id, external: { pointer: '' } });
  own.skip('udmVersion', 'id', 'version', 'name', 'source', 'definitions');

  function type(t: Type | undefined, look: Look, inside: string[]): Record<string, unknown> {
    if (!t) throw new Blocked('no-type', 'It has no type');
    if ('ref' in t) {
      const d = all.get(t.ref?.definition);
      if (!d) throw new Blocked('missing-definition', 'Its type is not in this schema');
      if (d.name) { add(d); return { $ref: `#/$defs${step(d.name)}` }; }
      if (inside.includes(d.id)) throw new Blocked('circle', 'It contains itself, and has no name to refer to');
      if (inside.length >= LIMITS.depth) throw new Blocked('too-deep', `Types are inside each other more than ${LIMITS.depth} levels deep`);
      return definition(d, look.place.external!.pointer, [...inside, d.id]);
    }
    if ('object' in t) return object(t.object, look, inside);
    if ('array' in t) throw new Blocked('not-yet', 'Lists cannot be exported yet');
    if (!Object.hasOwn(TYPES, t.builtin)) throw new Blocked('not-yet', `The type "${t.builtin}" cannot be exported yet`);
    const remark = (code: string, words: string) => report.note({ outcome: 'approximated', code, text: words, significant: false, ...look.place });
    if (t.builtin === 'float') remark('float', 'JSON Schema does not tell "float" from other numbers');
    if (t.builtin === 'time' || t.builtin === 'dateTime') remark('time-zone', 'JSON Schema expects a time zone here. UDM does not say if there is one.');
    return { ...TYPES[t.builtin] };
  }
  function definition(d: Definition, pointer: string, inside: string[]) {
    const look = report.look(d as unknown as Record<string, unknown>, { at: model.nameOf(d), external: { pointer }, udm: { definition: d.id } });
    look.skip('id'); look.take('type', 'name');
    return type(d.type, look, inside);
  }
  function object(o: ObjectType, look: Look, inside: string[]) {
    const names = new Set<string>(), properties: [string, unknown][] = [], definitionId = look.place.udm!.definition, base = look.place.external!.pointer;
    report.look(o as unknown as Record<string, unknown>, look.place).skip('elements');
    for (const e of o.elements) {
      report.field();
      const place: Place = { at: `${model.nameOf(all.get(definitionId)!)} / ${elementName(e)}`, external: { pointer: `${base}/properties${step(e.name)}` }, udm: { definition: definitionId, element: e.id } };
      report.attempt(place, () => {
        const l = report.look(e as unknown as Record<string, unknown>, place);
        l.skip('id'); l.take('name', 'type', 'required', 'description');
        if (e.nullable === false) l.take('nullable');
        if (e.role === 'property') l.take('role');
        else if (e.role === 'element') l.note('role', 'approximated', 'role-element', 'An XML element becomes a property', false);
        else if (e.role === 'attribute') l.note('role', 'approximated', 'role-attribute', 'An XML attribute becomes a property', true);
        else if (e.role === 'text') l.note('role', 'approximated', 'role-text', 'The text of an XML element becomes a property', true);
        if (e.sensitive === true) l.note('sensitive', 'lost', 'sensitive', 'JSON Schema cannot say that a field is sensitive', true);
        else l.note('sensitive', 'lost', 'not-sensitive', 'JSON Schema cannot say that a field is not sensitive', false);
        if (names.has(e.name)) throw new Blocked('same-name', `Two fields of this object are called "${e.name}". JSON allows only one.`);
        names.add(e.name);
        properties.push([e.name, { ...type(e.type, l, inside), ...e.description !== undefined && { description: e.description } }]);
      });
    }
    const required = o.elements.filter(e => e.required).map(e => e.name);
    return { type: 'object', properties: Object.fromEntries(properties), ...required.length && { required } };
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
    const pointer = `/$defs${step(d.name!)}`, place: Place = { at: d.name!, external: { pointer }, udm: { definition: d.id } };
    report.attempt(place, () => {
      if (made.has(d.name!)) throw new Blocked('same-name', `Two definitions are called "${d.name}"`);
      made.set(d.name!, undefined);
      made.set(d.name!, definition(d, pointer, [d.id]));
    });
  }
  return `${JSON.stringify({
    $schema: DRAFT, $comment: `Generated from "${doc.name ?? doc.id}" ${doc.version}. Not the original contract.`,
    ...first && { $ref: `#/$defs${step(first.name!)}` }, $defs: Object.fromEntries(made),
  }, null, 2)}\n`;
}

export const jsonSchema: Adapter = {
  id: 'json-schema', label: 'JSON Schema', ending: 'schema.json',
  recognises: v => isObject(v) && !('openapi' in v) && !('swagger' in v) && ['$schema', '$defs', 'definitions', 'type', 'properties', '$ref'].some(k => Object.hasOwn(v, k)),
  references, address: v => isObject(v) ? text(v.$id) ?? text(v.id) : undefined, choices, read, write,
};
