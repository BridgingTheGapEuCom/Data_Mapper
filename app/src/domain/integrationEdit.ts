import type { JSONPath } from 'jsonc-parser';
import type { Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { listed, many, Refusal, Text, words, type Change, type FileEdit } from './change';
import { findingText } from './describe';
import type { Operation } from './convert/adapter';
import { freeId, newMapping, refTo, usedIds, type Typed } from './create';
import { added, withText } from './edit';
import type { BmdlDocument, DefinitionRef, FileRef, Fill, IntegrationDocument, Interface, Mapping, Message, PartRef, System, UdmDocument } from './formats';
import { assignmentKey, callKey, IntegrationModel, partsOf, type Entity, type Of } from './integration';
import { find, folderOf, mappingsOf, Schemas, type Project, type Unit } from './project';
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
  file: ['document', 'version', 'path'],
  fill: ['part', 'mapping', 'inputs', 'unchanged'],
  omission: ['part', 'reason'],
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

/** The system has an interface with this method and address. */
export const offers = (system: System | undefined, o: Operation) => Boolean(system?.interfaces?.some(i => i.method?.toUpperCase() === o.method && i.address === o.address));
/** Adds interfaces for the operations of a new schema, in the same step. */
export function withInterfaces(project: Project, edit: FileEdit, integration: string, to: { system: string } | { name: string }, operations: Operation[]): Change {
  if (!project.units.some(u => u.integration?.path === integration)) return { refused: 'This integration is not there any more' };
  const c = new IntegrationEditor(project, integration).addInterfaces(to, { path: edit.path, doc: JSON.parse(edit.text) as UdmDocument }, operations);
  return 'refused' in c ? c : { edit: { ...edit, also: [...edit.also ?? [], { path: c.edit.path, text: c.edit.text }] } };
}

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
  private freeId(kind: string, name: string) { return freeId(this.project, kind, name); }
  private name(e: Entity) { return [this.model.title(e), ...e.kind === 'message' || e.kind === 'part' || e.kind === 'assignment' ? [`of ${e.face.name}`] : []].join(' '); }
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
  private asking(c: Change, text: string, along: string[], answer: string, self?: Of<'assignment'>): Change {
    if ('refused' in c) return c;
    const left = added({ project: this.project, unit: this.unit }, c.edit).errors
      // What is wrong with the assignment itself is shown with it.
      .filter(f => !self || f.at.call !== self.use.id || f.at.part !== self.part.id).map(f => this.placeOf(f));
    const items = [...along, ...new Set(left)];
    return items.length ? { edit: { ...c.edit, question: { text, items, answer } } } : c;
  }
  private placeOf(f: Finding): string {
    const e = this.model.entity(callKey(f.at.id ?? '')), part = f.at.part === undefined ? undefined : this.partName(f.at.part), face = this.model.entity(this.model.keyOf(f.at.interface ?? ''));
    const where = e?.kind === 'call' ? describe(e.use) : face?.kind === 'interface' ? `"${face.face.name}" of ${face.system.name}` : undefined;
    if (where) return `Will have an error, and is not changed: ${part ? `${part} of ` : ''}${where}`;
    return `Will be an error: ${findingText(f, new Map([...this.model.names(), ...this.model.calls.map(c => [c.id, describe(c)] as [string, string]), ...this.mappingFiles().flatMap(b => b.doc.mappings.map(m => [m.id, `"${m.name ?? m.id}"`] as [string, string]))]))}`;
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
  private refTo(s: { path: string; doc: { id: string; version: string } }) { return refTo(folderOf(this.path), s); }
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
    const made = this.make(`version of ${name}`, d => { for (const key of ['version', 'path'] as const) if (now[key] !== ref[key]) d.put(['schemas', index], key, ref[key], ORDER.file); });
    return this.asking(made, `The integration will use version ${to.doc.version} of ${name}, for all parts.`, [], 'Use this version');
  }

  // ---- what fills a message part ----

  /** All mapping files of the project. */
  private mappingFiles() { return [...new Set(this.project.units.flatMap(u => u.mappingFiles))]; }
  /** The mapping files that a part can use. Those that the integration lists come first. */
  mappingChoices(): { path: string; doc: BmdlDocument; listed: boolean }[] {
    const refs = this.model.doc.mappingFiles ?? [];
    return [...this.unit.mappingFiles.map(f => ({ ...f, listed: true })), ...this.mappingFiles().filter(f => !refs.some(r => r.document === f.doc.id)).map(f => ({ ...f, listed: false }))];
  }
  /** The schemas of a mapping, in the versions that it uses. */
  schemasOf(path: string, mapping: Mapping) { return new Schemas(this.project, mapping.schemas, folderOf(path)); }
  /** What the file says about a part of a call. */
  assignmentOf(e: Of<'assignment'>): { fill?: Fill; reason?: string; mapping?: Mapping; path?: string; state: '' | 'mapping' | 'unchanged' | 'notMapped' } {
    const fill = e.use.call.fills?.find(f => f.part === e.part.id), skipped = e.use.call.notMapped?.find(n => n.part === e.part.id), found = mappingsOf(this.unit).find(m => m.mapping.id === fill?.mapping);
    return { fill, reason: skipped?.reason, mapping: found?.mapping, path: found?.path, state: fill?.mapping !== undefined ? 'mapping' : fill?.unchanged ? 'unchanged' : skipped ? 'notMapped' : '' };
  }
  /** Takes every entry about a part out of a call, and the lists that are empty then. */
  private clear(d: Text<IntegrationDocument>, use: CallUse, part: string, keep?: 'fills' | 'notMapped') {
    for (const key of ['fills', 'notMapped'] as const) {
      if (key === keep) continue;
      const list = use.call[key] ?? [], mine = list.flatMap((x, i) => x.part === part ? [i] : []);
      if (mine.length && mine.length === list.length) d.take([...use.at, key]);
      else for (const i of mine.reverse()) d.take([...use.at, key, i]);
    }
  }
  /** Writes what fills a part, at the place of the entry that is there. */
  private write(d: Text<IntegrationDocument>, e: Of<'assignment'>, fill: Fill) {
    const { use, part } = e, i = use.call.fills?.findIndex(f => f.part === part.id) ?? -1;
    if (i < 0) this.into(d, use.at, 'fills', use.call.fills, fill, ORDER.call);
    else for (const key of ['mapping', 'inputs', 'unchanged'] as const) d.put([...use.at, 'fills', i], key, fill[key], ORDER.fill);
    this.clear(d, use, part.id, 'fills');
  }
  /** What the present assignment says and the next one does not. */
  private lost(e: Of<'assignment'>, kept: string[] = []): string[] {
    const { fill, reason } = this.assignmentOf(e);
    return [...reason?.trim() ? [`Will be removed: the reason "${reason}"`] : [], ...Object.entries(fill?.inputs ?? {}).filter(([name]) => !kept.includes(name)).map(([name, from]) => `Will be removed: "${name}" comes from ${this.originText(from)}`)];
  }
  originText(ref: PartRef): string {
    const e = this.model.entity(assignmentKey(ref)), use = this.model.entity(callKey(ref.call));
    return e?.kind === 'assignment' ? `${this.model.title(e)} of ${describe(e.use)}` : `${ref.part} of ${use?.kind === 'call' ? describe(use.use) : ref.call}, which does not exist`;
  }
  private about(e: Of<'assignment'>) { return `${this.model.title(e)} of ${describe(e.use)}`; }
  /** A mapping of the file at "path". A file that is not in the list of the integration is added there. */
  setMapping(e: Of<'assignment'>, to: { path: string; mapping: string; /** Where its inputs come from, when that is known. */ inputs?: Record<string, PartRef> }): Change {
    const file = this.mappingChoices().find(f => f.path === to.path), mapping = file?.doc.mappings.find(m => m.id === to.mapping), now = this.assignmentOf(e);
    if (!file || !mapping) return { refused: 'This mapping is no longer in the project' };
    // An origin stays when the new mapping has the same input: the same name and the same definition.
    const kept = to.inputs ? Object.entries(to.inputs) : Object.entries(now.fill?.inputs ?? {}).filter(([name]) => {
      const [a, b] = [now.mapping, mapping].map(m => m?.inputs.find(i => i.name === name)?.type);
      return a && b && a.document === b.document && a.definition === b.definition;
    });
    const made = this.make(`mapping of ${this.name(e)}`, d => {
      this.write(d, e, { part: e.part.id, mapping: mapping.id, ...kept.length && { inputs: Object.fromEntries(kept) } });
      if (!file.listed) this.into(d, [], 'mappingFiles', this.model.doc.mappingFiles, this.refTo(file), ORDER.document);
    });
    return this.asking(made, `${this.about(e)}, will be filled by "${mapping.name ?? mapping.id}".`, this.lost(e, to.inputs ? [] : kept.map(([name]) => name)), 'Use this mapping', e);
  }
  /** The definition of a part, in the schema file that the integration uses. */
  typeOf(part: { schema?: DefinitionRef }): Typed | undefined {
    const file = part.schema && this.schemaList().find(s => s.ref.document === part.schema!.document)?.file;
    return file?.doc.definitions.some(d => d.id === part.schema!.definition) ? { path: file.path, definition: part.schema!.definition } : undefined;
  }
  /** Makes a mapping for a part from the parts that it reads, and assigns it. Both files change in one step. */
  addMapping(e: Of<'assignment'>, to: { name: string; file: string; inputs: { name: string; from?: PartRef }[] }): Change {
    const parts = to.inputs.map(i => { const from = i.from && this.model.entity(assignmentKey(i.from)); return { name: i.name, type: from?.kind === 'assignment' ? this.typeOf(from.part) : undefined }; });
    const made = newMapping(this.project, { name: to.name, file: to.file, output: this.typeOf(e.part), inputs: parts });
    if ('refused' in made) return made;
    const { path, text, select, label } = made.edit, next = new IntegrationEditor(withText(this.project, path, text), this.path), there = next.model.entity(e.key);
    if (there?.kind !== 'assignment') return { refused: 'This part is no longer in the integration' };
    const c = next.setMapping(there, { path, mapping: select!, inputs: Object.fromEntries(to.inputs.map(i => [i.name.trim(), i.from!])) });
    return 'refused' in c ? c : { edit: { ...c.edit, label, select: e.key, also: [{ path, text }] } };
  }
  /** Where an input of the mapping comes from. Without an origin, it is not decided yet. */
  setOrigin(e: Of<'assignment'>, input: string, from: PartRef | undefined): Change {
    const { fill, mapping } = this.assignmentOf(e), at = [...e.use.at, 'fills', e.use.call.fills?.indexOf(fill!) ?? -1];
    if (!fill) return { refused: 'Choose a mapping first' };
    const made = this.make(`origin of "${input}"`, d => {
      const rest = Object.keys(fill.inputs ?? {}).filter(k => k !== input);
      if (from && fill.inputs) d.put([...at, 'inputs'], input, from, mapping?.inputs.map(i => i.name) ?? []);
      else if (from) d.put(at, 'inputs', { [input]: from }, ORDER.fill);
      else if (rest.length) d.put([...at, 'inputs'], input, undefined, []);
      else d.put(at, 'inputs', undefined, ORDER.fill);
    });
    return this.asking(made, `"${input}" will come from ${from ? this.originText(from) : 'a place that is not decided yet'}.`, [], 'Use this origin', e);
  }
  setUnchanged(e: Of<'assignment'>, from: PartRef): Change {
    const made = this.make(`${this.name(e)} passed on unchanged`, d => this.write(d, e, { part: e.part.id, unchanged: from }));
    return this.asking(made, `${this.about(e)}, will be passed on unchanged from ${this.originText(from)}.`, this.lost(e), 'Pass it on unchanged', e);
  }
  setOmitted(e: Of<'assignment'>, reason: string): Change {
    if (!reason.trim()) return { refused: 'Say why nothing has to fill it' };
    const { use, part } = e, i = use.call.notMapped?.findIndex(n => n.part === part.id) ?? -1;
    const made = this.make(`${this.name(e)} left out on purpose`, d => {
      if (i < 0) this.into(d, use.at, 'notMapped', use.call.notMapped, { part: part.id, reason: reason.trim() }, ORDER.call);
      else d.put([...use.at, 'notMapped', i], 'reason', reason.trim(), ORDER.omission);
      this.clear(d, use, part.id, 'notMapped');
    });
    return i < 0 ? this.asking(made, `${this.about(e)}, will be left out on purpose.`, this.lost(e), 'Leave it out', e) : made;
  }
  clearAssignment(e: Of<'assignment'>): Change {
    return this.asking(this.make(`removing what fills ${this.name(e)}`, d => this.clear(d, e.use, e.part.id)), `What fills ${this.about(e)}, will be removed.`, this.lost(e), 'Remove it', e);
  }
  /** The assignments of a call to parts that its interface does not have. */
  strayParts(use: CallUse): string[] {
    const known = new Set(partsOf(use.face).map(p => p.part.id));
    return [...new Set([...use.call.fills ?? [], ...use.call.notMapped ?? []].map(x => x.part).filter(p => !known.has(p)))];
  }
  clearStray(e: Of<'call'>, part: string): Change { return this.make(`removing the assignment to ${part}`, d => this.clear(d, e.use, part)); }

  /** The listed mapping files: the file that each one means, the files that it could mean instead, and how many parts it fills. */
  mappingList(): { ref: FileRef; file?: { path: string; doc: BmdlDocument }; others: { path: string; doc: BmdlDocument }[]; parts: number }[] {
    const all = this.mappingFiles(), used = this.model.calls.flatMap(c => c.call.fills ?? []);
    return (this.model.doc.mappingFiles ?? []).map(ref => {
      const file = find(ref, folderOf(this.path), all)[0];
      return { ref, file, others: all.filter(f => f.doc.id === ref.document && f !== file), parts: used.filter(f => file?.doc.mappings.some(m => m.id === f.mapping)).length };
    });
  }
  setMappingFile(index: number, path: string): Change {
    const now = this.model.doc.mappingFiles?.[index], to = this.mappingFiles().find(f => f.path === path);
    if (!now || !to) return { refused: 'This mapping file is no longer in the project' };
    const ref = this.refTo(to), name = to.doc.name ?? to.doc.id;
    const made = this.make(`version of ${name}`, d => { for (const key of ['version', 'path'] as const) if (now[key] !== ref[key]) d.put(['mappingFiles', index], key, ref[key], ORDER.file); });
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
  /** An interface for each operation of an imported file, in a system that is there or in a new one. What the system offers already stays as it is. */
  addInterfaces(to: { system: string } | { name: string }, schema: { path: string; doc: UdmDocument }, operations: Operation[]): Change {
    const e = 'system' in to ? this.model.entity(to.system) : undefined, name = 'name' in to ? to.name.trim() : '';
    if ('system' in to && e?.kind !== 'system') return { refused: 'This system is not there any more' };
    if ('name' in to && !name) return { refused: 'Give the system a name' };
    const system = e?.kind === 'system' ? e.system : undefined, left = operations.filter(o => !offers(system, o)), used = usedIds(this.project);
    if (!left.length) return { refused: `${system?.name} has all of these interfaces already` };
    const free = (kind: string, from: string) => { const base = `${kind}_${words(from) || 'new'}`; let id = base; for (let n = 2; used.has(id); n++) id = `${base}_${n}`; used.add(id); return id; };
    return this.make(`new interfaces of ${system?.name ?? name}`, d => {
      const made = left.map((o): Interface => {
        const id = free('if', `${system?.name ?? name} ${o.name}`), face = idWords(id);
        return { id, name: o.name, protocol: 'REST', method: o.method, address: o.address, messages: o.messages.map(({ parts, ...m }) => ({ ...m, ...parts.length && { parts: parts.map(p => ({ id: free('part', `${face} ${m.kind} ${m.status ?? ''} ${p.kind}`), kind: p.kind, schema: { document: schema.doc.id, definition: p.definition } })) } })) };
      });
      if (!d.doc.schemas.some(s => s.document === schema.doc.id)) d.add(['schemas'], this.refTo(schema));
      if (e && !Array.isArray(system!.interfaces)) d.put(e.at, 'interfaces', made, ORDER.system);
      else if (e) for (const i of made) d.add([...e.at, 'interfaces'], i);
      else d.add(['systems'], { id: free('sys', name), name, interfaces: made });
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
