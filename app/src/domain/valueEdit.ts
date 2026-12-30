import type { JSONPath } from 'jsonc-parser';
import { Refusal } from './change';
import type { ValueType } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { letText } from './describe';
import { partOf, operationsAt, spotOf, type Edit, type Found, type Place } from './edit';
import type { LetValue, Operation } from './formats';
import { append, cut, put, update } from './json';
import { lineage, type OperationList } from './lineage';
import { givenAt, readersOf, renamed, within, type Reader } from './readers';
import { checkUnit, folderOf, mappingsOf, Schemas, onlyRead } from './project';
import { calculationDraft, calculationOf, checked, emptyDraft, fieldNames, goodName, insideOf, KNOWN, operandText, readableIn, sorted, targetsOf, valueFunctions, type Draft, type Reading, type RuleAt, type Written } from './ruleEdit';

// The named values ("let") of a mapping, of its loops, and of the rows that "flatten" makes. A value can read only those before it, so a new one comes last.

export interface NamedValue { name: string; about?: string; text: string; /** What reads it. Only one that nothing reads can be removed. */ uses: string[]; /** Why it cannot be changed here. */ fixed?: string }
/** A mapping, one of its loops, or the rows of a value, with the values that it names. */
export interface ValueGroup { /** A part that the mapping fills. */ key: string; mapping: string; loop?: string; /** The value that makes the rows. */ row?: string; title: string; values: NamedValue[]; /** Its file is only for reading. */ locked: boolean }

type Owner = Pick<ValueGroup, 'key' | 'loop' | 'row'>;
interface Own { found: Found; list: OperationList; /** The types of everything in scope. */ types: Record<string, ValueType>; at: JSONPath; node: { let?: LetValue[] }; order: string[] }
const without = <T>(all: Record<string, T>, gone: Set<string>) => Object.fromEntries(Object.entries(all).filter(([k]) => !gone.has(k)));
const from = (own: Own, i: number) => new Set((own.node.let ?? []).slice(i).map(l => l.name));

const listsOf = ({ mapping, doc }: Found) => { const all: OperationList[] = []; lineage(mapping, doc.mappings, l => all.push(l)); return all; };
const namesOf = (place: Place, found: Found) => { const schemas = new Schemas(place.project, found.mapping.schemas, folderOf(found.path)); return { schemas, names: schemas.names() }; };
function ownOf(place: Place, { key, loop, row }: Owner): Own | undefined {
  if (row !== undefined) {
    // The rows can read what is before their value, and their own names.
    const outer = ownOf(place, { key, loop }), i = outer?.node.let?.findIndex(l => l.name === row) ?? -1, node = outer?.node.let?.[i];
    if (!outer || node?.function !== 'flatten') return undefined;
    const later = from(outer, i), type = outer.types[row], item = type && 'array' in type ? type.array.items : undefined;
    return { ...outer, at: [...outer.at, 'let', i], node, order: ['name', 'description', 'function', 'each', 'let'], types: { ...without(outer.types, later), ...item && 'row' in item && item.row }, list: { ...outer.list, scope: { ...without(outer.list.scope, later), ...outer.list.scope[row]?.row } } };
  }
  const goal = partOf(place, key);
  if (typeof goal === 'string') return undefined;
  const { found } = goal, list = listsOf(found).find(l => l.loop === loop), spot = loop === undefined ? undefined : spotOf(found.mapping.operations, loop, operationsAt(found));
  if (!list || (loop !== undefined && !spot?.op.forEach)) return undefined;
  const types = checkUnit(place.project, place.unit).scopes.get(loop ?? found.mapping.id) ?? {};
  return spot ? { found, list, types, at: [...spot.at, 'forEach'], node: spot.op.forEach!, order: ['source', 'as', 'target', 'let'] }
    : { found, list, types, at: operationsAt(found).slice(0, -1), node: found.mapping, order: ['id', 'name', 'description', 'schemas', 'inputs', 'output', 'let'] };
}

/** What reads a name, in words: fields, conditions, loops and named values. "own" is where the name is given. */
export function usesOf(found: Found, own: string, readers: Reader[], names: ReadonlyMap<string, string>): string[] {
  const hits = readers.filter(r => r.by.includes(own)).map(r => r.at), reads = (at: JSONPath) => hits.some(h => within(h, at));
  const fields = (op: Operation) => fieldNames(targetsOf(found, [op]), names), start = operationsAt(found).slice(0, -1);
  const values = (list: LetValue[] | undefined, at: JSONPath): string[] => (list ?? []).flatMap((l, n) => {
    const inner = values(l.let, [...at, n, 'let']);
    return inner.length ? inner : reads([...at, n]) ? [`the value ${l.name}`] : [];
  });
  const operations = (list: Operation[] | undefined, at: JSONPath): string[] => (list ?? []).flatMap((op, n) => {
    const here = [...at, n], loop = [...here, 'forEach'];
    if (!reads(here)) return [];
    if (op.forEach) return [...reads([...loop, 'source']) ? [`the loop for ${fields(op).join(', ')}`] : [], ...values(op.forEach.let, [...loop, 'let']), ...operations(op.forEach.operations, [...loop, 'operations'])];
    if (!op.if) return fields(op);
    const branches = (op.elseIf ?? []).map((b, k) => ({ b, at: [...here, 'elseIf', k] }));
    return [
      ...[here, ...branches.map(b => b.at)].some(b => reads([...b, 'if'])) ? [`the condition for ${fields(op).join(', ')}`] : [],
      ...operations(op.then, [...here, 'then']), ...branches.flatMap(({ b, at }) => operations(b.then, [...at, 'then'])), ...operations(op.else, [...here, 'else']),
    ];
  });
  return [...new Set([...values(found.mapping.let, [...start, 'let']), ...operations(found.mapping.operations, [...start, 'operations'])])];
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
    const { names } = namesOf(place, found), title = found.mapping.name ?? id, readers = readersOf(found.mapping, operationsAt(found).slice(0, -1));
    const groups = (loop?: string, row?: string): ValueGroup[] => {
      const own = ownOf(place, { key, loop, row });
      if (!own) return [];
      const inner = loop === undefined ? undefined : spotOf(found.mapping.operations, loop, [])!.op.forEach!;
      return [{ key, mapping: title, locked: onlyRead(found.doc) !== undefined, loop, row, title: row !== undefined ? `Each row of ${row}` : inner ? `For each ${inner.as} in ${operandText(inner.source, names)}` : 'Whole mapping', values: (own.node.let ?? []).map((l, i) => ({
        name: l.name, about: l.description, text: letText(l, names), uses: usesOf(found, givenAt([...own.at, 'let', i]), readers, names),
        ...!draftOfValue(l) && { fixed: 'This sort of value cannot be changed here yet' },
      })) }, ...row === undefined ? (own.node.let ?? []).filter(l => l.function === 'flatten').flatMap(l => groups(loop, l.name)) : []];
    };
    return listsOf(found).flatMap(({ loop }) => groups(loop));
  });
}

/** A named value to change or, without a name, a new one. */
export function valueAt(place: Place, owner: Owner, name?: string): RuleAt | { refused: string } {
  const own = ownOf(place, owner);
  if (!own) return { refused: 'This mapping or loop is not there any more' };
  const why = onlyRead(own.found.doc);
  if (why) return { refused: why };
  const { found, node } = own, all = node.let ?? [], i = name === undefined ? all.length : all.findIndex(l => l.name === name);
  if (i < 0) return { refused: 'This value is not there any more' };
  const draft = i < all.length ? draftOfValue(all[i]) : { ...emptyDraft('function') };
  if (!draft) return { refused: 'This sort of value cannot be changed here yet' };
  // It can read neither itself nor the values after it.
  const later = from(own, i), { schemas, names } = namesOf(place, found), list = { ...own.list, scope: without(own.list.scope, later) };
  const at: Reading = { key: owner.key, list, names, readable: readableIn(without(own.types, later), schemas, names) };
  if (name === undefined) while (Object.hasOwn(own.list.scope, draft.as)) draft.as += '2';
  return { ...at, found, goal: [], field: { list: false, object: false, nullable: false }, cases: [], partly: false, reusable: [], copies: () => ({ sources: [], targets: [] }), draft, value: { loop: owner.loop, row: owner.row, was: name }, inside: (items, as, within) => insideOf(within ?? at, schemas, items, as) };
}

export function writeValue(place: Place, at: RuleAt, d: Draft): Written {
  const { loop, row, was } = at.value!, own = ownOf(place, { key: at.key, loop, row }), all = own?.node.let ?? [], i = all.findIndex(l => l.name === was);
  if (!own || (was !== undefined && i < 0)) return { refused: 'This value is not there any more' };
  const why = onlyRead(own.found.doc);
  if (why) return { refused: why };
  const { found, node } = own, old = i < 0 ? undefined : all[i];
  let text = place.project.files.get(found.path)!.text!;
  const edit = (label: string): Edit => ({ path: found.path, mapping: found.mapping.id, label, text });
  try {
    const name = goodName(d.name, was);
    const kept = Object.fromEntries(Object.entries(old ?? {}).filter(([k]) => !KNOWN.has(k) && k !== 'description')), description = d.description === old?.description ? d.description : d.description.trim() || undefined;
    const next = sorted(old, { ...kept, name, ...description !== undefined && { description }, ...calculationOf(d, old as unknown as Record<string, unknown> | undefined) });
    if (!old) {
      text = node.let?.length ? append(text, [...own.at, 'let'], next) : put(text, own.at, 'let', [next], own.order);
      return checked(place, at, edit(`new value ${name}`));
    }
    text = update(text, [...own.at, 'let', i], old, next);
    // Everything that reads it, or a name inside it, follows a new name. What the form has is new already.
    const mine = [...own.at, 'let', i], news = new Map([
      ...name === was ? [] : [[givenAt(mine), name] as const],
      ...d.kind !== 'function' ? [] : (['each', 'by'] as const).flatMap(k => (old[k] ?? []).flatMap((o, n) => {
        const was = 'as' in o ? o.as : o.name, now = k === 'each' ? d.each.find(x => x.was === was)?.as : d.by.find(x => x.was === was)?.name;
        return now === undefined || now === was ? [] : [[givenAt([...mine, k, n]), now.trim()] as const];
      })),
    ]);
    for (const r of renamed(readersOf(found.mapping, operationsAt(found).slice(0, -1)), news)) if (!within(r.at, mine) || r.at[mine.length] === 'let') text = put(text, r.at, 'from', r.from, []);
    return checked(place, at, edit(name === was ? `changing value ${name}` : `renaming value ${was} to ${name}`));
  } catch (e) {
    if (e instanceof Refusal) return { refused: e.message };
    throw e;
  }
}

export function removeValue(place: Place, owner: Owner, name: string): Written {
  const own = ownOf(place, owner), i = own?.node.let?.findIndex(l => l.name === name) ?? -1;
  if (!own || i < 0) return { refused: 'This value is not there any more' };
  const why = onlyRead(own.found.doc);
  if (why) return { refused: why };
  const { names } = namesOf(place, own.found), uses = usesOf(own.found, givenAt([...own.at, 'let', i]), readersOf(own.found.mapping, operationsAt(own.found).slice(0, -1)), names);
  if (uses.length) return { refused: `${name} is still used by ${uses.join(', ')}` };
  const at = [...own.at, 'let'];
  return checked(place, { names }, { path: own.found.path, mapping: own.found.mapping.id, label: `removing value ${name}`, text: cut(place.project.files.get(own.found.path)!.text!, own.node.let!.length > 1 ? [...at, i] : at) });
}
