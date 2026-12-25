import { Text, type Change, type FileEdit } from './change';
import { refTo } from './create';
import { findingText } from './describe';
import { withText } from './edit';
import type { BmdlDocument, UdmDocument } from './formats';
import { boundIn, find as findMapping, type Bound } from './inputEdit';
import { checkUnit, find, folderOf, mappingsOf, type Project } from './project';

// What a mapping says about itself, and what its file does: names, versions, and whether it is there at all. Its inputs
// are in inputEdit.ts, its rules in ruleEdit.ts. Nothing that uses the mapping is changed; the question says what it means there.

const ORDER = { mapping: ['id', 'name', 'description', 'schemas', 'inputs', 'output', 'let', 'operations', 'notMapped'], file: ['bmdlVersion', 'id', 'version', 'name', 'mappings'], ref: ['document', 'version', 'path'] };

export interface SchemaUse { document: string; name: string; /** The path of the file that is used now. Empty when it is not in the project. */ now: string; versions: { path: string; label: string }[] }
export interface MappingInfo {
  name: string; description: string;
  /** The definition that it makes, and the schema with it. */ fills: string; of: string;
  schemas: SchemaUse[];
  file: { path: string; name: string; version: string; /** How many other mappings are in it. */ others: number };
  /** What fills a message part with it, or reuses it. */ uses: Bound[];
}

/** What uses a mapping, without the mapping itself. */
const usesOf = (project: Project, path: string, id: string, doc: BmdlDocument) => boundIn(project, path, id, doc).filter(b => b.mapping !== id);

export function aboutMapping(project: Project, path: string, id: string): MappingInfo | undefined {
  const f = findMapping(project, path, id);
  if (!f) return undefined;
  const { mapping, doc } = f.found, titled = (document: string, s?: { doc: UdmDocument }) => s?.doc.name ?? project.schemas.find(x => x.doc.id === document)?.doc.name ?? document;
  const files = mapping.schemas.map(ref => ({ ref, now: find(ref, folderOf(path), project.schemas)[0] as { path: string; doc: UdmDocument } | undefined }));
  const out = files.find(x => x.ref.document === mapping.output.document);
  return {
    name: mapping.name ?? '', description: mapping.description ?? '',
    fills: out?.now?.doc.definitions.find(d => d.id === mapping.output.definition)?.name ?? mapping.output.definition, of: titled(mapping.output.document, out?.now),
    schemas: files.map(({ ref, now }) => {
      const all = project.schemas.filter(s => s.doc.id === ref.document), twice = (v: string) => all.filter(s => s.doc.version === v).length > 1;
      return { document: ref.document, name: titled(ref.document, now), now: now?.path ?? '', versions: [...now ? [] : [{ path: '', label: `${ref.version}, not in the project` }], ...all.map(s => ({ path: s.path, label: twice(s.doc.version) ? `${s.doc.version}, ${s.path}` : s.doc.version }))] };
    }),
    file: { path, name: doc.name ?? '', version: doc.version, others: doc.mappings.length - 1 },
    uses: usesOf(project, path, id, doc),
  };
}

/** The errors that another text of a mapping file brings, in words, wherever the file is used. */
function errorsWith(project: Project, path: string, text: string): string[] {
  const all = (p: Project) => p.units.filter(u => u.mappingFiles.some(f => f.path === path)).flatMap(u => checkUnit(p, u)).filter(f => f.severity === 'error'), next = withText(project, path, text), known = new Set(all(project).map(f => f.message));
  const names = new Map<string, string>();
  for (const { doc } of next.schemas) {
    names.set(doc.id, doc.name ?? doc.id);
    for (const d of doc.definitions) { names.set(d.id, d.name ?? d.id); if ('object' in d.type) for (const e of d.type.object.elements) names.set(e.id, e.name); }
  }
  for (const u of next.units) for (const m of mappingsOf(u)) names.set(m.mapping.id, `"${m.mapping.name ?? m.mapping.id}"`);
  return [...new Set(all(next).filter(f => !known.has(f.message)).map(f => `Will be an error: ${findingText(f, names)}`))];
}
/** A list for a question. A long one says how much more there is. */
const short = (items: string[], n = 8) => items.length > n + 1 ? [...items.slice(0, n), `${items.length - n} more`] : items;
const gone = { refused: 'This mapping is not there any more' };
const change = (path: string, text: string, label: string, question?: FileEdit['question']): Change => ({ edit: { path, text, label, question } });

export function setMapping(project: Project, path: string, id: string, key: 'name' | 'description', value: string): Change {
  const f = findMapping(project, path, id), text = new Text<BmdlDocument>(project.files.get(path)?.text ?? '');
  if (!f) return gone;
  if (key === 'name' && !value.trim()) return { refused: 'A mapping needs a name' };
  text.put(f.at, key, value.trim() || undefined, ORDER.mapping);
  return change(path, text.text, `change of the ${key} of ${f.found.mapping.name ?? id}`);
}

/** Another version of a schema, for this mapping only. It can bring errors, which are named before. */
export function setSchema(project: Project, path: string, id: string, document: string, to: string): Change {
  const f = findMapping(project, path, id), i = f?.found.mapping.schemas.findIndex(s => s.document === document) ?? -1, s = project.schemas.find(x => x.path === to);
  if (!f || i < 0 || s?.doc.id !== document) return { refused: 'This schema is not there any more' };
  const { mapping, doc } = f.found, name = s.doc.name ?? document, text = new Text<BmdlDocument>(project.files.get(path)!.text!), at = [...f.at, 'schemas', i];
  text.put(at, 'version', s.doc.version, ORDER.ref);
  // The path stays as it is written when it leads there.
  if (find({ ...mapping.schemas[i], version: s.doc.version }, folderOf(path), project.schemas)[0] !== s) text.put(at, 'path', refTo(folderOf(path), s).path, ORDER.ref);
  const errors = errorsWith(project, path, text.text), uses = usesOf(project, path, id, doc).length;
  return change(path, text.text, `version ${s.doc.version} of ${name}`, errors.length || uses > 1
    ? { text: `"${mapping.name ?? id}" will use version ${s.doc.version} of ${name}.${uses > 1 ? ` It is used in ${uses} places, and this applies to all of them.` : ''}`, items: short(errors), answer: 'Use this version' } : undefined);
}

/** The name or the version of the mapping file. What lists the file by its version is named, and not changed. */
export function setMappingFile(project: Project, path: string, key: 'name' | 'version', value: string): Change {
  const file = project.units.flatMap(u => u.mappingFiles).find(f => f.path === path);
  if (!file) return gone;
  if (key === 'version' && !value.trim()) return { refused: 'A mapping file needs a version' };
  const text = new Text<BmdlDocument>(project.files.get(path)!.text!), users = key === 'version' && value.trim() !== file.doc.version ? project.units.filter(u => u.integration && u.mappingFiles.includes(file)).map(u => `The integration "${u.integration!.doc.name ?? u.integration!.doc.id}"`) : [];
  text.put([], key, value.trim() || undefined, ORDER.file);
  return change(path, text.text, `change of the ${key} of the mapping file`, users.length ? { text: `Version ${file.doc.version} of this file is used. What uses it is not changed, and will have an error until the new version is chosen there:`, items: users, answer: 'Change the version' } : undefined);
}

/** Takes a mapping out of its file. The file stays, also without any. */
export function removeMapping(project: Project, path: string, id: string): Change {
  const f = findMapping(project, path, id);
  if (!f) return gone;
  const { mapping, doc } = f.found, name = mapping.name ?? id, text = new Text<BmdlDocument>(project.files.get(path)!.text!);
  if (usesOf(project, path, id, doc).length) return { refused: `"${name}" is still used` };
  text.take(f.at);
  return change(path, text.text, `removing mapping ${name}`, mapping.operations.length ? { text: `The mapping "${name}" and its rules are taken out of ${path}.`, answer: 'Remove the mapping' } : undefined);
}
