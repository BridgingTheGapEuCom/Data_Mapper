import type { JSONPath } from 'jsonc-parser';
import { words } from './edit';
import type { Definition, Element, Type, UdmDocument } from './formats';
import { append, cut, put } from './json';
import { folderOf, mappingsOf, Schemas, type Project } from './project';
import { elementName, SchemaModel, type Item } from './schema';

// Changes to a schema. Nothing is corrected or decided here: the checker says what is wrong with the result. A change is
// refused only when it cannot be written, or would leave something behind that points nowhere.

/** The new text of a schema file. "select" is the field or definition to show next. A question comes before the change. */
export interface SchemaEdit { path: string; text: string; label: string; select?: string; question?: { text: string; answer: string } }
export type Change = { refused: string } | { edit: SchemaEdit };

/** What a type is, without the anonymous definitions that are only there to hold it. */
export type Base = { builtin: string } | { definition: string } | { object: true };
/** The place of that type: a field, or the items of a list, or a definition that is only a type. */
export interface Slot { at: { element: string } | { items: string } | { definition: string }; type: Type; base?: Base; /** The anonymous list around it. */ list?: string; /** The anonymous definition with its limits. */ holder?: string }
export interface NewField { name: string; base: Base; list: boolean; required: boolean; nullable: boolean; role: string }
export interface NewDefinition { name: string; base: Base; list: boolean }

class Refusal extends Error {}
const refuse = (text: string): never => { throw new Refusal(text); };

const ORDER = {
  document: ['udmVersion', 'id', 'version', 'name', 'definitions'],
  element: ['id', 'name', 'role', 'required', 'nullable', 'default', 'description', 'sensitive', 'type'],
  definition: ['id', 'name', 'type', 'constraints'],
  list: ['items', 'minItems', 'maxItems'],
};
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** The file while it is being changed. */
class Draft {
  constructor(public text: string) {}
  get doc() { return JSON.parse(this.text) as UdmDocument; }
  /** Where a definition or an element is. An ID that is there twice cannot be told apart. */
  at(id: string): JSONPath {
    const found: JSONPath[] = [], inside = (t: Type | undefined, at: JSONPath): void => {
      if (t && 'array' in t) inside(t.array.items, [...at, 'array', 'items']);
      if (t && 'object' in t) t.object.elements.forEach((e, i) => { if (e.id === id) found.push([...at, 'object', 'elements', i]); });
    };
    this.doc.definitions.forEach((d, i) => { if (d.id === id) found.push(['definitions', i]); inside(d.type, ['definitions', i, 'type']); });
    return found.length === 1 ? found[0] : refuse(found.length ? `The ID ${id} is in this file more than once. Correct that in the file first` : 'This is no longer in the schema');
  }
  put(at: JSONPath, key: string, value: unknown, order: string[]) {
    const there = at.reduce<unknown>((x, k) => (x as Record<string | number, unknown>)[k], this.doc) as Record<string, unknown>;
    if (value !== undefined) this.text = put(this.text, at, key, value, order);
    else if (Object.hasOwn(there, key)) this.text = cut(this.text, [...at, key]);
  }
  add(at: JSONPath, value: unknown, after?: number) { this.text = append(this.text, at, value, after); }
  cut(id: string) { this.text = cut(this.text, this.at(id)); }
}

export class SchemaEditor {
  readonly model: SchemaModel;
  private readonly text: string;
  constructor(private readonly project: Project, private readonly path: string) {
    this.model = new SchemaModel(project.schemas.find(s => s.path === path)!.doc);
    this.text = project.files.get(path)!.text!;
  }

  // ---- the same for every change ----

  private make(label: string, change: (d: Draft) => string | void, question?: SchemaEdit['question']): Change {
    const draft = new Draft(this.text);
    try {
      const select = change(draft) ?? undefined;
      this.sweep(draft);
      return { edit: { path: this.path, text: draft.text, label, select, question: question ?? this.lost(draft) } };
    } catch (e) {
      if (e instanceof Refusal) return { refused: e.message };
      throw e;
    }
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
  private lost(draft: Draft): SchemaEdit['question'] {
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
  private freeId(draft: Draft, kind: 'el' | 'def', name: string): string {
    const used = new Set([...idsOf(draft.doc), ...this.project.schemas.flatMap(s => [...idsOf(s.doc)]), ...this.project.units.flatMap(u => mappingsOf(u).map(m => m.mapping.id))]);
    const id = `${kind}_${words(name) || (kind === 'el' ? 'field' : 'type')}`;
    for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
  }
  private element(id: string): Element { return this.model.item(this.model.own(id) ?? '')?.element ?? refuse('This field is no longer in the schema'); }

  // ---- the schema, fields and definitions ----

  setDocument(key: 'name' | 'version', value: string): Change {
    if (key === 'version' && !value.trim()) return { refused: 'A schema needs a version' };
    const users = key === 'version' && value !== this.model.doc.version ? this.usersOf() : [];
    return this.make(`change of the ${key} of the schema`, d => d.put([], key, value.trim() || undefined, ORDER.document),
      users.length ? { text: `Version ${this.model.doc.version} is used by ${listed(users)}. ${users.length === 1 ? 'It' : 'They'} will not find this schema until the version there is changed too.`, answer: 'Change the version' } : undefined);
  }
  /** Sets a property of a field. No value takes the property out of the file. */
  setField(id: string, key: 'name' | 'description' | 'role' | 'required' | 'nullable' | 'sensitive' | 'default', value: unknown): Change {
    return this.make(`change of the ${key} of ${elementName(this.element(id))}`, d => d.put(d.at(id), key, value, ORDER.element));
  }
  /** Gives a definition another name. For an anonymous one, this is what makes it reusable. */
  setDefinitionName(id: string, name: string): Change {
    const d = this.model.doc.definitions.find(x => x.id === id);
    if (!name.trim()) return { refused: 'A reusable definition needs a name' };
    return this.make(d?.name ? `new name of ${d.name}` : `promotion of ${name.trim()}`, x => { x.put(x.at(id), 'name', name.trim(), ORDER.definition); return id; });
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
    if (!inner) return { ...slot, base: { definition: t.ref?.definition } };
    if (its && 'builtin' in its) return { ...slot, base: { builtin: its.builtin }, holder: inner.id };
    // A list of lists, or a reference to a reference, is shown but not changed here.
    return its && 'object' in its ? { ...slot, base: { object: true }, holder: inner.id } : undefined;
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
    return 'object' in base ? this.define(d, name, { type: { object: { elements: [] } } }) : 'builtin' in base ? { builtin: base.builtin } : { ref: { definition: base.definition } };
  }
  private nameFor(x: Item) { return x.element ? elementName(x.element) : this.model.nameOf(x.definition); }

  setBase(x: Item, base: Base): Change {
    const slot = this.slot(x), name = this.nameFor(x);
    if (!slot) return { refused: 'This type can only be changed in the file' };
    if (slot.base && 'object' in slot.base && 'object' in base) return this.make('', () => {});
    return this.make(`change of the type of ${name}`, d => {
      // Limits stay when a simple type becomes another one: whether they still make sense is for the architect.
      if (slot.holder && slot.base && 'builtin' in slot.base && 'builtin' in base) d.put(d.at(slot.holder), 'type', { builtin: base.builtin }, ORDER.definition);
      else if ('definition' in slot.at && 'object' in base) this.write(d, slot.at, { object: { elements: [] } });
      else this.write(d, slot.at, this.typeFor(d, name, base));
    });
  }
  /** Turns the type of a field into a list of it, or the other way round. What is in the list stays. */
  setList(x: Item, list: boolean): Change {
    const slot = this.slot(x), name = this.nameFor(x);
    if (!slot || !x.element) return { refused: 'This type can only be changed in the file' };
    if (list === Boolean(slot.list)) return this.make('', () => {});
    return this.make(`change of the type of ${name}`, d => this.write(d, { element: x.element!.id }, list ? this.define(d, `${name} list`, { type: { array: { items: slot.type } } }) : slot.type));
  }

  // ---- limits ----

  setItems(definition: string, key: 'minItems' | 'maxItems', value: number | undefined): Change {
    return this.make(`change of ${key}`, d => d.put([...d.at(definition), 'type', 'array'], key, value, ORDER.list));
  }
  /** Limits belong to a definition. For a simple type without one, an anonymous definition is made. */
  setConstraint(on: { definition: string } | { slot: Slot; name: string }, kind: string, value: unknown): Change {
    return this.make(`change of ${kind}`, d => {
      if ('slot' in on) {
        if (value !== undefined) this.write(d, on.slot.at, this.define(d, on.name, { type: on.slot.type, constraints: [{ kind, value }] }));
        return;
      }
      const at = d.at(on.definition), all = d.doc.definitions[at[1] as number].constraints ?? [], i = all.findIndex(c => c.kind === kind);
      if (value === undefined) { if (i >= 0) d.text = cut(d.text, all.length > 1 ? [...at, 'constraints', i] : [...at, 'constraints']); }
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
    const elements = into.type.object.elements, after = objects[0] ? undefined : x.element!.id;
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
  addDefinition(n: NewDefinition): Change {
    if (!n.name.trim()) return { refused: 'Give the definition a name' };
    return this.make(`new definition ${n.name.trim()}`, d => {
      const name = n.name.trim(), id = this.freeId(d, 'def', name);
      d.add(['definitions'], { id, name, type: n.list ? { array: { items: { builtin: 'string' } } } : 'object' in n.base ? { object: { elements: [] } } : this.typeFor(d, name, n.base) });
      if (n.list) this.write(d, { items: id }, this.typeFor(d, `${name} item`, n.base));
      return id;
    });
  }
  /** What removing would do, in words, or why it is not possible. */
  removal(x: Item): { refused: string } | { what: string; edit: SchemaEdit } {
    const { element, definition } = x;
    if (!element) {
      // A definition that contains itself is not kept by that.
      const places = this.model.placesOf(definition.id).filter(u => u.definition.id !== definition.id);
      if (places.length && !definition.name) return { refused: 'This belongs to a field. Remove the field, or give it another type' };
      if (places.length) return { refused: `Used in ${many(places.length, 'place')}. Give ${places.length === 1 ? 'that field' : 'those fields'} another type first` };
    }
    const id = element?.id ?? definition.id, name = this.nameFor(x), change = this.make(`removing ${name}`, d => d.cut(id));
    if ('refused' in change) return change;
    const now = idsOf(JSON.parse(change.edit.text) as UdmDocument, true), inside = [...idsOf(this.model.doc, true)].filter(i => i !== id && !now.has(i)).length;
    return { what: `Remove this ${element ? 'field' : 'definition'}${inside ? ` and the ${many(inside, 'field')} in it` : ''}`, edit: change.edit };
  }
}

function idsOf(doc: UdmDocument, onlyFields = false): Set<string> {
  const ids = new Set<string>(), inside = (t: Type | undefined): void => { if (t && 'array' in t) inside(t.array.items); if (t && 'object' in t) t.object.elements.forEach(e => ids.add(e.id)); };
  for (const d of doc.definitions) { if (!onlyFields) ids.add(d.id); inside(d.type); }
  return ids;
}
const listed = (all: string[]) => all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0];
