import type { Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import type { Calculation, Condition, LetValue, Mapping, Operand, Operation } from './formats';

// What an operation says, in words and with the names of fields instead of their IDs. Nothing is evaluated.

export interface Fact { label: string; text: string }

export interface Description {
  title: string;
  about?: string;
  facts: Fact[];
  /** The conditions under which it applies, from the outside in. */
  when: string[];
  /** The loops and reused mappings around it. */
  /** The loops and reused mappings around it, from the outside in. */
  around: { id: string; text: string }[];
  /** The "let" values that it reads, with their own definition. */
  values: Fact[];
  source: Operation;
}

export type Names = ReadonlyMap<string, string>;
const path = (ids: string[] | undefined, names: Names) => (ids ?? []).map(id => names.get(id) ?? id).join(' / ');
const operand = (o: Operand | undefined, names: Names): string => !o ? '' : o.collect ? `${operand(o.collect, names)} of each ${o.as} in ${operand({ from: o.from, path: o.path }, names)}` : 'literal' in o ? JSON.stringify(o.literal) : [o.from, path(o.path, names)].filter(Boolean).join(' / ');

const signs: Record<string, string> = { equals: '=', notEquals: '≠', greaterThan: '>', greaterThanOrEqual: '≥', lessThan: '<', lessThanOrEqual: '≤' };
export function conditionText(c: Condition | undefined, names: Names, show = (o: Operand) => operand(o, names)): string {
  if (typeof c?.instruction === 'string') return `"${c.instruction}"`;
  const [test, args] = Object.entries(c ?? {})[0] ?? [];
  if (test === 'and' || test === 'or') return (args as Condition[]).map(x => ('and' in x || 'or' in x) ? `(${conditionText(x, names, show)})` : conditionText(x, names, show)).join(` ${test} `);
  if (test === 'exists' || test === 'notExists') return `${show(args as Operand)} ${test === 'exists' ? 'exists' : 'does not exist'}`;
  if (test && signs[test] && Array.isArray(args)) return `${show(args[0])} ${signs[test]} ${show(args[1])}`;
  return JSON.stringify(c);
}

const words: Record<string, string> = { onNoMatch: 'If nothing matches', onMultiple: 'If several match', onInvalid: 'If the value is invalid', onOutOfRange: 'If the position does not exist', when: 'Used when', what: 'Generates', table: 'Table', format: 'Format', pattern: 'Pattern' };
export const cases: Record<string, string> = { missing: 'missing', null: 'null', emptyString: 'an empty text', emptyList: 'an empty list' };
const text = (v: unknown): string => typeof v === 'string' ? cases[v] ?? v : Array.isArray(v) && v.every(x => typeof x !== 'object') ? v.map(text).join(', ') : v && typeof v === 'object' && Object.values(v).every(x => typeof x !== 'object') ? Object.entries(v).map(([a, b]) => `${a} → ${b}`).join(', ') : JSON.stringify(v);

/** The text of an expression in FEEL. */
export const feelOf = (x: unknown) => { if (typeof x === 'string') return x; const { language, text } = (x ?? {}) as { language?: unknown; text?: unknown }; return language === 'feel' && typeof text === 'string' ? text : undefined; };

function calculation(c: Calculation, names: Names): Fact[] {
  const { function: _f, instruction, expression, literal, inputs, as, where, each, by, let: inner, ...rest } = c;
  const facts: Fact[] = [];
  if (instruction !== undefined) facts.push({ label: 'Rule', text: instruction });
  if (expression !== undefined) facts.push({ label: 'Calculation', text: feelOf(expression) ?? text(expression) });
  if ('literal' in c) facts.push({ label: 'Value', text: JSON.stringify(literal) });
  for (const [name, o] of Object.entries(inputs ?? {})) facts.push({ label: name, text: [o].flat().map(x => operand(x, names)).join(', ') });
  if (as !== undefined && where) facts.push({ label: 'Where', text: conditionText(where, names) });
  for (const e of each ?? []) facts.push({ label: `Each ${e.as}`, text: `in ${operand(e.source, names)}${e.keepEmpty ? ', also when it is empty' : ''}` });
  for (const b of by ?? []) facts.push({ label: `By ${b.name}`, text: operand(b.value, names) });
  for (const l of inner ?? []) facts.push({ label: l.name, text: letText(l, names) });
  for (const [k, v] of Object.entries(rest)) if (!['target', 'name', 'description', 'keepEmpty'].includes(k)) facts.push({ label: words[k] ?? k, text: text(v) });
  return facts;
}
/** A named value in one line. */
export const letText = (l: LetValue, names: Names) => [l.function ?? 'rule', ...calculation(l, names).map(f => `${f.label}: ${f.text}`)].join('; ');

function title(op: Operation, others: Mapping[]): string {
  if (op.map) return op.map.fields ? 'Copy fields' : 'Copy';
  if (op.forEach) return `For each ${op.forEach.as}`;
  if (op.use) return `Reuse "${others.find(m => m.id === op.use!.mapping)?.name ?? op.use.mapping}"`;
  if (op.if) return 'Condition';
  const t = op.transform;
  return !t ? 'Unknown operation' : 'literal' in t ? 'Fixed value' : t.instruction !== undefined ? 'Rule in words' : t.expression !== undefined ? 'Calculation' : `Function ${t.function}`;
}

/** One operation on the way to another. For an "if", "at" is the branch that is taken; the last one is "else". */
export interface Step { op: Operation; branches?: Condition[]; at?: number }

/** The operations of a relationship from the outside in, and the "let" values that the last one can read. */
export function trail(operations: string[], mapping: Mapping, others: Mapping[]): { steps: Step[]; lets: LetValue[] } | undefined {
  let lets = [...mapping.let ?? []], list = mapping.operations;
  const steps: Step[] = [];
  for (const [n, id] of operations.entries()) {
    const op = list.find(o => o.id === id), next = operations[n + 1];
    if (!op) return undefined;
    if (op.if) {
      const all = [{ if: op.if, then: op.then ?? [] }, ...op.elseIf ?? []], found = all.findIndex(b => b.then.some(o => o.id === next));
      steps.push({ op, branches: all.map(b => b.if), at: found < 0 ? all.length : found });
      list = found < 0 ? op.else ?? [] : all[found].then;
      continue;
    }
    steps.push({ op });
    if (next === undefined) break;
    if (op.forEach) {
      lets = [...lets, ...op.forEach.let ?? []];
      list = op.forEach.operations;
    } else if (op.use) {
      // A reused mapping knows only its own inputs and values.
      const used = others.find(m => m.id === op.use!.mapping);
      lets = [...used?.let ?? []];
      list = used?.operations ?? [];
    }
  }
  return steps.length ? { steps, lets } : undefined;
}

/** What an operation reads itself, without the operations inside it. */
export const reads = (op: Operation): unknown => op.forEach ? op.forEach.source : op.if ?? op.map ?? op.transform ?? op.use;
export const letsIn = (read: unknown, lets: LetValue[]) => { const text = JSON.stringify(read); return lets.filter(l => text.includes(`"from":"${l.name}"`) || text.includes(`"from":"${l.name}.`)); };

/** Describes the last operation of a relationship. "others" are the mappings of the same file. */
export function describe(operations: string[], mapping: Mapping, others: Mapping[], names: Names): Description | undefined {
  const way = trail(operations, mapping, others);
  if (!way) return undefined;
  const found = way.steps.at(-1)!.op, outer = way.steps.slice(0, -1);
  // Later branches apply only when the earlier ones do not.
  const when = outer.filter(s => s.branches).map(s => [
    ...s.branches!.slice(0, s.at).map(b => `not (${conditionText(b, names)})`), ...s.at! < s.branches!.length ? [conditionText(s.branches![s.at!], names)] : [],
  ].join(' and '));
  const around = outer.filter(s => !s.branches).map(({ op }) => ({ id: op.id, text: op.forEach ? `For each ${op.forEach.as} in ${operand(op.forEach.source, names)}` : title(op, others) }));
  const facts = found.transform ? calculation(found.transform, names)
    : found.use ? Object.entries(found.use.inputs).map(([label, o]) => ({ label, text: operand(o, names) }))
    : found.map && 'literal' in found.map.source ? [{ label: 'Value', text: JSON.stringify(found.map.source.literal) }] : [];
  const values = letsIn([reads(found), outer.map(s => s.branches)], way.lets).map(l => ({ label: l.name, text: letText(l, names) }));
  return { title: title(found, others), about: found.description, facts, when, around, values, source: found };
}

/** A finding for people: the names of fields and mappings instead of IDs, without the ID it starts with. */
export function findingText(f: Finding, names: Names): string {
  const start = f.at.id && f.message.startsWith(`${f.at.id}: `) ? f.message.slice(f.at.id.length + 2) : f.message;
  const named = start.replace(/ \[\w+\]/, '').replace(/[A-Za-z_][\w-]*(\/[A-Za-z_][\w-]*)*/g, word => {
    const ids = word.split('/');
    return ids.every(id => names.has(id)) ? ids.map(id => names.get(id)).join(' / ') : word;
  });
  return named.charAt(0).toUpperCase() + named.slice(1);
}
