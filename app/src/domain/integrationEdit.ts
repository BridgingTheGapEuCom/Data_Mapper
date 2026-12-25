import type { JSONPath } from 'jsonc-parser';
import { listed, many, Refusal, Text, words, type Change, type FileEdit } from './change';
import type { IntegrationDocument, Interface, Message } from './formats';
import { callKey, IntegrationModel, type Entity, type Of } from './integration';
import { mappingsOf, type Project } from './project';
import { calledBy, callTitle, family, messageLabel, partLabel, partNames, type CallUse } from './workspace';

// Changes to the systems of an integration file. The flow is never changed along with them: what it still uses cannot
// be removed, and the IDs that it refers to stay the same.

const ORDER = {
  document: ['integrationVersion', 'id', 'version', 'name', 'description', 'schemas', 'mappingFiles', 'systems', 'flow'],
  system: ['id', 'name', 'interfaces'],
  interface: ['id', 'name', 'logicalName', 'protocol', 'method', 'address', 'status', 'messages'],
  message: ['kind', 'status', 'description', 'parts'],
  part: ['id', 'kind', 'schema'],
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

const describe = (c: CallUse) => `"${callTitle(c)}" of ${c.systemName}, ${calledBy(c)}`;

export class IntegrationEditor {
  readonly model: IntegrationModel;
  private readonly text: string;
  constructor(private readonly project: Project, private readonly path: string) {
    const unit = project.units.find(u => u.integration?.path === path)!;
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
