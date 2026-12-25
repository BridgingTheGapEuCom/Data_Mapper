import { Text, words, type Change, type FileEdit } from './change';
import type { BmdlDocument, DefinitionRef, FileRef, Mapping, UdmDocument } from './formats';
import { fileName, folderOf, relative, type Project } from './project';

// New files, and new mappings in a file. Nothing is decided for the architect: what they have not said is left out, and
// the checker says that it is missing.

/** An ID that nothing in the project has, so that it can never be mistaken for something else. */
export function freeId(project: Project, kind: string, name: string): string {
  const used = new Set([...project.files.values()].flatMap(f => /(^|\/)integration\.json$|\.(udm|bmdl)\.json$/.test(f.path) ? [...f.text?.matchAll(/"id"\s*:\s*"([^"]*)"/g) ?? []].map(m => m[1]) : [])), id = `${kind}_${words(name) || 'new'}`;
  for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
}
/** The entry with which a file in this folder lists another document. */
export const refTo = (folder: string, s: { path: string; doc: { id: string; version: string } }): FileRef => ({ document: s.doc.id, version: s.doc.version, path: relative(folder, s.path) });

export const foldersOf = (project: Project) => [...new Set([...project.files.keys()].flatMap(p => p.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))))].sort();
/** A name as part of a path. */
export const pathName = (name: string) => words(name).replaceAll('_', '-');
/** What is wrong with the path of a new file. It has to work on every system, and to be found when the folder is read again. */
function wrongPath(project: Project, path: string): string | undefined {
  if (path.split('/').some(s => !s.trim() || /^\.|[\\:*?"<>|\p{Cc}]|[. ]$/u.test(s) || s === 'node_modules')) return `"${path}" cannot be used. Give a path inside the project folder, with "/" between the folders.`;
  if ([...project.files.keys()].some(p => p.toLowerCase() === path.toLowerCase())) return `${path} exists already`;
}
const file = (doc: unknown) => `${JSON.stringify(doc, null, 2)}\n`;
const VERSION = '0.1';

export const integrationPath = (folder: string) => [folder.trim().replace(/\/+$/, ''), 'integration.json'].filter(Boolean).join('/');
/** An integration with the system that starts it, and nothing else. */
export function newIntegration(project: Project, { name, folder, system }: { name: string; folder: string; system: string }): Change {
  if (!name.trim()) return { refused: 'Give the integration a name' };
  if (!system.trim()) return { refused: 'Say which system starts the integration' };
  const path = integrationPath(folder), wrong = wrongPath(project, path), starter = freeId(project, 'sys', system);
  if (wrong) return { refused: wrong };
  const doc = { integrationVersion: '0.1', id: freeId(project, 'int', name), version: VERSION, name: name.trim(), schemas: [], mappingFiles: [], systems: [{ id: starter, name: system.trim() }], flow: { startedBy: starter, calls: [] } };
  return { edit: { path, text: file(doc), label: `new integration ${name.trim()}` } };
}

/** A schema without definitions. */
export function newSchema(project: Project, { name, file: path }: { name: string; file: string }): Change {
  if (!name.trim()) return { refused: 'Give the schema a name' };
  const wrong = wrongPath(project, path);
  if (wrong) return { refused: wrong };
  if (!/[^/]\.udm\.json$/.test(path)) return { refused: 'The name of a schema file ends with .udm.json' };
  return { edit: { path, text: file({ udmVersion: '0.1', id: freeId(project, 'udm', name), version: VERSION, name: name.trim(), definitions: [] }), label: `new schema ${name.trim()}` } };
}

/** A definition of a schema file. */
export interface Typed { path: string; definition: string }
export interface NewMapping { name: string; /** A mapping file that is there, or the path of a new one. */ file: string; output?: Typed; inputs: { name: string; type?: Typed }[] }
/** A mapping without rules, in a new file or at the end of one that is there. "select" is its ID. */
export function newMapping(project: Project, { name, file: path, output, inputs }: NewMapping): Change {
  if (!name.trim()) return { refused: 'Give the mapping a name' };
  if (!output) return { refused: 'Choose what the mapping fills' };
  if (!inputs.length) return { refused: 'A mapping needs at least one input' };
  const names = inputs.map(i => i.name.trim());
  for (const [i, n] of names.entries()) {
    if (!inputs[i].type) return { refused: n ? `Choose what "${n}" is` : 'Choose what each input is' };
    if (!n) return { refused: 'Give each input a name' };
    if (n.includes('.')) return { refused: `The name "${n}" cannot contain a dot` };
    if (names.indexOf(n) < i) return { refused: `Two inputs are called "${n}"` };
  }
  const there = project.units.flatMap(u => u.mappingFiles).find(f => f.path === path), wrong = there ? undefined : wrongPath(project, path);
  if (wrong) return { refused: wrong };
  if (!there && !/[^/]\.bmdl\.json$/.test(path)) return { refused: 'The name of a mapping file ends with .bmdl.json' };
  const schemas = new Map<string, { path: string; doc: UdmDocument }>(), typed = (t: Typed): DefinitionRef | undefined => {
    const s = project.schemas.find(x => x.path === t.path), other = s && schemas.get(s.doc.id);
    if (!s || (other && other !== s)) return undefined;
    schemas.set(s.doc.id, s);
    return { document: s.doc.id, definition: t.definition };
  };
  const [to, ...from] = [output, ...inputs.map(i => i.type!)].map(typed);
  if (!to || from.some(t => !t)) return { refused: 'A mapping can use only one version of a schema' };
  const mapping: Mapping = { id: freeId(project, 'map', name), name: name.trim(), schemas: [...schemas.values()].map(s => refTo(folderOf(path), s)), inputs: names.map((n, i) => ({ name: n, type: from[i]! })), output: to, operations: [] };
  const edit: Pick<FileEdit, 'label' | 'select'> = { label: `new mapping ${name.trim()}`, select: mapping.id };
  if (!there) return { edit: { ...edit, path, text: file({ bmdlVersion: '0.1', id: freeId(project, 'bmdl', fileName(path).replace(/\.bmdl\.json$/, '')), version: VERSION, name: name.trim(), mappings: [mapping] }) } };
  const text = new Text<BmdlDocument>(project.files.get(path)!.text!);
  text.add(['mappings'], mapping);
  return { edit: { ...edit, path, text: text.text } };
}
