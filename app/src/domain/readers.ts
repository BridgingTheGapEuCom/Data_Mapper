import type { JSONPath } from 'jsonc-parser';
import type { Calculation, Condition, LetValue, Mapping, Operand, Operation } from './formats';

// Which places of a mapping read which name. A name is given by an input, by a named value, by a loop, or inside a value that makes
// rows or groups: "pick.order" reads the name "order" of the rows behind "pick". Only names are followed; nothing is run.

/** What a name stands for: a list, or a row with names of its own. Everything else is unknown here. */
type Shape = { items: Shape } | { row: Names } | undefined;
type Names = Record<string, { by?: string; shape: Shape }>;
export interface Reader { /** The object with "from". */ at: JSONPath; from: string; /** For each part of the name, where that name is given. */ by: (string | undefined)[] }

/** Where a name is given, as a key. */
export const givenAt = (at: JSONPath) => at.join('/');
const inner = (s: Shape) => s && 'items' in s ? s.items : undefined;

export function readersOf(mapping: Mapping, at: JSONPath): Reader[] {
  const out: Reader[] = [];
  function read(o: Operand | undefined, names: Names, at: JSONPath): Shape {
    if (typeof o?.from !== 'string') return undefined;
    let now: Names | undefined = names, shape: Shape;
    const by = o.from.split('.').map(part => {
      const found: Names[string] | undefined = now && Object.hasOwn(now, part) ? now[part] : undefined;
      shape = found?.shape;
      now = shape && 'row' in shape ? shape.row : undefined;
      return found?.by;
    });
    out.push({ at, from: o.from, by });
    return o.path?.length ? undefined : shape;
  }
  /** Also what is collected from each item of a list. */
  function value(o: Operand | undefined, names: Names, at: JSONPath): Shape {
    const shape = read(o, names, at);
    if (!o?.collect) return shape;
    value(o.collect, { ...names, [o.as ?? '']: { shape: inner(shape) } }, [...at, 'collect']);
    return undefined;
  }
  const inputs = (all: Calculation['inputs'], names: Names, at: JSONPath) => Object.fromEntries(Object.entries(all ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.map((o, i) => value(o, names, [...at, k, i]))[0] : value(v, names, [...at, k])]));
  function condition(c: Condition | undefined, names: Names, at: JSONPath): void {
    if (typeof c?.instruction === 'string') return void inputs(c.inputs as Calculation['inputs'], names, [...at, 'inputs']);
    for (const [test, args] of Object.entries(c ?? {})) {
      if (test === 'and' || test === 'or') (args as Condition[]).forEach((x, i) => condition(x, names, [...at, test, i]));
      else if (Array.isArray(args)) args.forEach((o, i) => read(o as Operand, names, [...at, test, i]));
      else read(args as Operand, names, [...at, test]);
    }
  }
  function calculation(c: Calculation, names: Names, at: JSONPath): Shape {
    const read1 = inputs(c.inputs, names, [...at, 'inputs']), items = read1.items, within = { ...names, [c.as ?? '']: { shape: inner(items) } };
    if (c.where) condition(c.where, within, [...at, 'where']);
    switch (c.function) {
      case 'find': case 'itemAt': return inner(items);
      case 'filter': return items;
      case 'default': return read1.value;
      case 'flatten': {
        let now = names;
        const row: Names = {};
        for (const [i, e] of (c.each ?? []).entries()) {
          row[e.as] = { by: givenAt([...at, 'each', i]), shape: inner(read(e.source, now, [...at, 'each', i, 'source'])) };
          now = { ...now, [e.as]: row[e.as] };
        }
        const all = values(c.let, now, [...at, 'let']);
        for (const l of c.let ?? []) row[l.name] = all[l.name];
        return { items: { row } };
      }
      case 'group': {
        const row: Names = {};
        for (const [i, b] of (c.by ?? []).entries()) row[b.name] = { by: givenAt([...at, 'by', i]), shape: read(b.value, within, [...at, 'by', i, 'value']) };
        return { items: { row: { ...row, items: { shape: items } } } };
      }
      default: return undefined;
    }
  }
  function values(list: LetValue[] | undefined, names: Names, at: JSONPath): Names {
    for (const [i, l] of (list ?? []).entries()) names = { ...names, [l.name]: { by: givenAt([...at, i]), shape: calculation(l, names, [...at, i]) } };
    return names;
  }
  function operations(list: Operation[] | undefined, names: Names, at: JSONPath): void {
    for (const [i, op] of (list ?? []).entries()) {
      const here = [...at, i];
      if (op.map) read(op.map.source, names, [...here, 'map', 'source']);
      if (op.transform) calculation(op.transform, names, [...here, 'transform']);
      if (op.use) inputs(op.use.inputs, names, [...here, 'use', 'inputs']);
      if (op.forEach) {
        const own = [...here, 'forEach'], items = read(op.forEach.source, names, [...own, 'source']);
        operations(op.forEach.operations, values(op.forEach.let, { ...names, [op.forEach.as]: { by: givenAt(own), shape: inner(items) } }, [...own, 'let']), [...own, 'operations']);
      }
      if (!op.if) continue;
      [op as { if: Condition; then: Operation[] }, ...op.elseIf ?? []].forEach((b, n) => {
        const branch = n ? [...here, 'elseIf', n - 1] : here;
        condition(b.if, names, [...branch, 'if']);
        operations(b.then, names, [...branch, 'then']);
      });
      operations(op.else, names, [...here, 'else']);
    }
  }
  operations(mapping.operations, values(mapping.let, Object.fromEntries(mapping.inputs.map((x, i) => [x.name, { by: givenAt([...at, 'inputs', i]), shape: undefined }])), [...at, 'let']), [...at, 'operations']);
  return out;
}

export const within = (at: JSONPath, outer: JSONPath) => outer.every((x, i) => at[i] === x);
/** The places that read a name that gets a new one, with what they then say. "names" has the new names by where they are given. */
export const renamed = (readers: Reader[], names: ReadonlyMap<string, string>) => readers.filter(r => r.by.some(b => b !== undefined && names.has(b)))
  .map(r => ({ at: r.at, from: r.from.split('.').map((part, i) => names.get(r.by[i] ?? '') ?? part).join('.') }));
