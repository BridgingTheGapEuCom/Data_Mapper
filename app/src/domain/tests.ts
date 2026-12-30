import { refuse } from './change';
import type { Condition, Operand } from './formats';

// The test of a condition while it is being written. It becomes a condition of the format only when all of it is there.

export const comparisons: Record<string, string> = { equals: 'is equal to', notEquals: 'is not equal to', greaterThan: 'is more than', greaterThanOrEqual: 'is at least', lessThan: 'is less than', lessThanOrEqual: 'is at most' };
/** Every sort of test, in the order in which they are offered. */
export const testNames: Record<string, string> = { ...comparisons, exists: 'is there', notExists: 'is not there', instruction: 'In words', and: 'All of these', or: 'Any of these' };
export const isGroup = (test: string) => test === 'and' || test === 'or';

export interface TestDraft {
  test: string;
  /** The two values of a comparison. A test whether something is there uses only the first. */
  left?: Operand;
  right?: Operand;
  /** The tests of a group. */
  all: TestDraft[];
  text: string;
  about: { name: string; value?: Operand }[];
}
export const emptyTest = (test = 'equals'): TestDraft => ({ test, all: isGroup(test) ? [emptyTest(), emptyTest()] : [], text: '', about: [] });

/** The draft of a condition that is there, or nothing when the editor cannot show all of it. */
export function testOf(c: Condition | undefined): TestDraft | undefined {
  const [[test, args] = ['', undefined], ...more] = Object.entries(c ?? {}), base: TestDraft = { test, all: [], text: '', about: [] };
  if (test === 'instruction' || test === 'inputs') {
    const { instruction, inputs, ...rest } = c as { instruction?: unknown; inputs?: Record<string, Operand | Operand[]> }, about = Object.entries(inputs ?? {});
    return typeof instruction !== 'string' || Object.keys(rest).length || about.some(([, v]) => Array.isArray(v) || v.collect) ? undefined : { ...base, test: 'instruction', text: instruction, about: about.map(([name, value]) => ({ name, value: value as Operand })) };
  }
  if (more.length) return undefined;
  if (isGroup(test)) {
    const all = Array.isArray(args) ? args.map(testOf) : [];
    return all.length && all.every(t => t !== undefined) ? { ...base, all } : undefined;
  }
  if (test === 'exists' || test === 'notExists') return args ? { ...base, left: args as Operand } : undefined;
  return Object.hasOwn(comparisons, test) && Array.isArray(args) && args.length === 2 ? { ...base, left: args[0], right: args[1] } : undefined;
}

/** What a rule in words is about, by name. */
export function namedInputs(about: TestDraft['about']): Record<string, Operand> {
  const names = about.map(a => a.name.trim());
  if (names.some(n => !n)) refuse('Give each value a name, so that the text can mention it');
  if (new Set(names).size < names.length) refuse('Two values have the same name');
  return Object.fromEntries(about.map((a, i) => [names[i], a.value ?? refuse(`Choose what "${names[i]}" is`)]));
}

export function conditionOf(t: TestDraft, old?: Condition): Condition {
  if (t.test === 'instruction') {
    if (!t.text.trim()) refuse('Write the test in words');
    return { instruction: t.text === old?.instruction ? t.text : t.text.trim(), ...(t.about.length || old?.inputs !== undefined) && { inputs: namedInputs(t.about) } };
  }
  if (isGroup(t.test)) return t.all.length > 1 ? { [t.test]: t.all.map((x, i) => conditionOf(x, (old?.[t.test] as Condition[] | undefined)?.[i])) } : refuse(`"${testNames[t.test]}" needs at least two tests`);
  const left = t.left ?? refuse('Choose the field that is tested');
  return t.test === 'exists' || t.test === 'notExists' ? { [t.test]: left } : { [t.test]: [left, t.right ?? refuse('Choose or write the value to compare with')] };
}
