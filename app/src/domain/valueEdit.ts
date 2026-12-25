import type { JSONPath } from 'jsonc-parser';
import { Refusal, refuse } from './change';
import { letText } from './describe';
import { goalOf, operationsAt, spotOf, type Edit, type Found, type Place } from './edit';
import type { LetValue, Operation } from './formats';
import { append, cut, put, update } from './json';
import { lineage, type OperationList } from './lineage';
import { folderOf, mappingsOf, Schemas } from './project';
import { calculationDraft, calculationOf, checked, emptyDraft, fieldNames, insideOf, KNOWN, operandText, readableAt, sorted, targetsOf, valueFunctions, type Draft, type Reading, type RuleAt, type Written } from './ruleEdit';

// The named values ("let") of a mapping and of its loops. A value can read only those before it, so a new one comes last.

export interface NamedValue { name: string; about?: string; text: string; /** What reads it. Only one that nothing reads can be removed. */ uses: string[]; /** Why it cannot be changed here. */ fixed?: string }
/** A mapping or one of its loops, with the values that it names. */
export interface ValueGroup { /** A part that the mapping fills. */ key: string; mapping: string; loop?: string; title: string; values: NamedValue[] }

type Owner = Pick<ValueGroup, 'key' | 'loop'>;
interface Own { found: Found; list: OperationList; at: JSONPath; node: { let?: LetValue[]; operations: Operation[] }; order: string[] }

const listsOf = ({ mapping, doc }: Found) => { const all: OperationList[] = []; lineage(mapping, doc.mappings, l => all.push(l)); return all; };
const namesOf = (place: Place, found: Found) => { const schemas = new Schemas(place.project, found.mapping.schemas, folderOf(found.path)); return { schemas, names: schemas.names() }; };
function ownOf(place: Place, { key, loop }: Owner): Own | undefined {
  const goal = goalOf(place, key);
  if (typeof goal === 'string') return undefined;
  const { found } = goal, list = listsOf(found).find(l => l.loop === loop), spot = loop === undefined ? undefined : spotOf(found.mapping.operations, loop, operationsAt(found));
  if (!list || (loop !== undefined && !spot?.op.forEach)) return undefined;
  return spot ? { found, list, at: [...spot.at, 'forEach'], node: spot.op.forEach!, order: ['source', 'as', 'target', 'let'] }
    : { found, list, at: operationsAt(found).slice(0, -1), node: found.mapping, order: ['id', 'name', 'description', 'schemas', 'inputs', 'output', 'let'] };
}

/** Where something reads a name. A fixed value or a table can look like that, but reads nothing. */
function readsOf(x: unknown, name: string, at: JSONPath = []): { at: JSONPath; from: string }[] {
  if (!x || typeof x !== 'object') return [];
  const { from } = x as { from?: unknown }, own = typeof from === 'string' && (from === name || from.startsWith(`${name}.`)) ? [{ at, from }] : [];
  return [...own, ...Object.entries(x).filter(([k]) => k !== 'literal' && k !== 'table').flatMap(([k, v]) => readsOf(v, name, [...at, Array.isArray(x) ? Number(k) : k]))];
}
/** What reads a named value, in words: fields, conditions, loops and other named values. */
function usesOf({ found, node }: Own, name: string, names: ReadonlyMap<string, string>): string[] {
  const reads = (x: unknown) => readsOf(x, name).length > 0, fields = (op: Operation) => fieldNames(targetsOf(found, [op]), names);
  const visit = (values: LetValue[], operations: Operation[]): string[] => [
    ...values.filter(reads).map(l => `the value ${l.name}`),
    ...operations.flatMap(op => {
      if (op.forEach) return [...reads(op.forEach.source) ? [`the loop for ${fields(op).join(', ')}`] : [], ...visit(op.forEach.let ?? [], op.forEach.operations)];
      if (!op.if) return reads([op.map, op.transform, op.use]) ? fields(op) : [];
      return [...reads([op.if, op.elseIf?.map(b => b.if)]) ? [`the condition for ${fields(op).join(', ')}`] : [], ...visit([], [...op.then ?? [], ...(op.elseIf ?? []).flatMap(b => b.then), ...op.else ?? []])];
    }),
  ];
  return [...new Set(visit(node.let ?? [], node.operations))];
}

const draftOfValue = (l: LetValue): Draft | undefined => { const c = calculationDraft(l, valueFunctions); return c && { ...emptyDraft('function'), ...c, name: l.name, description: l.description ?? '' }; };

/** The named values of a mapping definition, or of every mapping that fills a part of the integration. */
export function valueGroups(place: Place): ValueGroup[] {
  const keys = new Map<string, string>();
  if (place.mapping !== undefined) keys.set(place.mapping, 'output');
  else (function visit(calls) {
    for (const c of calls) {
      for (const f of c.fills ?? []) if (f.mapping && !keys.has(f.mapping)) keys.set(f.mapping, `${c.id}/${f.part}`);
      visit(c.calls ?? []);
    }
  })(place.unit.integration?.doc.flow.calls ?? []);
  return [...keys].flatMap(([id, key]) => {
    const found = mappingsOf(place.unit).find(m => m.mapping.id === id);
    if (!found) return [];
    const { names } = namesOf(place, found), title = found.mapping.name ?? id;
    return listsOf(found).flatMap(({ loop }): ValueGroup[] => {
      const own = ownOf(place, { key, loop });
      if (!own) return [];
      const inner = loop === undefined ? undefined : spotOf(found.mapping.operations, loop, [])!.op.forEach!;
      return [{ key, mapping: title, loop, title: inner ? `For each ${inner.as} in ${operandText(inner.source, names)}` : 'Whole mapping', values: (own.node.let ?? []).map(l => ({
        name: l.name, about: l.description, text: letText(l, names), uses: usesOf(own, l.name, names),
        ...!draftOfValue(l) && { fixed: 'This sort of value cannot be changed here yet' },
      })) }];
    });
  });
}

/** A named value to change or, without a name, a new one. */
export function valueAt(place: Place, owner: Owner, name?: string): RuleAt | { refused: string } {
  const own = ownOf(place, owner);
  if (!own) return { refused: 'This mapping or loop is not there any more' };
  const { found, node } = own, all = node.let ?? [], i = name === undefined ? all.length : all.findIndex(l => l.name === name);
  if (i < 0) return { refused: 'This value is not there any more' };
  const draft = i < all.length ? draftOfValue(all[i]) : { ...emptyDraft('function') };
  if (!draft) return { refused: 'This sort of value cannot be changed here yet' };
  // It can read neither itself nor the values after it.
  const later = new Set(all.slice(i).map(l => l.name)), { schemas, names } = namesOf(place, found), scope = Object.fromEntries(Object.entries(own.list.scope).filter(([k]) => !later.has(k))), list = { ...own.list, scope };
  const at: Reading = { key: owner.key, list, names, readable: readableAt(place, found, list, schemas, names).filter(r => !later.has(r.operand.from!.split('.')[0])) };
  if (name === undefined) while (Object.hasOwn(own.list.scope, draft.as)) draft.as += '2';
  return { ...at, found, goal: [], field: { list: false, object: false, nullable: false }, cases: [], partly: false, draft, value: { loop: owner.loop, was: name }, inside: (items, as) => insideOf(at, schemas, items, as) };
}

const NAME = /^[\p{L}_][\p{L}\p{N}_-]*$/u;
export const nameProblem = (name: string) => !name ? 'Write a name' : NAME.test(name) ? undefined : 'A name has letters, digits, "-" and "_", and starts with a letter';

export function writeValue(place: Place, at: RuleAt, d: Draft): Written {
  const { loop, was } = at.value!, own = ownOf(place, { key: at.key, loop }), all = own?.node.let ?? [], i = all.findIndex(l => l.name === was);
  if (!own || (was !== undefined && i < 0)) return { refused: 'This value is not there any more' };
  const { found, node } = own, old = i < 0 ? undefined : all[i], name = d.name === was ? was : d.name.trim();
  let text = place.project.files.get(found.path)!.text!;
  const edit = (label: string): Edit => ({ path: found.path, mapping: found.mapping.id, label, text });
  try {
    const wrong = name === was ? undefined : nameProblem(name);
    if (wrong) refuse(wrong);
    const kept = Object.fromEntries(Object.entries(old ?? {}).filter(([k]) => !KNOWN.has(k) && k !== 'description')), description = d.description === old?.description ? d.description : d.description.trim() || undefined;
    const next = sorted(old, { ...kept, name, ...description !== undefined && { description }, ...calculationOf(d, old as unknown as Record<string, unknown> | undefined) });
    if (!old) {
      text = node.let?.length ? append(text, [...own.at, 'let'], next) : put(text, own.at, 'let', [next], own.order);
      return checked(place, at, edit(`new value ${name}`));
    }
    text = update(text, [...own.at, 'let', i], old, next);
    // Everything that reads it follows the new name.
    if (name !== was) for (const key of ['let', 'operations'] as const) for (const r of readsOf(node[key], was!)) text = put(text, [...own.at, key, ...r.at], 'from', name + r.from.slice(was!.length), []);
    return checked(place, at, edit(name === was ? `changing value ${name}` : `renaming value ${was} to ${name}`));
  } catch (e) {
    if (e instanceof Refusal) return { refused: e.message };
    throw e;
  }
}

export function removeValue(place: Place, owner: Owner, name: string): Written {
  const own = ownOf(place, owner), i = own?.node.let?.findIndex(l => l.name === name) ?? -1;
  if (!own || i < 0) return { refused: 'This value is not there any more' };
  const { names } = namesOf(place, own.found), uses = usesOf(own, name, names);
  if (uses.length) return { refused: `${name} is still used by ${uses.join(', ')}` };
  const at = [...own.at, 'let'];
  return checked(place, { names }, { path: own.found.path, mapping: own.found.mapping.id, label: `removing value ${name}`, text: cut(place.project.files.get(own.found.path)!.text!, own.node.let!.length > 1 ? [...at, i] : at) });
}
