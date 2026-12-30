import { check, newerThan01, objectOf, open, partsOf, unknownIn, type Finding, type Findings, type Source } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { parser } from 'lezer-feel';
import { readable } from './convert/bytes';
import type { BmdlDocument, Definition, Element, FileRef, IntegrationDocument, Mapping, ObjectType, Type, UdmDocument } from './formats';

/** What a file is written with. An original of a schema is kept as bytes, so that nothing in it changes. */
export type Content = string | Uint8Array;
/** Paths are relative to the project folder and use "/". No text means that the file is too large to show. An original that is not read from the folder yet has its bytes; the text is only to show it. */
export interface ProjectFile { path: string; text?: string; bytes?: Uint8Array }

/** The largest files whose content is read. A schema can be large; anything else is rarely worth showing. */
export const LARGE = 5_000_000, LARGE_SCHEMA = 25_000_000;
export const contentOf = (f: ProjectFile | undefined): Content | undefined => f?.bytes ?? f?.text;
export const fileOf = (path: string, content: Content): ProjectFile => typeof content === 'string' ? { path, text: content } : { path, bytes: content, ...content.length <= LARGE && { text: readable(content) } };

/** A folder that is checked as a whole: an integration, or mappings that belong to no integration. */
export interface Unit {
  folder: string;
  integration?: { path: string; doc: IntegrationDocument };
  mappingFiles: { path: string; doc: BmdlDocument }[];
}

export interface Project {
  files: Map<string, ProjectFile>;
  units: Unit[];
  schemas: { path: string; doc: UdmDocument }[];
  payloads: string[];
  /** Canonical files that are not valid JSON or do not have the expected structure. */
  broken: string[];
  source: Source;
}

export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

// What is not known in a file, looked for once.
const unknowns = new WeakMap<object, ReturnType<typeof unknownIn>>();
const unknownInDoc = (doc: object) => unknowns.get(doc) ?? unknowns.set(doc, unknownIn(doc)).get(doc)!;
/** What a schema or a mapping file has that is not known here. Such a file is only for reading, because a change could break it. */
export const unknownOf = (project: Project, path: string) => {
  const doc = project.schemas.find(s => s.path === path)?.doc ?? project.units.flatMap(u => u.mappingFiles).find(f => f.path === path)?.doc;
  return doc ? unknownInDoc(doc) : [];
};
/** Why a schema or a mapping file is not changed, or nothing when it can be. */
export const onlyRead = (doc: UdmDocument | BmdlDocument): string | undefined => unknownInDoc(doc).length ? 'This file has something that is not known here, so it is only for reading' : undefined;

/** Resolves a relative path against a folder. */
export function join(folder: string, path: string) {
  const parts: string[] = [];
  for (const s of `${folder}/${path}`.split('/')) {
    if (s === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
    else if (s && s !== '.') parts.push(s);
  }
  return parts.join('/');
}

/** The path of a file as another file in this folder refers to it. */
export function relative(folder: string, path: string) {
  const [a, b] = [folder, path].map(p => p.split('/').filter(Boolean));
  let n = 0;
  while (n < a.length && n < b.length - 1 && a[n] === b[n]) n++;
  return [...a.slice(n).map(() => '..'), ...b.slice(n)].join('/');
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isList = (x: unknown) => Array.isArray(x) && x.every(isObject);
// Only what the application itself needs in order to show a file. Everything else is for the checker.
const shapes = {
  integration: (d: unknown) => isObject(d) && isList(d.systems) && (d.systems as Record<string, unknown>[]).every(s => s.interfaces === undefined || (isList(s.interfaces) && (s.interfaces as Record<string, unknown>[]).every(i => isList(i.messages))))
    && isList(d.schemas) && isObject(d.flow) && isList(d.flow.calls),
  bmdl: (d: unknown) => isObject(d) && isList(d.mappings) && (d.mappings as Record<string, unknown>[]).every(m => isList(m.schemas) && isList(m.inputs) && isObject(m.output) && isList(m.operations)),
  udm: (d: unknown) => isObject(d) && isList(d.definitions) && (d.definitions as Record<string, unknown>[]).every(x => isObject(x.type) && (x.type.object === undefined || (isObject(x.type.object) && isList(x.type.object.elements) && (x.type.object.entries === undefined || isObject(x.type.object.entries)))) && (x.type.union === undefined || (isObject(x.type.union) && isList(x.type.union.options)))),
};

const links = new WeakMap<ProjectFile, unknown>();
export function openProject(list: ProjectFile[]): Project {
  const files = new Map([...list].sort((a, b) => (a.path < b.path ? -1 : 1)).map(f => [f.path, f]));
  // A file with links can be as large as its schema, and stays the same while the schema is edited.
  const parsed = new Map<string, unknown>(), large = (path: string) => /\.source\.json$/i.test(path) ? files.get(path) : undefined;
  const parse = (path: string) => {
    if (!parsed.has(path)) {
      let value: unknown;
      const f = large(path);
      if (f && links.has(f)) value = links.get(f);
      else { try { value = JSON.parse(files.get(path)?.text ?? ''); } catch { /* reported as broken */ } if (f) links.set(f, value); }
      parsed.set(path, value);
    }
    return parsed.get(path);
  };
  const broken: string[] = [];
  const read = <T>(path: string, shape: keyof typeof shapes) => {
    const doc = parse(path);
    if (shapes[shape](doc)) return [{ path, doc: doc as T }];
    broken.push(path);
    return [];
  };
  const paths = [...files.keys()];
  const integrations = paths.filter(p => fileName(p) === 'integration.json').flatMap(p => read<IntegrationDocument>(p, 'integration'));
  const bmdls = paths.filter(p => p.endsWith('.bmdl.json')).flatMap(p => read<BmdlDocument>(p, 'bmdl'));
  const schemas = paths.filter(p => p.endsWith('.udm.json')).flatMap(p => read<UdmDocument>(p, 'udm'));

  const units: Unit[] = integrations.map(integration => {
    const folder = folderOf(integration.path);
    const mappingFiles = (integration.doc.mappingFiles ?? []).flatMap(ref => find(ref, folder, bmdls));
    return { folder, integration, mappingFiles: [...new Set(mappingFiles)] };
  });
  const listed = new Set(units.flatMap(u => u.mappingFiles));
  const alone = Map.groupBy(bmdls.filter(b => !listed.has(b)), b => folderOf(b.path));
  for (const [folder, mappingFiles] of alone) units.push({ folder, mappingFiles });

  const folders = new Map<string, Map<string, boolean>>([['', new Map()]]);
  for (const p of paths) {
    const steps = p.split('/');
    steps.forEach((name, i) => {
      const parent = steps.slice(0, i).join('/');
      if (!folders.has(parent)) folders.set(parent, new Map());
      folders.get(parent)!.set(name, i < steps.length - 1);
    });
  }
  const source: Source = { feel: parser, parse, exists: f => files.has(f), list: f => [...folders.get(f) ?? []].map(([name, folder]) => ({ name, folder })) };
  // The original of a schema is not an example of a message.
  const originals = new Set(schemas.flatMap(s => [...originalsOf(s), ...linksOf(s) ?? []]));
  const payloads = paths.filter(p => /\.(json|xml)$/i.test(p) && !/\.(udm|bmdl)\.json$/.test(p) && fileName(p) !== 'integration.json' && !originals.has(p));
  return { files, units, schemas, payloads, broken, source };
}

/** The files that a schema was imported from, the main one first. What the file says can be wrong. */
export function originalsOf({ path, doc }: { path: string; doc: UdmDocument }): string[] {
  const { main, others } = doc.source ?? {};
  return [main, ...Array.isArray(others) ? others : []].filter(p => typeof p === 'string').map(p => join(folderOf(path), p));
}

/** The file that says where each field of a schema comes from. It is not read before something needs it. */
export const linksOf = ({ path, doc }: { path: string; doc: UdmDocument }): [string] | undefined => typeof doc.source?.links === 'string' ? [join(folderOf(path), doc.source.links)] : undefined;

// The checker's rule for a listed file: the path says where to look, the ID and version which file is meant.
export function find<T extends { path: string; doc: { id: string; version: string } }>(ref: FileRef, folder: string, all: T[]): T[] {
  const same = all.filter(x => x.doc.id === ref.document && x.doc.version === ref.version);
  const there = same.find(x => ref.path === undefined ? folderOf(x.path) === folder : x.path === join(folder, ref.path));
  return there ? [there] : ref.path !== undefined && same.length === 1 ? same : [];
}

/** The fields that a type has itself, with its dynamic entries, and with the name and the value of these. Of a value of several kinds, these are its kinds. */
/** The object of a type. For a value of several kinds, it is one with the kinds as its parts. */
export const partsObject = (type: Type): ObjectType | undefined => objectOf<ObjectType>(type);
export const allParts = (type: Type | undefined): Element[] => !type ? [] : 'array' in type ? allParts(type.array.items) : partsOf(objectOf<ObjectType>(type)).flatMap(e => e.role === 'entries' ? [e, ...allParts(e.type)] : [e]);

/** Only a file that uses something new says so. Another tool can then still read all others. */
export const usesNew = (all: Definition[]) => newerThan01(all).length > 0;

/** The definitions of the schemas that a mapping or an integration lists, with the versions it pins. */
export class Schemas {
  private readonly docs: UdmDocument[];
  private readonly definitions: Map<string, Definition>;

  constructor(project: Project, refs: FileRef[], folder: string) {
    this.docs = refs.flatMap(r => find(r, folder, project.schemas)).map(s => s.doc);
    this.definitions = new Map(this.docs.flatMap(d => d.definitions.map(x => [x.id, x] as const)));
  }

  static of(doc: UdmDocument) {
    const s: Schemas = Object.create(Schemas.prototype);
    return Object.assign(s, { docs: [doc], definitions: new Map(doc.definitions.map(d => [d.id, d])) });
  }

  definition(id: string) { return this.definitions.get(id); }
  /** The names of all elements and definitions, by ID. */
  names() {
    return new Map(this.docs.flatMap(d => d.definitions.flatMap(x => [[x.id, x.name ?? x.id] as const, ...allParts(x.type).map(e => [e.id, e.role === 'text' ? '(text)' : e.name] as const)])));
  }
  document(id: string) { return this.docs.find(d => d.id === id); }
}

/** The files as the checker has to see them. Mappings that the integration beside them does not list are checked without it. */
function sourceFor(project: Project, unit: Unit): Source {
  const { source } = project, beside = join(unit.folder, 'integration.json');
  if (unit.integration || !source.exists(beside)) return source;
  const own = new Set(unit.mappingFiles.map(f => fileName(f.path)));
  return { feel: source.feel, parse: f => source.parse(f), exists: f => f !== beside && source.exists(f), list: f => f === unit.folder ? source.list(f).filter(x => x.name !== 'integration.json' && (!x.name.endsWith('.bmdl.json') || own.has(x.name))) : source.list(f) };
}

export function checkUnit(project: Project, unit: Unit): Findings {
  try {
    return check(open(unit.folder, sourceFor(project, unit)));
  } catch (e) {
    // The checker reports mistakes as findings; a file it cannot read at all ends the check.
    const finding: Finding = { severity: 'error', rule: 'syntax', message: `The check stopped: ${(e as Error).message}`, at: {} };
    return Object.assign([finding], { progress: new Map(), scopes: new Map() }) as Findings;
  }
}

export const mappingsOf = (unit: Unit): { mapping: Mapping; path: string; doc: BmdlDocument }[] =>
  unit.mappingFiles.flatMap(f => f.doc.mappings.map(mapping => ({ mapping, path: f.path, doc: f.doc })));
