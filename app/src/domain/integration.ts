import type { JSONPath } from 'jsonc-parser';
import { originsOf, type Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { many } from './change';
import type { Fill, IntegrationDocument, Interface, Message, MessagePart, PartRef, System } from './formats';
import type { TreeNode } from './tree';
import { callsOf, callTitle, calledBy, contractOf, family, messageLabel, partLabel, statusLabel, type CallUse } from './workspace';

// What an integration contains, apart from its fields: the systems with their contracts, and the calls that use them.
// An interface belongs to its system and not to a call; both have entries of their own here.

interface Place { key: string; at: JSONPath }
export type Entity = Place & (
  | { kind: 'system'; system: System }
  | { kind: 'interface'; system: System; face: Interface }
  | { kind: 'message'; system: System; face: Interface; message: Message }
  /** A part of a message, or without a message the status of the interface. */
  | { kind: 'part'; system: System; face: Interface; message?: Message; part: Partial<MessagePart> & { id: string } }
  | { kind: 'call'; use: CallUse }
  /** A part of a message in one call, and what fills it there. */
  | { kind: 'assignment'; use: CallUse; face: Interface; message?: Message; part: Partial<MessagePart> & { id: string } });
export type Of<K extends Entity['kind']> = Extract<Entity, { kind: K }>;

/** Where a part is used: the call, and what happens there. */
export interface PartUse { use: CallUse; what: string }

/** A message part that something else can come from. */
export interface Origin { use: CallUse; key: string; ref: PartRef; label: string; part: Partial<MessagePart> & { id: string } }

export const callKey = (id: string) => `call:${id}`;
export const assignmentKey = (ref: PartRef) => `${callKey(ref.call)}/${ref.part}`;
/** The parts of an interface, and its status, which belongs to no message. */
export const partsOf = (face?: Interface): { message?: Message; part: Partial<MessagePart> & { id: string } }[] =>
  [...face?.messages.flatMap(message => (message.parts ?? []).map(part => ({ message, part }))) ?? [], ...face?.status ? [{ part: face.status }] : []];
export const partTitle = (face: Interface, message: Message | undefined, kind = 'part') => message ? `${messageLabel(message, family(face.protocol))} · ${partLabel(kind, family(face.protocol))}` : statusLabel[family(face.protocol)];

export class IntegrationModel {
  readonly calls: CallUse[];
  private readonly entities = new Map<string, Entity>();
  /** "mappings" has the names of the mappings, by ID. */
  constructor(readonly doc: IntegrationDocument, private readonly mappings: Map<string, string> = new Map()) {
    this.calls = callsOf(doc);
    const add = (e: Entity) => { if (!this.entities.has(e.key)) this.entities.set(e.key, e); };
    doc.systems.forEach((system, s) => {
      add({ kind: 'system', key: system.id, at: ['systems', s], system });
      system.interfaces?.forEach((face, i) => {
        const key = `${system.id}/${face.id}`, at = ['systems', s, 'interfaces', i];
        add({ kind: 'interface', key, at, system, face });
        if (face.status) add({ kind: 'part', key: `${key}/${face.status.id}`, at: [...at, 'status'], system, face, part: face.status });
        face.messages.forEach((message, m) => {
          add({ kind: 'message', key: `${key}/${m}`, at: [...at, 'messages', m], system, face, message });
          message.parts?.forEach((part, p) => add({ kind: 'part', key: `${key}/${m}/${part.id}`, at: [...at, 'messages', m, 'parts', p], system, face, message, part }));
        });
      });
    });
    for (const use of this.calls) {
      add({ kind: 'call', key: callKey(use.id), at: use.at, use });
      for (const p of partsOf(use.face)) add({ kind: 'assignment', key: assignmentKey({ call: use.id, part: p.part.id }), at: use.at, use, face: use.face!, ...p });
    }
  }

  entity(key: string | undefined) { return key === undefined ? undefined : this.entities.get(key); }
  /** The key of a system, interface, part or call. A message has no ID. */
  keyOf(id: string): string | undefined {
    for (const [key, e] of this.entities) if (e.kind !== 'message' && e.kind !== 'assignment' && idOf(e) === id) return key;
  }
  callsTo(face: Interface) { return this.calls.filter(c => c.face === face); }
  /** The calls that the starting system makes. */
  outermost() { return this.calls.filter(c => !c.caller); }
  starts(s: System) { return s.id === this.doc.flow.startedBy; }

  /** The message parts that a part of a call can come from, by the rule of the checker. */
  origins(e: Of<'assignment'>): Origin[] {
    const { use } = e, siblings = use.caller?.calls ?? this.outermost(), found = new Map([...siblings, ...use.calls, ...use.caller ? [use.caller] : []].map(c => [c.call, c]));
    return originsOf(e.message?.kind ?? 'status', use.call, use.caller?.call, siblings.map(c => c.call)).flatMap(([call, kinds]) => {
      const from = found.get(call)!;
      return partsOf(from.face).filter(p => kinds.includes(p.message?.kind ?? 'status')).map(({ message, part }) => {
        const ref = { call: from.id, part: part.id };
        return { use: from, key: assignmentKey(ref), ref, label: partTitle(from.face!, message, part.kind), part };
      });
    });
  }
  /** The assignments that a part of a call goes into, and those that a mapping fills. */
  readers(ref: PartRef) { return this.assignments((f) => [f.unchanged, ...Object.values(f.inputs ?? {})].some(o => o?.call === ref.call && o.part === ref.part)); }
  filledBy(mapping: string) { return this.assignments(f => f.mapping === mapping); }
  private assignments(which: (f: Fill) => boolean) {
    return this.calls.flatMap(use => (use.call.fills ?? []).filter(which).flatMap(f => { const e = this.entity(assignmentKey({ call: use.id, part: f.part })); return e?.kind === 'assignment' ? [e] : []; }));
  }
  private mappingName(id?: string) { return `the mapping "${this.mappings.get(id ?? '') ?? id}"`; }
  fillText(f: Fill) { return f.mapping ? `filled by ${this.mappingName(f.mapping)}` : f.unchanged ? 'passed on unchanged' : 'filled'; }
  /** Every place in the flow that mentions a part. */
  usesOf(part: string): PartUse[] {
    return this.calls.flatMap(use => [
      ...(use.call.fills ?? []).flatMap(f => [
        ...f.part === part ? [this.fillText(f)] : [],
        ...f.unchanged?.part === part ? ['passed on unchanged from here'] : [],
        ...Object.entries(f.inputs ?? {}).filter(([, from]) => from?.part === part).map(([input]) => `read by ${this.mappingName(f.mapping)} as "${input}"`),
      ]),
      ...(use.call.notMapped ?? []).filter(n => n.part === part).map(() => 'left out on purpose'),
    ].map(what => ({ use, what })));
  }

  /** The systems with everything that they offer, also what no call uses. */
  inventory(): TreeNode[] {
    return this.doc.systems.map((s): TreeNode => ({
      key: s.id, kind: 'group', label: s.name, detail: this.starts(s) ? 'starts' : !s.interfaces?.some(i => this.callsTo(i).length) ? 'not used' : undefined, notes: [many(s.interfaces?.length ?? 0, 'interface')],
      ...s.interfaces?.length && { children: () => s.interfaces!.map((i): TreeNode => {
        const n = this.callsTo(i).length, f = family(i.protocol), key = `${s.id}/${i.id}`;
        const status: TreeNode[] = i.status ? [{ key: `${key}/${i.status.id}`, kind: 'part', label: statusLabel[f] }] : [];
        const messages = i.messages.map((m, k): TreeNode => ({
          key: `${key}/${k}`, kind: 'section', label: messageLabel(m, f), notes: m.description ? [m.description] : [],
          ...m.parts?.length && { children: () => m.parts!.map((p): TreeNode => ({ key: `${key}/${k}/${p.id}`, kind: 'part', label: partLabel(p.kind, f) })) },
        }));
        return { key, kind: 'section', label: i.name, detail: [i.protocol, n ? many(n, 'call') : 'not used'].filter(Boolean).join(' · '), notes: [contractOf(i)], ...(status.length || messages.length) && { children: () => [...messages, ...status] } };
      }) },
    }));
  }

  /** What an entity is called, and what it is. */
  title(e: Entity): string {
    return e.kind === 'system' ? e.system.name : e.kind === 'interface' ? e.face.name : e.kind === 'call' ? callTitle(e.use) : e.kind === 'assignment' ? partTitle(e.face, e.message, e.part.kind)
      : e.kind === 'message' ? messageLabel(e.message, family(e.face.protocol)) : e.message ? partLabel(e.part.kind ?? 'part', family(e.face.protocol)) : statusLabel[family(e.face.protocol)];
  }
  /** What is around it, from the outside. */
  trail(e: Entity): string[] {
    if (e.kind === 'system') return [];
    if (e.kind === 'call') return [e.use.systemName, calledBy(e.use)];
    if (e.kind === 'assignment') return [e.use.systemName, callTitle(e.use), calledBy(e.use)];
    return [e.system.name, ...e.kind === 'interface' ? [] : [e.face.name], ...e.kind === 'part' && e.message ? [messageLabel(e.message, family(e.face.protocol))] : []];
  }
  /** Names for the IDs in the findings. */
  names(): [string, string][] {
    return [...this.entities.values()].flatMap(e => e.kind === 'system' || e.kind === 'interface' ? [[idOf(e), this.title(e)] as [string, string]] : e.kind === 'part' ? [[idOf(e), [e.message && messageLabel(e.message, family(e.face.protocol)), this.title(e)].filter(Boolean).join(' ')] as [string, string]] : []);
  }
}
export const idOf = (e: Entity) => e.kind === 'system' ? e.system.id : e.kind === 'interface' ? e.face.id : e.kind === 'part' || e.kind === 'assignment' ? e.part.id : e.kind === 'call' ? e.use.id : '';

export type Level = 'error' | 'warning';
export const worst = (findings: Finding[]): Level | undefined => findings.some(f => f.severity === 'error') ? 'error' : findings.some(f => f.severity === 'warning') ? 'warning' : undefined;
/** The findings of an entity and of what is inside it. A call has those of its own assignments, not those of the contract. */
export function findingsOf(e: Entity, findings: Finding[]): Finding[] {
  if (e.kind === 'call') return findings.filter(f => f.at.id === e.use.id);
  if (e.kind === 'assignment') return findings.filter(f => f.at.call === e.use.id && f.at.part === e.part.id);
  if (e.kind === 'part') return findings.filter(f => f.at.interface === e.face.id && f.at.part === e.part.id);
  if (e.kind === 'message') return findings.filter(f => f.at.interface === e.face.id && e.message.parts?.some(p => p.id === f.at.part));
  if (e.kind === 'interface') return findings.filter(f => f.at.interface === e.face.id);
  return findings.filter(f => f.at.id === e.system.id || e.system.interfaces?.some(i => i.id === f.at.interface));
}
/** In a few words, what is still open for a call. */
export function openWork(findings: Finding[]): string {
  const errors = findings.filter(f => f.severity === 'error').length, open = findings.filter(f => f.severity === 'warning' && f.rule === 'completeness');
  const parts = new Set(open.map(f => f.at.part ?? f.message)).size, others = findings.filter(f => f.severity === 'warning').length - open.length;
  return [errors && many(errors, 'error'), parts && `${many(parts, 'part')} to finish`, others && many(others, 'warning')].filter(Boolean).join(', ');
}
