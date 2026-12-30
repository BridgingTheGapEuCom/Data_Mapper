import type { Relation } from './connections';
import { cases, conditionText, letsIn, reads, trail, type Names } from './describe';
import type { Calculation, Mapping, Operand, Operation } from './formats';
import type { TreeNode } from './tree';

// The Mapping column: how a target field is filled, in a few words. It says only what the mapping says, with the names
// that the mapping uses. A structural operation is described at its own target, not again at every field inside it.

/** What sort of operation a text is about. */
export type Sign = 'copy' | 'value' | 'function' | 'words' | 'branch' | 'loop' | 'reuse' | 'whole' | 'mapping' | 'omitted' | 'up';

export interface Cell {
  text: string;
  sign?: Sign;
  /** Where the named values begin in the text. */
  aside?: number;
  /** The operations behind the text. Without them, "title" is the heading of the full text. */
  relations: Relation[];
  title?: string;
  /** Nothing of its own: the field is filled with what contains it, or not at all. */
  quiet?: boolean;
}

/** A mapping with the other mappings of its file. */
export interface Found { mapping: Mapping; others: Mapping[] }

const literal = (v: unknown) => JSON.stringify(v);
const isOperand = (v: unknown): v is Operand => Boolean(v && typeof v === 'object' && ('from' in v || 'literal' in v));

/** "order.customer.name". Inside a "find" or "filter", the name of the item itself is left out. */
const source = (names: Names, item?: string) => (o: Operand): string => {
  if (o.collect) return `${source(names, o.as)(o.collect)} of each ${source(names, item)({ from: o.from, path: o.path })}`;
  if ('literal' in o) return literal(o.literal);
  const path = (o.path ?? []).map(id => names.get(id) ?? id), from = o.from ?? '';
  const start = item !== undefined && (from === item || from.startsWith(`${item}.`)) && (path.length || from !== item) ? from.slice(item.length + 1) : from;
  return [start, ...path].filter(Boolean).join('.');
};

const otherwise = (v: unknown) => v === undefined ? '' : isOperand(v) ? `; else ${literal(v.literal)}` : `; else ${typeof v === 'string' ? cases[v] ?? v : literal(v)}`;

function calculation(c: Calculation, names: Names): string {
  const show = source(names);
  if (c.instruction !== undefined) return `“${c.instruction}”`;
  if (c.expression !== undefined) return `expression ${typeof c.expression === 'string' ? c.expression : literal(c.expression)}`;
  if ('literal' in c) return literal(c.literal);
  const { function: name, inputs = {}, as, where, each, by, let: _, ...options } = c as Calculation & Record<string, unknown>;
  // The main input needs no name.
  const args = Object.entries(inputs).map(([k, o]) => `${['value', 'values', 'items', 'index', 'separator', 'fallback'].includes(k) ? '' : `${k}: `}${[o].flat().map(show).join(', ')}`).join(', ');
  switch (name) {
    case 'find': case 'filter': return `${name}(${args}, ${conditionText(where, names, source(names, as))}${otherwise(options.onNoMatch)})`;
    case 'lookup': return `lookup(${args}: ${Object.entries(options.table ?? {}).map(([a, b]) => `${a} → ${b}`).join(', ')}${otherwise(options.onNoMatch)})`;
    case 'default': return `default(${args})${options.when ? ` when ${[options.when].flat().map(w => cases[w as string] ?? w).join(', ')}` : ''}`;
    case 'generate': return `generate(${options.what})`;
    case 'group': return `group(${args} by ${(by ?? []).map(b => b.name).join(', ')})`;
    case 'flatten': return `flatten(${(each ?? []).map(e => `${show(e.source)} as ${e.as}`).join(', ')})`;
  }
  const more = Object.entries(options).filter(([k]) => !k.startsWith('on') && !['target', 'name', 'description'].includes(k)).map(([k, v]) => `${k}: ${literal(v)}`);
  return `${name}(${[args, ...more].filter(Boolean).join(', ')})`;
}

function operation(op: Operation, r: Relation, others: Mapping[], names: Names): string {
  const show = source(names);
  if (op.map) {
    // A copy of several fields: the pair that ends at this target.
    const { source: from, target = [], fields } = op.map;
    const pair = fields?.filter(f => r.target.endsWith(`/${[...target, ...f.target].join('/')}`)).sort((a, b) => b.target.length - a.target.length)[0];
    return 'literal' in from ? `= ${literal(from.literal)}` : `← ${show({ ...from, path: [...from.path ?? [], ...pair?.source ?? []] })}`;
  }
  if (op.transform) return 'literal' in op.transform ? `= ${literal(op.transform.literal)}` : calculation(op.transform, names);
  if (op.forEach) return `for each ${show(op.forEach.source)} as ${op.forEach.as}`;
  if (op.use) return `use "${others.find(m => m.id === op.use!.mapping)?.name ?? op.use.mapping}" (${Object.entries(op.use.inputs).map(([k, o]) => `${k}: ${show(o)}`).join(', ')})`;
  return 'unknown operation';
}

interface Entry { relation: Relation; text: string; choices: { id: string; tests: string[]; at: number }[] }

/** All branches of an "if" in their order. "gap" stands for those that have no entry. */
function branches(entries: Entry[], gap: string, depth = 0): string {
  const out = entries.filter(e => !e.choices[depth]).map(e => e.text);
  for (const inside of Map.groupBy(entries.filter(e => e.choices[depth]), e => e.choices[depth].id).values()) {
    const { tests } = inside[0].choices[depth], last = Math.max(...inside.map(e => e.choices[depth].at));
    out.push(Array.from({ length: last + 1 }, (_, i) => {
      const here = inside.filter(e => e.choices[depth].at === i), nested = here.some(e => e.choices[depth + 1]), text = here.length ? branches(here, gap, depth + 1) : gap;
      const c = test({ id: '', tests, at: i });
      return `${`${c.word} ${c.test}`.trim()} → ${nested ? `(${text})` : text.replace(/^[←=] /, '')}`;
    }).join('; '));
  }
  return out.join('; ');
}

const test = ({ tests, at }: Entry['choices'][number]) => at === tests.length ? { word: 'else', test: '' } : { word: at ? 'else if' : 'if', test: tests[at] };

/** One operation of each branch of a condition. For a condition inside another one, "word" starts with the outer one. */
export interface Branch { relation: Relation; word: string; test: string; text: string }

/** The branches, when these operations are the alternatives of one "if" for one target: only one of them is used. */
export function branchesOf(relations: Relation[], find: (mapping: string) => Found | undefined, names: Names): Branch[] | undefined {
  if (relations.length < 2 || relations.some(r => r.target !== relations[0].target)) return undefined;
  const { entries } = read(relations, find, names), outer = entries[0]?.choices[0]?.id;
  if (!outer || entries.length < relations.length || entries.some(e => e.choices[0]?.id !== outer)) return undefined;
  if (new Set(entries.map(e => JSON.stringify(e.choices))).size < entries.length) return undefined;
  return entries.sort((a, b) => { const i = a.choices.findIndex((c, n) => c.at !== b.choices[n]?.at); return i < 0 ? 0 : a.choices[i].at - (b.choices[i]?.at ?? -1); }).map(({ relation, text, choices }) => {
    const all = choices.map(test), last = all.pop()!;
    return { relation, word: [...all.map(c => `${c.word} ${c.test}`.trim()), last.word].join(', '), test: last.test, text: text.replace(/^[←=] /, '') };
  });
}

/** The text for all operations that fill one target. For only some of them, "gap" says that there is more. */
export function mappingText(relations: Relation[], find: (mapping: string) => Found | undefined, names: Names, gap = 'not filled'): string {
  const { main, where } = say(relations, find, names, gap);
  return main + where;
}

/** The sort of one operation, without the conditions around it. */
export const signOf = (relation: Relation, find: (mapping: string) => Found | undefined, names: Names): Sign | undefined => read([relation], find, names).entries.map(signOfEntry)[0];
function signOfEntry({ relation: { kind }, text }: Entry): Sign {
  if (kind === 'forEach') return 'loop';
  if (kind === 'use') return 'reuse';
  if (kind === 'unchanged') return 'whole';
  return text.startsWith('= ') ? 'value' : text.startsWith('“') ? 'words' : kind === 'map' ? 'copy' : 'function';
}

function say(relations: Relation[], find: (mapping: string) => Found | undefined, names: Names, gap = 'not filled'): { main: string; where: string; sign?: Sign } {
  const { entries, values } = read(relations, find, names), first = entries.find(e => !e.choices.length);
  return {
    main: branches(entries, gap), sign: first ? signOfEntry(first) : entries.length ? 'branch' : undefined,
    where: values.size ? `, where ${[...values].map(([name, text]) => `${name} = ${text}`).join(', ')}` : '',
  };
}

function read(relations: Relation[], find: (mapping: string) => Found | undefined, names: Names): { entries: Entry[]; values: Map<string, string> } {
  const values = new Map<string, string>();
  const entries = relations.flatMap((r): Entry[] => {
    if (r.kind === 'unchanged') {
      const [call, part] = r.sources[0].key.split('/');
      return [{ relation: r, text: `← ${names.get(call) ?? call} ${names.get(part) ?? part}, unchanged`, choices: [] }];
    }
    const found = find(r.mapping ?? ''), way = found && trail(r.operations, found.mapping, found.others);
    if (!way) return [];
    const op = way.steps.at(-1)!.op;
    // A condition around a loop or a reused mapping is said there, not again at the fields inside.
    const start = way.steps.findLastIndex((s, i) => i < way.steps.length - 1 && Boolean(s.op.forEach || s.op.use?.target?.length));
    const around = way.steps.slice(start + 1, -1).filter(s => s.branches);
    for (const l of letsIn([reads(op), around.map(s => s.branches)], way.lets)) values.set(l.name, calculation(l, names));
    return [{ relation: r, text: operation(op, r, found.others, names), choices: around.map(s => ({ id: s.op.id, tests: s.branches!.map(b => conditionText(b, names, source(names))), at: s.at! })) }];
  });
  return { entries, values };
}

/** The targets that a mapping leaves empty on purpose, with the reason. */
export function omissions({ mapping, others }: Found, part: string): Map<string, string> {
  const out = new Map<string, string>();
  const add = (list: Mapping['notMapped'], base: string) => list?.forEach(n => out.set([base, ...n.target].join('/'), n.reason));
  const visit = (list: Operation[], base: string, used: string[]) => {
    for (const op of list) {
      if (op.forEach) {
        const at = [base, ...op.forEach.target].join('/');
        add(op.forEach.notMapped, at);
        visit(op.forEach.operations, at, used);
      } else if (op.use) enter(others.find(m => m.id === op.use!.mapping), [base, ...op.use.target ?? []].join('/'), used);
      else if (op.if) for (const b of [op.then, ...(op.elseIf ?? []).map(x => x.then), op.else]) visit(b ?? [], base, used);
    }
  };
  const enter = (m: Mapping | undefined, base: string, used: string[]) => {
    if (!m || used.includes(m.id)) return;
    add(m.notMapped, base);
    visit(m.operations, base, [...used, m.id]);
  };
  enter(mapping, part, []);
  return out;
}

export interface Filled {
  relations: Relation[];
  find: (mapping: string) => Found | undefined;
  names: Names;
  omitted: ReadonlyMap<string, string>;
  /** The parts that a mapping fills, and what is said about the whole part. */
  parts: ReadonlyMap<string, string>;
}

/** What the Mapping column shows for a row. Each text is made once. */
export function mappingCells({ relations, find, names, omitted, parts }: Filled): (node: TreeNode) => Cell | undefined {
  const byTarget = Map.groupBy(relations, r => r.target), known = new Map<string, Cell | undefined>();
  const outer = (key: string) => key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : undefined;
  const partOf = (key: string) => [...parts.keys()].find(p => key === p || key.startsWith(`${p}/`));
  const touched = (key: string) => [...byTarget.keys(), ...omitted.keys()].some(k => k === key || k.startsWith(`${key}/`));
  function make(node: TreeNode): Cell | undefined {
    const { key } = node, own = byTarget.get(key), reason = omitted.get(key), about = parts.get(key);
    if (own) {
      const whole = own.some(r => r.kind === 'map') && node.children ? ` (whole ${node.detail?.startsWith('list') ? 'list' : 'object'})` : '';
      const { main, where, sign } = say(own, find, names), text = main + where + whole;
      return about ? { text: `${about}; ${text}`, sign: 'mapping', relations: own } : { text, sign, aside: where && !whole ? main.length : undefined, relations: own };
    }
    if (reason !== undefined) return { text: `left out: ${reason}`, sign: 'omitted', title: 'Left out on purpose', relations: [] };
    if (about) return { text: about, sign: 'mapping', title: 'Mapping', relations: [] };
    if (node.kind !== 'field') return undefined;
    for (let up = outer(key); up; up = outer(up)) {
      const filled = byTarget.get(up)?.filter(r => r.kind !== 'forEach' && r.kind !== 'use') ?? [];
      if (filled.length || omitted.has(up)) return { text: `↑ ${omitted.has(up) ? 'left out' : 'filled'} with ${names.get(up.slice(up.lastIndexOf('/') + 1)) ?? 'the whole part'}`, sign: 'up', title: 'Left out on purpose', relations: filled, quiet: true };
    }
    if (!partOf(key) || touched(key)) return undefined;
    // Said once, at the outermost field that nothing fills.
    const up = key.slice(0, key.lastIndexOf('/'));
    return parts.has(up) || touched(up) ? { text: 'not mapped', relations: [], quiet: true } : undefined;
  }
  return node => {
    if (!known.has(node.key)) known.set(node.key, make(node));
    return known.get(node.key);
  };
}
