import type { JSONPath } from 'jsonc-parser';
import { objectOf, partsOf, type Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { omissions } from './cells';
import { words } from './change';
import type { Relation } from './connections';
import type { BmdlDocument, Element, Mapping, ObjectType, Operation, PartRef, Type } from './formats';
import { append, cut } from './json';
import { lineage, type OperationList, type Scope } from './lineage';
import { Schemas, checkUnit, fileOf, folderOf, mappingsOf, onlyRead, openProject, type Content, type Project, type Unit } from './project';
import { typeOf } from './tree';

// Changes to a mapping file. Only the affected part of its text changes; everything else stays as it was written. What
// is valid is decided by the checker: a mapping that would add an error is not made, and the reason is given in words.

/** The new text of a file. "operation" is the one that was added. */
export interface Edit { path: string; text: string; label: string; mapping: string; operation?: string }
/** Several options are different ways to reach the same source, such as two named values. */
export type Plan = { refused: string } | { options: { name: string; edit: Edit }[] };

export interface Place { project: Project; unit: Unit; /** Set for a mapping definition, which is shown without an integration. */ mapping?: string }
export interface Found { mapping: Mapping; path: string; doc: BmdlDocument }

/** The project with another text for one file, which can be new. Without a text, the file is taken away. */
/** The project with other contents of some files. No content takes a file out. */
export const withFiles = (project: Project, changed: Map<string, Content | undefined>) => openProject([...[...project.files.values()].filter(f => !changed.has(f.path)), ...[...changed].flatMap(([path, content]) => content === undefined ? [] : [fileOf(path, content)])]);
export const withText = (project: Project, path: string, text: Content | undefined) => withFiles(project, new Map([[path, text]]));
const sameUnit = (project: Project, unit: Unit) => project.units.find(u => u.folder === unit.folder && u.integration?.path === unit.integration?.path);

/** The errors and the warnings about types that a change would add. */
export function added(place: Place, edit: Pick<Edit, 'path' | 'text'>): { errors: Finding[]; warnings: Finding[] } {
  const project = withText(place.project, edit.path, edit.text), unit = sameUnit(project, place.unit);
  if (!unit) return { errors: [{ severity: 'error', rule: 'syntax', message: 'The file cannot be read after this change', at: {} }], warnings: [] };
  const known = new Set(checkUnit(place.project, place.unit).map(f => f.message)), found = checkUnit(project, unit).filter(f => !known.has(f.message));
  return { errors: found.filter(f => f.severity === 'error'), warnings: found.filter(f => f.severity === 'warning' && f.rule === 'compatibility') };
}

// ---- where an operation is in the file ----

export interface Spot { op: Operation; at: JSONPath; siblings: number; /** The "if" operations around it, up to the loop or mapping it is in. */ ifs: Spot[] }
export function spotOf(list: Operation[], id: string, at: JSONPath, ifs: Spot[] = []): Spot | undefined {
  for (const [i, op] of list.entries()) {
    const spot: Spot = { op, at: [...at, i], siblings: list.length - 1, ifs };
    if (op.id === id) return spot;
    const inner = op.forEach ? spotOf(op.forEach.operations, id, [...spot.at, 'forEach', 'operations'])
      : [['then'], ...(op.elseIf ?? []).map((_, n) => ['elseIf', n, 'then']), ['else']].reduce<Spot | undefined>((found, key) => {
        const branch = key.reduce<unknown>((x, k) => (x as Record<string | number, unknown> | undefined)?.[k], op) as Operation[] | undefined;
        return found ?? (branch && spotOf(branch, id, [...spot.at, ...key], [...ifs, spot]));
      }, undefined);
    if (inner) return inner;
  }
  return undefined;
}
export const operationsAt = (f: Found): JSONPath => ['mappings', f.doc.mappings.indexOf(f.mapping), 'operations'];

// ---- types ----

/** "object": it has parts. With "kinds", these are the kinds of value that it can be. */
export interface Look { list: boolean; object: boolean; kinds?: true; builtin?: string; definition?: string }
export function look(type: Type | undefined, schemas: Schemas, seen: string[] = []): Look {
  if (!type) return { list: false, object: false };
  if ('builtin' in type) return { list: false, object: false, builtin: type.builtin };
  if ('object' in type) return { list: false, object: true, definition: type.object.pair ?? seen.at(-1) };
  if ('union' in type) return { list: false, object: true, kinds: true, definition: seen.at(-1) };
  if ('array' in type) return { ...look(type.array.items, schemas), list: true };
  const id = type.ref.definition;
  return seen.includes(id) ? { list: false, object: false } : look(schemas.definition(id)?.type, schemas, [...seen, id]);
}
export const lookText = (l: Look) => `${l.list ? 'list of ' : ''}${l.kinds ? 'several kinds' : l.object ? 'object' : l.builtin ?? 'unknown'}`;
/** The fields of a type; for a list, those of its items. */
export const partsIn = (t: Type | undefined, schemas: Schemas): Element[] => !t || 'builtin' in t ? [] : 'array' in t ? partsIn(t.array.items, schemas) : 'ref' in t ? partsIn(schemas.definition(t.ref.definition)?.type, schemas) : partsOf(objectOf<ObjectType>(t));
/** The type of every element on a path. */
export function types(type: Type, path: string[], schemas: Schemas): (Type | undefined)[] {
  let now: Type | undefined = type;
  return path.map(id => (now = partsIn(now, schemas).find(e => e.id === id)?.type));
}

// ---- a new copy or loop ----

interface Ends { found: Found; inputs: string[]; source: string[]; target: string[] }

interface Goal { found: Found; target: string[]; bound?: Record<string, PartRef> }
/** The mapping that fills a part, and the path of the target in its output. In an integration, "bound" says where each input comes from. */
export function goalOf(place: Pick<Place, 'unit' | 'mapping'>, to: string): Goal | string {
  const goal = partOf(place, to);
  return typeof goal === 'string' ? goal : onlyRead(goal.found.doc) ?? goal;
}
/** The same when nothing is going to be changed. */
export function partOf({ unit, mapping }: Pick<Place, 'unit' | 'mapping'>, to: string): Goal | string {
  const all = mappingsOf(unit), b = to.split('/');
  if (mapping !== undefined) {
    if (b[0] !== 'output') return 'Only fields of the output can be filled';
    const found = all.find(m => m.mapping.id === mapping);
    return found ? { found, target: b.slice(1) } : 'This mapping cannot be found';
  }
  const calls = (function list(cs): NonNullable<Unit['integration']>['doc']['flow']['calls'] { return cs.flatMap(c => [c, ...list(c.calls ?? [])]); })(unit.integration?.doc.flow.calls ?? []);
  const fill = calls.find(c => c.id === b[0])?.fills?.find(f => f.part === b[1]);
  if (!fill) return 'No mapping fills this part of the message yet';
  if (fill.unchanged) return 'This part is passed on unchanged, so its fields have no mappings of their own';
  const found = all.find(m => m.mapping.id === fill.mapping);
  return found ? { found, target: b.slice(2), bound: fill.inputs ?? {} } : 'The mapping of this part cannot be found';
}
/** The same with the inputs of that mapping that come from the source part. */
export function ends(place: Place, from: string, to: string): Ends | string {
  const goal = goalOf(place, to), a = from.split('/');
  if (typeof goal === 'string') return goal;
  const { found, target, bound } = goal;
  if (!bound) return a[0].startsWith('input:') ? { found, inputs: [a[0].slice(6)], source: a.slice(1), target } : 'The value has to come from an input';
  const inputs = Object.entries(bound).filter(([, s]) => s.call === a[0] && s.part === a[1]).map(([name]) => name);
  if (!inputs.length) return `This source is not an input of the mapping "${found.mapping.name ?? found.mapping.id}"`;
  return { found, inputs, source: a.slice(2), target };
}

/** Everything in scope that is one field of an input, with its path there. Names inside a row are written "row.name". */
function reachable(scope: Scope, before = ''): { from: string; input: string; path: string[] }[] {
  return Object.entries(scope).flatMap(([name, o]) => {
    const values = o.fields.filter(f => f.role === 'value'), own = !o.calculated && values.length === 1 ? [{ from: before + name, input: values[0].input, path: values[0].path }] : [];
    return [...own, ...o.row ? reachable(o.row, `${before}${name}.`) : []];
  });
}

export const starts = (long: string[], short: string[]) => short.every((x, i) => x === long[i]);

/** The names through which a source field can be read, with the nearest one first. */
export const waysTo = (scope: Scope, inputs: string[], source: string[]) => reachable(scope).filter(w => inputs.includes(w.input) && starts(source, w.path)).sort((x, y) => y.path.length - x.path.length);

/** IDs are unique in everything that is checked together with this file. */
export function freeId(project: Project, path: string, name: string): string {
  const used = new Set<unknown>();
  const visit = (x: unknown): void => { if (x && typeof x === 'object') { if ('id' in x) used.add(x.id); Object.values(x).forEach(visit); } };
  for (const u of project.units.filter(x => x.mappingFiles.some(f => f.path === path))) { visit(u.integration?.doc); u.mappingFiles.forEach(f => visit(f.doc)); }
  project.schemas.forEach(s => visit(s.doc));
  const id = `op_${words(name) || 'copy'}`;
  for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
}
/** "orders" gives "order". */
export function itemName(list: string, scope: Scope): string {
  const plain = words(list).replace(/_(\w)/g, (_, c: string) => c.toUpperCase()), one = plain.replace(/ies$/, 'y').replace(/([^s])s$/, '$1') || 'item';
  for (let n = 1; ; n++) { const name = n > 1 ? `${one}${n}` : one; if (!Object.hasOwn(scope, name)) return name; }
}

/** Why this target cannot get a rule of its own, or nothing when it is free. */
export function takenBy({ mapping, doc }: Found, target: string[], name: (id: string) => string): string | undefined {
  const links = lineage(mapping, doc.mappings), last = name(target.at(-1)!);
  const reused = links.find(l => l.kind === 'use' && l.operations.length && starts(target, l.target));
  if (reused) {
    const op = reused.operations.map(id => spotOf(mapping.operations, id, [])?.op.use).find(Boolean), other = doc.mappings.find(m => m.id === op?.mapping);
    return `This is filled by the reused mapping "${other?.name ?? op?.mapping}". Open that mapping to change it`;
  }
  const filled = links.find(l => starts(target, l.target) && (l.kind !== 'forEach' || l.target.length === target.length));
  if (filled) return `${name(filled.target.at(-1) ?? target.at(-1)!)} is already filled${filled.conditional ? ' in some cases' : ''}. Remove its mapping first`;
  if (links.some(l => starts(l.target, target))) return `Fields inside ${last} are already filled`;
  for (const [key, reason] of omissions({ mapping, others: doc.mappings }, 'output')) if (starts(target, key.split('/').slice(1))) return `${last} is left out on purpose: ${reason}`;
  return undefined;
}

/** The innermost loop around a target, or the mapping itself. "depth" is the length of the path to it. */
export function listAround({ mapping, doc }: Found, target: string[], schemas: Schemas, name: (id: string) => string): { list: OperationList; depth: number } | string {
  const lists: OperationList[] = [], to = types(typeOf(mapping.output), target, schemas);
  lineage(mapping, doc.mappings, l => lists.push(l));
  const all = lists.filter(l => l.base.length < target.length && starts(target, l.base)), depth = Math.max(...all.map(l => l.base.length)), here = all.filter(l => l.base.length === depth);
  const open = target.findIndex((_, i) => i >= depth && i < target.length - 1 && look(to[i], schemas).list);
  if (open >= 0) return `${name(target.at(-1)!)} is inside the list ${name(target[open])}. Map a list to ${name(target[open])} first`;
  return here.length > 1 ? `${name(target[depth - 1])} is filled by several loops, so it is not clear where this belongs` : { list: here[0], depth };
}
/** Where the operations of a list are in the file. */
export const listAt = (found: Found, list: OperationList): JSONPath => list.loop ? [...spotOf(found.mapping.operations, list.loop, operationsAt(found))!.at, 'forEach', 'operations'] : operationsAt(found);

/** Without "strict", the checker is not asked, which is fast enough while a field is being dragged. */
export function connect(place: Place, a: string, b: string, strict = true): Plan {
  let e = ends(place, a, b);
  // The two fields can be chosen in any order.
  if (typeof e === 'string') { const turned = ends(place, b, a); if (typeof turned !== 'string') e = turned; }
  if (typeof e === 'string') return { refused: e };
  const { found, inputs, source, target } = e, { mapping, path } = found, { project } = place;
  if (!source.length || !target.length) return { refused: 'Choose a field, not a whole part' };
  const schemas = new Schemas(project, mapping.schemas, folderOf(path)), names = schemas.names(), name = (id: string) => names.get(id) ?? id, last = name(target.at(-1)!);
  const taken = takenBy(found, target, name);
  if (taken) return { refused: taken };

  const inputType = mapping.inputs.find(i => inputs.includes(i.name))?.type;
  const from = inputType ? types(typeOf(inputType), source, schemas) : [], to = types(typeOf(mapping.output), target, schemas);
  const S = look(from.at(-1), schemas), T = look(to.at(-1), schemas), known = (x: Look) => x.list || x.object || (x.builtin && x.builtin !== 'any');
  const sourceName = name(source.at(-1)!);
  if (known(S) && known(T)) {
    if (S.kinds && !S.list && S.definition !== T.definition) return { refused: `${sourceName} can be of several kinds. Connect one of the kinds inside it` };
    if (T.kinds && !T.list && S.definition !== T.definition) return { refused: `${last} can be of several kinds. Connect ${sourceName} to one of the kinds inside it` };
    if (S.list !== T.list) return { refused: S.list ? `${sourceName} is a list, but ${last} takes one value` : `${last} is a list, but ${sourceName} is one value` };
    if (S.object !== T.object && (S.kinds || T.kinds)) return { refused: `${S.kinds ? sourceName : last} is a list of several kinds, and the other list is not. Describe this in words, or write a loop` };
    if (S.object !== T.object) return { refused: S.object ? `${sourceName} contains fields, but ${last} is a single value` : `${last} contains fields, but ${sourceName} is a single value` };
    if (S.object && !S.list && S.definition !== T.definition) return { refused: `${sourceName} and ${last} have different fields. Map the fields inside them` };
  }

  const around = listAround(found, target, schemas, name);
  if (typeof around === 'string') return { refused: around };
  const { list, depth } = around, at = listAt(found, list);
  const loop = S.list && S.object && S.definition !== T.definition, id = freeId(project, path, last), text = project.files.get(path)!.text!;
  const ways = waysTo(list.scope, inputs, source);
  const options = ways.map(w => {
    const rest = source.slice(w.path.length), value = { from: w.from, ...rest.length && { path: rest } }, goal = target.slice(depth);
    const op = loop ? { id, forEach: { source: value, as: itemName(sourceName, list.scope), target: goal, operations: [] } } : { id, map: { source: value, target: goal } };
    return { length: w.path.length, name: [w.from, ...rest.map(name)].join('.'), edit: { path, mapping: mapping.id, operation: id, label: `${sourceName} → ${last}`, text: append(text, at, op) } };
  });
  const good: typeof options = [];
  // The nearest name wins: inside a loop, its item and not the whole list.
  for (const o of options) if ((!good.length || o.length === good[0].length) && (!strict || !added(place, o.edit).errors.length)) good.push(o);
  if (good.length) return { options: good.map(o => ({ name: o.name, edit: o.edit })) };
  const outer = source.findIndex((_, i) => i < source.length - 1 && look(from[i], schemas).list);
  return { refused: outer >= 0 ? `${sourceName} is inside the list ${name(source[outer])}, and no loop here goes through that list` : `${sourceName} cannot be read here` };
}

// ---- removing ----

export type Removal = { refused: string } | { what: string; edit: Edit };

/** Removes the operation of a relationship; from a copy of several fields, only this pair. */
/** What goes when an operation is taken away. The other cases keep their meaning, so an empty case stays when others follow it. A condition without any rule goes too. */
export function cutOf(spot: Spot): { at: JSONPath; sort: 'rule' | 'case' | 'condition' } {
  let whole = spot;
  for (const outer of [...spot.ifs].reverse()) {
    if (whole.siblings) break;
    const { then = [], elseIf = [], else: rest = [] } = outer.op, step = whole.at.slice(outer.at.length), last = elseIf.length - 1;
    if (then.length + elseIf.reduce((n, b) => n + b.then.length, 0) + rest.length > 1) return { at: step[0] === 'else' ? [...outer.at, 'else'] : step[0] === 'elseIf' && step[1] === last && !rest.length ? [...outer.at, 'elseIf', ...last ? [last] : []] : whole.at, sort: 'case' };
    whole = outer;
  }
  return { at: whole.at, sort: whole === spot ? 'rule' : 'condition' };
}

export function remove(place: Place, relation: Relation, title: string): Removal {
  const found = mappingsOf(place.unit).find(m => m.mapping.id === (place.mapping ?? relation.mapping));
  if (!found || !relation.operations.length) return { refused: 'The whole part is passed on unchanged. That is not part of a mapping' };
  const why = onlyRead(found.doc);
  if (why) return { refused: why };
  const id = relation.operations.at(-1)!, spot = spotOf(found.mapping.operations, id, operationsAt(found));
  const text = place.project.files.get(found.path)?.text;
  if (!spot || text === undefined) {
    const use = relation.operations.map(o => spotOf(found.mapping.operations, o, [])?.op.use).find(Boolean), other = found.doc.mappings.find(m => m.id === use?.mapping);
    return { refused: `This belongs to the reused mapping "${other?.name ?? use?.mapping}". Open that mapping to change it` };
  }
  const done = (what: string, at: JSONPath): Removal => ({ what, edit: { path: found.path, mapping: found.mapping.id, label: title, text: cut(text, at) } });
  const { map, forEach } = spot.op;
  if (map?.fields && map.fields.length > 1) {
    const i = map.fields.findIndex(f => relation.target.endsWith(`/${[...map.target ?? [], ...f.target].join('/')}`));
    return i < 0 ? { refused: 'This field cannot be found in the copy' } : done('Remove this field from the copy', [...spot.at, 'map', 'fields', i]);
  }
  const { at, sort } = cutOf(spot);
  if (sort !== 'rule') return done(sort === 'case' ? 'Remove this mapping for this case' : 'Remove this mapping and its condition', at);
  const inside = forEach ? (function count(list: Operation[]): number { return list.reduce((n, o) => n + 1 + count([...o.forEach?.operations ?? [], ...o.then ?? [], ...(o.elseIf ?? []).flatMap(x => x.then), ...o.else ?? []]), 0); })(forEach.operations) : 0;
  return done(spot.ifs.length && !forEach ? 'Remove this mapping for this case' : forEach ? `Remove the loop${inside ? ` and the ${inside} ${inside === 1 ? 'operation' : 'operations'} in it` : ''}` : 'Remove this mapping', spot.at);
}
