import type { Calculation, Condition, LetValue, Mapping, Operand, Operation, PartRef } from './formats';
import { mappingsOf, type Unit } from './project';

// Which source fields each operation reads and which target field it fills. BMDL often names a source indirectly, by a
// loop item or a "let" value; here it is followed back to a field of an input. Nothing is evaluated.

/** A field of a mapping input. "condition" means that it only decides whether or which value is used. */
export interface SourceField { input: string; path: string[]; role: 'value' | 'condition' }

export interface Link {
  /** From the outside in: the operations around this one, a "use" with the operation it leads to, and itself last. */
  operations: string[];
  kind: 'map' | 'transform' | 'forEach' | 'use';
  target: string[];
  sources: SourceField[];
  /** The "let" values that the sources were read through. */
  via: string[];
  /** Inside an "if", so the target is filled only in some cases. */
  conditional: boolean;
}

/** Where a name in a mapping gets its value from. */
export interface Origin {
  fields: SourceField[];
  via: string[];
  /** Calculated from its sources, so a path after the name does not belong to a source field. */
  calculated?: boolean;
  /** The names inside a row or a group. */
  row?: Record<string, Origin>;
}
export type Scope = Record<string, Origin>;

/** A list of operations of the mapping itself: its own, or those of a loop. "base" is the target that they are inside of. */
export interface OperationList { loop?: string; base: string[]; scope: Scope }

const nothing: Origin = { fields: [], via: [] };
const asCondition = (o: Origin): Origin => ({ fields: o.fields.map(f => ({ ...f, role: 'condition' })), via: o.via });
function join(...all: Origin[]): Origin {
  const fields = new Map(all.flatMap(o => o.fields).map(f => [`${f.role} ${f.input}/${f.path.join('/')}`, f]));
  return { fields: [...fields.values()], via: [...new Set(all.flatMap(o => o.via))] };
}

/** Where a value comes from that is read with these names. */
export function operand(o: Operand | undefined, scope: Scope): Origin {
  if (typeof o?.from !== 'string') return nothing;
  const [first, ...rest] = o.from.split('.');
  let origin = scope[first] ?? nothing;
  for (const name of rest) origin = origin.row?.[name] ?? nothing;
  if (o.collect) return operand(o.collect, { ...scope, [o.as ?? '']: operand({ from: o.from, path: o.path }, scope) });
  if (!o.path?.length || origin.calculated) return origin;
  // The path continues inside the value; a field that only chose the value stays as it is.
  return { ...origin, row: undefined, fields: origin.fields.map(f => f.role === 'value' ? { ...f, path: [...f.path, ...o.path!] } : f) };
}

const operands = (inputs: Calculation['inputs'], scope: Scope) => Object.values(inputs ?? {}).flat().map(o => operand(o, scope));

function condition(c: Condition | undefined, scope: Scope): Origin {
  const found: Origin[] = [];
  (function visit(x: unknown) {
    if (!x || typeof x !== 'object') return;
    if (typeof (x as Operand).from === 'string') found.push(operand(x as Operand, scope));
    else Object.values(x).forEach(visit);
  })(c);
  return asCondition(join(...found));
}

function calculation(c: Calculation, scope: Scope): Origin {
  const input = (name: string) => operand([c.inputs?.[name]].flat()[0], scope);
  switch (c.function) {
    case 'find': case 'filter': {
      const items = input('items');
      return { ...items, ...join(items, condition(c.where, { ...scope, [c.as ?? '']: items })) };
    }
    case 'itemAt': {
      const items = input('items');
      return { ...items, ...join(items, asCondition(input('index'))) };
    }
    case 'default': {
      const [value, fallback] = [input('value'), input('fallback')];
      return { ...join(value, fallback), calculated: value.calculated || fallback.calculated };
    }
    case 'flatten': {
      let inner = scope;
      const row: Scope = {};
      for (const e of c.each ?? []) {
        row[e.as] = operand(e.source, inner);
        inner = { ...inner, [e.as]: row[e.as] };
      }
      for (const l of c.let ?? []) {
        row[l.name] = calculation(l, inner);
        inner = { ...inner, [l.name]: row[l.name] };
      }
      return { ...join(...(c.each ?? []).map(e => row[e.as])), row, calculated: true };
    }
    case 'group': {
      const items = input('items'), inner = { ...scope, [c.as ?? '']: items };
      const keys = Object.fromEntries((c.by ?? []).map(b => [b.name, operand(b.value, inner)]));
      return { ...join(items, asCondition(join(...Object.values(keys)))), row: { ...keys, items }, calculated: true };
    }
    default: return { ...join(...operands(c.inputs, scope)), calculated: true };
  }
}

function withLet(list: LetValue[] | undefined, scope: Scope): Scope {
  for (const l of list ?? []) {
    const origin = calculation(l, scope), named = (o: Origin): Origin => ({ ...o, via: [...new Set([...o.via, l.name])], ...o.row && { row: Object.fromEntries(Object.entries(o.row).map(([k, v]) => [k, named(v)])) } });
    scope = { ...scope, [l.name]: named(origin) };
  }
  return scope;
}

/** The links of a mapping. The mappings beside it are needed for "use". */
export function lineage(mapping: Mapping, others: Mapping[] = [mapping], onList?: (list: OperationList) => void): Link[] {
  const links: Link[] = [];
  interface Place { scope: Scope; base: string[]; around: string[]; when: Origin; conditional: boolean; used: string[] }
  function run(m: Mapping, place: Place) {
    const inside = { ...place, scope: withLet(m.let, place.scope), used: [...place.used, m.id] };
    if (m === mapping) onList?.({ base: [], scope: inside.scope });
    operations(m.operations, inside);
  }
  function operations(list: Operation[], place: Place) {
    for (const op of list) {
      const { scope, base } = place, around = [...place.around, op.id];
      const link = (kind: Link['kind'], target: string[], from: Origin) => {
        const { fields, via } = join(from, place.when);
        links.push({ operations: around, kind, target: [...base, ...target], sources: fields, via, conditional: place.conditional });
      };
      if (op.map) {
        const { source, target = [], fields } = op.map;
        if (!fields) link('map', target, operand(source, scope));
        for (const f of fields ?? []) link('map', [...target, ...f.target], operand({ ...source, path: [...source.path ?? [], ...f.source] }, scope));
      } else if (op.transform) {
        link('transform', op.transform.target, calculation(op.transform, scope));
      } else if (op.forEach) {
        const { source, as, target, operations: inner } = op.forEach, items = operand(source, scope);
        link('forEach', target, items);
        const inside = { ...place, around, base: [...base, ...target], scope: withLet(op.forEach.let, { ...scope, [as]: items }) };
        if (place.used.length === 1) onList?.({ loop: op.id, base: inside.base, scope: inside.scope });
        operations(inner, inside);
      } else if (op.use) {
        const { mapping: id, inputs, target = [] } = op.use, used = others.find(m => m.id === id);
        const bound = Object.fromEntries(Object.entries(inputs).map(([name, o]) => [name, operand(o, scope)]));
        link('use', target, join(...Object.values(bound)));
        if (used && !place.used.includes(id)) run(used, { ...place, around, base: [...base, ...target], scope: bound });
      } else if (op.if) {
        let when = place.when;
        const branch = (then: Operation[]) => operations(then, { ...place, around, when, conditional: true });
        for (const b of [{ if: op.if, then: op.then ?? [] }, ...op.elseIf ?? []]) {
          when = join(when, condition(b.if, scope));
          branch(b.then);
        }
        branch(op.else ?? []);
      }
    }
  }
  const scope = Object.fromEntries(mapping.inputs.map(i => [i.name, { fields: [{ input: i.name, path: [], role: 'value' as const }], via: [] }]));
  run(mapping, { scope, base: [], around: [], when: nothing, conditional: false, used: [] });
  return links;
}

// ---- the same in an integration, where every input comes from a message part ----

export interface FieldRef extends PartRef { path: string[] }

export interface PartLink extends Omit<Link, 'sources' | 'kind'> {
  /** "unchanged" connects two whole parts and belongs to no mapping. */
  kind: Link['kind'] | 'unchanged';
  mapping?: string;
  to: FieldRef;
  from: (FieldRef & { input?: string; role: SourceField['role'] })[];
}

export function integrationLineage(unit: Unit): PartLink[] {
  const files = new Map(mappingsOf(unit).map(({ mapping, doc }) => [mapping.id, { mapping, others: doc.mappings }]));
  const links: PartLink[] = [];
  (function visit(calls) {
    for (const call of calls) {
      for (const fill of call.fills ?? []) {
        const to = (path: string[]): FieldRef => ({ call: call.id, part: fill.part, path });
        if (fill.unchanged) links.push({ kind: 'unchanged', operations: [], target: [], via: [], conditional: false, to: to([]), from: [{ ...fill.unchanged, path: [], role: 'value' }] });
        const found = files.get(fill.mapping ?? '');
        for (const { sources, ...link } of found ? lineage(found.mapping, found.others) : []) {
          // An input whose origin is not decided yet has no field to point at.
          const from = sources.flatMap(s => fill.inputs?.[s.input] ? [{ ...fill.inputs[s.input], input: s.input, path: s.path, role: s.role }] : []);
          links.push({ ...link, mapping: fill.mapping, to: to(link.target), from });
        }
      }
      visit(call.calls ?? []);
    }
  })(unit.integration?.doc.flow.calls ?? []);
  return links;
}
