import type { JSONPath } from 'jsonc-parser';
import { refuse, Refusal, type FileEdit } from './change';
import type { Relation } from './connections';
import { cutOf, freeId, goalOf, operationsAt, spotOf, starts, type Edit, type Found, type Place, type Spot } from './edit';
import type { Operation } from './formats';
import { append, cut, put, update } from './json';
import { folderOf, Schemas } from './project';
import { checked, fieldNames, listOfRule, readableAt, targetsOf, type Reading, type Written } from './ruleEdit';
import { conditionOf, emptyTest, testOf, type TestDraft } from './tests';

// The conditions around a rule: their tests, the order of their cases, a new one, or taking one away. A case moves and
// goes with its rules, which do not change themselves.

/** The cases in their order. "was" is the place that a case had when the form was opened. */
export interface ConditionDraft { description: string; cases: { was: number; test: TestDraft }[] }
export interface ConditionAt extends Reading {
  /** The rule from which it was opened. */
  relation: Relation;
  /** A condition that is there; otherwise the rule gets a new one. */
  condition?: string;
  /** The fields that it decides about. */
  fields: string[];
  /** The fields that each case fills, in the order of the file, and those of "otherwise". */
  fills: string[][];
  otherwise: string[];
  draft: ConditionDraft;
}
/** A condition around a rule, from the outside in. "single" means that it has one branch, so its rules can stay without it. */
export interface Around { id: string; fields: string[]; single: boolean }

function own(place: Place, relation: Relation): { found: Found; spot: Spot } | undefined {
  const goal = goalOf(place, relation.target), id = relation.operations.at(-1);
  const spot = typeof goal === 'string' || id === undefined ? undefined : spotOf(goal.found.mapping.operations, id, operationsAt(goal.found));
  return spot && typeof goal !== 'string' ? { found: goal.found, spot } : undefined;
}
const namesOf = (place: Place, found: Found) => { const schemas = new Schemas(place.project, found.mapping.schemas, folderOf(found.path)); return { schemas, names: schemas.names() }; };
const branchesOf = (op: Operation) => [{ if: op.if!, then: op.then ?? [] }, ...op.elseIf ?? []];
const all = (op: Operation) => [op.then ?? [], ...(op.elseIf ?? []).map(b => b.then), op.else ?? []].flat();

/** The conditions around a rule, up to the loop that it is in. Nothing for a rule of a reused mapping. */
export function conditionsAround(place: Place, relation: Relation): Around[] | undefined {
  const o = own(place, relation);
  if (!o) return undefined;
  const { names } = namesOf(place, o.found);
  return o.spot.ifs.map(({ op }) => ({ id: op.id, fields: fieldNames(targetsOf(o.found, all(op)), names), single: !op.elseIf?.length && !op.else?.length }));
}

/** A condition to change or, without one, a new one around the rule itself. */
export function conditionAt(place: Place, relation: Relation, condition?: string): ConditionAt | { refused: string } {
  const o = own(place, relation), op = condition === undefined ? undefined : o?.spot.ifs.find(s => s.op.id === condition)?.op;
  if (!o || (condition !== undefined && !op)) return { refused: 'This rule belongs to a reused mapping. Open that mapping to change it' };
  const tests = op ? [op.if, ...(op.elseIf ?? []).map(b => b.if)].map(testOf) : [emptyTest()];
  if (tests.some(t => !t)) return { refused: 'This sort of test cannot be changed here' };
  const { schemas, names } = namesOf(place, o.found), list = listOfRule(o.found, relation), fills = (ops: Operation[] = []) => fieldNames(targetsOf(o.found, ops), names);
  return { key: relation.target, relation, condition, list, names, readable: readableAt(place, o.found, list, schemas, names), fields: fieldNames(targetsOf(o.found, op ? all(op) : [o.spot.op]), names), fills: op ? branchesOf(op).map(b => fills(b.then)) : [], otherwise: fills(op?.else), draft: { description: op?.description ?? '', cases: (tests as TestDraft[]).map((test, was) => ({ was, test })) } };
}

/** What it means for the fields when the rules of a case go. */
function lost(found: Found, gone: Operation[], left: Operation[], names: ReadonlyMap<string, string>): FileEdit['question'] {
  const still = targetsOf(found, left), [fewer, none] = [true, false].map(some => fieldNames(targetsOf(found, gone).filter(t => still.some(s => starts(s, t) || starts(t, s)) === some), names));
  const items = [...fewer.map(f => `${f}: filled in fewer cases`), ...none.map(f => `${f}: no longer filled by this condition`)];
  return items.length ? { text: 'The rules of a removed case go with it. This is what changes:', items, answer: 'Remove them' } : undefined;
}

/** Puts operations where another one is. */
function replace(text: string, at: JSONPath, operations: unknown[]): string {
  const list = at.slice(0, -1), i = at.at(-1) as number;
  operations.forEach((op, n) => { text = append(text, list, op, i + n); });
  return cut(text, at);
}

/** A question comes first when the rules of a case go with it. */
export function writeCondition(place: Place, at: ConditionAt, d: ConditionDraft): Written & { question?: FileEdit['question'] } {
  const o = own(place, at.relation), old = at.condition === undefined ? undefined : o?.spot.ifs.find(s => s.op.id === at.condition);
  if (!o || (at.condition !== undefined && !old)) return { refused: 'This condition is not there any more' };
  const { found, spot } = o, { path, mapping } = found, before = place.project.files.get(path)!.text!, field = at.fields[0] ?? 'the item', operation = at.relation.operations.at(-1);
  const edit = (label: string, text: string): Edit => ({ path, mapping: mapping.id, operation, label, text });
  try {
    if (!old) {
      const description = d.description.trim();
      return checked(place, at, edit(`new condition for ${field}`, replace(before, spot.at, [{ id: freeId(place.project, path, `${field} condition`), ...description && { description }, if: conditionOf(d.cases[0].test), then: [spot.op] }])));
    }
    // The form has a test for each branch that was there when it was opened.
    if (JSON.stringify([old.op.if, ...(old.op.elseIf ?? []).map(b => b.if)].map(testOf)) !== JSON.stringify(at.draft.cases.map(c => c.test))) return { refused: 'This condition was changed after the form was opened. Cancel, and open it again' };
    let text = before;
    const { op } = old, description = d.description === op.description ? d.description : d.description.trim();
    const branches = branchesOf(op), order = d.cases.map(c => c.was), gone = branches.filter((_, i) => !order.includes(i)), left = [...order.map(i => branches[i].then), op.else ?? []].flat();
    if (!order.length) refuse('A condition needs at least one test');
    // What the application does not know about a case would stay behind when the case moves.
    if (branches.some((b, i) => order[i] !== i && Object.keys(b).some(k => k !== 'if' && k !== 'then'))) refuse('A case of this condition has something that the application does not know, so its place can only be changed in the file');
    const question = lost(found, gone.flatMap(b => b.then), left, namesOf(place, found).names);
    if (gone.length && !left.length) return { ...checked(place, at, { ...edit(`removing the condition for ${field}`, cut(before, cutOf(old).at)), operation: undefined }), question };
    d.cases.forEach(({ was, test }, i) => {
      const branch = branches[was], next = conditionOf(test, branch.if), where = [...old.at, ...i ? ['elseIf', i - 1] : []];
      // A test of another sort takes the place of the old one as a whole.
      const alike = was === i && Object.keys(next)[0] === Object.keys(branch.if)[0];
      text = alike ? update(text, [...where, 'if'], branch.if, next) : put(text, where, 'if', next, []);
      if (was !== i) text = put(text, where, 'then', branch.then, []);
    });
    if (order.length === 1 && op.elseIf?.length) text = cut(text, [...old.at, 'elseIf']);
    else for (let i = branches.length - 1; i >= order.length; i--) text = cut(text, [...old.at, 'elseIf', i - 1]);
    if (description !== (op.description ?? '')) text = description ? put(text, old.at, 'description', description, ['id', 'description']) : cut(text, [...old.at, 'description']);
    const stays = left.some(function has(o: Operation): boolean { return o.id === operation || all(o).some(has); });
    return { ...checked(place, at, { ...edit(`changing the condition for ${field}`, text), operation: stays ? operation : undefined }), question };
  } catch (e) {
    if (e instanceof Refusal) return { refused: e.message };
    throw e;
  }
}

/** Takes a condition away. "keep" leaves its rules, which then always apply; that is possible with one branch only. */
export function removeCondition(place: Place, relation: Relation, condition: string, keep: boolean): Written {
  const o = own(place, relation), old = o?.spot.ifs.find(s => s.op.id === condition);
  if (!o || !old) return { refused: 'This condition is not there any more' };
  const { found, spot } = o, text = place.project.files.get(found.path)!.text!, { names } = namesOf(place, found), [field] = fieldNames(targetsOf(found, all(old.op)), names);
  if (keep && (old.op.elseIf?.length || old.op.else?.length)) return { refused: 'Its rules cannot all apply always' };
  // Without rules, the conditions around it that have nothing else go too.
  let at = old;
  if (!keep) for (const outer of o.spot.ifs.slice(0, o.spot.ifs.indexOf(old)).reverse()) { if (all(outer.op).length > 1) break; at = outer; }
  return checked(place, { names }, { path: found.path, mapping: found.mapping.id, operation: keep ? spot.op.id : undefined, label: `removing the condition for ${field}`, text: keep ? replace(text, old.at, old.op.then!) : cut(text, at.at) });
}
