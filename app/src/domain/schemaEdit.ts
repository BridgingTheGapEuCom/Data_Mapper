import type { JSONPath } from 'jsonc-parser';
import { listed, many, Refusal, refuse, Text, words, type Change, type FileEdit } from './change';
import { readCompanion } from './convert/companion';
import { isWhen, type Composition, type Definition, type Element, type Entries, type ObjectType, type Type, type UdmDocument, type Union, type When } from './formats';
import { fieldsIn, leftOf, valuesOf, withField, type InCase } from './rules';
import { allParts, folderOf, linksOf, mappingsOf, Schemas, usesNew, type Project } from './project';
import { elementName, SchemaModel, type Item } from './schema';
import { isPart } from './tree';

// Changes to a schema.

export type { Change };

/** What a type is, without the anonymous definitions that are only there to hold it. */
export type Base = { builtin: string } | { definition: string } | { object: true } | { union: true };
/** The place of that type: a field, or the items of a list, or a definition that is only a type. */
export interface Slot { at: { element: string } | { items: string } | { definition: string }; type: Type; base?: Base; /** The anonymous list around it. */ list?: string; /** The anonymous definition with its limits. */ holder?: string }
export interface NewField { name: string; base: Base; list: boolean; required: boolean; nullable: boolean; role: string }
export interface NewDefinition { name: string; base: Base; list: boolean }

const ORDER = {
  document: ['udmVersion', 'id', 'version', 'name', 'definitions'],
  object: ['elements', 'composition', 'entries'],
  element: ['id', 'name', 'role', 'required', 'nullable', 'default', 'description', 'examples', 'deprecated', 'access', 'sensitive', 'type'],
  definition: ['id', 'name', 'description', 'type', 'constraints'],
  when: ['kind', 'by', 'only', 'cases'],
  list: ['items', 'nullableItems', 'minItems', 'maxItems', 'uniqueItems'],
};
/** JSON has fewer types than UDM, so an import calls a date "string". */
const JSON_NAMES: Record<string, string> = { date: 'string', time: 'string', dateTime: 'string', binary: 'string', decimal: 'number', float: 'number' };

/** The file while it is being changed. */
class Draft extends Text<UdmDocument> {
  /** Where a definition or an element is. An ID that is there twice cannot be told apart. */
  at(id: string): JSONPath {
    const found: JSONPath[] = [], inside = (t: Type | undefined, at: JSONPath): void => {
      if (t && 'array' in t) inside(t.array.items, [...at, 'array', 'items']);
      if (t && 'union' in t) t.union.options.forEach((o, i) => { if (o.id === id) found.push([...at, 'union', 'options', i]); });
      if (!t || !('object' in t)) return;
      t.object.elements.forEach((e, i) => { if (e.id === id) found.push([...at, 'object', 'elements', i]); });
      const free = t.object.entries;
      for (const [x, rest] of [[free, []], [free?.key, ['key']], [free?.value, ['value']]] as const) if (x?.id === id) found.push([...at, 'object', 'entries', ...rest]);
    };
    this.doc.definitions.forEach((d, i) => { if (d.id === id) found.push(['definitions', i]); inside(d.type, ['definitions', i, 'type']); });
    return found.length === 1 ? found[0] : refuse(found.length ? `The ID ${id} is in this file more than once. Correct that in the file first` : 'This is no longer in the schema');
  }
  cut(id: string) {
    const at = this.at(id);
    this.take(at);
    if (at.at(-2) === 'elements') this.ungroup(at.slice(0, -2), id);
  }
  /** A field that is gone is in no rule any more. A rule needs at least two options. Without it, the fields of the last one say themselves if they are required. */
  private ungroup(object: JSONPath, id: string) {
    const here = () => object.reduce<unknown>((x, k) => (x as Record<string | number, unknown>)[k], this.doc) as ObjectType, rules = here().composition ?? [];
    for (let i = rules.length - 1; i >= 0; i--) {
      const rule = rules[i];
      if (isWhen(rule)) {
        if (!Array.isArray(rule.cases) || !fieldsIn(rule).includes(id)) continue;
        const [left] = leftOf([rule], { has: x => x !== id })! as When[];
        if (left) { const at = [...object, 'composition', i]; if (rule.only) this.put(at, 'only', left.only, ORDER.when); this.put(at, 'cases', left.cases, ORDER.when); } else this.take(here().composition!.length > 1 ? [...object, 'composition', i] : [...object, 'composition']);
        continue;
      }
      const { kind, options, required } = rule;
      if ((kind !== 'oneOf' && kind !== 'anyOf') || !Array.isArray(options) || !options.some(o => Array.isArray(o) && o.includes(id))) continue;
      const left = options.map(o => o.filter(x => x !== id)).filter(o => o.length);
      if (left.length > 1) { this.put([...object, 'composition', i], 'options', left, []); continue; }
      this.take(here().composition!.length > 1 ? [...object, 'composition', i] : [...object, 'composition']);
      here().elements.forEach((e, n) => { if (left[0]?.includes(e.id) && (required ? (kind === 'anyOf' || left[0].length === 1) && !e.required : e.required && kind === 'oneOf')) this.put([...object, 'elements', n], 'required', required, ORDER.element); });
    }
  }
}

export class SchemaEditor {
  readonly model: SchemaModel;
  private readonly text: string;
  constructor(private readonly project: Project, private readonly path: string) {
    this.model = new SchemaModel(project.schemas.find(s => s.path === path)!.doc);
    this.text = project.files.get(path)!.text!;
  }

  // ---- the same for every change ----

  private make(label: string, change: (d: Draft) => string | void, question?: FileEdit['question']): Change {
    const draft = new Draft(this.text);
    try {
      const select = change(draft) ?? undefined;
      this.sweep(draft);
      this.format(draft);
      return { edit: { path: this.path, text: draft.text, label, select, question: question ?? this.lost(draft) } };
    } catch (e) {
      if (e instanceof Refusal) return { refused: e.message };
      throw e;
    }
  }
  /** Only a file that uses something new says so. Another tool can then still read all others. */
  private format(draft: Draft) {
    const uses = (doc: UdmDocument) => usesNew(doc.definitions), { udmVersion: is } = draft.doc, now = uses(draft.doc);
    if (now && (is === undefined || is === '0.1')) draft.put([], 'udmVersion', '0.2', ORDER.document);
    if (!now && is === '0.2' && uses(this.model.doc)) draft.put([], 'udmVersion', '0.1', ORDER.document);
  }
  /** An anonymous definition goes with the field that it belongs to. One that was already not used stays. */
  private sweep(draft: Draft) {
    for (;;) {
      const now = new SchemaModel(draft.doc), left = now.doc.definitions.find(d => !d.name && !now.usesOf(d.id).length && this.model.usesOf(d.id).length);
      if (!left) return;
      draft.cut(left.id);
    }
  }
  /** Asks before something disappears that a mapping or an integration mentions. */
  private lost(draft: Draft): FileEdit['question'] {
    const now = idsOf(draft.doc), gone = new Set([...idsOf(this.model.doc)].filter(id => !now.has(id))), users = gone.size ? this.usersOf(gone) : [];
    return users.length ? { text: `What this removes is used by ${listed(users)}. ${users.length === 1 ? 'It is' : 'They are'} not changed and will have an error.`, answer: 'Remove it anyway' } : undefined;
  }
  /** The mappings and integrations that mention one of these IDs, or that use this version of the schema at all. */
  usersOf(ids?: Set<string>): string[] {
    const found = new Set<string>(), mentions = (x: unknown): boolean => typeof x === 'string' ? ids!.has(x) : Boolean(x) && typeof x === 'object' && Object.values(x as object).some(mentions);
    const test = (user: { schemas: ConstructorParameters<typeof Schemas>[1] }, folder: string, name: string) => {
      if (new Schemas(this.project, user.schemas, folder).document(this.model.doc.id) === this.model.doc && (!ids || mentions(user))) found.add(name);
    };
    for (const u of this.project.units) {
      for (const m of mappingsOf(u)) test(m.mapping, folderOf(m.path), `the mapping "${m.mapping.name ?? m.mapping.id}"`);
      if (u.integration) test(u.integration.doc, u.folder, `the integration "${u.integration.doc.name ?? u.integration.doc.id}"`);
    }
    return [...found];
  }
  private freeId(draft: Draft, kind: 'el' | 'def' | 'opt', name: string): string {
    const used = new Set([...idsOf(draft.doc), ...this.project.schemas.flatMap(s => [...idsOf(s.doc)]), ...this.project.units.flatMap(u => mappingsOf(u).map(m => m.mapping.id))]);
    const id = `${kind}_${words(name) || ({ el: 'field', def: 'type', opt: 'kind' })[kind]}`;
    for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
  }
  /** A kind as it is in the file. The model has it as a part of an object. */
  option(x: Item): Union['options'][number] | undefined { return 'union' in x.definition.type ? x.definition.type.union.options.find(o => o.id === x.element?.id) : undefined; }
  private element(id: string): Element { return this.model.item(this.model.own(id) ?? '')?.element ?? refuse('This field is no longer in the schema'); }

  // ---- the schema, fields and definitions ----

  /** The file with the links names the version too. It goes along, if it was the right one. */
  private links(version: string): { path: string; text: string } | undefined {
    const { doc } = this.model, [path] = linksOf({ path: this.path, doc }) ?? [], c = path === undefined ? undefined : this.project.source.parse(path);
    if (path === undefined || c === undefined || 'problem' in readCompanion(c, doc)) return undefined;
    const text = new Text<object>(this.project.files.get(path)!.text!);
    text.put([], 'version', version, []);
    return { path, text: text.text };
  }
  setDocument(key: 'name' | 'version', value: string): Change {
    if (key === 'version' && !value.trim()) return { refused: 'A schema needs a version' };
    const users = key === 'version' && value !== this.model.doc.version ? this.usersOf() : [];
    const c = this.make(`change of the ${key} of the schema`, d => d.put([], key, value.trim() || undefined, ORDER.document),
      users.length ? { text: `Version ${this.model.doc.version} is used by ${listed(users)}. ${users.length === 1 ? 'It' : 'They'} will not find this schema until the version there is changed too.`, answer: 'Change the version' } : undefined);
    const links = key === 'version' && 'edit' in c ? this.links(value.trim()) : undefined;
    return links && 'edit' in c ? { edit: { ...c.edit, also: [links] } } : c;
  }
  /** Sets a property of a field. No value takes the property out of the file. */
  setField(id: string, key: 'name' | 'description' | 'role' | 'required' | 'nullable' | 'sensitive' | 'default' | 'examples' | 'deprecated' | 'access', value: unknown): Change {
    return this.make(`change of the ${key} of ${elementName(this.element(id))}`, d => d.put(d.at(id), key, value, ORDER.element));
  }
  setDescription(definition: string, value: string | undefined): Change {
    const d = this.model.doc.definitions.find(x => x.id === definition);
    return this.make(`change of the description of ${d ? this.model.nameOf(d) : 'a definition'}`, x => x.put(x.at(definition), 'description', value, ORDER.definition));
  }
  /** Gives a definition another name. For an anonymous one, this is what makes it reusable. */
  setDefinitionName(id: string, name: string): Change {
    const d = this.model.doc.definitions.find(x => x.id === id);
    if (!name.trim()) return { refused: 'A reusable definition needs a name' };
    return this.make(d?.name ? `new name of ${d.name}` : `promotion of ${name.trim()}`, x => {
      const called = this.called(x.doc);
      x.put(x.at(id), 'name', name.trim(), ORDER.definition);
      this.follow(x, called);
      return id;
    });
  }

  // ---- several kinds ----

  /** What a kind is called as long as nobody gives it a name of its own. The same as after an import. */
  private kindName(doc: UdmDocument, t: Type | undefined): string {
    const d = t && 'ref' in t ? doc.definitions.find(d => d.id === t.ref?.definition) : undefined;
    if (d) return d.name ?? this.kindName(doc, d.type);
    return !t || 'ref' in t ? 'kind' : 'array' in t ? 'list' : 'object' in t ? 'object' : 'union' in t ? 'several kinds' : doc.source?.format === 'xsd' ? t.builtin : JSON_NAMES[t.builtin] ?? t.builtin;
  }
  private freeName(doc: UdmDocument, u: Union, t: Type, but?: string): string {
    const used = new Set(u.options.filter(o => o.id !== but).map(o => o.name)), name = this.kindName(doc, t), all = [name, ...'builtin' in t ? [t.builtin] : []];
    for (let n = 2; ; n++) { const free = all.find(x => !used.has(x)); if (free) return free; all.push(`${name} ${n}`); }
  }
  /** The kinds that are called after their type. They go on being called after it. */
  private called(doc: UdmDocument): Set<string> {
    return new Set(doc.definitions.flatMap(d => 'union' in d.type ? d.type.union.options.filter(o => [this.kindName(doc, o.type), ...'builtin' in o.type ? [o.type.builtin] : []].includes(o.name)).map(o => o.id) : []));
  }
  private follow(d: Draft, called: Set<string>) {
    for (const x of d.doc.definitions) if ('union' in x.type) for (const { id } of x.type.union.options) {
      const u = (d.doc.definitions.find(y => y.id === x.id)!.type as { union: Union }).union, o = u.options.find(o => o.id === id)!, name = called.has(id) ? this.freeName(d.doc, u, o.type, id) : o.name;
      if (name !== o.name) d.put(d.at(id), 'name', name, ORDER.element);
    }
  }
  /** What is there stays as the first kind. The second one is an example, because one kind alone is no choice. */
  private several(d: Draft, name: string, first?: Type): Type {
    const u: Union = { kind: 'oneOf', options: [] }, is = first && 'builtin' in first ? first.builtin : undefined;
    for (const type of [first ?? { builtin: 'string' }, { builtin: first && is !== 'string' && this.kindName(d.doc, first) !== 'string' ? 'string' : 'integer' }] as Type[]) {
      const called = this.freeName(d.doc, u, type);
      let id = this.freeId(d, 'opt', `${name} ${called}`);
      while (u.options.some(o => o.id === id)) id += '_2';
      u.options.push({ id, name: called, type });
    }
    return { union: u };
  }
  setKind(definition: string, kind: string): Change {
    return this.make('change of how many kinds can fit', d => d.put([...d.at(definition), 'type', 'union'], 'kind', kind, ['kind', 'options']));
  }
  /** One more kind, with a simple type that is not there yet. */
  addKind(definition: string): Change {
    const d = this.model.doc.definitions.find(x => x.id === definition), u = d && 'union' in d.type ? d.type.union : undefined;
    if (!d || !u) return { refused: 'This is not a value of several kinds' };
    const there = new Set(u.options.map(o => this.kindName(this.model.doc, o.type))), type: Type = { builtin: ['string', 'integer', 'boolean', 'date'].find(b => !there.has(this.kindName(this.model.doc, { builtin: b })) && !(b === 'integer' && there.has('number'))) ?? 'string' };
    return this.make(`new kind of ${this.model.nameOf(d)}`, x => {
      const name = this.freeName(x.doc, u, type), id = this.freeId(x, 'opt', `${this.model.nameOf(d).split(' / ').at(-1)} ${name}`);
      x.add([...x.at(definition), 'type', 'union', 'options'], { id, name, type });
      return id;
    });
  }

  // ---- types ----

  /** The type of a field or definition that can be chosen: for a list, the one of its items. */
  slot(x: Item): Slot | undefined {
    const anonymous = (t: Type | undefined) => { const d = t && 'ref' in t ? this.model.schemas.definition(t.ref?.definition) : undefined; return d && !d.name ? d : undefined; };
    let slot: Slot = x.element ? { at: { element: x.element.id }, type: x.element.type } : { at: { definition: x.definition.id }, type: x.definition.type };
    const own = !x.element && slot.type && 'array' in slot.type ? x.definition : undefined, list = own ?? anonymous(slot.type);
    if (list?.type && 'array' in list.type) slot = { at: { items: list.id }, type: list.type.array.items, list: own ? undefined : list.id };
    const t = slot.type, inner = anonymous(t), its = inner?.type;
    if (!t || !Object.keys(t).length) return slot;
    if ('builtin' in t) return { ...slot, base: { builtin: t.builtin } };
    if ('object' in t) return { ...slot, base: { object: true } };
    if ('array' in t) return undefined;
    if ('union' in t) return { ...slot, base: { union: true } };
    if (!inner) return { ...slot, base: { definition: t.ref?.definition } };
    if (its && 'builtin' in its) return { ...slot, base: { builtin: its.builtin }, holder: inner.id };
    // A list of lists, or a reference to a reference, is shown but not changed here.
    return its && ('object' in its || 'union' in its) ? { ...slot, base: 'object' in its ? { object: true } : { union: true }, holder: inner.id } : undefined;
  }
  private write(d: Draft, at: Slot['at'], type: Type) {
    if ('element' in at) d.put(d.at(at.element), 'type', type, ORDER.element);
    else if ('definition' in at) d.put(d.at(at.definition), 'type', type, ORDER.definition);
    else d.put([...d.at(at.items), 'type', 'array'], 'items', type, ORDER.list);
  }
  private define(d: Draft, name: string, content: Omit<Definition, 'id'>): Type {
    const id = this.freeId(d, 'def', name);
    d.add(['definitions'], { id, ...content });
    return { ref: { definition: id } };
  }
  private typeFor(d: Draft, name: string, base: Base): Type {
    return 'object' in base ? this.define(d, name, { type: { object: { elements: [] } } }) : 'builtin' in base ? { builtin: base.builtin } : 'definition' in base ? { ref: { definition: base.definition } } : this.define(d, name, { type: this.several(d, name) });
  }
  private nameFor(x: Item) { return x.element ? x.element.role === 'option' ? this.option(x)?.name ?? '' : elementName(x.element) : this.model.nameOf(x.definition); }

  setBase(x: Item, base: Base): Change {
    const slot = this.slot(x), name = this.nameFor(x);
    if (!slot) return { refused: 'This type can only be changed in the file' };
    if (slot.base && (('object' in slot.base && 'object' in base) || ('union' in slot.base && 'union' in base))) return this.make('', () => {});
    return this.make(`change of the type of ${name}`, d => {
      const called = this.called(d.doc);
      if ('union' in base) {
        // What was there is the first kind, with its limits and its fields.
        if ('definition' in slot.at) {
          const { type, constraints } = this.model.doc.definitions.find(x => x.id === (slot.at as { definition: string }).definition)!, first = 'builtin' in type && !constraints ? type : 'ref' in type ? type : this.define(d, `${name} ${this.kindName(d.doc, type)}`, { type, ...constraints && { constraints } });
          if (constraints) d.put(d.at(slot.at.definition), 'constraints', undefined, ORDER.definition);
          this.write(d, slot.at, this.several(d, name, first));
        } else this.write(d, slot.at, this.define(d, name, { type: this.several(d, name, slot.type && Object.keys(slot.type).length ? slot.type : undefined) }));
      }
      // Limits stay when a simple type becomes another one: whether they still make sense is for the architect.
      else if (slot.holder && slot.base && 'builtin' in slot.base && 'builtin' in base) d.put(d.at(slot.holder), 'type', { builtin: base.builtin }, ORDER.definition);
      else if ('definition' in slot.at && 'object' in base) this.write(d, slot.at, { object: { elements: [] } });
      else this.write(d, slot.at, 'definition' in slot.at && 'builtin' in base ? { builtin: base.builtin } : this.typeFor(d, name, base));
      this.follow(d, called);
    });
  }
  /** Turns the type of a field into a list of it, or the other way round. What is in the list stays. */
  setList(x: Item, list: boolean): Change {
    const slot = this.slot(x), name = this.nameFor(x);
    if (!slot || !x.element) return { refused: 'This type can only be changed in the file' };
    if (list === Boolean(slot.list)) return this.make('', () => {});
    return this.make(`change of the type of ${name}`, d => {
      const called = this.called(d.doc);
      this.write(d, { element: x.element!.id }, list ? this.define(d, `${name} list`, { type: { array: { items: slot.type } } }) : slot.type);
      this.follow(d, called);
    });
  }

  // ---- limits ----

  setItems(definition: string, key: 'minItems' | 'maxItems' | 'nullableItems' | 'uniqueItems', value: number | true | undefined): Change {
    return this.make(key === 'nullableItems' ? 'change of whether items can be null' : key === 'uniqueItems' ? 'change of whether an item can be there twice' : `change of ${key}`, d => d.put([...d.at(definition), 'type', 'array'], key, value, ORDER.list));
  }
  /** Limits belong to a definition. For a simple type without one, an anonymous definition is made. */
  setConstraint(on: { definition: string } | { slot: Slot; name: string }, kind: string, value: unknown): Change {
    return this.make(`change of ${kind}`, d => {
      if ('slot' in on) {
        if (value !== undefined) this.write(d, on.slot.at, this.define(d, on.name, { type: on.slot.type, constraints: [{ kind, value }] }));
        return;
      }
      const at = d.at(on.definition), all = d.doc.definitions[at[1] as number].constraints ?? [], i = all.findIndex(c => c.kind === kind);
      if (value === undefined) { if (i >= 0) d.take(all.length > 1 ? [...at, 'constraints', i] : [...at, 'constraints']); }
      else if (i >= 0) d.put([...at, 'constraints', i], 'value', value, ['kind', 'value']);
      else if (all.length) d.add([...at, 'constraints'], { kind, value });
      else d.put(at, 'constraints', [{ kind, value }], ORDER.definition);
    });
  }

  // ---- adding and removing ----

  /** Where a new field goes: into the selected object, or after the selected field. */
  room(x: Item | undefined): { into: Definition; after?: string; role: string } | undefined {
    if (!x) return undefined;
    const objects = x.types.concat(x.element ? [] : x.definition).filter(d => d.type && 'object' in d.type), into = objects[0] ?? (x.element ? x.definition : undefined);
    if (!into?.type || !('object' in into.type)) return undefined;
    const elements = into.type.object.elements, after = objects[0] || !elements.some(e => e.id === x.element!.id) ? undefined : x.element!.id;
    // The role that the fields around it have; attributes and text are the exceptions in an XML element.
    const role = elements.findLast(e => e.role === 'property' || e.role === 'element')?.role ?? this.model.doc.definitions.flatMap(d => d.type && 'object' in d.type ? d.type.object.elements : []).find(e => e.role === 'property' || e.role === 'element')?.role ?? 'property';
    return { into, after, role };
  }
  addField(into: string, after: string | undefined, f: NewField): Change {
    if (!f.name.trim()) return { refused: 'Give the field a name' };
    return this.make(`new field ${f.name.trim()}`, d => {
      const name = f.name.trim(), id = this.freeId(d, 'el', name), at = [...d.at(into), 'type', 'object', 'elements'], i = after === undefined ? undefined : d.at(after).at(-1) as number;
      // The field comes first, so that its definitions never belong to nothing.
      const inner = this.typeFor(d, name, f.base), type = f.list ? this.define(d, `${name} list`, { type: { array: { items: inner } } }) : inner;
      d.add(at, { id, name, role: f.role, required: f.required, nullable: f.nullable, type }, i);
      return id;
    });
  }
  /** Describes the fields of an object whose names nobody knows before, or takes that description out. The fields with a name stay. */
  setEntries(definition: string, on: boolean): Change {
    const d = this.model.doc.definitions.find(x => x.id === definition), object = d && 'object' in d.type ? d.type.object : undefined;
    if (!d || !object) return { refused: 'Only an object can have dynamic entries' };
    if (on === Boolean(object.entries)) return this.make('', () => {});
    const name = this.model.nameOf(d);
    return this.make(on ? `dynamic entries of ${name}` : `removing the dynamic entries of ${name}`, x => {
      const at = [...x.at(definition), 'type', 'object'];
      if (!on) { x.take([...at, 'entries']); return definition; }
      const base = name.split(' / ').at(-1)!, ids = ['entries', 'key', 'value'].map(k => this.freeId(x, 'el', `${base} ${k}`)), entries: Entries = { id: ids[0], key: { id: ids[1], type: { builtin: 'string' } }, value: { id: ids[2], type: { builtin: 'string' }, nullable: false } };
      x.put(at, 'entries', entries, ORDER.object);
      return ids[0];
    });
  }
  // ---- rules between the fields of an object ----

  private rules(id: string, of: 'field' | 'object') {
    const d = this.model.doc.definitions.find(x => of === 'object' ? x.id === id : 'object' in x.type && x.type.object.elements.some(e => e.id === id));
    return d && 'object' in d.type ? { definition: d, object: d.type.object, rules: Array.isArray(d.type.object.composition) ? d.type.object.composition : [] } : refuse('This is no longer in the schema');
  }
  /** Which fields can decide about this one: simple ones, with values that can be told apart. Not one that depends on it. */
  deciders(id: string): Element[] {
    const { object, rules } = this.rules(id, 'field'), on = new Map<string, string[]>();
    for (const r of rules) if (isWhen(r)) for (const f of fieldsIn(r)) if (f !== r.by) on.set(f, [...on.get(f) ?? [], r.by]);
    const needs = (f: string, seen = new Set<string>()): boolean => f === id || (on.get(f) ?? []).some(b => !seen.has(b) && needs(b, seen.add(b)));
    return object.elements.filter(e => !needs(e.id) && this.simple(e) !== undefined);
  }
  private simple(e: Element): string | undefined {
    const t = this.model.typesOf(e.type).at(-1)?.type ?? e.type, b = t && 'builtin' in t ? t.builtin : undefined;
    return b === undefined || b === 'any' || b === 'binary' ? undefined : b;
  }
  /** The type of a deciding field, and the values that it can have, if the schema lists them. */
  decider(id: string): { builtin?: string; values?: unknown[] } {
    const e = this.element(id), builtin = this.simple(e), all = this.model.typesOf(e.type).flatMap(d => d.constraints ?? []).find(c => c.kind === 'enum')?.value;
    return { builtin, values: Array.isArray(all) ? all.filter(v => v !== null) : builtin === 'boolean' ? [true, false] : undefined };
  }
  /** Says for which values of another field this one is there or required. Without a rule for that field, a new one is made. */
  setCases(id: string, by: string, values: unknown[], each: InCase[], other: 'no' | 'optional', only = false): Change {
    const { definition, object, rules } = this.rules(id, 'field'), e = object.elements.find(x => x.id === id)!, i = rules.findIndex(r => isWhen(r) && r.by === by), next = withField(i < 0 ? { kind: 'when', by, cases: [] } : rules[i] as When, id, values, each, other, only);
    if (other === 'no' || each.some(c => c.there !== 'optional')) {
      const twice = rules.find((r, n) => n !== i && (isWhen(r) ? r.cases.some(c => c.elements?.includes(id)) : r.kind === 'oneOf' && r.options.flat().includes(id)));
      if (twice && (other === 'no' || each.some(c => c.there === 'no'))) return { refused: `Another rule already says when ${elementName(e)} is there` };
    }
    return this.make(`change of when ${elementName(e)} is there`, d => {
      this.rule(d, definition.id, rules, i, next);
      // If it is always required, nothing can depend on a value.
      if (next && e.required && fieldsIn(next).includes(id) && (other === 'no' || each.some(c => c.there !== 'optional'))) d.put(d.at(id), 'required', false, ORDER.element);
    });
  }
  /** The field depends on another one no longer. */
  dropCases(id: string, by: string): Change {
    const { definition, object, rules } = this.rules(id, 'field'), i = rules.findIndex(r => isWhen(r) && r.by === by), values = i < 0 ? [] : valuesOf(rules[i] as When);
    return this.make(`change of when ${elementName(object.elements.find(x => x.id === id)!)} is there`, d => { if (i >= 0) this.rule(d, definition.id, rules, i, withField(rules[i] as When, id, values, values.map(() => ({ there: 'optional' })), 'optional')); });
  }
  /** "At least one of these fields". No options take the rule out. */
  setAtLeast(definition: string, n: number, options: string[][]): Change {
    const { definition: d, rules } = this.rules(definition, 'object'), at = rules.flatMap((r, i) => r.kind === 'anyOf' ? [i] : [])[n] ?? -1;
    if (options.length === 1) return { refused: 'At least one of several needs two or more' };
    return this.make(`change of the fields of ${this.model.nameOf(d)} of which one has to be there`, x => this.rule(x, definition, rules, at, options.length ? { kind: 'anyOf', required: true, options } : undefined));
  }
  private rule(d: Draft, definition: string, rules: Composition[], i: number, next: Composition | undefined) {
    const at = [...d.at(definition), 'type', 'object'];
    if (i < 0) { if (next && rules.length) d.add([...at, 'composition'], next); else if (next) d.put(at, 'composition', [next], ORDER.object); return; }
    if (!next) { d.take(rules.length > 1 ? [...at, 'composition', i] : [...at, 'composition']); return; }
    const old = rules[i] as unknown as Record<string, unknown>, to = next as unknown as Record<string, unknown>;
    for (const key of isWhen(next) ? ['only', 'cases'] : ['options']) if (key in old || key in to) d.put([...at, 'composition', i], key, to[key], isWhen(next) ? ORDER.when : ['kind', 'required', key]);
  }

  addDefinition(n: NewDefinition): Change {
    if (!n.name.trim()) return { refused: 'Give the definition a name' };
    return this.make(`new definition ${n.name.trim()}`, d => {
      const name = n.name.trim(), id = this.freeId(d, 'def', name);
      d.add(['definitions'], { id, name, type: n.list ? { array: { items: { builtin: 'string' } } } : 'object' in n.base ? { object: { elements: [] } } : 'union' in n.base ? this.several(d, name) : this.typeFor(d, name, n.base) });
      if (n.list) this.write(d, { items: id }, this.typeFor(d, `${name} item`, n.base));
      return id;
    });
  }
  /** What removing would do, in words, or why it is not possible. */
  removal(x: Item): { refused: string } | { what: string; edit: FileEdit } {
    const { element, definition } = x;
    if (element && isPart(element)) return { refused: 'Dynamic entries always have a name and a value. Remove the dynamic entries as a whole' };
    const kinds = element?.role === 'option' && 'union' in definition.type ? definition.type.union.options.length : 0;
    if (kinds && kinds < 3) return { refused: 'A value of several kinds needs at least two. If there is only one, give it another type' };
    if (!element) {
      // A definition that contains itself is not kept by that.
      const places = this.model.placesOf(definition.id).filter(u => u.definition.id !== definition.id);
      if (places.length && !definition.name) return { refused: 'This belongs to a field. Remove the field, or give it another type' };
      if (places.length) return { refused: `Used in ${many(places.length, 'place')}. Give ${places.length === 1 ? 'that field' : 'those fields'} another type first` };
    }
    const id = element?.id ?? definition.id, name = this.nameFor(x), change = this.make(`removing ${name}`, d => d.cut(id));
    if ('refused' in change) return change;
    const now = idsOf(JSON.parse(change.edit.text) as UdmDocument, true), inside = [...idsOf(this.model.doc, true)].filter(i => i !== id && !now.has(i)).length;
    return { what: `Remove ${element?.role === 'entries' ? 'the dynamic entries' : `this ${kinds ? 'kind' : element ? 'field' : 'definition'}`}${inside ? ` and the ${many(inside, 'field')} in it` : ''}`, edit: change.edit };
  }
}

function idsOf(doc: UdmDocument, onlyFields = false): Set<string> {
  const ids = new Set<string>(), inside = (t: Type | undefined) => { for (const e of allParts(t)) if (!onlyFields || !(isPart(e) || e.role === 'option')) ids.add(e.id); };
  for (const d of doc.definitions) { if (!onlyFields) ids.add(d.id); inside(d.type); }
  return ids;
}
