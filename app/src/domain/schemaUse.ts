import { omissions } from './cells';
import { mappingRelations } from './connections';
import { IntegrationModel } from './integration';
import type { Finding } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { checkUnit, fileName, find, folderOf, mappingsOf, Schemas, type Project } from './project';
import { checkSchema } from './schema';

// What uses a field or a definition of a schema outside of the schema: the rules that name it, the mappings that read or
// make it, and the message parts that it describes. A copy of a whole object names the object, and not the fields inside.

export interface SchemaUser {
  /** The file of the mapping or the integration. */
  path: string; name: string;
  /** What it does with the field, such as "reads order.currency". */
  text: string;
  /** For a mapping: its ID and the field to show there. */ mapping?: string; field?: string;
  /** For an integration: the message part to show. */ part?: { interface: string; part: string };
}

/** The mappings and integrations that name each ID of a schema, also as a step on the way to a field. It is quick, because it does not say what they do with it. */
export function usedIn(project: Project, path: string): Map<string, SchemaUser[]> {
  const doc = project.schemas.find(s => s.path === path)?.doc, out = new Map<string, Set<SchemaUser>>();
  if (!doc) return new Map();
  const add = (id: string, by: SchemaUser) => out.set(id, (out.get(id) ?? new Set()).add(by));
  const strings = (x: unknown, by: SchemaUser): void => { if (typeof x === 'string') add(x, by); else if (typeof x === 'object' && x !== null) Object.values(x).forEach(v => strings(v, by)); };
  const own = (refs: { document: string; version: string; path?: string }[], folder: string) => refs.some(r => r.document === doc.id && find(r, folder, project.schemas)[0]?.path === path);
  for (const unit of project.units) {
    for (const { mapping, path: file } of mappingsOf(unit)) if (own(mapping.schemas, folderOf(file))) strings(mapping, { path: file, mapping: mapping.id, name: mapping.name ?? mapping.id, text: 'uses something inside of it' });
    const { path: file = '', doc: integration } = unit.integration ?? {}, by: SchemaUser = { path: file, name: integration?.name ?? fileName(file), text: 'describes a message with it' };
    if (unit.integration && own(unit.integration.doc.schemas, unit.folder)) for (const part of unit.integration.doc.systems.flatMap(s => s.interfaces ?? []).flatMap(f => f.messages).flatMap(m => m.parts ?? [])) if (part.schema?.document === doc.id) add(part.schema.definition, by);
  }
  return new Map([...out].map(([id, by]) => [id, [...by]]));
}
/** What the checker says about a schema and everything that uses it, before and after a change of it. */
export interface Consequence { finding: Finding; name: string; path: string; mapping?: string }
/** All findings about a schema and what uses it. The key is the same as long as the finding is. */
export function findingsOf(p: Project, path: string): Map<string, Consequence> {
  const id = p.schemas.find(s => s.path === path)?.doc.id, out = new Map<string, Consequence>(), add = (c: Consequence) => out.set([c.path, c.mapping, c.finding.severity, c.finding.rule, c.finding.message].join('\n'), c);
  for (const finding of checkSchema(p, path)) add({ finding, path, name: p.schemas.find(s => s.path === path)?.doc.name ?? fileName(path) });
  for (const unit of p.units) {
    const uses = (refs: { document: string; version: string; path?: string }[], folder: string) => refs.some(r => r.document === id && find(r, folder, p.schemas)[0]?.path === path), mappings = mappingsOf(unit);
    if (!mappings.some(m => uses(m.mapping.schemas, folderOf(m.path))) && !(unit.integration && uses(unit.integration.doc.schemas, unit.folder))) continue;
    for (const finding of checkUnit(p, unit)) { const m = mappings.find(m => m.mapping.id === finding.at.mapping); add({ finding, path: m?.path ?? unit.integration?.path ?? unit.folder, mapping: m?.mapping.id, name: m ? m.mapping.name ?? m.mapping.id : unit.integration?.doc.name ?? fileName(unit.folder) }); }
  }
  return out;
}
export function consequences(project: Project, next: Project, path: string): { added: Consequence[]; gone: Consequence[] } {
  const [before, after] = [project, next].map(p => findingsOf(p, path)), without = (a: Map<string, Consequence>, b: Map<string, Consequence>) => [...a].filter(([k]) => !b.has(k)).map(([, c]) => c);
  return { added: without(after, before), gone: without(before, after) };
}
export function schemaUsers(project: Project, path: string, id: string): SchemaUser[] {
  const doc = project.schemas.find(s => s.path === path)?.doc, out = new Map<string, SchemaUser>();
  if (!doc) return [];
  const add = (u: SchemaUser) => { const key = `${u.path}#${u.mapping} ${u.text}`; if (!out.has(key)) out.set(key, u); };
  for (const unit of project.units) {
    for (const { mapping: m, path: file } of mappingsOf(unit)) {
      // The same ID can be in another version of the schema, which is not this one.
      if (!m.schemas.some(ref => ref.document === doc.id && find(ref, folderOf(file), project.schemas)[0]?.path === path)) continue;
      const names = new Schemas(project, m.schemas, folderOf(file)).names(), user = { path: file, mapping: m.id, name: m.name ?? m.id };
      const say = (what: string, key: string) => add({ ...user, field: key, text: `${what} ${key.replace(/^input:/, '').split('/').slice(key.startsWith('input:') ? 0 : 1).map(x => names.get(x) ?? x).join('.')}` }), here = (key: string) => key.includes('/') && key.endsWith(`/${id}`);
      if (m.output.definition === id) add({ ...user, field: 'output', text: 'makes it' });
      for (const i of m.inputs) if (i.type.definition === id) add({ ...user, field: `input:${i.name}`, text: `reads it as ${i.name}` });
      // Without the other mappings, the rules of a reused one are only listed where they are written.
      for (const r of mappingRelations(m, [m])) {
        if (here(r.target)) say('fills', r.target);
        for (const s of r.sources) if (here(s.key) && (s.role === 'value' || !r.sources.some(x => x.key === s.key && x.role === 'value'))) say(s.role === 'value' ? 'reads' : 'tests', s.key);
      }
      for (const key of omissions({ mapping: m, others: [m] }, 'output').keys()) if (here(key)) say('leaves out', key);
    }
    if (!unit.integration || find(unit.integration.doc.schemas.find(s => s.document === doc.id) ?? { document: '', version: '' }, unit.folder, project.schemas)[0]?.path !== path) continue;
    const { path: file, doc: integration } = unit.integration, model = new IntegrationModel(integration);
    for (const s of integration.systems) for (const face of s.interfaces ?? []) for (const part of face.messages.flatMap(m => m.parts ?? [])) if (part.schema?.definition === id) {
      const e = model.entity(model.keyOf(part.id));
      add({ path: file, name: integration.name ?? fileName(file), part: { interface: face.id, part: part.id }, text: `${e ? model.title(e) : part.id} of ${face.name}, ${s.name}` });
    }
  }
  return [...out.values()];
}
