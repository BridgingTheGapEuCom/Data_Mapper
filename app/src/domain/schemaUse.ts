import { omissions } from './cells';
import { mappingRelations } from './connections';
import { IntegrationModel } from './integration';
import { fileName, find, folderOf, mappingsOf, Schemas, type Project } from './project';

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
