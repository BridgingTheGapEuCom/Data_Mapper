import type { JSONPath } from 'jsonc-parser';
import type { Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { listed, many, Refusal, Text, words, type Change, type FileEdit } from './change';
import { findingText } from './describe';
import { added } from './edit';
import type { DefinitionRef, FileRef, IntegrationDocument, Interface, Message, UdmDocument } from './formats';
import { callKey, IntegrationModel, type Entity, type Of } from './integration';
import { find, folderOf, mappingsOf, relative, type Project, type Unit } from './project';
import { calledBy, callsOf, callTitle, family, messageLabel, partLabel, partNames, type CallUse } from './workspace';

// Changes to an integration file. The flow is never changed along with the systems: what it still uses cannot be
// removed, and the IDs that it refers to stay the same. A change to a call that takes something along, or that leaves
// another call without a source, asks first and names all of it. Other calls are never changed.

const ORDER = {
  document: ['integrationVersion', 'id', 'version', 'name', 'description', 'schemas', 'mappingFiles', 'systems', 'flow'],
  system: ['id', 'name', 'interfaces'],
  interface: ['id', 'name', 'logicalName', 'protocol', 'method', 'address', 'status', 'messages'],
  message: ['kind', 'status', 'description', 'parts'],
  part: ['id', 'kind', 'schema'],
  flow: ['startedBy', 'calls'],
  call: ['id', 'interface', 'fills', 'notMapped', 'calls'],
  schema: ['document', 'version', 'path'],
};
export const PROTOCOLS = ['REST', 'GraphQL', 'SOAP', 'JMS', 'EMS', 'AMQP', 'MQ', 'Kafka', 'MQTT', 'JDBC'];
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export type InterfaceKey = 'name' | 'logicalName' | 'protocol' | 'method' | 'address';

/** The kinds of message that can be added: any number of answers, but one request. In messaging, an answer is a reply with content, or an acknowledgement without. */
export const messageKinds = (face: Interface) => ['request', 'response', 'error'].filter(k => k !== 'request' || !face.messages.some(m => m.kind === k)).map(kind => {
  const [full, empty] = [[{ id: '', kind: '' }], []].map(parts => messageLabel({ kind, parts }, family(face.protocol)));
  return { kind, label: full === empty ? full : `${full} or ${empty.toLowerCase()}` };
});
/** The kinds of part that a message can have with this protocol. Only an HTTP request has parameters. */
export const partKinds = (face: Interface, message: Message) => Object.keys(partNames).filter(k => !k.endsWith('Parameters') || (family(face.protocol) === 'http' && message.kind === 'request'))
  .map(kind => ({ kind, label: partLabel(kind, family(face.protocol)) }));

export const describe = (c: CallUse) => `"${callTitle(c)}" of ${c.systemName}, ${calledBy(c)}`;

export class IntegrationEditor {
  readonly model: IntegrationModel;
  private readonly text: string;
  private readonly unit: Unit;
  constructor(private readonly project: Project, private readonly path: string) {
    const unit = this.unit = project.units.find(u => u.integration?.path === path)!;
    this.model = new IntegrationModel(unit.integration!.doc, new Map(mappingsOf(unit).map(m => [m.mapping.id, m.mapping.name ?? m.mapping.id])));
    this.text = project.files.get(path)!.text!;
  }
  private make(label: string, change: (d: Text<IntegrationDocument>) => string | void): Change {
    const draft = new Text<IntegrationDocument>(this.text);
    try {
      const select = change(draft) ?? undefined, edit: FileEdit = { path: this.path, text: draft.text, label, select };
      return { edit };
    } catch (e) {
      if (e instanceof Refusal) return { refused: e.message };
      throw e;
    }
  }
  /** An ID that nothing in the project has, so that it can never be mistaken for something else. */
  private freeId(kind: string, name: string): string {
    const used = new Set([...this.project.files.values()].flatMap(f => /(^|\/)integration\.json$|\.(udm|bmdl)\.json$/.test(f.path) ? [...f.text?.matchAll(/"id"\s*:\s*"([^"]*)"/g) ?? []].map(m => m[1]) : [])), id = `${kind}_${words(name) || 'new'}`;
    for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
  }
  private name(e: Entity) { return [this.model.title(e), ...e.kind === 'message' || e.kind === 'part' ? [`of ${e.face.name}`] : []].join(' '); }
  /** Adds to a list that may not be there yet. */
  private into(d: Text<IntegrationDocument>, at: JSONPath, key: string, list: unknown[] | undefined, value: unknown, order: string[]) {
    if (Array.isArray(list)) d.add([...at, key], value); else d.put(at, key, [value], order);
  }

  setDocument(key: 'name' | 'version' | 'description', value: string): Change {
    if (key === 'version' && !value.trim()) return { refused: 'An integration needs a version' };
    return this.make(`change of the ${key} of the integration`, d => d.put([], key, value.trim() || undefined, ORDER.document));
  }

  // ---- calls ----

  private partName(id: string) { const e = this.model.entity(this.model.keyOf(id)); return e?.kind === 'part' ? [...this.model.trail(e).slice(2), this.model.title(e)].join(' · ') : id; }
  /** The assignments of a call, in words. */
  private assignments(c: CallUse): string[] {
    return [...(c.call.fills ?? []).map(f => `${this.partName(f.part)}: ${this.model.fillText(f)}`), ...(c.call.notMapped ?? []).map(n => `${this.partName(n.part)}: left out on purpose`)];
  }
  /** Asks when something goes along with a change, or when it leaves an error behind that was not there. */
  private asking(c: Change, text: string, along: string[], answer: string): Change {
    if ('refused' in c) return c;
    const left = added({ project: this.project, unit: this.unit }, c.edit).errors.map(f => `Will have an error, and is not changed: ${this.placeOf(f)}`);
    const items = [...along, ...new Set(left)];
    return items.length ? { edit: { ...c.edit, question: { text, items, answer } } } : c;
  }
  private placeOf(f: Finding): string {
    const e = this.model.entity(callKey(f.at.id ?? '')), part = f.at.part === undefined ? undefined : this.partName(f.at.part), face = this.model.entity(this.model.keyOf(f.at.interface ?? ''));
    if (e?.kind === 'call') return `${part ? `${part} of ` : ''}${describe(e.use)}`;
    if (face?.kind === 'interface') return `${part ? `${part} of ` : ''}"${face.face.name}" of ${face.system.name}`;
    return findingText(f, new Map(this.model.names()));
  }
  addCall(caller: Of<'call'> | undefined, face: string): Change {
    const e = this.model.entity(face);
    if (e?.kind !== 'interface') return { refused: 'Choose the interface that is called' };
    return this.make(`new call of ${e.face.name}`, d => {
      const id = this.freeId('call', idWords(e.face.id)), value = { id, interface: e.face.id };
      if (caller) this.into(d, caller.at, 'calls', caller.use.call.calls, value, ORDER.call); else d.add(['flow', 'calls'], value);
      return callKey(id);
    });
  }
  /** Another interface has other parts, so what the call assigns to the present ones goes along. */
  setCallInterface(e: Of<'call'>, face: string): Change {
    const to = this.model.entity(face), { use } = e;
    if (to?.kind !== 'interface') return { refused: 'Choose the interface that is called' };
    const made = this.make(`other interface for ${callTitle(use)}`, d => {
      for (const key of ['fills', 'notMapped']) d.put(e.at, key, undefined, ORDER.call);
      d.put(e.at, 'interface', to.face.id, ORDER.call);
    });
    const moved = use.calls.length && to.system !== use.system ? [`Will be made by ${to.system.name}: ${many(use.calls.length, 'call')} made during this one`] : [];
    return this.asking(made, `${describe(use)}, will use "${to.face.name}" of ${to.system.name} instead.`, [...this.assignments(use).map(a => `Will be removed: ${a}`), ...moved], 'Change the interface');
  }
  /** The calls during which a call can be made: all but itself and those that it contains. */
  callersFor(e: Of<'call'> | undefined): CallUse[] {
    const inside = (c?: CallUse): boolean => !!c && (c.id === e?.use.id || inside(c.caller));
    return this.model.calls.filter(c => !inside(c));
  }
  /** Moves a call, with everything in it, into another one, or to the starting system. */
  setCaller(e: Of<'call'>, caller: Of<'call'> | undefined): Change {
    const { use } = e;
    if (caller && !this.callersFor(e).some(c => c.id === caller.use.id)) return { refused: 'A call cannot be made during itself' };
    if (caller?.use.id === use.caller?.id) return { edit: { path: this.path, text: this.text, label: '' } };
    const made = this.make(`other caller for ${callTitle(use)}`, d => {
      // The place of the new caller is the one before the call is taken away, so it is added first.
      if (caller) this.into(d, caller.at, 'calls', caller.use.call.calls, use.call, ORDER.call); else d.add(['flow', 'calls'], use.call);
      this.takeCall(d, callsOf(d.doc).find(c => c.id === use.id && c.caller?.id === use.caller?.id)!);
    });
    return this.asking(made, `${describe(use)}, will be called by ${caller ? caller.use.systemName : this.starter()} instead.`, [], 'Change the caller');
  }
  /** Takes a call out of its list, and the list too when nothing else is in it. */
  private takeCall(d: Text<IntegrationDocument>, c: CallUse) {
    d.take(c.caller && c.caller.call.calls!.length === 1 ? c.at.slice(0, -1) : c.at);
  }
  private starter() { return this.model.doc.systems.find(s => this.model.starts(s))?.name ?? 'the starting system'; }
  removeCall(e: Of<'call'>): Change {
    const inside = (c: CallUse): CallUse[] => c.calls.flatMap(x => [x, ...inside(x)]), nested = inside(e.use);
    const made = this.make(`removing the call ${callTitle(e.use)}`, d => this.takeCall(d, e.use));
    return this.asking(made, `${describe(e.use)}, will be removed.`, [
      ...this.assignments(e.use).map(a => `Will be removed: ${a}`),
      ...nested.map(c => { const n = this.assignments(c).length; return `Will be removed: ${describe(c)}${n ? `, with ${many(n, 'assignment')}` : ''}`; }),
    ], nested.length ? `Remove ${many(nested.length + 1, 'call')}` : 'Remove the call');
  }
  setStarter(id: string): Change {
    return this.make('other starting system', d => d.put(['flow'], 'startedBy', id, ORDER.flow));
  }

  // ---- schemas ----

  /** The schemas that a part can use, with the reusable definitions of each. Those that the integration lists come first. */
  schemaChoices(): { path: string; doc: UdmDocument; listed: boolean }[] {
    const { schemas } = this.model.doc, folder = folderOf(this.path), used = schemas.flatMap(r => find(r, folder, this.project.schemas));
    // An integration uses one version of a schema, so another version, or a copy, is not a choice for a single part.
    const free = this.project.schemas.filter(s => !schemas.some(r => r.document === s.doc.id));
    return [...used.map(s => ({ ...s, listed: true })), ...free.map(s => ({ ...s, listed: false }))];
  }
  /** Assigns a definition, from the file at "path". A schema that is not in the list of the integration is added there. */
  setSchema(e: Of<'part'>, to: { path: string; definition: string } | undefined): Change {
    if (!to) return this.make(`removing the schema of ${this.name(e)}`, d => d.put(e.at, 'schema', undefined, ORDER.part));
    const from = this.schemaChoices().find(s => s.path === to.path);
    if (!from) return { refused: 'This schema is no longer in the project' };
    return this.make(`schema of ${this.name(e)}`, d => {
      const ref: DefinitionRef = { document: from.doc.id, definition: to.definition };
      d.put(e.at, 'schema', ref, ORDER.part);
      if (!from.listed) d.add(['schemas'], this.refTo(from));
    });
  }
  private refTo(s: { path: string; doc: UdmDocument }): FileRef { return { document: s.doc.id, version: s.doc.version, path: relative(folderOf(this.path), s.path) }; }
  /** The listed schemas: the file that each one means, and the files that it could mean instead. */
  schemaList(): { ref: FileRef; file?: { path: string; doc: UdmDocument }; others: { path: string; doc: UdmDocument }[]; parts: number }[] {
    const parts = this.model.doc.systems.flatMap(s => s.interfaces ?? []).flatMap(i => [i.status, ...i.messages.flatMap(m => m.parts ?? [])]);
    return this.model.doc.schemas.map(ref => {
      const file = find(ref, folderOf(this.path), this.project.schemas)[0];
      return { ref, file, others: this.project.schemas.filter(s => s.doc.id === ref.document && s !== file), parts: parts.filter(p => p?.schema?.document === ref.document).length };
    });
  }
  /** Another version or file of a listed schema, for all parts that use it. */
  setSchemaFile(index: number, path: string): Change {
    const now = this.model.doc.schemas[index], to = this.project.schemas.find(s => s.path === path);
    if (!now || !to) return { refused: 'This schema is no longer in the project' };
    const ref = this.refTo(to), name = to.doc.name ?? to.doc.id;
    const made = this.make(`version of ${name}`, d => { for (const key of ['version', 'path'] as const) if (now[key] !== ref[key]) d.put(['schemas', index], key, ref[key], ORDER.schema); });
    return this.asking(made, `The integration will use version ${to.doc.version} of ${name}, for all parts.`, [], 'Use this version');
  }

  // ---- systems and interfaces ----

  addSystem(name: string): Change {
    if (!name.trim()) return { refused: 'Give the system a name' };
    return this.make(`new system ${name.trim()}`, d => {
      const id = this.freeId('sys', name);
      d.add(['systems'], { id, name: name.trim() });
      return id;
    });
  }
  setSystem(e: Of<'system'>, name: string): Change {
    if (!name.trim()) return { refused: 'A system needs a name' };
    return this.make(`new name of ${e.system.name}`, d => d.put(e.at, 'name', name.trim(), ORDER.system));
  }
  addInterface(e: Of<'system'>, name: string, protocol: string): Change {
    if (!name.trim()) return { refused: 'Give the interface a name' };
    return this.make(`new interface ${name.trim()}`, d => {
      const id = this.freeId('if', `${e.system.name} ${name}`);
      this.into(d, e.at, 'interfaces', e.system.interfaces, { id, name: name.trim(), ...protocol.trim() && { protocol: protocol.trim() }, messages: [] }, ORDER.system);
      return `${e.key}/${id}`;
    });
  }
  setInterface(e: Of<'interface'>, key: InterfaceKey, value: string): Change {
    if (key === 'name' && !value.trim()) return { refused: 'An interface needs a name' };
    return this.make(key === 'name' ? `new name of ${e.face.name}` : `change of ${e.face.name}`, d => d.put(e.at, key, value.trim() || undefined, ORDER.interface));
  }

  // ---- messages and their parts ----

  addMessage(e: Of<'interface'>, kind: string): Change {
    if (kind === 'request' && e.face.messages.some(m => m.kind === kind)) return { refused: 'An interface has only one request' };
    return this.make(`new ${kind} of ${e.face.name}`, d => {
      d.add([...e.at, 'messages'], { kind });
      return `${e.key}/${e.face.messages.length}`;
    });
  }
  setMessage(e: Of<'message'>, key: 'status' | 'description', value: string): Change {
    return this.make(`change of ${this.name(e)}`, d => d.put(e.at, key, value.trim() || undefined, ORDER.message));
  }
  addPart(e: Of<'message'>, kind: string): Change {
    return this.make(`new part of ${this.name(e)}`, d => {
      const id = this.freeId('part', `${idWords(e.face.id)} ${e.message.kind} ${e.message.status ?? ''} ${kind}`);
      this.into(d, e.at, 'parts', e.message.parts, { id, kind }, ORDER.message);
      return `${e.key}/${id}`;
    });
  }
  /** The status says which answer came back, so it belongs to the interface. */
  addStatus(e: Of<'interface'>): Change {
    if (e.face.status) return { refused: 'The interface has a status already' };
    return this.make(`new status of ${e.face.name}`, d => {
      const id = this.freeId('part', `${idWords(e.face.id)} status`);
      d.put(e.at, 'status', { id }, ORDER.interface);
      return `${e.key}/${id}`;
    });
  }
  setPart(e: Of<'part'>, kind: string): Change {
    return this.make(`change of ${this.name(e)}`, d => d.put(e.at, 'kind', kind, ORDER.part));
  }

  // ---- removing ----

  /** What removing would do, in words, or where it is still used. */
  removal(e: Exclude<Entity, Of<'call'>>): { refused: string; calls: { key: string; text: string }[] } | { what: string; edit: FileEdit } {
    const { model } = this, calls = e.kind === 'system' ? (e.system.interfaces ?? []).flatMap(i => model.callsTo(i)) : e.kind === 'interface' ? model.callsTo(e.face) : [];
    const parts = e.kind === 'part' ? [e.part.id] : e.kind === 'message' ? (e.message.parts ?? []).map(p => p.id) : [], uses = parts.flatMap(p => model.usesOf(p));
    const shown = calls.map(c => ({ key: callKey(c.id), text: describe(c) })).concat(uses.map(u => ({ key: callKey(u.use.id), text: `${describe(u.use)}: ${u.what}` })));
    const why = [...e.kind === 'system' && model.starts(e.system) ? ['it starts the integration'] : [], ...calls.length ? [`${many(calls.length, 'call')} ${calls.length === 1 ? 'uses' : 'use'} it`] : [], ...uses.length ? [`the flow uses it in ${many(uses.length, 'place')}`] : []];
    if (why.length) return { refused: `This ${e.kind} cannot be removed: ${listed(why)}.`, calls: shown };
    const made = this.make(`removing ${this.name(e)}`, d => d.take(e.at));
    if ('refused' in made) return { ...made, calls: [] };
    const inside = e.kind === 'system' ? many(e.system.interfaces?.length ?? 0, 'interface') : e.kind === 'message' ? many(parts.length, 'part') : '';
    return { what: `Remove this ${e.kind === 'part' && !e.message ? 'status' : e.kind}${/^[1-9]/.test(inside) ? ` and its ${inside}` : ''}`, edit: made.edit };
  }
}
const idWords = (id: string) => id.replace(/^if_/, '');
