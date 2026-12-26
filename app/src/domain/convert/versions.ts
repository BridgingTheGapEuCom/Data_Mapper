import type { Definition, Element, Entries, ObjectType, Type } from '../formats';
import { allParts, partsObject } from '../project';
import { elementName, SchemaModel } from '../schema';
import { isPart } from '../tree';

// What is the same in two versions of a schema. Only equal names and equal places count. Whatever is not certain is
// left to the architect, because a wrong match would give a mapping another meaning without a word.

export interface Thing { id: string; kind: 'field' | 'definition' | 'entries' | 'option'; /** Where it is, in words. */ at: string }
export interface Comparison {
  /** Fields and reusable definitions. */
  unchanged: number;
  different: (Thing & { /** The ID in the new version. */ now: string; text: string; /** It is in another object, so the path of a mapping no longer leads to it. */ moved: boolean })[];
  /** "inside" is set for a field whose whole definition is gone. */
  gone: (Thing & { inside: boolean })[]; added: Thing[];
  /** There are several with this name. */ unclear: Thing[];
  /** Everything new that nothing old is connected with. */ free: Thing[];
  /** From the IDs of the new version to the ones that they get. */ ids: Map<string, string>;
  /** The new version with these IDs. */ definitions: Definition[];
}

/** The same definitions with other IDs. */
export interface Rule { kind: string; required: boolean; options: string[][] }
/** The rules between fields without the fields that are gone. */
export const leftOf = (rules: Rule[] | undefined, there: { has: (id: string) => boolean }) => rules?.map(c => ({ ...c, options: c.options.map(o => o.filter(i => there.has(i))).filter(o => o.length) })).filter(c => c.options.length > 1);
export function withIds(definitions: Definition[], at: (id: string) => string): Definition[] {
  const type = (t: Type): Type => 'ref' in t ? { ref: { definition: at(t.ref.definition) } } : 'array' in t ? { array: { ...t.array, items: type(t.array.items) } }
    : 'union' in t ? { union: { ...t.union, options: t.union.options.map(o => ({ ...o, id: at(o.id), type: type(o.type) })) } } : 'object' in t ? { object: { ...t.object, elements: t.object.elements.map(e => ({ ...e, id: at(e.id), type: type(e.type) })), ...t.object.composition && { composition: t.object.composition.map(c => ({ ...c, options: c.options.map(o => o.map(at)) })) }, ...t.object.entries && { entries: { ...t.object.entries, id: at(t.object.entries.id), key: { ...t.object.entries.key, id: at(t.object.entries.key.id), type: type(t.object.entries.key.type) }, value: { ...t.object.entries.value, id: at(t.object.entries.value.id), type: type(t.object.entries.value.type) } } } } } : t;
  return definitions.map(d => ({ ...d, id: at(d.id), type: type(d.type) }));
}

/** Also for a value of several kinds: its kinds are then the elements. */
const objectOf = (d: Definition): ObjectType | undefined => partsObject(d.type);
class Side {
  readonly model: SchemaModel;
  readonly definitions: Map<string, Definition>;
  readonly fields = new Map<string, { element: Element; owner: Definition }>();
  readonly names: Map<string, Definition[]>;
  constructor(readonly list: Definition[]) {
    this.model = new SchemaModel({ id: '', version: '', definitions: list });
    this.definitions = new Map(list.map(d => [d.id, d]));
    for (const owner of list) for (const element of allParts(objectOf(owner) && owner.type)) this.fields.set(element.id, { element, owner });
    this.names = Map.groupBy(list.filter(d => d.name), d => d.name!);
  }
  /** The lists around a type, and the definition of what is in them. */
  chain(t: Type) {
    const lists: { definition?: Definition; min?: number; max?: number; nulls?: boolean; unique?: boolean }[] = [], seen = new Set<string>();
    let entry: Definition | undefined, end: Type = t;
    for (;;) {
      const d: Definition | undefined = 'ref' in end ? this.definitions.get(end.ref.definition) : undefined, inner: Type = d && !d.name ? d.type : end;
      if (d && seen.has(d.id)) break;
      if (d) seen.add(d.id);
      if (!('array' in inner)) { entry = d; break; }
      lists.push({ definition: d, min: inner.array.minItems, max: inner.array.maxItems, nulls: inner.array.nullableItems, unique: inner.array.uniqueItems });
      end = inner.array.items;
    }
    return { lists, entry, end };
  }
  thing(id: string): Thing {
    const f = this.fields.get(id);
    return f ? { id, kind: dynamic(f.element) ? 'entries' : f.element.role === 'option' ? 'option' : 'field', at: `${this.model.nameOf(f.owner)} / ${elementName(f.element)}` } : { id, kind: 'definition', at: this.model.nameOf(this.definitions.get(id)!) };
  }
}
/** Dynamic entries, or the name or the value of them. */
const dynamic = (e: Element) => e.role === 'entries' || isPart(e);
const special = (e: Element) => dynamic(e) || e.role === 'option';
const partsIn = (d: Definition): Element[] => objectOf(d) ? allParts(d.type) : [];
const keyOf = (e: Element) => `${e.role} ${e.name}`;
const known = new Set(['id', 'name', 'role', 'required', 'nullable', 'type', 'default', 'description', 'sensitive', 'constraints', 'examples', 'deprecated', 'access']);
/** A kind as it is in the file. */
const optionOf = (s: Side, id: string) => { const t = s.fields.get(id)?.owner.type; return t && 'union' in t ? t.union.options.find(o => o.id === id) : undefined; };
/** What the application does not know is not lost. */
export const others = (o: object) => Object.fromEntries(Object.entries(o).filter(([k]) => !known.has(k)));

/** "same" is what the architect has decided: from an ID of the old version to one of the new version. */
export function compareVersions(old: Definition[], next: Definition[], same: Record<string, string> = {}): Comparison {
  const a = new Side(old), b = new Side(next), ids = new Map<string, string>(), found = new Map<string, string>(), open: [Definition, Definition][] = [], decided = new Set<string>();
  const nameOf = (s: Side, d: Definition) => (s === b && ids.has(d.id) ? a.definitions.get(ids.get(d.id)!)!.name : undefined) ?? d.name!;
  const fieldName = (s: Side, id: string) => elementName((s === b && ids.has(id) ? a.fields.get(ids.get(id)!) : undefined)?.element ?? s.fields.get(id)!.element);
  /** Connects two things, if none of them has a connection already. */
  function link(from: string, to: string) {
    if (found.has(from) || ids.has(to)) return false;
    found.set(from, to); ids.set(to, from);
    const x = a.definitions.get(from), y = b.definitions.get(to);
    if (x && y) open.push([x, y]);
    return true;
  }
  /** What has no name is the same if it is in the same place. */
  function inside(x: Type, y: Type) {
    const [p, q] = [a.chain(x), b.chain(y)];
    p.lists.forEach((l, i) => { const m = q.lists[i]?.definition; if (l.definition && m) link(l.definition.id, m.id); });
    if (!p.entry || p.entry.name || !q.entry) return;
    // With a name, it could also be something else. It is the same only if it is new and has no other place.
    if (!q.entry.name || (!a.names.has(q.entry.name) && b.model.usesOf(q.entry.id).length === 1)) link(p.entry.id, q.entry.id);
  }
  for (const [from, to] of Object.entries(same)) {
    const [x, y] = [a.fields.get(from)?.element, b.fields.get(to)?.element], fields = x && y && ((!special(x) && !special(y)) || x.role === y.role), definitions = a.definitions.has(from) && b.definitions.has(to);
    if ((fields || definitions) && link(from, to)) decided.add(from);
  }
  for (const [name, [d, ...more]] of a.names) { const all = b.names.get(name); if (!more.length && all?.length === 1) link(d.id, all[0].id); }
  for (const from of decided) if (a.fields.has(from)) inside(a.fields.get(from)!.element.type, b.fields.get(found.get(from)!)!.element.type);
  const unclear = new Set<string>(), unclearNew = new Set<string>();
  for (let pair = open.shift(); pair; pair = open.shift()) {
    const [x, y] = pair, was = Map.groupBy(partsIn(x), keyOf), is = Map.groupBy(partsIn(y), keyOf);
    if (!objectOf(x) || !objectOf(y)) inside(x.type, y.type);
    for (const [key, list] of was) {
      const all = is.get(key);
      if (!all) continue;
      if (list.length === 1 && all.length === 1) { if (link(list[0].id, all[0].id)) inside(list[0].type, all[0].type); } else { list.forEach(e => unclear.add(e.id)); all.forEach(e => unclearNew.add(e.id)); }
    }
    // A kind has a name that somebody made. With another one, it is the same if its type is the only one of this sort.
    const kinds = (s: Side, d: Definition, has: { has: (id: string) => boolean }) => objectOf(d)?.union === undefined ? new Map<string, Element[]>() : Map.groupBy(partsIn(d).filter(e => !has.has(e.id)), e => JSON.stringify([...said(s, e.type)].sort()));
    const left = kinds(b, y, ids);
    for (const [type, [e, ...more]] of kinds(a, x, found)) { const all = left.get(type); if (!more.length && all?.length === 1 && link(e.id, all[0].id)) { unclear.delete(e.id); unclearNew.delete(all[0].id); inside(e.type, all[0].type); } }
  }
  for (const [name, list] of a.names) { const all = b.names.get(name); if (all && (list.length > 1 || all.length > 1)) { list.forEach(d => unclear.add(d.id)); all.forEach(d => unclearNew.add(d.id)); } }

  // ---- what is different ----
  function said(s: Side, t: Type, d?: Definition): Map<string, string> {
    const out = new Map<string, string>(), add = (k: string, v: unknown) => { if (v !== undefined) out.set(k, typeof v === 'string' ? v : JSON.stringify(v)); };
    const limits = (x: Definition) => { if (x !== d) add('the description of its type', x.description); for (const c of x.constraints ?? []) add(c.kind, c.value); if (objectOf(x)?.union !== undefined) { add('choice', { types: 'one of several kinds', oneOf: 'exactly one of several kinds', anyOf: 'one or more of several kinds' }[objectOf(x)!.union!] ?? objectOf(x)!.union); return; } for (const c of objectOf(x)?.composition ?? []) add(c.kind, `${c.required ? 'one of' : 'at most one of'} ${c.options.map(o => o.map(i => fieldName(s, i)).sort().join(' with ')).sort().join(', ')}`); };
    const { lists, entry, end } = s.chain(t), last = entry && !entry.name ? entry : undefined, words = entry?.name ? nameOf(s, entry) : last && 'ref' in last.type ? said(s, last.type).get('type')! : ((x: Type) => 'builtin' in x ? x.builtin : 'object' in x ? 'object' : 'union' in x ? 'several kinds' : 'missing definition')(last?.type ?? end);
    add('type', `${lists.map(() => 'list of ').join('')}${words}`);
    lists.forEach(l => { if (l.nulls) add('entries', 'can be null'); if (l.unique) add('twice', 'no'); add('minimum entries', l.min); add('maximum entries', l.max); if (l.definition && l.definition !== d) limits(l.definition); });
    if (d) limits(d);
    if (last) limits(last);
    return out;
  }
  function changes(was: Map<string, string>, is: Map<string, string>) {
    const cut = (v: string) => v.length > 80 ? `${v.slice(0, 80)}…` : v;
    return [...new Set([...was.keys(), ...is.keys()])].filter(k => was.get(k) !== is.get(k)).map(k => k === 'twice' ? (is.has(k) ? 'no entry can be there twice now' : 'an entry can be there twice now') : !was.has(k) ? `${k} ${cut(is.get(k)!)} is new` : !is.has(k) ? `${k} ${cut(was.get(k)!)} is gone` : k === 'pattern' ? `pattern is written in another way: was ${cut(was.get(k)!)}, is ${cut(is.get(k)!)} (this can still mean the same)` : k === 'type' ? `was ${cut(was.get(k)!)}, is ${cut(is.get(k)!)}` : `${k} was ${cut(was.get(k)!)}, is ${cut(is.get(k)!)}`);
  }
  const different: Comparison['different'] = [];
  let unchanged = 0;
  for (const [from, to] of found) {
    const f = a.fields.get(from), g = b.fields.get(to), d = a.definitions.get(from), e = b.definitions.get(to), all: string[] = [];
    let moved = false;
    if (f && g) {
      const [x, y] = [f.element, g.element];
      moved = found.get(f.owner.id) !== g.owner.id;
      if (moved) all.push(`is in ${b.model.nameOf(g.owner)} now`);
      if (x.name !== y.name) all.push(`is called ${elementName(y)} now`);
      if (x.role !== y.role) all.push(`was ${x.role}, is ${y.role}`);
      if (x.required !== y.required) all.push(y.required ? 'is required now' : 'is optional now');
      if (x.nullable !== y.nullable) all.push(y.nullable ? 'can be null now' : 'cannot be null any more');
      all.push(...changes(new Map([...said(a, x.type), ...x.default !== undefined ? [['default', JSON.stringify(x.default)] as const] : []]), new Map([...said(b, y.type), ...y.default !== undefined ? [['default', JSON.stringify(y.default)] as const] : []])));
      if (y.description !== undefined && x.description !== y.description) all.push(x.description === undefined ? 'has a description now' : 'has another description');
      // The examples themselves are not shown. They can be somebody's data.
      if (y.examples?.length && JSON.stringify(x.examples) !== JSON.stringify(y.examples)) all.push(x.examples?.length ? 'has other examples' : 'has examples now');
      if (Boolean(x.deprecated) !== Boolean(y.deprecated)) all.push(y.deprecated ? 'is deprecated now' : 'is not deprecated any more');
      if (x.access !== y.access) all.push(y.access === undefined ? `is not only for ${x.access === 'writeOnly' ? 'requests' : 'responses'} any more` : `is only for ${y.access === 'writeOnly' ? 'requests' : 'responses'} now ("${y.access}")`);
    } else if (d && e) {
      // One without a name is shown at the field that it belongs to.
      if (!d.name) continue;
      if (d.name !== e.name) all.push(e.name ? `is called ${e.name} now` : 'has no name any more');
      all.push(...changes(said(a, d.type, d), said(b, e.type, e)));
      if (e.description !== undefined && d.description !== e.description) all.push(d.description === undefined ? 'has a description now' : 'has another description');
    }
    if (all.length) different.push({ ...a.thing(from), now: to, text: all.join('; '), moved }); else unchanged++;
  }

  // ---- what has no counterpart ----
  const listed = (s: Side, has: { has: (id: string) => boolean }) => s.list.flatMap(d => [...d.name && !has.has(d.id) ? [s.thing(d.id)] : [], ...partsIn(d).filter(e => !has.has(e.id)).map(e => s.thing(e.id))]);
  // The fields of something that is gone or new as a whole go with it.
  const own = (s: Side, has: { has: (id: string) => boolean }) => (t: Thing) => {
    if (t.kind === 'definition') return true;
    const { element, owner } = s.fields.get(t.id)!, around = isPart(element) ? objectOf(owner)?.entries?.id : undefined;
    return has.has(owner.id) && (around === undefined || has.has(around));
  };
  const missing = listed(a, found), extra = listed(b, ids);
  const kept = (e: { description?: string; examples?: unknown[] }, x: Element) => ({ ...e.examples === undefined && x.examples !== undefined && { examples: x.examples }, ...e.description === undefined && x.description !== undefined && { description: x.description }, ...x.sensitive !== undefined && { sensitive: x.sensitive }, ...others(x) });
  const definitions = withIds(next.map(d => {
    const was = ids.has(d.id) ? a.definitions.get(ids.get(d.id)!)! : undefined, o = objectOf(d);
    const type: Type = 'union' in d.type ? { union: { ...d.type.union, options: d.type.union.options.map(e => ({ ...e, ...others(ids.has(e.id) ? optionOf(a, ids.get(e.id)!) ?? {} : {}) })) } } : !o ? d.type : { object: { ...o, elements: o.elements.map(e => {
      const x = ids.has(e.id) ? a.fields.get(ids.get(e.id)!)!.element : undefined;
      // What an architect has written stays, unless the source says something itself.
      return x ? { ...e, ...kept(e, x) } : e;
    }), ...o.entries && { entries: { ...o.entries, ...Object.fromEntries((['key', 'value'] as const).map(k => { const e = o.entries![k], x = ids.has(e.id) ? a.fields.get(ids.get(e.id)!)!.element : undefined; return [k, x ? { ...e, ...kept(e, x) } : e]; })) } as Entries } } };
    return { ...d, type, ...d.description === undefined && was?.name && was.description !== undefined && { description: was.description }, ...was && others(was) };
  }), id => ids.get(id) ?? id);
  return {
    unchanged, different, ids, definitions,
    unclear: missing.filter(t => unclear.has(t.id)), gone: missing.filter(t => !unclear.has(t.id)).map(t => ({ ...t, inside: !own(a, found)(t) })), added: extra.filter(t => !unclearNew.has(t.id)).filter(own(b, ids)),
    free: [...extra.filter(t => { const e = b.fields.get(t.id)?.element; return !e || !isPart(e); }), ...next.filter(d => !d.name && !ids.has(d.id) && !('array' in d.type)).map(d => b.thing(d.id))],
  };
}
