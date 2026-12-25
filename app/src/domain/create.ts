import { Text, words, type Change, type FileEdit } from './change';
import type { BmdlDocument, Definition, DefinitionRef, FileRef, Mapping, UdmDocument } from './formats';
import { fileName, folderOf, join, LARGE_SCHEMA, relative, type Project } from './project';

// New files, and new mappings in a file. Nothing is decided for the architect: what they have not said is left out, and
// the checker says that it is missing.

/** An ID that nothing in the project has, so that it can never be mistaken for something else. */
export function freeId(project: Project, kind: string, name: string): string {
  const used = usedIds(project), id = `${kind}_${words(name) || 'new'}`;
  for (let n = 1; ; n++) if (!used.has(n > 1 ? `${id}_${n}` : id)) return n > 1 ? `${id}_${n}` : id;
}
export const usedIds = (project: Project) => new Set([...project.files.values()].flatMap(f => /(^|\/)integration\.json$|\.(udm|bmdl)\.json$/.test(f.path) ? [...f.text?.matchAll(/"id"\s*:\s*"([^"]*)"/g) ?? []].map(m => m[1]) : []));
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
/** A version as part of a path. */
const pathVersion = (v: string) => v.replace(/[^\w.-]+/g, '-').replace(/^\.+|\.+$/g, '') || 'new';
/** The file for another version of a schema, beside the one that is there. */
export const versionPath = (path: string, from: string, to: string) => { const base = fileName(path).replace(/\.udm\.json$/, ''), old = `-${pathVersion(from)}`; return join(folderOf(path), `${base.endsWith(old) ? base.slice(0, -old.length) : base}-${pathVersion(to)}.udm.json`); };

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

/** What an import gives, and the files that it used, the main one first. */
export interface Imported { name: string; file: string; format: string; definitions: Definition[]; originals: { path: string; bytes: Uint8Array }[]; /** Of a schema that is there: its file, and the number of the new version. */ newer?: { path: string; version: string } }
/** A number for the next version that no version of the schema has. It is only a suggestion. */
export function nextVersion(project: Project, { id, version }: UdmDocument): string {
  const all = project.schemas.filter(s => s.doc.id === id).map(s => s.doc.version), [, start, last] = /^(.*?)(\d+)$/.exec(version) ?? [, `${version}.`, '0'];
  for (let n = Number(last) + 1; ; n++) if (!all.includes(`${start}${n}`)) return `${start}${n}`;
}
/** A schema from another format, with its originals beside it in a folder of their own. */
export function importedSchema(project: Project, { name, file: path, format, definitions, originals, newer }: Imported): Change {
  const before = newer && project.schemas.find(s => s.path === newer.path)?.doc, version = newer ? newer.version.trim() : VERSION;
  if (newer && !before) return { refused: 'The version that this one follows is not there any more' };
  if (!version) return { refused: 'Give the new version a number' };
  if (before && project.schemas.some(s => s.doc.id === before.id && s.doc.version === version)) return { refused: `There is a version ${version} already` };
  const c = newSchema(project, { name: before ? before.name?.trim() || before.id : name, file: path });
  if ('refused' in c) return c;
  const base = fileName(path).replace(/\.udm\.json$/, ''), beside = folderOf(path), wanted = ['originals', base.endsWith(`-${pathVersion(version)}`) ? base : `${base}-${pathVersion(version)}`].join('/');
  // Nothing is overwritten or shared: another import has another folder, also where upper and lower case are the same.
  const there = [...project.files.keys()].map(p => p.toLowerCase()), taken = (f: string) => there.some(p => p === join(beside, f).toLowerCase() || p.startsWith(`${join(beside, f).toLowerCase()}/`));
  let folder = wanted;
  for (let n = 2; taken(folder); n++) folder = `${wanted}-${n}`;
  const files = originals.map(o => ({ path: join(beside, `${folder}/${o.path}`), text: o.bytes })), wrong = files.map(f => wrongPath(project, f.path)).find(Boolean);
  if (wrong) return { refused: `An original cannot be kept: ${wrong}` };
  const [main, ...others] = originals.map(o => `${folder}/${o.path}`);
  const { definitions: _, source: _old, ...head } = before ? { ...before, version } : JSON.parse(c.edit.text) as UdmDocument, text = file({ ...head, source: { format, main, ...others.length && { others } }, definitions });
  // A schema that cannot be opened again would be of no use.
  if (new TextEncoder().encode(text).length > LARGE_SCHEMA) return { refused: `The schema would have more than ${LARGE_SCHEMA / 1e6} MB. Take over less.` };
  return { edit: { path, text, label: before ? `import of ${before.name ?? before.id} ${version}` : `import of ${name.trim()}`, also: files } };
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
