import type { Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import type { Mapping } from './formats';
import { integrationLineage, lineage, type Link, type SourceField } from './lineage';
import type { Unit } from './project';
import type { Column } from './workspace';

// The relationships between the fields of a workspace. A field is named by the key that it has in the trees: its part,
// then its element IDs. One relationship is one target of one operation, with all its sources.

export interface Relation {
  id: string;
  kind: Link['kind'] | 'unchanged';
  mapping?: string;
  /** The operations around it and, last, the operation itself. Empty for a part that is passed on unchanged. */
  operations: string[];
  /** The part that is filled, and the field in it. */
  part: string;
  target: string;
  sources: { key: string; role: SourceField['role'] }[];
  via: string[];
  conditional: boolean;
}

const fieldKey = (part: string, path: string[]) => [part, ...path].join('/');
const identity = (part: string, operations: string[], target: string) => [part, operations.join('>'), target].join('|');

export function integrationRelations(unit: Unit): Relation[] {
  return integrationLineage(unit).map(({ kind, mapping, operations, to, from, via, conditional }) => {
    const part = `${to.call}/${to.part}`, target = fieldKey(part, to.path);
    return { id: identity(part, operations, target), kind, mapping, operations, part, target, via, conditional, sources: from.map(f => ({ key: fieldKey(`${f.call}/${f.part}`, f.path), role: f.role })) };
  });
}

export function mappingRelations(mapping: Mapping, others: Mapping[]): Relation[] {
  return lineage(mapping, others).map(({ kind, operations, target: path, sources, via, conditional }) => {
    const target = fieldKey('output', path);
    return { id: identity('output', operations, target), kind, mapping: mapping.id, operations, part: 'output', target, via, conditional, sources: sources.map(s => ({ key: fieldKey(`input:${s.input}`, s.path), role: s.role })) };
  });
}

export const within = (key: string, outer: string) => key === outer || key.startsWith(`${outer}/`);
// These fill everything inside their target, so they also concern the fields in it. A loop or a reused mapping does not:
// the operations inside it say what happens to each field.
const whole = (r: Relation) => r.kind !== 'forEach' && r.kind !== 'use';

/** The relationships of a field: its own, those of the fields inside it, and those that fill or read all of what contains it. */
export function relationsOf(relations: Relation[], key: string): Relation[] {
  return relations.filter(r => within(r.target, key) || r.sources.some(s => within(s.key, key))
    || (whole(r) && (within(key, r.target) || r.sources.some(s => s.role === 'value' && within(key, s.key)))));
}

/** The same for a row of a column. A message or a call stands for all its parts. */
export function relationsOfRow(relations: Relation[], column: Column, key: string): Relation[] {
  const parts = Object.keys(column.parts).filter(p => p !== key && column.parts[p].includes(key));
  return parts.length ? relations.filter(r => parts.some(p => relationsOf([r], p).length)) : relationsOf(relations, key);
}

/** Where a finding can be shown: at a relationship, or at a field, part or call. */
export function locate(f: Finding, relations: Relation[], parts: string[]): { relation?: string; key?: string } | undefined {
  const { mapping, operation, call, part, target } = f.at;
  if (operation) {
    const found = relations.filter(r => r.operations.includes(operation));
    // A copy reports each field by itself, and names it in the message.
    const exact = found.find(r => r.operations.at(-1) === operation && mentions(f, r)) ?? found.find(r => r.operations.at(-1) === operation) ?? found[0];
    if (exact && !target) return { relation: exact.id, key: exact.target };
  }
  if (mapping && target) {
    const filled = parts.includes('output') ? 'output' : relations.find(r => r.mapping === mapping)?.part;
    if (filled) return { key: fieldKey(filled, target) };
  }
  if (call && part && parts.includes(`${call}/${part}`)) return { key: `${call}/${part}` };
  return undefined;
}
const mentions = (f: Finding, r: Relation) => f.message.split(/[\s:]+/).some(w => w.startsWith('el_') || w.includes('/') ? r.target.endsWith(`/${w}`) : false);

export type Level = 'error' | 'warning';
/** The most serious finding at each field, and the findings of each relationship. */
export function markers(findings: Finding[], relations: Relation[], parts: string[]) {
  const levels = new Map<string, Level>(), byRelation = new Map<string, Finding[]>();
  for (const f of findings) {
    const at = locate(f, relations, parts);
    if (at?.relation) byRelation.set(at.relation, [...byRelation.get(at.relation) ?? [], f]);
    if (at?.key && (f.severity === 'error' || f.severity === 'warning') && levels.get(at.key) !== 'error') levels.set(at.key, f.severity);
  }
  return { levels, byRelation };
}

// ---- lines between columns ----

export interface Line { id: string; relation: string; from: string; to: string; role: SourceField['role'] }

/** A field that a value comes from and that is also part of the condition gets one line, for the value. */
export const linesOf = (relations: Relation[]): Line[] => relations.flatMap(r => r.sources
  .filter(s => s.role === 'value' || !r.sources.some(x => x.role === 'value' && x.key === s.key))
  .map(s => ({ id: `${r.id}<${s.role}:${s.key}`, relation: r.id, from: s.key, to: r.target, role: s.role })));

/**
 * The lines that start or end at a row. A field that an operation reads is not connected to the other fields that the
 * same operation reads, so their lines do not belong to it.
 */
export function linesOfRow(relations: Relation[], column: Column, key: string): Line[] {
  return relations.flatMap(r => linesOf([r]).filter(l => relationsOfRow([{ ...r, sources: [{ key: l.from, role: l.role }] }], column, key).length));
}

export interface Point { column: number; y: number; edge?: 'above' | 'below' }

/**
 * A line takes the direct way, and only the parts between the columns are drawn. It goes behind a column in between at a
 * height between its ends, and comes out at the same height. "passAt" moves that height to the border between two rows,
 * so that the line does not seem to end at a field there.
 */
export function route(from: Point, to: Point, columns: { left: number; right: number }[], passAt: (column: number, y: number) => number, loop = 40): string {
  const a = columns[from.column], n = Math.round;
  if (from.column === to.column) return `M ${n(a.right)} ${n(from.y)} C ${n(a.right + loop)} ${n(from.y)}, ${n(a.right + loop)} ${n(to.y)}, ${n(a.right)} ${n(to.y)}`;
  const right = to.column > from.column, step = right ? 1 : -1, count = Math.abs(to.column - from.column), out: string[] = [];
  let x = right ? a.right : a.left, y = from.y;
  for (let k = 1; k <= count; k++) {
    const column = from.column + k * step, c = columns[column], near = right ? c.left : c.right;
    const next = k === count ? to.y : passAt(column, from.y + (to.y - from.y) * k / count), middle = n((x + near) / 2);
    out.push(`M ${n(x)} ${n(y)} C ${middle} ${n(y)}, ${middle} ${n(next)}, ${n(near)} ${n(next)}`);
    [x, y] = [right ? c.right : c.left, next];
  }
  return out.join(' ');
}
