import { check, objectOf, open, partsOf, type Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import type { Definition, Element, ObjectType, Type, UdmDocument } from './formats';
import { allParts, fileName, folderOf, join, Schemas, type Project } from './project';
import { entriesText, fields, shape, type TreeNode } from './tree';

// What the Schema Editor shows of one UDM document. Everything is worked out from the document; nothing is stored.
//
// A row is found by its key: the ID of a definition, followed by the element IDs that lead to a field. The Structure
// view follows references, so a field can have several keys. In the Definitions view it has one, below its own definition.

/** A place that refers to a definition: a field, or a definition such as a list. */
export interface Use { definition: Definition; element?: Element }
/** What a row stands for. "types" are the definitions that the type of the field leads to, in that order. */
export interface Item { definition: Definition; element?: Element; types: Definition[] }

const elementsOf = (type: Type | undefined): Element[] => !type ? [] : 'array' in type ? elementsOf(type.array.items) : partsOf(objectOf<ObjectType>(type));
/** The definition that a type names, also as the type of the items of a list. */
const target = (type: Type | undefined): string | undefined => !type ? undefined : 'ref' in type ? type.ref?.definition : 'array' in type ? target(type.array.items) : undefined;
export const elementName = (e: Element) => e.role === 'text' ? '(text)' : e.name?.trim() ? e.name : '(no name)';

export class SchemaModel {
  readonly schemas: Schemas;
  private readonly definitions: Map<string, Definition>;
  private readonly owners = new Map<string, Use>();
  private readonly uses = new Map<string, Use[]>();

  constructor(readonly doc: UdmDocument) {
    this.schemas = Schemas.of(doc);
    this.definitions = new Map(doc.definitions.map(d => [d.id, d]));
    const use = (id: string | undefined, by: Use) => { if (id) this.uses.set(id, [...this.uses.get(id) ?? [], by]); };
    for (const definition of doc.definitions) {
      use(target(definition.type), { definition });
      for (const element of allParts(definition.type)) { this.owners.set(element.id, { definition, element }); use(target(element.type), { definition, element }); }
    }
  }

  usesOf(id: string): Use[] { return this.uses.get(id) ?? []; }

  /** The fields and reusable definitions that use a definition. An anonymous list in between is not a place of its own. */
  placesOf(id: string, inside: string[] = []): Use[] {
    return inside.includes(id) ? [] : this.usesOf(id).flatMap(u => u.element || u.definition.name ? [u] : this.placesOf(u.definition.id, [...inside, id]));
  }

  /** The definitions that a type leads to: for a list, first the list and then what is in it. */
  typesOf(type: Type | undefined): Definition[] {
    const found: Definition[] = [];
    for (let d = this.definitions.get(target(type) ?? ''); d && !found.includes(d); d = this.definitions.get(target(d.type) ?? '')) found.push(d);
    return found;
  }

  item(key: string): Item | undefined {
    const id = key.slice(key.lastIndexOf('/') + 1), owner = key.includes('/') ? this.owners.get(id) : undefined, definition = this.definitions.get(id);
    if (owner) return { ...owner, types: this.typesOf(owner.element!.type) };
    return definition && !key.includes('/') ? { definition, types: this.typesOf(definition.type) } : undefined;
  }

  /** The name of a definition. One without a name is called after the field that it belongs to. */
  nameOf(d: Definition, inside: string[] = []): string {
    if (d.name) return d.name;
    const [owner] = this.usesOf(d.id);
    if (!owner || inside.includes(d.id)) return '(not used)';
    if (!owner.element) { const list = this.nameOf(owner.definition, [...inside, d.id]); return list === '(not used)' ? list : `${list} / (items)`; }
    return this.nameOfUse(owner, [...inside, d.id]);
  }
  nameOfUse(u: Use, inside: string[] = []) { const d = this.nameOf(u.definition, inside); return u.element ? `${d.replace(/ \/ \(items\)$/, '')} / ${elementName(u.element)}` : d; }
  /** The names along a key, for a field that can be reached in several ways. */
  trail(key: string): string {
    const [first, ...rest] = key.split('/'), d = this.definitions.get(first);
    return [d && this.nameOf(d), ...rest.map(id => { const e = this.owners.get(id)?.element; return e ? elementName(e) : id; })].filter(Boolean).join(' / ');
  }

  /** The type in words, with the names of the reusable definitions that it uses. */
  typeText(type: Type | undefined): string {
    const names = this.typesOf(type).flatMap(d => d.name ?? []), missing = this.missing(type);
    return [missing ? 'missing definition' : shape(type, this.schemas).label, ...names].join(' · ');
  }
  /** A definition that the type leads to and that is not in this schema. */
  missing(type: Type | undefined): string | undefined {
    const last = this.typesOf(type).at(-1), id = target(last ? last.type : type);
    return id && !this.definitions.has(id) ? id : undefined;
  }

  // ---- views ----

  private node(d: Definition): TreeNode {
    const inner = fields(d.type, this.schemas, d.id, [], [d.id]).map(n => this.typed(n));
    return {
      key: d.id, kind: 'definition', label: this.nameOf(d), detail: shape(d.type, this.schemas, [d.id]).label, inside: [d.id],
      notes: [d.name ? 'reusable definition' : 'anonymous definition'],
      ...inner.length && { children: () => inner },
    };
  }
  private typed(n: TreeNode): TreeNode {
    const e = this.item(n.key)?.element;
    return { ...n, label: e ? elementName(e) : n.label, detail: e?.role === 'entries' ? entriesText(e, t => this.typeText(t)) : this.typeText(e?.type), ...n.children && { children: () => n.children!().map(c => this.typed(c)) } };
  }

  /** The whole structure, from the definitions that nothing else uses. Ones that only use each other are added. */
  structure(): TreeNode[] {
    const reached = new Set<string>(), first: Definition[] = [];
    const reach = (d: Definition) => {
      if (reached.has(d.id)) return;
      reached.add(d.id);
      for (const t of [d.type, ...allParts(d.type).map(e => e.type)]) this.typesOf(t).forEach(reach);
    };
    const add = (d: Definition) => { if (!reached.has(d.id)) { first.push(d); reach(d); } };
    const all = this.doc.definitions, unused = all.filter(d => !this.usesOf(d.id).length);
    [...unused.filter(d => d.name), ...unused, ...all.filter(d => d.name), ...all].forEach(add);
    return all.filter(d => first.includes(d)).map(d => this.node(d));
  }

  /** Each definition once, with only its own fields. */
  definitionList(): TreeNode[] {
    const group = (key: string, label: string, list: Definition[]): TreeNode[] => list.length ? [{ key, kind: 'group', label, detail: String(list.length), children: () => list.map(d => {
      const n = this.node(d), own = elementsOf(d.type).map(e => e.id), uses = this.placesOf(d.id).length;
      // The fields of a list belong to the definition of its items, which has a row of its own.
      const inner = own.length ? n.children?.().map(c => ({ ...c, children: c.badges?.includes('entries') ? () => c.children!().map(x => ({ ...x, children: undefined })) : undefined })) : undefined;
      return { ...n, detail: d.name ? `${n.detail} · ${uses ? `used ${uses}×` : 'top level'}` : n.detail, notes: [...n.notes!, ...d.name ? [uses ? `used in ${uses} ${uses === 1 ? 'place' : 'places'}` : 'top level, not used by another definition'] : []], children: inner && (() => inner) };
    }) }] : [];
    const all = this.doc.definitions;
    return [...group('named', 'Reusable definitions', all.filter(d => d.name)), ...group('anonymous', 'Anonymous definitions', all.filter(d => !d.name))];
  }

  /** The shortest key in the Structure view of a field, or of the first field whose type leads to a definition. */
  find(id: string): string | undefined {
    const seen = new Set<string>();
    let level: { key: string; types: Definition[]; inner?: Element[] }[] = this.structure().map(n => ({ key: n.key, types: [this.definitions.get(n.key)!, ...this.typesOf(this.definitions.get(n.key)!.type)] }));
    while (level.length) {
      const hit = level.find(x => x.key.endsWith(`/${id}`) || x.key === id) ?? level.find(x => x.types.some(d => d.id === id));
      if (hit) return hit.key;
      level = level.flatMap(x => {
        const last = x.types.findLast(d => elementsOf(d.type).length);
        const inner = x.inner ?? (last && !seen.has(last.id) ? elementsOf(last.type) : []);
        if (last) seen.add(last.id);
        return inner.map(e => ({ key: `${x.key}/${e.id}`, types: this.typesOf(e.type), ...e.role === 'entries' && { inner: elementsOf(e.type) } }));
      });
    }
    return undefined;
  }
  /** The key of a field or definition in the Definitions view. */
  own(id: string): string | undefined {
    const owner = this.owners.get(id);
    const around = owner?.element && ['entryKey', 'entryValue'].includes(owner.element.role) && 'object' in owner.definition.type ? `/${owner.definition.type.object.entries?.id}` : '';
    return owner ? `${owner.definition.id}${around}/${id}` : this.definitions.has(id) ? id : undefined;
  }

  /** Names for all IDs that a finding can contain. */
  names() {
    return new Map([...this.schemas.names(), ...[...this.owners].map(([id, u]) => [id, elementName(u.element!)] as const), ...this.doc.definitions.map(d => [d.id, this.nameOf(d)] as const)]);
  }
}

/** What the checker says about one schema, without the files around it. */
export function checkSchema(project: Project, path: string): Finding[] {
  // Nothing else in the folder is read: an integration there has findings of its own.
  const name = fileName(path), links = project.schemas.find(s => s.path === path)?.doc.source?.links;
  try {
    return [...check(open('', { parse: f => f === name ? project.source.parse(path) : f === links ? project.source.parse(join(folderOf(path), f)) : undefined, exists: f => f === name || (f !== 'integration.json' && project.source.exists(join(folderOf(path), f))), list: f => f === '' ? [{ name, folder: false }] : [] }))];
  } catch (e) {
    return [{ severity: 'error', rule: 'syntax', message: `The check stopped: ${(e as Error).message}`, at: {} }];
  }
}

/** Other files with the same document and version. A change to one does not change the others. */
export const copiesOf = (project: Project, path: string): string[] => {
  const doc = project.schemas.find(s => s.path === path)?.doc;
  return project.schemas.filter(s => s.path !== path && s.doc.id === doc?.id && s.doc.version === doc?.version).map(s => s.path);
};
