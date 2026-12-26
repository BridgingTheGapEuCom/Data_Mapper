import { words } from '../change';
import type { Definition, UdmDocument } from '../formats';
import type { Adapter, Choice, FormatId, Operation, Origins, Owners } from './adapter';
import { allParts } from '../project';
import { ITEM, READING } from './jsonRead';
import { jsonSchema } from './jsonSchema';
import { openapi } from './openapi';
import { blocked, Blocked, isBlocked, LIMITS, Report, Stop, type Conversion, type Note } from './report';
import { Sources, type Need, type SourceFile } from './sources';
import { compareVersions, withIds } from './versions';
import { isXml } from './xml';
import { xsd } from './xsd';

// The two conversions. They need nothing from the browser or from the project, so they can run in the background.

export const adapters: Adapter[] = [xsd, openapi, jsonSchema];

/** "used" are the IDs that the project has. Without "chosen", everything is taken over. */
export interface ImportRequest { files: SourceFile[]; main: string; chosen?: string[]; used: string[]; /** Which version of its format a file has that does not say it. */ version?: string; /** What was chosen from the alternatives in a note. */ picked?: Record<string, number>; /** For a schema that was imported before the reading got better: the way it was read, see "READING". */ reading?: number; /** The schema that was made from it. Of "reading" and all ways before it, the one that made it is used. */ like?: Definition[] }
export interface ImportAnswer {
  format?: { id: FormatId; label: string };
  choices: Choice[];
  /** Has to be asked: the file does not say it, and it matters. */
  versions?: Choice[];
  needs: Need[];
  /** Chosen files that nothing refers to. */
  unused: string[];
  /** The files to keep, the main one first. "file" is the path in the request. */
  originals: { path: string; file: string }[];
  /** Where each field and definition comes from, by its ID: the number of the original, "#" and a pointer. */
  links: Record<string, string[]>;
  conversion: Conversion<Definition[]>;
  /** How it was read. Missing if it could not be read at all. */ reading?: number;
  /** What could become an interface. */
  operations?: Operation[];
}

function recognise(value: unknown): Adapter {
  const found = adapters.find(a => a.recognises(value));
  if (found) return found;
  throw new Stop('format', 'This is not a schema in a known format');
}

/** Final IDs, which are free in the project. Their names say what they belong to. */
function identify(definitions: Definition[], notes: Note[], used: string[], operations: Operation[] = [], origins: Origins, files: string[], owners: Owners = new Map()) {
  const taken = new Set(used), next = new Map<string, number>(), ids = new Map<string, string>();
  const free = (old: string) => {
    const [, kind, name] = /^(\w+) ([^]*)$/.exec(old)!, base = `${kind}_${words(name.replaceAll('~1', '/').replaceAll('~0', '~')).slice(-60).replace(/^_+/, '') || 'new'}`;
    let n = next.get(base) ?? 1, id = base;
    for (; taken.has(id = n > 1 ? `${base}_${n}` : base); n++);
    next.set(base, n + 1); taken.add(id); ids.set(old, id);
  };
  for (const d of definitions) { free(d.id); allParts(d.type).forEach(e => free(e.id)); }
  const at = (id: string) => ids.get(id) ?? id;
  for (const n of notes.flatMap(n => [n, ...n.each ?? []])) if (n.udm) n.udm = { definition: at(n.udm.definition), ...n.udm.element !== undefined && { element: at(n.udm.element) } };
  for (const o of operations) for (const m of o.messages) for (const p of m.parts) p.definition = at(p.definition);
  const links = Object.fromEntries([...ids].map(([old, id]) => [id, (origins.get(old) ?? []).map(p => `${files.indexOf(p.file)}#${p.pointer}`)]));
  // A value belongs to its field, and also to its definition if it has one.
  const owned: Owners = new Map();
  for (const [holder, all] of owners) {
    // Only the lists at the end of it: a field inside of the entries of a list is a value of its own.
    let base = holder, items = 0;
    while (base.endsWith(ITEM)) { base = base.slice(0, -ITEM.length); items++; }
    const field = ids.get(base.replace(/^def /, 'el ')) ?? ids.get(base.replace(/^def /, 'opt ')) ?? ids.get(base), own = ids.get(holder);
    if (field) owned.set(field + ' item'.repeat(items), all);
    if (own) owned.set(own, all);
  }
  return { definitions: withIds(definitions, at), links, owners: owned };
}

export async function importSchema(request: ImportRequest): Promise<ImportAnswer> {
  const { answer } = await readSchema(request), { like } = request, differences = (a: ImportAnswer) => { if (!like || !a.conversion.result) return like ? Infinity : 0; const c = compareVersions(a.conversion.result, like); return c.different.length + [...c.gone, ...c.added].filter(t => t.kind === 'entries' || t.kind === 'option').length; };
  let best = answer, least = differences(answer);
  for (let reading = (request.reading ?? READING) - 1; least && reading > 0 && answer.reading !== undefined; reading--) {
    const before = (await readSchema({ ...request, reading })).answer, n = differences(before);
    if (n < least) { best = before; least = n; }
  }
  return best;
}
/** The same, with what was read. */
export async function readSchema({ files, main, chosen, used, version, picked = {}, reading = READING }: ImportRequest): Promise<{ answer: ImportAnswer; sources?: Sources; owners?: Owners }> {
  const answer: ImportAnswer = { choices: [], needs: [], unused: [], originals: [], links: {}, conversion: { preserved: 0, notes: [] } };
  const report = new Report(key => `"${key}" is not understood`);
  let sources: Sources | undefined, owned: Owners | undefined;
  try {
    sources = new Sources(files, main);
    // The main file says which format it is, and the format says what a reference is.
    let adapter: Adapter | undefined;
    const known = (value: unknown) => adapter ??= recognise(value);
    let first: unknown;
    await sources.open({ references: v => known(v).references(v), areas: v => { first ??= v; if (isXml(v) !== isXml(first)) throw new Blocked('format', `This file is ${isXml(v) ? 'XML' : 'not XML'}, and the main file is ${isXml(v) ? 'not' : 'XML'}`); return known(first).areas(v, first, version); } });
    adapter = known(sources.placed.get(main)!.parsed.value);
    answer.format = { id: adapter.id, label: adapter.called?.(sources.placed.get(main)!.parsed.value) ?? adapter.label };
    answer.reading = reading;
    answer.needs = [...sources.needs.values()];
    answer.unused = sources.unused();
    answer.choices = adapter.choices(sources);
    answer.originals = sources.originals();
    answer.versions = adapter.versions(sources);
    if (answer.versions && !version) throw new Stop('no-version', `The file does not say which version of ${adapter.label} it uses, and it uses something that is not the same in all of them. Choose the version.`);
    const { definitions, operations, origins, owners } = adapter.read(sources, new Set(chosen ?? answer.choices.map(c => c.key)), report, { version, picked, reading });
    if (!definitions.length) throw new Stop('nothing', answer.choices.length ? 'Choose what to take over' : 'There is nothing in this file that can be taken over');
    const conversion = report.finish(definitions);
    const final = conversion.result && identify(conversion.result, conversion.notes, used, operations, origins, [...sources.placed.keys()], owners);
    answer.conversion = { ...conversion, ...final && { result: final.definitions } };
    if (final) { answer.links = final.links; owned = final.owners; }
    if (conversion.result && operations?.length) answer.operations = operations;
  } catch (e) {
    const stopped = blocked<Definition[]>(e, { at: main });
    answer.conversion = { preserved: report.preserved, notes: [...stopped.notes, ...report.notes] };
  }
  // Looking for lines takes time, so a very long report has them only at its start.
  for (const n of answer.conversion.notes.slice(0, 1000)) if (n.external?.file !== undefined) n.external.line ??= sources?.placed.get(n.external.file)?.parsed.line(n.external.pointer);
  return { answer, sources, owners: owned };
}

export interface ExportRequest { format: FormatId; doc: UdmDocument; start?: string; /** For XSD. */ namespace?: string; /** For OpenAPI: as YAML instead of JSON. */ yaml?: boolean }
export function exportSchema({ format, doc, start, namespace }: ExportRequest): Conversion<string> {
  const report = new Report(key => `"${key}" cannot be exported yet`);
  try {
    const text = adapters.find(a => a.id === format)!.write(doc, start, report, namespace);
    if (text.length > LIMITS.output) throw new Stop('too-large', `The file would have more than ${LIMITS.output / 1e6} MB. Start with one definition.`);
    return report.finish(text);
  } catch (e) {
    const stopped = blocked<string>(e, { at: doc.name ?? doc.id });
    return { preserved: report.preserved, notes: [...stopped.notes, ...report.notes] };
  }
}
/** The same as a text to save. YAML is loaded only when it is used. */
export async function exportFile(request: ExportRequest): Promise<Conversion<string>> {
  const c = exportSchema(request);
  if (!request.yaml || request.format !== 'openapi' || c.result === undefined) return c;
  const { stringify } = await import('yaml');
  // Older readers take more texts for dates, numbers or yes and no, so those are in quotes.
  return { ...c, result: stringify(JSON.parse(c.result), { compat: 'yaml-1.1', aliasDuplicateObjects: false, lineWidth: 0 }) };
}
export { Blocked, isBlocked };
