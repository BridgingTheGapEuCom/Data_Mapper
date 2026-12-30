import type { JSONPath } from 'jsonc-parser';
import { functions, newerBmdl, objectOf, partsOf, type Finding, type ValueType } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { refuse, Refusal } from './change';
import type { Relation } from './connections';
import { conditionText, findingText } from './describe';
import { added, cutOf, ends, freeId, goalOf, listAround, listAt, look, lookText, operationsAt, partsIn, spotOf, starts, takenBy, types, waysTo, type Edit, type Found, type Place } from './edit';
import type { BmdlDocument, Calculation, Condition, Element, ObjectType, Omission, Operand, Operation, Type } from './formats';
import { append, cut, put, update } from './json';
import { lineage, operand, type OperationList } from './lineage';
import { checkUnit, folderOf, Schemas } from './project';
import { conditionOf, emptyTest, namedInputs, testOf, type TestDraft } from './tests';
import { givenAt, readersOf, renamed } from './readers';
import { typeOf } from './tree';

// A rule for one field, while it is being written. The form changes a draft; the file changes only when all of it is
// there. What the application does not know in a rule stays in it, and what was not changed keeps its bytes.

export type RuleKind = 'copy' | 'fields' | 'use' | 'value' | 'function' | 'expression' | 'words' | 'loop' | 'omit';
export interface Draft {
  kind: RuleKind;
  description: string;
  /** For a copy, also of several fields, and for a loop: the list that it goes through. */
  source?: Operand;
  /** For a copy of several fields: what happens with each field of the source. Without a target and not left out, it is not decided. */
  pairs: Pair[];
  /** The mapping that is reused, and what each of its inputs reads. */
  mapping: string;
  bound: Record<string, Operand | undefined>;
  /** For a fixed value. */
  literal?: unknown;
  function: string;
  /** What the function reads, by the name of its input. */
  inputs: Record<string, (Operand | undefined)[]>;
  /** The notes of the function, such as what happens when nothing matches. */
  options: Record<string, unknown>;
  table: { from: string; to: unknown }[];
  /** For a loop, and for a function that looks at the items of a list: what one item is called. */
  as: string;
  where: TestDraft;
  /** The lists inside each other that make rows. "was" is the name that is in the file. */
  each: { source?: Operand; as: string; keepEmpty: boolean; was?: string }[];
  /** The keys of a group. */
  by: { name: string; value?: Operand; was?: string }[];
  /** Of a named value. */
  name: string;
  /** In words or as an expression, with the values that the text reads. */
  text: string;
  about: { name: string; value?: Operand }[];
  /** For a field that is left out on purpose. */
  reason: string;
  /** When the rule applies: always, "new" for a condition of its own, or the key of a case. */
  when: string;
  test: TestDraft;
}

export interface Pair { source: string[]; target?: string[]; out?: boolean }
/** A field that can take part in a copy of several fields. */
export interface CopyField { path: string[]; label: string; detail: string; sensitive: boolean; /** Another rule fills it already. */ taken?: boolean; /** The target with the same name. It is only proposed. */ same?: string[] }
/** A mapping of the same file that makes what the field needs. */
export interface Reusable { id: string; name: string; inputs: { name: string; definition: string; about: string }[] }

/** A branch of a condition that is there, in which a rule can be put. */
export interface Case { key: string; label: string; /** The rule that is changed is in it. */ now?: boolean; /** Another rule fills the field there. */ taken?: boolean; /** The branch does not exist yet and needs a test. */ test?: boolean; /** Fields that are then filled in fewer cases. */ fewer?: string[] }

/** What is known about the field that is filled. */
export interface FieldInfo { builtin?: string; list: boolean; object: boolean; nullable: boolean; /** The only values that are allowed. */ values?: unknown[] }
/** A value that can be read at a place. */
export interface Readable { key: string; label: string; detail: string; operand: Operand; builtin?: string; values?: unknown[]; /** For a list. */ items?: ValueType; type: ValueType; /** The definition of an object. */ definition?: string }

/** A place in a mapping, with what can be read there. */
export interface Reading { key: string; list: OperationList; readable: Readable[]; names: Map<string, string>; /** The name that is meant when a field can be read through several. */ first?: string }

export interface RuleAt extends Reading {
  found: Found;
  /** Of a rule that is there. */
  operation?: string;
  /** The target, relative to the loop around it. */
  goal: string[];
  field: FieldInfo;
  /** The cases that the rule can be put in. For a rule that is there, also those that are filled. */
  cases: Case[];
  /** The field is filled in other cases already, so this rule cannot always apply. */
  partly: boolean;
  draft: Draft;
  /** The rule is about the fields inside: of an object, of each item of a loop, or of the whole output. */
  several?: boolean;
  /** The mappings that can be reused for it. */
  reusable: Reusable[];
  /** The fields of an object that is copied field by field, and where they can go. */
  copies: (source: Operand | undefined) => { sources: CopyField[]; targets: CopyField[] };
  /** Set for a named value, which fills no field. "was" is its name when it is there already. */
  value?: { loop?: string; row?: string; was?: string };
  /** What can be read for one item of a list; "within" when that is itself for one item of another. */
  inside: (items: Operand | undefined, as: string, within?: Reading) => Reading;
}
type Refused = { refused: string };

/** The functions that make one value for a field. The others make lists and rows, which need a name. */
export const ruleFunctions = ['concat', 'default', 'lookup', 'formatDate', 'toInteger', 'toString', 'multiply', 'itemAt', 'generate'];
/** Those that a named value can have here. */
export const valueFunctions = ['find', 'filter', 'split', 'flatten', 'group', ...ruleFunctions];

export const emptyDraft = (kind: RuleKind = 'copy'): Draft => ({ kind, description: '', pairs: [], mapping: '', bound: {}, function: '', inputs: {}, options: {}, table: [], text: '', about: [], as: 'entry', where: emptyTest(), each: [], by: [], name: '', reason: '', when: '', test: emptyTest() });
const listOf = <T>(x: T | T[] | undefined): T[] => x === undefined ? [] : [x].flat() as T[];
const isObject = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

/** The draft of a rule that is there, or nothing when the form cannot show all of it. */
export function draftOf(op: Operation): Draft | undefined {
  const base = { ...emptyDraft(), description: op.description ?? '' }, { map, transform: t, forEach, use } = op;
  if (use) return { ...base, kind: 'use', mapping: use.mapping, bound: { ...use.inputs } };
  if (map?.fields) return { ...base, kind: 'fields', source: map.source, pairs: [...map.fields.map(f => ({ source: f.source, target: f.target })), ...(map.exclude ?? []).map(id => ({ source: [id], out: true }))] };
  if (forEach) return { ...base, kind: 'loop', source: forEach.source, as: forEach.as };
  if (map) return 'literal' in map.source ? { ...base, kind: 'value', literal: map.source.literal } : { ...base, source: map.source };
  const c = t && calculationDraft(t, ruleFunctions);
  return c && { ...base, ...c };
}
/** The part of a draft that says how a value is calculated. */
export function calculationDraft(t: Calculation, allowed: string[]): Partial<Draft> | undefined {
  if (t.instruction !== undefined || t.expression !== undefined) {
    const about = Object.entries(t.inputs ?? {}), text = t.instruction ?? (t.expression as { text?: unknown } | null)?.text;
    // What the form cannot show would be lost.
    return typeof text !== 'string' || about.some(([, v]) => Array.isArray(v) || (v.collect && !v.collect.from)) ? undefined : { kind: t.instruction !== undefined ? 'words' : 'expression', text, about: about.map(([name, value]) => ({ name, value: value as Operand })) };
  }
  if ('literal' in t) return { kind: 'value', literal: t.literal };
  if (!t.function || !allowed.includes(t.function)) return undefined;
  const all = t as unknown as Record<string, unknown>, { table, as, where, each, by, ...options } = Object.fromEntries(optionsOf(t.function).filter(k => all[k] !== undefined).map(k => [k, all[k]]));
  const tested = where === undefined ? undefined : testOf(where as Condition);
  if ((table !== undefined && !isObject(table)) || (where !== undefined && !tested)) return undefined;
  // An input that can be left out is shown without a value.
  const blank = Object.entries(functions[t.function].inputs).filter(([, i]) => i.optional).map(([k]) => [k, [undefined]]);
  return {
    ...as !== undefined && { as: as as string }, ...tested && { where: tested },
    ...Array.isArray(each) && { each: (each as NonNullable<Calculation['each']>).map(x => ({ source: x.source, as: x.as, keepEmpty: x.keepEmpty === true, was: x.as })) },
    ...Array.isArray(by) && { by: (by as NonNullable<Calculation['by']>).map(x => ({ name: x.name, value: x.value, was: x.name })) },
    kind: 'function', function: t.function, inputs: { ...Object.fromEntries(blank), ...Object.fromEntries(Object.entries(t.inputs ?? {}).map(([k, v]) => [k, listOf<Operand>(v)])) }, options, table: Object.entries(table ?? {}).map(([from, to]) => ({ from, to })),
  };
}
const optionsOf = (name: string) => [...functions[name]?.needs ?? [], ...functions[name]?.options ?? []];

// ---- where a rule is ----

/** The only values that a type allows, when it says so. */
function valuesOf(type: Type | undefined, schemas: Schemas): unknown[] | undefined {
  for (const seen = new Set<string>(); type && 'ref' in type && !seen.has(type.ref.definition);) {
    seen.add(type.ref.definition);
    const d = schemas.definition(type.ref.definition), only = d?.constraints?.find(c => c.kind === 'enum')?.value;
    if (Array.isArray(only)) return only;
    type = d?.type;
  }
  return undefined;
}
function fieldInfo(found: Found, target: string[], schemas: Schemas): FieldInfo {
  const all = types(typeOf(found.mapping.output), target, schemas), l = look(all.at(-1), schemas);
  return { builtin: l.builtin, list: l.list, object: l.object, values: valuesOf(all.at(-1), schemas), nullable: partsIn(all.at(-2) ?? typeOf(found.mapping.output), schemas).find(e => e.id === target.at(-1))?.nullable ?? false };
}
function elementsOf(type: Type | undefined, schemas: Schemas): Element[] {
  for (const seen = new Set<string>(); type && 'ref' in type;) {
    if (seen.has(type.ref.definition)) return [];
    seen.add(type.ref.definition);
    type = schemas.definition(type.ref.definition)?.type;
  }
  return type ? partsOf(objectOf<ObjectType>(type)) : [];
}

/** What the operations of a list can read. */
export const readableAt = (place: Place, found: Found, list: OperationList, schemas: Schemas, names: ReadonlyMap<string, string>) => readableIn(checkUnit(place.project, place.unit).scopes.get(list.loop ?? found.mapping.id), schemas, names);

/** The type of the items of a list, also when the list is a type of its own. */
function itemsOf(type: ValueType, schemas: Schemas): ValueType | undefined {
  for (const seen = new Set<string>(); type && 'ref' in type && !seen.has(type.ref.definition);) {
    seen.add(type.ref.definition);
    type = (schemas.definition(type.ref.definition)?.type ?? null) as ValueType;
  }
  return type && 'array' in type ? type.array.items : undefined;
}
/** What the test about the items of a list can read: the item, and everything around it. */
export function insideOf(at: Reading, schemas: Schemas, items: Operand | undefined, as: string): Reading {
  const type = at.readable.find(r => items?.from !== undefined && r.key === [items.from, ...items.path ?? []].join('/'))?.items;
  if (!type) return at;
  return { ...at, first: as, readable: [...readableIn({ [as]: type }, schemas, at.names), ...at.readable], list: { ...at.list, scope: { ...at.list.scope, [as]: operand(items, at.list.scope) } } };
}

/** Everything that can be read with these names. The types come from the checker, so that nothing is worked out twice. */
export function readableIn(scope: Record<string, ValueType> | undefined, schemas: Schemas, names: ReadonlyMap<string, string>): Readable[] {
  const out: Readable[] = [];
  function visit(type: ValueType, from: string, path: string[], seen: string[]) {
    const row = type && 'row' in type ? type.row : undefined, list = itemsOf(type, schemas), rows = list && 'row' in list, l = type && !row && !rows ? look(type as Type, schemas) : undefined;
    out.push({ key: [from, ...path].join('/'), label: operandText({ from, path }, names), detail: row ? 'row' : rows ? 'list of rows' : !l ? '' : lookText(l), operand: { from, ...path.length && { path } }, type, ...l?.object && !l.list && { definition: l.definition }, ...l && !l.list && !l.object && { builtin: l.builtin, values: valuesOf(type as Type, schemas) }, ...list && { items: list } });
    if (row) { for (const [name, t] of Object.entries(row)) visit(t, `${from}.${name}`, path, seen); return; }
    let now = type as Type | null;
    // A definition that contains itself is followed once.
    while (now && 'ref' in now) {
      const id: string = now.ref.definition;
      if (seen.includes(id)) return;
      seen = [...seen, id];
      now = schemas.definition(id)?.type ?? null;
    }
    if (now) for (const e of partsOf(objectOf<ObjectType>(now))) visit(e.type as ValueType, from, [...path, e.id], seen);
  }
  for (const [name, type] of Object.entries(scope ?? {})) visit(type, name, [], []);
  return out;
}
/** "order.customer.name", as in the Mapping column. */
export const operandText = (o: Operand, names: ReadonlyMap<string, string>) => 'literal' in o ? JSON.stringify(o.literal) : [o.from, ...(o.path ?? []).map(id => names.get(id) ?? id)].join('.');

/** The list of operations that a rule is in: of its innermost loop, or of the mapping. */
export function listOfRule(found: Found, relation: Relation): OperationList {
  const lists: OperationList[] = [], id = relation.operations.at(-1);
  lineage(found.mapping, found.doc.mappings, l => lists.push(l));
  const loop = relation.operations.findLast(o => o !== id && spotOf(found.mapping.operations, o, [])?.op.forEach);
  return lists.find(l => l.loop === loop)!;
}
/** The targets that operations fill, relative to the list that they are in. */
export const targetsOf = (found: Found, operations: Operation[]) => [...new Map(lineage({ ...found.mapping, let: [], operations }, found.doc.mappings).map(l => [l.target.join('/'), l.target])).values()];
/** The names of these targets, without those inside one of the others. */
export const fieldNames = (targets: string[][], names: ReadonlyMap<string, string>) => [...new Set(targets.filter(t => !targets.some(o => o.length < t.length && starts(t, o))).map(t => names.get(t.at(-1) ?? '') ?? 'the whole item'))];

const operationsOf = (found: Found, list: OperationList) => list.loop ? spotOf(found.mapping.operations, list.loop, [])!.op.forEach!.operations : found.mapping.operations;
/** The operations as if a rule was not among them or in one of their cases. */
const without = (ops: Operation[], id?: string): Operation[] => id === undefined ? ops : ops.filter(o => o.id !== id).map(o => !o.if ? o : { ...o, then: without(o.then ?? [], id), ...o.elseIf && { elseIf: o.elseIf.map(b => ({ ...b, then: without(b.then, id) })) }, ...o.else && { else: without(o.else, id) } });
/** What a rule fills. Several loops can fill the same list, so a loop is in the way of nothing. */
function goalsOf(found: Found, list: OperationList, goal: string[], self?: string): string[][] {
  const op = self === undefined ? undefined : spotOf(operationsOf(found, list), self, [])?.op;
  return op ? op.forEach ? [] : targetsOf(found, [op]) : [goal];
}
const fillsAny = (found: Found, ops: Operation[], goals: string[][]) => targetsOf(found, ops).some(t => goals.some(g => overlap(t, g)));

/** The branches in which this target can still be filled. When it is filled already, only those of the same conditions. */
// A key has the tests in words, because the same place in another condition is another case.
function casesFor(found: Found, list: OperationList, goal: string[], names: ReadonlyMap<string, string>, partly: boolean, self?: string): Case[] {
  const out: Case[] = [], own = operationsOf(found, list), goals = goalsOf(found, list, goal, self), fills = (ops: Operation[]) => fillsAny(found, without(ops, self), goals);
  const holds = (op: Operation): boolean => self !== undefined && Boolean(op.if) && [op.then ?? [], ...(op.elseIf ?? []).map(b => b.then), op.else ?? []].flat().some(o => o.id === self || holds(o));
  const visit = (ops: Operation[], outer: string, root: boolean) => {
    for (const op of ops) {
      if (!op.if || (root && partly && !fills([op]) && !holds(op))) continue;
      const all = [{ if: op.if, then: op.then ?? [] }, ...op.elseIf ?? []], text = (c: typeof op.if) => conditionText(c, names, o => operandText(o, names)), first = `${outer}if ${text(op.if)}`, rest = without(op.else ?? [], self);
      const branch = (list: Operation[], i: number, label: string) => {
        const key = `in:${op.id}:${i}:${label}`, taken = fills(list);
        if (self !== undefined && list.some(o => o.id === self)) out.push({ key, label, now: true });
        else if (self !== undefined || !taken) out.push({ key, label, ...taken && { taken } });
        visit(list, `${label}, `, false);
      };
      all.forEach((b, i) => branch(b.then, i, i ? `${first}: otherwise if ${text(b.if)}` : first));
      branch(op.else ?? [], all.length, `${first}: otherwise`);
      out.push({ key: `next:${op.id}::${first}`, label: `${first}: otherwise when…`, test: true, ...rest.length && { fewer: fieldNames(targetsOf(found, rest), names) } });
    }
  };
  visit(own, '', true);
  return out;
}

/** The fields of an object, and those of the objects in it, with their path from there. */
function inObject(type: Type | undefined, schemas: Schemas, deep: boolean, path: string[] = [], before = '', seen: string[] = []): (CopyField & { look: ReturnType<typeof look>; name: string })[] {
  return elementsOf(type, schemas).flatMap(e => {
    const l = look(e.type, schemas), here = [...path, e.id], label = before + e.name, inner = deep && l.object && !l.list && !(l.definition && seen.includes(l.definition));
    return [{ path: here, label, name: e.name, look: l, sensitive: Boolean(e.sensitive), detail: lookText(l) },
      ...inner ? inObject(e.type, schemas, deep, here, `${label}.`, [...seen, ...l.definition ? [l.definition] : []]) : []];
  });
}
const plainName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const overlap = (a: string[], b: string[]) => starts(a, b) || starts(b, a);
/** The type that a goal has; for a list, that of its items. */
function goalType(found: Found, target: string[], schemas: Schemas): Type | undefined {
  const type = target.length ? types(typeOf(found.mapping.output), target, schemas).at(-1) : typeOf(found.mapping.output);
  return (type && itemsOf(type as ValueType, schemas) as Type | undefined) ?? type;
}

function copiesFor(found: Found, list: OperationList, goal: string[], schemas: Schemas, readable: Readable[], operation?: string): RuleAt['copies'] {
  const filled = lineage({ ...found.mapping, let: [], operations: operationsOf(found, list) }, found.doc.mappings).filter(l => !l.conditional && !l.operations.includes(operation ?? '') && starts(l.target, goal)).map(l => l.target.slice(goal.length));
  const targets = inObject(goalType(found, [...list.base, ...goal], schemas), schemas, true).map(t => ({ ...t, taken: filled.some(f => overlap(f, t.path)) }));
  return source => {
    const type = readable.find(r => source?.from !== undefined && r.key === [source.from, ...source.path ?? []].join('/'))?.type as Type | undefined;
    return { targets, sources: type && !('row' in type) ? inObject(type, schemas, false).map(s => ({ ...s, same: targets.find(t => t.path.length === 1 && !t.taken && plainName(t.name) === plainName(s.name) && t.look.list === s.look.list && t.look.object === s.look.object && (!t.look.object || t.look.definition === s.look.definition))?.path })) : [] };
  };
}
function reusableFor(found: Found, target: string[], schemas: Schemas, now?: string): Reusable[] {
  const wanted = target.length ? look(goalType(found, target, schemas), schemas).definition : found.mapping.output.definition;
  return found.doc.mappings.filter(m => m.id === now || (m !== found.mapping && wanted !== undefined && m.output.definition === wanted))
    .map(m => ({ id: m.id, name: m.name ?? m.id, inputs: m.inputs.map(i => ({ name: i.name, definition: i.type.definition, about: schemas.definition(i.type.definition)?.name ?? i.type.definition })) }));
}

/** A rule for the fields inside an object, inside each item of a loop, or of the whole output, of which some can be filled already. */
export function severalAt(place: Place, key: string): RuleAt | Refused {
  const goal = goalOf(place, key);
  if (typeof goal === 'string') return { refused: goal };
  const { found, target } = goal, schemas = new Schemas(place.project, found.mapping.schemas, folderOf(found.path)), names = schemas.names(), name = (id: string) => names.get(id) ?? id, lists: OperationList[] = [];
  const links = lineage(found.mapping, found.doc.mappings, l => lists.push(l)), field = target.length ? fieldInfo(found, target, schemas) : { list: false, object: true, nullable: false };
  if (!field.object) return { refused: `${name(target.at(-1)!)} has no fields inside it` };
  const cover = links.find(l => starts(target, l.target) && l.kind !== 'forEach');
  if (cover) return { refused: (target.length && takenBy(found, target, name)) || 'This is filled as a whole already' };
  const loops = lists.filter(l => l.loop && l.base.join('/') === target.join('/')), around = field.list ? undefined : target.length ? listAround(found, target, schemas, name) : { list: lists.find(l => !l.loop)!, depth: 0 };
  if (typeof around === 'string') return { refused: around };
  if (field.list && loops.length !== 1) return { refused: loops.length ? `${name(target.at(-1)!)} is filled by several loops, so it is not clear where this belongs` : `Map a list to ${name(target.at(-1)!)} first` };
  const list = around?.list ?? loops[0], own = around ? target.slice(around.depth) : [], readable = readableAt(place, found, list, schemas, names), copies = copiesFor(found, list, own, schemas, readable);
  if (copies(undefined).targets.every(t => t.taken)) return { refused: 'Every field in it is filled already' };
  const empty = !targetsOf(found, operationsOf(found, list)).some(t => starts(t, own));
  return { key, found, list, names, readable, goal: own, field: { ...field, list: false }, partly: false, cases: casesFor(found, list, own, names, false), draft: emptyDraft('fields'), several: true, reusable: empty ? reusableFor(found, target, schemas) : [], copies, inside: (items, as, within) => insideOf(within ?? { key, list, names, readable }, schemas, items, as) };
}

/** Where a field gets its rule: a new one, or with "relation" the one that is there. */
export function ruleAt(place: Place, key: string, relation?: Relation): RuleAt | Refused {
  const goal = goalOf(place, key);
  if (typeof goal === 'string') return { refused: goal };
  const { found, target } = goal, schemas = new Schemas(place.project, found.mapping.schemas, folderOf(found.path)), names = schemas.names(), name = (id: string) => names.get(id) ?? id;
  const done = (list: OperationList, own: string[], draft: Draft, operation?: string, partly = false): RuleAt => { const readable = readableAt(place, found, list, schemas, names), cases = casesFor(found, list, own, names, partly, operation); return {
    key, found, list, operation, goal: own, names, draft: { ...draft, when: cases.find(c => c.now)?.key ?? '' }, partly, cases, field: fieldInfo(found, target, schemas),
    readable, copies: copiesFor(found, list, own, schemas, readable, operation), reusable: reusableFor(found, operation === undefined ? target : [...list.base, ...own], schemas, draft.kind === 'use' ? draft.mapping : undefined),
    inside: (items, as, within) => insideOf(within ?? { key, list, names, readable }, schemas, items, as),
  }; };
  if (relation) {
    const id = relation.operations.at(-1), spot = id === undefined ? undefined : spotOf(found.mapping.operations, id, []);
    if (!spot) return { refused: 'This rule belongs to a reused mapping. Open that mapping to change it' };
    const draft = draftOf(spot.op);
    if (!draft) return { refused: 'This sort of rule cannot be changed here yet' };
    const list = listOfRule(found, relation), own = spot.op.map?.target ?? spot.op.transform?.target ?? spot.op.forEach?.target ?? spot.op.use?.target ?? [];
    return done(list, own, draft, id, fillsAny(found, without(operationsOf(found, list), id), goalsOf(found, list, own, id)));
  }
  if (!target.length) return { refused: 'Choose a field, not a whole part' };
  const left = omissionOf(found, target), here = lineage(found.mapping, found.doc.mappings).filter(l => l.target.join('/') === target.join('/')), partly = here.length > 0 && here.every(l => l.conditional && l.kind !== 'use');
  const taken = left || partly ? undefined : takenBy(found, target, name), around = taken ? undefined : listAround(found, target, schemas, name);
  if (taken || typeof around !== 'object') return { refused: taken ?? around as string };
  return done(around.list, target.slice(around.depth), left ? { ...emptyDraft('omit'), reason: left.entry.reason } : emptyDraft(), undefined, partly);
}

/** The values that a field in a schema stands for here. Usually there is one. */
export function readAs(place: Place, at: Reading, key: string): { options: { name: string; operand: Operand }[] } | Refused {
  const e = ends(place, key, at.key);
  if (typeof e === 'string') return { refused: e };
  const ways = waysTo(at.list.scope, e.inputs, e.source), known = new Set(at.readable.map(r => r.key));
  const options = ways.map(w => ({ length: w.path.length, operand: { from: w.from, ...e.source.length > w.path.length && { path: e.source.slice(w.path.length) } } })).filter(o => known.has([o.operand.from, ...o.operand.path ?? []].join('/')));
  if (!options.length) return { refused: 'This field cannot be read here. If it is inside a list, a loop has to go through that list' };
  const own = options.filter(o => o.operand.from === at.first);
  return { options: (own.length ? own : options.filter(o => o.length === options[0].length)).map(({ operand }) => ({ name: operandText(operand, at.names), operand })) };
}

// ---- writing ----

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** One value can be written with or without a list around it. It stays as it was. */
const asBefore = (old: unknown, now: unknown[], many: boolean) => old !== undefined && same(listOf(old), now) ? old : many ? now : now[0];

const NAME = /^[\p{L}_][\p{L}\p{N}_-]*$/u;
export const nameProblem = (name: string) => !name ? 'Write a name' : NAME.test(name) ? undefined : 'A name has letters, digits, "-" and "_", and starts with a letter';
/** A new name without spaces around it. One that is in the file stays as it is. */
export function goodName(name: string, was?: string): string {
  if (name === was) return name;
  const now = name.trim(), wrong = nameProblem(now);
  return wrong ? refuse(wrong) : now;
}

export function calculationOf(d: Draft, old: Record<string, unknown> | undefined): Record<string, unknown> {
  if (d.kind === 'value') return { literal: d.literal === undefined ? refuse('Write the value') : d.literal };
  if (d.kind === 'words') {
    if (!d.text.trim()) refuse('Write the rule');
    const inputs = namedInputs(d.about);
    return { instruction: d.text === old?.instruction ? d.text : d.text.trim(), ...(d.about.length || old?.inputs !== undefined) && { inputs } };
  }
  if (d.kind === 'expression') {
    const was = isObject(old?.expression) ? old.expression : undefined;
    if (!d.text.trim()) refuse('Write the calculation');
    const inputs = namedInputs(d.about);
    return { expression: { ...was, language: 'feel', text: d.text === was?.text ? d.text : d.text.trim() }, ...(d.about.length || old?.inputs !== undefined) && { inputs } };
  }
  const f = functions[d.function] ?? refuse('Choose a function'), before = old?.function === d.function ? old : undefined, was = isObject(before?.inputs) ? before.inputs : {};
  const inputs: Record<string, unknown> = {};
  for (const [name, { many, optional }] of Object.entries(f.inputs)) {
    const values = d.inputs[name] ?? [];
    if (optional && before && was[name] === undefined && !values.some(Boolean)) continue;
    if (!values.length || values.some(v => !v)) refuse(`Choose ${many ? 'each value' : `the ${inputLabels[name]?.toLowerCase() ?? name}`}`);
    inputs[name] = asBefore(was[name], values, Boolean(many));
  }
  const options = { ...d.options };
  if (f.options?.includes('table')) {
    if (!d.table.length) refuse('Add at least one pair to the table');
    if (d.table.some(r => !r.from.trim() || r.to === undefined || r.to === '')) refuse('Fill in both sides of each pair');
    if (new Set(d.table.map(r => r.from)).size < d.table.length) refuse('The table has the same value twice on its left side');
    options.table = Object.fromEntries(d.table.map(r => [r.from, r.to]));
  }
  if (f.options?.includes('pattern') && !options.pattern) refuse('Write the pattern');
  if (f.needs?.includes('what') && !options.what) refuse('Choose what is generated');
  if (Array.isArray(options.when)) options.when = options.when.length ? asBefore(before?.when, options.when, true) : undefined;
  if (f.needs?.includes('as')) options.as = d.as;
  if (f.needs?.includes('each')) {
    if (!d.each.length) refuse('Add at least one list');
    options.each = d.each.map(x => {
      const old = (before?.each as NonNullable<Calculation['each']> | undefined)?.find(o => o.as === x.was);
      return sorted(old, { ...old, source: x.source ?? refuse('Choose each list'), as: goodName(x.as, x.was), ...(x.keepEmpty || old?.keepEmpty !== undefined) && { keepEmpty: x.keepEmpty } });
    });
  }
  if (f.needs?.includes('by')) {
    if (!d.by.length) refuse('Add at least one key');
    options.by = d.by.map(x => {
      const old = (before?.by as NonNullable<Calculation['by']> | undefined)?.find(o => o.name === x.was);
      return sorted(old, { ...old, name: goodName(x.name, x.was), value: x.value ?? refuse('Choose the value of each key') });
    });
  }
  if (f.needs?.includes('where')) {
    options.where = conditionOf(d.where, before?.where as Condition | undefined);
  }
  const rest = Object.fromEntries(Object.entries(was).filter(([k]) => !Object.hasOwn(f.inputs, k)));
  return { function: d.function, ...Object.keys({ ...inputs, ...rest }).length && { inputs: { ...inputs, ...rest } }, ...Object.fromEntries(optionsOf(d.function).filter(k => options[k] !== undefined).map(k => [k, options[k]])) };
}

/** Properties in the order that they had. */
export const sorted = (before: object | undefined, now: Record<string, unknown>) => Object.fromEntries([...new Set([...Object.keys(before ?? {}).filter(k => k in now), ...Object.keys(now)])].map(k => [k, now[k]]));
export const KNOWN = new Set(['function', 'instruction', 'expression', 'literal', 'inputs', ...Object.keys(functions).flatMap(optionsOf)]);

/** The operation that a draft describes. Properties keep the order that they had. */
function operationOf(d: Draft, at: RuleAt, old: Operation | undefined, id: string): Operation {
  const { map, transform, forEach, use, description: _, ...rest } = old ?? ({} as Partial<Operation>), target = map?.target ?? transform?.target ?? forEach?.target ?? use?.target ?? at.goal;
  let body: Partial<Operation>;
  if (d.kind === 'loop') {
    body = { forEach: sorted(forEach, { ...forEach, source: d.source ?? refuse('Choose the list'), as: goodName(d.as, forEach?.as), target, operations: forEach?.operations ?? [] }) as unknown as Operation['forEach'] };
  } else if (d.kind === 'use') {
    const m = at.reusable.find(x => x.id === d.mapping) ?? refuse('Choose the mapping that is reused');
    const inputs = Object.fromEntries(m.inputs.map(i => [i.name, d.bound[i.name] ?? refuse(`Choose what "${i.name}" reads`)]));
    body = { use: sorted(use, { ...use, mapping: m.id, inputs: sorted(use?.inputs, inputs), ...(use ? use.target : target.length) && { target } }) as unknown as Operation['use'] };
  } else if (d.kind === 'fields') {
    const fields = d.pairs.filter(p => p.target).map(p => map?.fields?.find(f => same(f.source, p.source) && same(f.target, p.target)) ?? { source: p.source, target: p.target! }), exclude = d.pairs.filter(p => p.out).map(p => p.source[0]);
    const source = d.source ?? refuse('Choose the object that is copied');
    if (!fields.length) refuse('Choose where at least one field goes');
    body = { map: sorted(map, { ...map, source, ...(map ? map.target : target.length) && { target }, fields, exclude: exclude.length || map?.exclude ? exclude : undefined }) as unknown as Operation['map'] };
    if (!body.map!.exclude) delete body.map!.exclude;
  } else if (d.kind === 'copy' || (d.kind === 'value' && map && 'literal' in map.source)) {
    const source = d.kind === 'value' ? { ...map!.source, literal: d.literal } : d.source ?? refuse('Choose the field that is copied');
    const { fields: _f, exclude: _e, ...plain } = map ?? {} as Partial<NonNullable<Operation['map']>>;
    body = { map: sorted(plain, { ...plain, source, ...(map ? map.target : target.length) && { target } }) as unknown as Operation['map'] };
  } else {
    const before = transform as unknown as Record<string, unknown> | undefined, kept = Object.fromEntries(Object.entries(before ?? {}).filter(([k]) => !KNOWN.has(k)));
    body = { transform: sorted(before, { ...calculationOf(d, before), target, ...kept }) as unknown as Operation['transform'] };
  }
  const description = d.description === old?.description ? d.description : d.description.trim() || undefined;
  return sorted(old, { id, ...description !== undefined && { description }, ...body, ...rest }) as unknown as Operation;
}

/** The text with an operation added, always or in one case only. */
function putIn(text: string, found: Found, at: RuleAt, d: Draft, op: Operation, condition: string): string {
  if (at.list.loop && !spotOf(found.mapping.operations, at.list.loop, [])) return refuse('The loop around this field is not there any more');
  // The conditions may have changed since the form was opened, and a rule never goes into another case than the chosen one.
  if (d.when && d.when !== 'new' && !casesFor(found, at.list, at.goal, at.names, at.partly, at.operation).some(c => c.key === d.when && !c.taken)) return refuse('This case is not there any more. Choose again when the rule applies');
  const list = listAt(found, at.list), [sort, id, branch] = d.when.split(':');
  if (!d.when) return at.partly ? refuse('This field is filled in other cases already. Choose when this rule applies') : append(text, list, op);
  if (sort === 'new') return append(text, list, { id: condition, if: conditionOf(d.test), then: [op] });
  const spot = spotOf(found.mapping.operations, id, operationsAt(found));
  if (!spot?.op.if) return refuse('This condition is not there any more');
  const { elseIf = [] } = spot.op, order = ['id', 'description', 'if', 'then', 'elseIf', 'else'];
  if (sort === 'next') {
    const next = { if: conditionOf(d.test), then: [op] };
    return elseIf.length ? append(text, [...spot.at, 'elseIf'], next) : put(text, spot.at, 'elseIf', [next], order);
  }
  const i = Number(branch);
  if (i > elseIf.length) return spot.op.else?.length ? append(text, [...spot.at, 'else'], op) : put(text, spot.at, 'else', [op], order);
  return append(text, [...spot.at, ...i ? ['elseIf', i - 1] : [], 'then'], op);
}

/** The text with a rule in another case, or always used. It stays the same rule; what it leaves empty goes as if it was removed. */
function moved(text: string, found: Found, at: RuleAt, d: Draft, condition: string): string {
  const id = at.operation!, passing = `${id} moved`, base = operationsAt(found), inText = (now: string, x: string) => spotOf((JSON.parse(now) as BmdlDocument).mappings[base[1] as number].operations, x, base)!;
  // Added first, so that the case it goes to is not taken for an empty one. Until the old one is gone, it has another ID.
  text = putIn(text, found, at, d, { ...inText(text, id).op, id: passing }, condition);
  text = cut(text, cutOf(inText(text, id)).at);
  return put(text, inText(text, passing).at, 'id', id, []);
}

export type Written = Refused | { edit: Edit; warnings: Finding[] };

/** Only a file that uses something new says so. Another tool can then still read all others. */
function format(place: Place, edit: Edit): Edit {
  const now = JSON.parse(edit.text) as BmdlDocument, was = place.project.source.parse(edit.path) as BmdlDocument, uses = (b: BmdlDocument) => newerBmdl(b.mappings).length > 0;
  const next = now.bmdlVersion === '0.1' && uses(now) && !uses(was) ? '0.2' : now.bmdlVersion === '0.2' && !uses(now) && uses(was) ? '0.1' : undefined;
  return next ? { ...edit, text: put(edit.text, [], 'bmdlVersion', next, []) } : edit;
}
/** The checker decides: a rule that would add an error is not made, and the first reason is given. */
export function checked(place: Place, at: Pick<RuleAt, 'names'>, rule: Edit): Written {
  const edit = format(place, rule);
  const { errors, warnings } = added(place, edit);
  return errors.length ? { refused: findingText(errors[0], at.names) } : { edit, warnings };
}

/** Writes the draft. "at" says where; the rule may have changed or gone since the form was opened. */
export function writeRule(place: Place, at: RuleAt, d: Draft): Written {
  const now = goalOf(place, at.key);
  if (typeof now === 'string') return { refused: now };
  const { found } = now, { path, mapping } = found, text = place.project.files.get(path)!.text!, field = at.names.get(at.goal.at(-1) ?? '') ?? 'the item';
  const edit = (next: string, operation?: string): Edit => ({ path, mapping: mapping.id, operation, label: `${at.operation || at.draft.kind === 'omit' ? 'changing' : 'new'} rule for ${field}`, text: next });
  try {
    if (at.operation !== undefined) {
      const spot = spotOf(mapping.operations, at.operation, operationsAt(found));
      if (!spot) return { refused: 'This rule is not there any more' };
      const next = operationOf(d, at, spot.op, at.operation);
      let now = update(text, spot.at, spot.op, next);
      const loop = [...spot.at, 'forEach'], as = next.forEach?.as;
      // Everything in the loop follows a new name of its item.
      if (as !== undefined && as !== spot.op.forEach?.as) for (const r of renamed(readersOf(mapping, operationsAt(found).slice(0, -1)), new Map([[givenAt(loop), as]]))) now = put(now, r.at, 'from', r.from, []);
      if (d.when !== at.draft.when) now = moved(now, found, at, d, freeId(place.project, path, `${field} condition`));
      return checked(place, at, edit(now, at.operation));
    }
    const left = omissionOf(found, now.target);
    if (d.kind === 'omit') {
      const reason = d.reason.trim() || refuse('Write the reason, so that the developer knows that it is on purpose');
      if (left) return checked(place, at, edit(update(text, [...left.at, 'reason'], left.entry.reason, reason)));
      const list = listAt(found, at.list).slice(0, -1), owner = at.list.loop ? spotOf(mapping.operations, at.list.loop, [])!.op.forEach! : mapping, entry: Omission = { target: at.goal, reason };
      return checked(place, at, edit(owner.notMapped?.length ? append(text, [...list, 'notMapped'], entry) : put(text, list, 'notMapped', [entry], [...Object.keys(owner), 'notMapped'])));
    }
    const id = freeId(place.project, path, at.goal.length ? field : d.kind), base = left ? withoutOmission(text, left) : text;
    return checked(place, at, edit(putIn(base, found, at, d, operationOf(d, at, undefined, id), freeId(place.project, path, `${field} condition`)), id));
  } catch (e) {
    if (e instanceof Refusal) return { refused: e.message };
    throw e;
  }
}

// ---- leaving a field out ----

interface Left { entry: Omission; at: JSONPath; alone: boolean }
/** The entry that leaves exactly this field out, in this mapping itself. */
function omissionOf(found: Found, target: string[]): Left | undefined {
  const own = (list: Omission[] | undefined, base: string[], at: JSONPath): Left | undefined => {
    const i = list?.findIndex(n => same([...base, ...n.target], target)) ?? -1;
    return i < 0 ? undefined : { entry: list![i], at: [...at, 'notMapped', i], alone: list!.length === 1 };
  };
  const visit = (list: Operation[], base: string[]): Left | undefined => {
    for (const op of list) {
      const inner = op.forEach ? [...base, ...op.forEach.target] : base;
      if (!starts(target, inner)) continue;
      const hit = op.forEach ? own(op.forEach.notMapped, inner, [...spotOf(found.mapping.operations, op.id, operationsAt(found))!.at, 'forEach']) ?? visit(op.forEach.operations, inner)
        : visit([...op.then ?? [], ...(op.elseIf ?? []).flatMap(b => b.then), ...op.else ?? []], base);
      if (hit) return hit;
    }
    return undefined;
  };
  return own(found.mapping.notMapped, [], operationsAt(found).slice(0, -1)) ?? visit(found.mapping.operations, []);
}
const withoutOmission = (text: string, left: Left) => cut(text, left.alone ? left.at.slice(0, -1) : left.at);

/** Whether a field is left out by an entry of its own, and the change that takes the entry away. */
export function fillAgain(place: Place, key: string, title: string): Edit | undefined {
  const goal = goalOf(place, key), left = typeof goal === 'string' ? undefined : omissionOf(goal.found, goal.target);
  if (typeof goal === 'string' || !left) return undefined;
  const { found } = goal;
  return { path: found.path, mapping: found.mapping.id, label: `no longer leaving out ${title}`, text: withoutOmission(place.project.files.get(found.path)!.text!, left) };
}

// ---- accepting warnings ----

export interface Accepted { check: string; target?: string[]; reason: string }
/** The name of the check behind a warning that can be accepted. */
export const checkOf = (f: Finding) => f.severity === 'warning' && f.at.operation ? / \[(\w+)\]$/.exec(f.message)?.[1] : undefined;

function ruleOf(place: Place, relation: Relation) {
  const found = goalOf(place, relation.target), id = relation.operations.at(-1);
  const spot = typeof found === 'string' || id === undefined ? undefined : spotOf(found.found.mapping.operations, id, operationsAt(found.found));
  if (!spot || typeof found === 'string') return undefined;
  const { map } = spot.op;
  // In a copy of several fields, an entry is about one pair.
  const pair = map?.fields?.filter(f => relation.target.endsWith(`/${[...map.target ?? [], ...f.target].join('/')}`)).sort((a, b) => b.target.length - a.target.length)[0]?.target;
  return { found: found.found, spot, pair, all: (spot.op as Operation & { accepted?: Accepted[] }).accepted ?? [] };
}
/** The warnings of a rule that were accepted, with their place in the list. Nothing for a rule of a reused mapping. */
export function acceptedOf(place: Place, relation: Relation): { entry: Accepted; index: number }[] | undefined {
  const r = ruleOf(place, relation);
  return r?.all.map((entry, index) => ({ entry, index })).filter(({ entry }) => !r.pair || !entry.target || same(entry.target, r.pair));
}
export function accept(place: Place, relation: Relation, f: Finding, reason: string, title: string): Written {
  const r = ruleOf(place, relation), check = checkOf(f);
  if (!r || !check) return { refused: 'This warning cannot be accepted here' };
  if (!reason.trim()) return { refused: 'Write the reason, so that the developer sees it' };
  const { found, spot, pair, all } = r, text = place.project.files.get(found.path)!.text!, entry: Accepted = { check, ...pair && { target: pair }, reason: reason.trim() };
  const next = all.length ? append(text, [...spot.at, 'accepted'], entry) : put(text, spot.at, 'accepted', [entry], [...Object.keys(spot.op), 'accepted']);
  return checked(place, { names: new Map() }, { path: found.path, mapping: found.mapping.id, operation: spot.op.id, label: `accepting a warning for ${title}`, text: next });
}
export function acceptNoMore(place: Place, relation: Relation, index: number, title: string): Edit | undefined {
  const r = ruleOf(place, relation);
  if (!r?.all[index]) return undefined;
  const at = [...r.spot.at, 'accepted'];
  return { path: r.found.path, mapping: r.found.mapping.id, operation: r.spot.op.id, label: `no longer accepting a warning for ${title}`, text: cut(place.project.files.get(r.found.path)!.text!, r.all.length > 1 ? [...at, index] : at) };
}

export const inputLabels: Record<string, string> = { value: 'Value', values: 'Value', fallback: 'Fallback', items: 'List', index: 'Position', separator: 'Separator' };
