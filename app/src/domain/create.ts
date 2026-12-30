import { Text, words, type Change, type FileEdit } from './change';
import { companionOf, companionText, type Companion, type Imported as Links } from './convert/companion';
import { rewritten } from './convert/decide';
import { sha256 } from './convert/sha256';
import type { BmdlDocument, Definition, DefinitionRef, FileRef, Mapping, UdmDocument } from './formats';
import { fileName, folderOf, join, LARGE_SCHEMA, originalsOf, relative, usesNew, type Project, onlyRead } from './project';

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
export interface Imported { name: string; file: string; format: string; definitions: Definition[]; originals: { path: string; bytes: Uint8Array }[]; /** Where everything comes from, with the IDs of the import, and which IDs became others. */ links: Links; ids?: Map<string, string>; /** Of a schema that is there: its file, and the number of the new version. */ newer?: { path: string; version: string } }
/** A number for the next version that no version of the schema has. It is only a suggestion. */
export function nextVersion(project: Project, { id, version }: UdmDocument): string {
  const all = project.schemas.filter(s => s.doc.id === id).map(s => s.doc.version), [, start, last] = /^(.*?)(\d+)$/.exec(version) ?? [, `${version}.`, '0'];
  for (let n = Number(last) + 1; ; n++) if (!all.includes(`${start}${n}`)) return `${start}${n}`;
}
/** A schema from another format, with its originals beside it in a folder of their own. */
export function importedSchema(project: Project, { name, file: path, format, definitions, originals, links, ids, newer }: Imported): Change {
  const before = newer && project.schemas.find(s => s.path === newer.path)?.doc, version = newer ? newer.version.trim() : VERSION;
  if (newer && !before) return { refused: 'The version that this one follows is not there any more' };
  if (!version) return { refused: 'Give the new version a number' };
  if (before && project.schemas.some(s => s.doc.id === before.id && s.doc.version === version)) return { refused: `There is a version ${version} already` };
  const c = newSchema(project, { name: before ? before.name?.trim() || before.id : name, file: path });
  if ('refused' in c) return c;
  const kept = keep(project, path, version, originals);
  if ('refused' in kept) return kept;
  const { definitions: _, source: _old, ...head } = before ? { ...before, version } : JSON.parse(c.edit.text) as UdmDocument, companion = linksFile(project, path, companionOf({ id: head.id, version }, kept.files, links, ids));
  if ('refused' in companion) return companion;
  const [main, ...others] = kept.files.map(f => f.path), text = file({ ...head, ...usesNew(definitions) ? { udmVersion: '0.2' } : head.udmVersion === '0.2' && { udmVersion: '0.1' }, source: { format, main, ...others.length && { others }, links: companion.name }, definitions });
  // A schema that cannot be opened again would be of no use.
  if (tooLarge(text)) return { refused: `The schema would have more than ${LARGE_SCHEMA / 1e6} MB. Take over less.` };
  return { edit: { path, text, label: before ? `import of ${before.name ?? before.id} ${version}` : `import of ${name.trim()}`, also: [...kept.also, companion.also] } };
}
const tooLarge = (text: string) => new TextEncoder().encode(text).length > LARGE_SCHEMA;
/** The originals in a folder of their own beside the schema. */
function keep(project: Project, path: string, version: string, originals: Imported['originals']): { refused: string } | { files: Companion['files']; also: NonNullable<FileEdit['also']> } {
  const base = fileName(path).replace(/\.udm\.json$/, ''), beside = folderOf(path), wanted = ['originals', base.endsWith(`-${pathVersion(version)}`) ? base : `${base}-${pathVersion(version)}`].join('/');
  // Nothing is overwritten or shared: another import has another folder, also where upper and lower case are the same.
  const there = [...project.files.keys()].map(p => p.toLowerCase()), taken = (f: string) => there.some(p => p === join(beside, f).toLowerCase() || p.startsWith(`${join(beside, f).toLowerCase()}/`));
  let folder = wanted;
  for (let n = 2; taken(folder); n++) folder = `${wanted}-${n}`;
  const files = originals.map(o => ({ path: join(beside, `${folder}/${o.path}`), text: o.bytes })), wrong = files.map(f => wrongPath(project, f.path)).find(Boolean);
  if (wrong) return { refused: `An original cannot be kept: ${wrong}` };
  return { files: originals.map(o => ({ path: `${folder}/${o.path}`, sha256: sha256(o.bytes) })), also: files };
}
/** The file with the links, beside the schema. One that is there is never overwritten: it can be of a newer application. */
function linksFile(project: Project, path: string, c: Companion): { refused: string } | { name: string; also: { path: string; text: string } } {
  const base = fileName(path).replace(/\.udm\.json$/, ''), text = companionText(c), at = (n: number) => `${base}${n > 1 ? `-${n}` : ''}.source.json`, there = new Set([...project.files.keys()].map(p => p.toLowerCase()));
  if (tooLarge(text)) return { refused: `The file with the links to the original would have more than ${LARGE_SCHEMA / 1e6} MB. Take over less.` };
  let n = 1;
  while (there.has(join(folderOf(path), at(n)).toLowerCase())) n++;
  return { name: at(n), also: { path: join(folderOf(path), at(n)), text } };
}

/** What connects a schema with its original again. "file" is where an original is now, if it is in the project already. */
export interface Connected { path: string; format: string; originals: { path: string; file: string; bytes: Uint8Array }[]; links: Links; ids: Map<string, string> }
/** The schema stays as it is. It only gets the file with the links, and its originals if it has none. */
export function connectedSchema(project: Project, { path, format, originals, links, ids }: Connected): Change {
  const doc = project.schemas.find(s => s.path === path)?.doc;
  if (!doc) return { refused: 'The schema is not there any more' };
  const own = originalsOf({ path, doc }), names = [doc.source?.main ?? '', ...doc.source?.others ?? []], text = new Text<UdmDocument>(project.files.get(path)!.text!);
  let kept: Exclude<ReturnType<typeof keep>, { refused: string }>, use = links;
  if (own.length) {
    if (originals.some(o => !own.includes(o.file))) return { refused: 'The original uses a file that the schema does not name' };
    // Their numbers are the ones of the schema, whatever order they were read in.
    const at = originals.map(o => own.indexOf(o.file)), bytes = new Map(originals.map(o => [o.file, o.bytes])), without = own.find(p => !bytes.has(p));
    if (without) return { refused: `${without} is an original of this schema, but nothing refers to it` };
    kept = { files: own.map((p, i) => ({ path: names[i], sha256: sha256(bytes.get(p)!) })), also: [] };
    use = { ...links, links: Object.fromEntries(Object.entries(links.links).map(([id, all]) => [id, all.map(a => a.replace(/^\d+/, n => String(at[Number(n)])))])) };
  } else {
    const k = keep(project, path, doc.version, originals);
    if ('refused' in k) return k;
    kept = k;
  }
  const companion = linksFile(project, path, companionOf(doc, kept.files, use, ids));
  if ('refused' in companion) return companion;
  if (own.length) text.put(['source'], 'links', companion.name, ['format', 'main', 'others', 'links']);
  else { const [main, ...others] = kept.files.map(f => f.path); text.put([], 'source', { format, main, ...others.length && { others }, links: companion.name }, ['udmVersion', 'id', 'version', 'name', 'source', 'definitions']); }
  return { edit: { path, text: text.text, label: 'connection with the original', also: [...kept.also, companion.also] } };
}

/** A definition of a schema file. */
/**
 * The schema and its links after the original was read again. The links are a new file, and the old one stays. So the
 * schema file is the only one that is replaced: before it is written, the old two belong together, and afterwards the new two.
 */
export function rereadSchema(project: Project, path: string, { doc, companion }: { doc: UdmDocument; companion: Companion }): Change {
  const text = project.files.get(path)?.text, c = linksFile(project, path, companion);
  if (text === undefined || !doc.source) return { refused: 'The schema is not there any more' };
  if ('refused' in c) return c;
  const next = rewritten(text, { ...doc, source: { ...doc.source, links: c.name } });
  if (tooLarge(next)) return { refused: `The schema would have more than ${LARGE_SCHEMA / 1e6} MB` };
  return { edit: { path, text: next, label: 'new reading of the original', also: [c.also] } };
}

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
  const why = there && onlyRead(there.doc);
  if (why) return { refused: why };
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
