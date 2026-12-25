import type { JSONPath } from 'jsonc-parser';
import { Refusal } from './change';
import type { Relation } from './connections';
import { freeId, goalOf, operationsAt, spotOf, type Edit, type Found, type Place, type Spot } from './edit';
import type { Operation } from './formats';
import { append, cut, put, update } from './json';
import { folderOf, Schemas } from './project';
import { checked, fieldNames, listOfRule, readableAt, targetsOf, type Reading, type Written } from './ruleEdit';
import { conditionOf, emptyTest, testOf, type TestDraft } from './tests';

// The conditions around a rule: their tests, a new one, or taking one away. The rules in the branches do not change.

export interface ConditionDraft { description: string; tests: TestDraft[] }
export interface ConditionAt extends Reading {
  /** The rule from which it was opened. */
  relation: Relation;
  /** A condition that is there; otherwise the rule gets a new one. */
  condition?: string;
  /** The fields that it decides about. */
  fields: string[];
  otherwise: boolean;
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
  const { schemas, names } = namesOf(place, o.found), list = listOfRule(o.found, relation);
  return { key: relation.target, relation, condition, list, names, readable: readableAt(place, o.found, list, schemas, names), fields: fieldNames(targetsOf(o.found, op ? all(op) : [o.spot.op]), names), otherwise: Boolean(op?.else?.length), draft: { description: op?.description ?? '', tests: tests as TestDraft[] } };
}

/** Puts operations where another one is. */
function replace(text: string, at: JSONPath, operations: unknown[]): string {
  const list = at.slice(0, -1), i = at.at(-1) as number;
  operations.forEach((op, n) => { text = append(text, list, op, i + n); });
  return cut(text, at);
}

export function writeCondition(place: Place, at: ConditionAt, d: ConditionDraft): Written {
  const o = own(place, at.relation), old = at.condition === undefined ? undefined : o?.spot.ifs.find(s => s.op.id === at.condition);
  if (!o || (at.condition !== undefined && !old)) return { refused: 'This condition is not there any more' };
  const { found, spot } = o, { path, mapping } = found, before = place.project.files.get(path)!.text!, field = at.fields[0] ?? 'the item', operation = at.relation.operations.at(-1);
  const edit = (label: string, text: string): Edit => ({ path, mapping: mapping.id, operation, label, text });
  try {
    if (!old) {
      const description = d.description.trim();
      return checked(place, at, edit(`new condition for ${field}`, replace(before, spot.at, [{ id: freeId(place.project, path, `${field} condition`), ...description && { description }, if: conditionOf(d.tests[0]), then: [spot.op] }])));
    }
    // The form has a test for each branch that was there when it was opened.
    if (JSON.stringify([old.op.if, ...(old.op.elseIf ?? []).map(b => b.if)].map(testOf)) !== JSON.stringify(at.draft.tests)) return { refused: 'This condition was changed after the form was opened. Cancel, and open it again' };
    let text = before;
    const { op } = old, description = d.description === op.description ? d.description : d.description.trim();
    d.tests.forEach((t, i) => {
      const branch = i ? op.elseIf![i - 1] : op, next = conditionOf(t, branch.if);
      // A test of another sort takes the place of the old one as a whole.
      const where = [...old.at, ...i ? ['elseIf', i - 1] : []], alike = Object.keys(next)[0] === Object.keys(branch.if!)[0];
      text = alike ? update(text, [...where, 'if'], branch.if, next) : put(text, where, 'if', next, []);
    });
    if (description !== (op.description ?? '')) text = description ? put(text, old.at, 'description', description, ['id', 'description']) : cut(text, [...old.at, 'description']);
    return checked(place, at, edit(`changing the condition for ${field}`, text));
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
