import { findNodeAtLocation, parseTree, type JSONPath, type Node } from 'jsonc-parser';
import type { Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { omissions } from './cells';
import type { Relation } from './connections';
import type { BmdlDocument, Mapping, Operation, Type } from './formats';
import { lineage, type OperationList, type Scope } from './lineage';
import { checkUnit, folderOf, mappingsOf, openProject, Schemas, type Project, type Unit } from './project';
import { typeOf } from './tree';

// Changes to a mapping file. Only the affected part of its text changes; everything else stays as it was written. What
// is valid is decided by the checker: a mapping that would add an error is not made, and the reason is given in words.

/** The new text of a file. "operation" is the one that was added. */
export interface Edit { path: string; text: string; label: string; mapping: string; operation?: string }
/** Several options are different ways to reach the same source, such as two named values. */
export type Plan = { refused: string } | { options: { name: string; edit: Edit }[] };

export interface Place { project: Project; unit: Unit; /** Set for a mapping definition, which is shown without an integration. */ mapping?: string }
interface Found { mapping: Mapping; path: string; doc: BmdlDocument }

// ---- text ----

const WIDTH = 120;
/** JSON in the style of the examples: an object or a list is on one line when it fits there. */
function print(value: unknown, indent: string, step: string, used = 0): string {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  const list = Array.isArray(value), entries = Object.entries(value), [open, close] = list ? '[]' : '{}';
  if (!entries.length) return open + close;
  const flat = (v: unknown): string => !v || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(flat).join(', ')}]` : Object.keys(v).length ? `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${flat(x)}`).join(', ')} }` : '{}';
  const line = flat(value);
  // An operation itself is always on several lines.
  if (!('id' in value) && indent.length + used + line.length < WIDTH) return line;
  const inner = indent + step;
  return `${open}\n${entries.map(([k, v]) => { const name = list ? '' : `${JSON.stringify(k)}: `; return inner + name + print(v, inner, step, name.length); }).join(',\n')}\n${indent}${close}`;
}

const end = (n: Node) => n.offset + n.length;
const nodeAt = (text: string, at: JSONPath) => findNodeAtLocation(parseTree(text)!, at)!;

/** Adds an item at the end of a list. */
function append(text: string, at: JSONPath, value: unknown): string {
  const list = nodeAt(text, at), last = list.children!.at(-1), step = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ', eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indentAt = (offset: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', offset - 1) + 1))![0];
  const indent = last ? indentAt(last.offset) : indentAt(list.offset) + step, item = (indent + print(value, indent, step)).replaceAll('\n', eol);
  return last ? `${text.slice(0, end(last))},${eol}${item}${text.slice(end(last))}`
    : `${text.slice(0, list.offset + 1)}${eol}${item}${eol}${indentAt(list.offset)}${text.slice(end(list) - 1)}`;
}

/** Takes an item out of a list, without touching its neighbours. */
function cut(text: string, item: JSONPath): string {
  const list = nodeAt(text, item.slice(0, -1)), all = list.children!, i = item.at(-1) as number;
  const [from, to] = all.length === 1 ? [list.offset + 1, end(list) - 1] : i < all.length - 1 ? [all[i].offset, all[i + 1].offset] : [end(all[i - 1]), end(all[i])];
  return text.slice(0, from) + text.slice(to);
}

/** The project with another text for one file. */
export const withText = (project: Project, path: string, text: string) => openProject([...project.files.values()].map(f => f.path === path ? { path, text } : f));
const sameUnit = (project: Project, unit: Unit) => project.units.find(u => u.folder === unit.folder && u.integration?.path === unit.integration?.path);

/** The errors and the warnings about types that a change would add. */
export function added(place: Place, edit: Edit): { errors: Finding[]; warnings: Finding[] } {
  const project = withText(place.project, edit.path, edit.text), unit = sameUnit(project, place.unit);
  if (!unit) return { errors: [{ severity: 'error', rule: 'syntax', message: 'The file cannot be read after this change', at: {} }], warnings: [] };
  const known = new Set(checkUnit(place.project, place.unit).map(f => f.message)), found = checkUnit(project, unit).filter(f => !known.has(f.message));
  return { errors: found.filter(f => f.severity === 'error'), warnings: found.filter(f => f.severity === 'warning' && f.rule === 'compatibility') };
}

// ---- where an operation is in the file ----

interface Spot { op: Operation; at: JSONPath; siblings: number; /** The "if" operations around it, up to the loop or mapping it is in. */ ifs: Spot[] }
function spotOf(list: Operation[], id: string, at: JSONPath, ifs: Spot[] = []): Spot | undefined {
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
const operationsAt = (f: Found): JSONPath => ['mappings', f.doc.mappings.indexOf(f.mapping), 'operations'];

// ---- types ----

interface Look { list: boolean; object: boolean; builtin?: string; definition?: string }
function look(type: Type | undefined, schemas: Schemas, seen: string[] = []): Look {
  if (!type) return { list: false, object: false };
  if ('builtin' in type) return { list: false, object: false, builtin: type.builtin };
  if ('object' in type) return { list: false, object: true, definition: seen.at(-1) };
  if ('array' in type) return { ...look(type.array.items, schemas), list: true };
  const id = type.ref.definition;
  return seen.includes(id) ? { list: false, object: false } : look(schemas.definition(id)?.type, schemas, [...seen, id]);
}
/** The type of every element on a path. */
function types(type: Type, path: string[], schemas: Schemas): (Type | undefined)[] {
  const elements = (t: Type | undefined): { id: string; type: Type }[] => !t || 'builtin' in t ? [] : 'object' in t ? t.object.elements : 'array' in t ? elements(t.array.items) : elements(schemas.definition(t.ref.definition)?.type);
  let now: Type | undefined = type;
  return path.map(id => (now = elements(now).find(e => e.id === id)?.type));
}

// ---- a new copy or loop ----

interface Ends { found: Found; inputs: string[]; source: string[]; target: string[] }

/** The mapping that fills the target part, and its inputs that come from the source part. */
function ends({ project: _, unit, mapping }: Place, from: string, to: string): Ends | string {
  const all = mappingsOf(unit), a = from.split('/'), b = to.split('/');
  if (mapping !== undefined) {
    if (b[0] !== 'output') return 'Only fields of the output can be filled';
    if (!a[0].startsWith('input:')) return 'The value has to come from an input';
    const found = all.find(m => m.mapping.id === mapping);
    return found ? { found, inputs: [a[0].slice(6)], source: a.slice(1), target: b.slice(1) } : 'This mapping cannot be found';
  }
  const calls = (function list(cs): NonNullable<Unit['integration']>['doc']['flow']['calls'] { return cs.flatMap(c => [c, ...list(c.calls ?? [])]); })(unit.integration?.doc.flow.calls ?? []);
  const fill = calls.find(c => c.id === b[0])?.fills?.find(f => f.part === b[1]);
  if (!fill) return 'No mapping fills this part of the message yet';
  if (fill.unchanged) return 'This part is passed on unchanged, so its fields have no mappings of their own';
  const found = all.find(m => m.mapping.id === fill.mapping);
  if (!found) return 'The mapping of this part cannot be found';
  const inputs = Object.entries(fill.inputs ?? {}).filter(([, s]) => s.call === a[0] && s.part === a[1]).map(([name]) => name);
  if (!inputs.length) return `This source is not an input of the mapping "${found.mapping.name ?? found.mapping.id}"`;
  return { found, inputs, source: a.slice(2), target: b.slice(2) };
}

/** Everything in scope that is one field of an input, with its path there. Names inside a row are written "row.name". */
function reachable(scope: Scope, before = ''): { from: string; input: string; path: string[] }[] {
  return Object.entries(scope).flatMap(([name, o]) => {
    const values = o.fields.filter(f => f.role === 'value'), own = !o.calculated && values.length === 1 ? [{ from: before + name, input: values[0].input, path: values[0].path }] : [];
    return [...own, ...o.row ? reachable(o.row, `${before}${name}.`) : []];
  });
}

const starts = (long: string[], short: string[]) => short.every((x, i) => x === long[i]);
const words = (name: string) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').replace(/\W+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();

/** IDs are unique in everything that is checked together with this file. */
function freeId(project: Project, path: string, name: string): string {
  const used = new Set<unknown>();
  const visit = (x: unknown): void => { if (x && typeof x === 'object') { if ('id' in x) used.add(x.id); Object.values(x).forEach(visit); } };
  for (const u of project.units.filter(x => x.mappingFiles.some(f => f.path === path))) { visit(u.integration?.doc); u.mappingFiles.forEach(f => visit(f.doc)); }
  project.schemas.forEach(s => visit(s.doc));
  const id = `op_${words(name) || 'copy'}`;
  for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
}
/** "orders" gives "order". */
function itemName(list: string, scope: Scope): string {
  const plain = words(list).replace(/_(\w)/g, (_, c: string) => c.toUpperCase()), one = plain.replace(/ies$/, 'y').replace(/([^s])s$/, '$1') || 'item';
  for (let n = 1; ; n++) { const name = n > 1 ? `${one}${n}` : one; if (!Object.hasOwn(scope, name)) return name; }
}

/** Without "strict", the checker is not asked, which is fast enough while a field is being dragged. */
export function connect(place: Place, a: string, b: string, strict = true): Plan {
  let e = ends(place, a, b);
  // The two fields can be chosen in any order.
  if (typeof e === 'string') { const turned = ends(place, b, a); if (typeof turned !== 'string') e = turned; }
  if (typeof e === 'string') return { refused: e };
  const { found, inputs, source, target } = e, { mapping, doc, path } = found, { project } = place;
  if (!source.length || !target.length) return { refused: 'Choose a field, not a whole part' };
  const schemas = new Schemas(project, mapping.schemas, folderOf(path)), names = schemas.names(), name = (id: string) => names.get(id) ?? id;
  const lists: OperationList[] = [], links = lineage(mapping, doc.mappings, l => lists.push(l)), last = name(target.at(-1)!);

  const reused = links.find(l => l.kind === 'use' && l.operations.length && starts(target, l.target));
  if (reused) {
    const op = reused.operations.map(id => spotOf(mapping.operations, id, [])?.op.use).find(Boolean), other = doc.mappings.find(m => m.id === op?.mapping);
    return { refused: `This is filled by the reused mapping "${other?.name ?? op?.mapping}". Open that mapping to change it` };
  }
  const filled = links.find(l => starts(target, l.target) && (l.kind !== 'forEach' || l.target.length === target.length));
  if (filled) return { refused: `${name(filled.target.at(-1) ?? target.at(-1)!)} is already filled${filled.conditional ? ' in some cases' : ''}. Remove its mapping first` };
  if (links.some(l => starts(l.target, target))) return { refused: `Fields inside ${last} are already filled` };
  for (const [key, reason] of omissions({ mapping, others: doc.mappings }, 'output')) if (starts(target, key.split('/').slice(1))) return { refused: `${last} is left out on purpose: ${reason}` };

  const inputType = mapping.inputs.find(i => inputs.includes(i.name))?.type;
  const from = inputType ? types(typeOf(inputType), source, schemas) : [], to = types(typeOf(mapping.output), target, schemas);
  const S = look(from.at(-1), schemas), T = look(to.at(-1), schemas), known = (x: Look) => x.list || x.object || (x.builtin && x.builtin !== 'any');
  const sourceName = name(source.at(-1)!);
  if (known(S) && known(T)) {
    if (S.list !== T.list) return { refused: S.list ? `${sourceName} is a list, but ${last} takes one value` : `${last} is a list, but ${sourceName} is one value` };
    if (S.object !== T.object) return { refused: S.object ? `${sourceName} contains fields, but ${last} is a single value` : `${last} contains fields, but ${sourceName} is a single value` };
    if (S.object && !S.list && S.definition !== T.definition) return { refused: `${sourceName} and ${last} have different fields. Map the fields inside them` };
  }

  // The innermost loop around the target, or the mapping itself.
  const around = lists.filter(l => l.base.length < target.length && starts(target, l.base)), depth = Math.max(...around.map(l => l.base.length)), here = around.filter(l => l.base.length === depth);
  const open = target.findIndex((_, i) => i >= depth && i < target.length - 1 && look(to[i], schemas).list);
  if (open >= 0) return { refused: `${last} is inside the list ${name(target[open])}. Map a list to ${name(target[open])} first` };
  if (here.length > 1) return { refused: `${name(target[depth - 1])} is filled by several loops, so it is not clear where this belongs` };

  const [list] = here, at = list.loop ? [...spotOf(mapping.operations, list.loop, operationsAt(found))!.at, 'forEach', 'operations'] : operationsAt(found);
  const loop = S.list && S.object && S.definition !== T.definition, id = freeId(project, path, last), text = project.files.get(path)!.text!;
  const ways = reachable(list.scope).filter(w => inputs.includes(w.input) && starts(source, w.path)).sort((x, y) => y.path.length - x.path.length);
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
export function remove(place: Place, relation: Relation, title: string): Removal {
  const found = mappingsOf(place.unit).find(m => m.mapping.id === (place.mapping ?? relation.mapping));
  if (!found || !relation.operations.length) return { refused: 'The whole part is passed on unchanged. That is not part of a mapping' };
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
  // A branch must not stay empty, so the last operation of one goes together with its condition.
  let whole = spot;
  if (!spot.siblings) for (const outer of [...spot.ifs].reverse()) {
    const inside = lineage({ ...found.mapping, let: [], operations: [outer.op] }, []).map(l => l.target.join('/'));
    if (new Set(inside).size > 1) return { refused: 'This is the only operation in a branch of a condition that also fills other fields. It cannot be removed here yet' };
    whole = outer;
    if (outer.siblings) break;
  }
  if (whole !== spot) return done('Remove the condition with all its branches', whole.at);
  const inside = forEach ? (function count(list: Operation[]): number { return list.reduce((n, o) => n + 1 + count([...o.forEach?.operations ?? [], ...o.then ?? [], ...(o.elseIf ?? []).flatMap(x => x.then), ...o.else ?? []]), 0); })(forEach.operations) : 0;
  return done(forEach ? `Remove the loop${inside ? ` and the ${inside} ${inside === 1 ? 'operation' : 'operations'} in it` : ''}` : 'Remove this mapping', spot.at);
}
