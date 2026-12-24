import type { Findings } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import type { Call, DefinitionRef, Interface, Mapping, Message, PartRef } from './formats';
import { mappingsOf, folderOf, Schemas, type Project, type Unit } from './project';
import { fields, typeOf, type TreeNode } from './tree';

// The visual arrangement of one integration, or of one mapping definition. It is derived from the canonical files and
// never saved in them. A layer is a column with one or more contexts; it is not a system, a call or a mapping.

export interface Workspace { layers: Layer[] }

export interface Layer { id: string; title: string; contexts: Context[] }

/** One call to an interface or, for a mapping definition, one of its inputs or its output. */
export interface Context { id: string; title: string; detail?: string; sections: Section[] }

/** A request, response or error. Without a label, its parts are shown directly. */
export interface Section { id: string; label?: string; note?: string; parts: Part[] }

export interface Part {
  /** Unique in the workspace: the same interface can be called more than once. */
  id: string;
  ref: PartRef;
  label: string;
  schema: DefinitionRef;
  schemas: Schemas;
  /** How the part gets its content, in words. Nothing if nobody has to fill it. */
  origin?: string;
}

type Family = 'http' | 'soap' | 'messaging' | 'other';
const family = (protocol = ''): Family => {
  const p = protocol.toUpperCase();
  return ['REST', 'HTTP', 'HTTPS', 'GRAPHQL'].includes(p) ? 'http' : p === 'SOAP' ? 'soap' : ['JMS', 'EMS', 'AMQP', 'MQ', 'KAFKA', 'MQTT'].includes(p) ? 'messaging' : 'other';
};
const partNames: Record<string, string> = { payload: 'Payload', headers: 'Headers', pathParameters: 'Path parameters', queryParameters: 'Query parameters' };

// Every protocol keeps its own words: a fault is not an HTTP error, and an acknowledgement is not a response.
function messageLabel(m: Message, f: Family) {
  const name = m.kind === 'request' ? (f === 'messaging' ? 'Message' : 'Request')
    : f === 'messaging' && !m.parts?.length ? (m.kind === 'error' ? 'Negative acknowledgement' : 'Acknowledgement')
    : m.kind === 'response' ? (f === 'messaging' ? 'Reply' : 'Response')
    : m.kind === 'error' ? (f === 'soap' ? 'Fault' : f === 'messaging' ? 'Error reply' : 'Error')
    : m.kind;
  return m.status ? `${name} ${m.status}` : name;
}
const statusLabel: Record<Family, string> = { http: 'HTTP status', soap: 'Status', messaging: 'Acknowledgement status', other: 'Status' };
const partLabel = (kind: string, f: Family) => kind === 'payload' && (f === 'http' || f === 'soap') ? 'Body' : partNames[kind] ?? kind;

export function integrationWorkspace(project: Project, unit: Unit, findings: Findings): Workspace {
  const doc = unit.integration!.doc;
  const schemas = new Schemas(project, doc.schemas, unit.folder);
  const names = new Map(mappingsOf(unit).map(({ mapping }) => [mapping.id, mapping.name ?? mapping.id]));
  const interfaces = new Map(doc.systems.flatMap(s => (s.interfaces ?? []).map(i => [i.id, { system: s, face: i }] as const)));
  const calls: { call: Call; caller: string }[] = [];
  const starter = doc.systems.find(s => s.id === doc.flow.startedBy)?.name ?? doc.flow.startedBy;
  (function collect(list: Call[], caller: string) {
    for (const call of list) {
      calls.push({ call, caller });
      collect(call.calls ?? [], interfaces.get(call.interface)?.system.name ?? call.interface);
    }
  })(doc.flow.calls, starter);
  const systemOf = (id: string) => interfaces.get(calls.find(c => c.call.id === id)?.call.interface ?? '')?.system.name ?? id;

  const origin = (call: Call, part: string) => {
    const fill = call.fills?.find(f => f.part === part);
    if (fill?.mapping) return `Filled by "${names.get(fill.mapping) ?? fill.mapping}"`;
    if (fill?.unchanged) return `Passed on unchanged from ${systemOf(fill.unchanged.call)}`;
    const skipped = call.notMapped?.find(n => n.part === part);
    if (skipped) return `Not needed: ${skipped.reason}`;
    // Whether something still has to fill the part is the checker's decision.
    const open = findings.find(f => f.rule === 'completeness' && f.at.call === call.id && f.at.part === part);
    return open && (open.severity === 'info' ? 'Optional, no mapping' : 'No mapping yet');
  };
  const context = (call: Call, caller: string, face: Interface): Context => {
    const f = family(face.protocol);
    const part = (id: string, label: string, schema: DefinitionRef): Part => ({ id: `${call.id}/${id}`, ref: { call: call.id, part: id }, label, schema, schemas, origin: origin(call, id) });
    const section = (m: Message, i: number): Section => ({
      id: `${call.id}:${m.kind}:${i}`,
      label: messageLabel(m, f),
      note: [m.description, !m.parts?.length && 'no content'].filter(Boolean).join(', ') || undefined,
      parts: (m.parts ?? []).map(p => part(p.id, partLabel(p.kind, f), p.schema)),
    });
    const status: Section[] = face.status ? [{ id: `${call.id}:status`, parts: [part(face.status.id, statusLabel[f], face.status.schema)] }] : [];
    const all = face.messages.map((m, i) => ({ m, s: section(m, i) }));
    return {
      id: call.id,
      title: face.name,
      detail: [face.protocol, face.method, face.address, `called by ${caller}`].filter(Boolean).join(' · '),
      sections: [...all.filter(x => x.m.kind === 'request').map(x => x.s), ...status, ...all.filter(x => x.m.kind !== 'request').map(x => x.s)],
    };
  };
  // The first arrangement gives every call a column. Nothing else depends on that.
  return {
    layers: calls.map(({ call, caller }) => {
      const found = interfaces.get(call.interface);
      return {
        id: call.id,
        title: found?.system.name ?? call.interface,
        contexts: [found ? context(call, caller, found.face) : { id: call.id, title: `Unknown interface ${call.interface}`, sections: [] }],
      };
    }),
  };
}

export function mappingWorkspace(project: Project, path: string, mapping: Mapping): Workspace {
  const schemas = new Schemas(project, mapping.schemas, folderOf(path));
  const layer = (id: string, title: string, detail: string, schema: DefinitionRef): Layer => ({
    id,
    title,
    contexts: [{
      id,
      title: detail,
      detail: schemas.document(schema.document)?.name ?? schema.document,
      sections: [{ id: `${id}:`, parts: [{ id, ref: { call: '', part: id }, label: schemas.definition(schema.definition)?.name ?? schema.definition, schema, schemas }] }],
    }],
  });
  return {
    layers: [
      ...mapping.inputs.map(i => layer(`input:${i.name}`, i.name, 'Input', i.type)),
      layer('output', 'Output', 'Filled by this mapping', mapping.output),
    ],
  };
}

// ---- columns: the layers, and the contexts that the architect opened in a column of their own ----

export interface Column {
  id: string;
  layer: string;
  title: string;
  subtitle?: string;
  detail?: string;
  roots: TreeNode[];
  /** For every part in this column: the rows that stand for it when a field is not visible, from the part outwards. */
  parts: Record<string, string[]>;
  /** Set for a temporary column: the node it was opened from. */
  view?: string;
}

const partNode = (p: Part): TreeNode => ({
  key: p.id, kind: 'part', label: p.label, detail: p.origin, path: [],
  children: () => fields(typeOf(p.schema), p.schemas, p.id),
});
const sectionNode = (s: Section): TreeNode[] => s.label === undefined ? s.parts.map(partNode)
  : [{ key: s.id, kind: 'section', label: s.label, detail: s.note, ...s.parts.length && { children: () => s.parts.map(partNode) } }];

export function columns(workspace: Workspace, opened: string[], hidden: string[] = []): Column[] {
  return workspace.layers.filter(l => !hidden.includes(l.id)).flatMap(layer => {
    const [first, ...more] = layer.contexts;
    const inside = (c: Context) => c.sections.flatMap(sectionNode);
    const rowsOf = (s: Section, around: string[]) => s.parts.map(p => [p.id, [p.id, ...s.label === undefined ? [] : [s.id], ...around]] as [string, string[]]);
    const main: Column = {
      id: layer.id, layer: layer.id, title: layer.title,
      ...!more.length && { subtitle: first?.title, detail: first?.detail },
      roots: more.length ? layer.contexts.map(c => ({ key: c.id, kind: 'group', label: c.title, detail: c.detail, children: () => inside(c) })) : first ? inside(first) : [],
      parts: Object.fromEntries(layer.contexts.flatMap(c => c.sections.flatMap(s => rowsOf(s, more.length ? [c.id] : [])))),
    };
    const views = layer.contexts.flatMap(c => c.sections.flatMap(s => [
      { key: s.id, title: s.label, roots: s.parts.map(partNode), parts: s.parts.map(p => p.id) },
      ...s.parts.map(p => ({ key: p.id, title: s.label ? `${s.label} · ${p.label}` : p.label, roots: partNode(p).children!(), parts: [p.id] })),
    ])).filter(v => opened.includes(v.key) && v.roots.length)
      .map((v): Column => ({ id: `view:${v.key}`, layer: layer.id, title: layer.title, subtitle: v.title, detail: 'Opened in its own column', roots: v.roots, parts: Object.fromEntries(v.parts.map(p => [p, [p]])), view: v.key }));
    return [main, ...views];
  });
}

/** What is open at first: the messages and their content, but not the headers or anything nested. */
export function firstExpanded(roots: TreeNode[]): string[] {
  // A column of one part often has a single field that contains the rest.
  if (roots.length === 1 && roots[0].kind === 'field') return [roots[0].key];
  return roots.flatMap(n => n.kind === 'section' || n.kind === 'group' ? [n.key, ...firstExpanded(n.children?.() ?? [])]
    : n.kind === 'part' && n.label !== partNames.headers ? [n.key] : []);
}
