import type { Definition, UdmDocument } from '../formats';
import { elementsOf, idsOf, importedState, placesIn, UNMARKED, type Change, type Companion, type Decision } from './companion';
import { readSchema } from './convert';
import type { Step } from './decide';
import type { Brought } from './follow';
import type { Usage } from './jsonReach';
import type { At, Choice, Plan, Reason } from './jsonUpdate';
import type { Callers } from './openapiNames';
import type { Twin } from './openapiParts';
import type { ApiUse } from './openapiPlaces';
import { steps } from './read';
import type { Sources } from './sources';
import type { Hunk } from './textEdits';
import type { Beside, Neighbour } from './together';
import { compareVersions, withIds } from './versions';
import type { XsdReach } from './xsdReach';

// What an update of an original is, for every format: the question, the answer, and the original as it was imported.
// How a change is written into the text belongs to the format, see "Writer".

export type File = { path: string; bytes: Uint8Array };
/** The originals in the order of the companion file, with their places relative to each other. */
export interface UpdateRequest {
  doc: UdmDocument; companion: Companion; files: File[];
  /** Other schemas of the project. They can come from the same files, and want to change them too. */ others?: Neighbour[];
  /** For one answer, the same originals are looked at several times. They are read once. */ seen?: Map<string, Promise<Stage | undefined>>;
  /** Only this change is asked about, with this answer for each other type of its content. By the place of the content. */ scope?: { id: string; media: Record<string, 'for-all' | 'only-here'> };
}
/** What can be decided. It was tried, and its result has passed all checks. */
export interface Option {
  choice: Choice | 'undo'; rule: string; about: string; mirror?: 'fields' | 'all'; twins?: Twin[]; brings?: Brought[];
  /** For "for-all": what changes in the original, and what else gets it. */ impact?: Impact;
  /** "for-all" can need more than one place of the original. These are decided with it. */ then?: Step[];
  /** What it brings with it, in words. */ notes: string[]; /** What changes in UDM too. */ follow: { id: string; at: string; text: string }[]; /** What is different in the original, with only this change. */ pieces: ({ path: string } & Hunk)[]; more: number; /** All files that would be different. */ files: string[];
}
export interface Impact {
  /** The parts of the original that change, for everything that uses them. */ source: { file: string; line?: number }[];
  /** They come from the same part too, but UDM says nothing else about them afterwards. */ stay: { id: string; at: string }[];
  /** What UDM does not show, and that changes too. It has to be acknowledged. */ usages: Usage[];
  /** The operations of the API that get the change, and what is certain for their callers. Never that they are compatible. */ api?: { uses: Used[]; unsure: string[]; callers: Callers };
  /** For an XSD: who uses each part that changes. */ xsd?: XsdReach[];
  /** Whose schema it is. */ owner?: { kind: 'schema' | 'part' | 'operation' | 'address'; name?: string };
  /** The content is written once for each of its types. The first one is the one that UDM has. For the others, it has to be said. */ media?: { of: Occurs; others: (Occurs & { about: string; choice: 'for-all' | 'only-here' })[] };
}
export interface Occurs { media: string; file: string; line?: number; uses: Used[] }
/** "chosen": the import took this operation. */
export type Used = ApiUse & { chosen: boolean };
export interface Why { text: string; file?: string; line?: number; also?: string[] }
export interface Row extends Change { state: 'updated' | /** It can be written after somebody has agreed to what it does to the API. */ 'confirm' | 'conflict' | 'unsupported'; /** The operations that use it. */ uses?: Used[]; /** Why it is not written. */ reasons: Why[]; /** What it brings with it. */ notes: string[]; options?: Option[] }
export interface UpdateAnswer {
  rows: Row[];
  /** Only if everything can be written. */ files?: (File & { /** Missing if it stays as it is. */ hunks?: Hunk[]; /** What is different in it, and for which changes. */ places?: Changed[] })[];
  /** Other schemas that come from the same files. */ others?: Beside[];
  /** What would have been written, if another schema stands against it. */ planned?: { path: string; hunks?: Hunk[]; places?: Changed[] }[];
  /** Why nothing can be written at all. */ problem?: string;
  /** How many rules, remarks and extensions that only the original has were compared, and are the same. */ facts?: number;
  /** There was no time to try everything that could be decided. */ unfinished?: boolean;
  /** It is not known whether what is not refused can be written. */ unchecked?: boolean;
}
/** A declaration in a file that is written again. "ids" are the fields and definitions that wanted it. */
export interface Changed { name: string; line?: number; how: 'change' | 'name' | 'reference' | 'new' | 'gone'; ids: string[] }
export interface Outcome extends UpdateAnswer { reasons: Map<string, Reason[]>; /** What the new original says for others too, and UDM does not say yet. */ brings?: Brought[] }

export const DEFECT = 'The result was checked, and it is not what it should be. So it is not given out, and the original stays as it is. This is a defect of the application';
export const yaml = (path: string) => /\.ya?ml$/i.test(path);
export const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const placeOf = (at: string, files: string[]): At => { const [, n, pointer] = /^(\d+)#([^]*)$/.exec(at)!; return { file: files[Number(n)], pointer }; };

/** The originals, read in the way that made the schema. It is certain which place belongs to which field, or it is a problem. */
const no = (problem: string): { problem: string } => ({ problem });
export async function asImported({ doc, companion, files, seen }: UpdateRequest) {
  const request = { main: files[0].path, used: [], version: companion.import.version, picked: companion.import.picked ?? {}, reading: companion.import.reading ?? UNMARKED };
  const read = async (files: File[], chosen = companion.import.chosen, picked = request.picked): Promise<Stage | undefined> => { const { answer, sources, owners } = await readSchema({ ...request, files, chosen, picked }); return sources && owners && answer.conversion.result ? { files, sources, owners, answer } : undefined; };
  // The reading got better since some schemas were imported. Such a schema is read as it was then, and the file with the
  // links says how. The oldest ones do not say it: it was one of the first two ways, and only one gives the imported state.
  let was = importedState(companion, elementsOf(doc.definitions), doc.definitions), b = idsOf(was), distance = (s?: Stage) => {
    const all = s?.answer.conversion.result, a = all ? idsOf(all) : [], own = new Map(a.map((id, i) => [id, b[i]]));
    return !all || a.length !== b.length ? Infinity : compareVersions(was, withIds(all, id => own.get(id) ?? id), Object.fromEntries(b.map(x => [x, x]))).different.length;
  };
  /** Nothing changes what was read, so the next look at the same files can use it. */
  const once = () => { const k = String(request.reading), there = seen?.get(k); if (there) return there; const got = read(files); seen?.set(k, got); return got; };
  let start = await once();
  const far = companion.import.reading === undefined ? distance(start) : 0;
  if (far) { request.reading = 1; const before = await once(); if (distance(before) < far) start = before; else request.reading = UNMARKED; }
  if (!start) return no('The original cannot be read any more');
  const found = start.answer.conversion.result!, a = idsOf(found), name = new Map(a.map((id, i) => [id, b[i]]));
  const places = (ids: string[], links: Record<string, string[]>) => ids.map(id => links[id] ?? []), at = placesIn(companion);
  if (a.length !== b.length || !equal(places(a, start.answer.links), places(b, at))) return no('The links do not fit the original. Either their file is damaged, or this version of the application reads the original in another way than the one that imported it. So it is not certain which place belongs to which field. Connect the schema with its original again');
  const id = (x: string) => name.get(x) ?? x, imported = withIds(found, id);
  // Long texts are only a checksum in the file with the links. The original still has them.
  was = importedState(companion, elementsOf(imported), imported);
  return { request, start, read, a, b, id, imported, was };
}

/** The files as they are after a local copy, or after the change. */
export interface Stage { files: File[]; sources: Sources; owners: NonNullable<Awaited<ReturnType<typeof readSchema>>['owners']>; answer: Awaited<ReturnType<typeof readSchema>>['answer'] }

/** One way to write a format. Everything is known that the import knew. It does not decide, and it does not ask. */
export type Writer = (to: UpdateRequest & { changes: Change[]; decisions: Decision[]; as: Imported; /** It ends for the whole file. */ stop: (problem: string) => Outcome }) => Promise<Outcome & { names?: string[] }>;
export type Imported = Exclude<Awaited<ReturnType<typeof asImported>>, { problem: string }>;

export const used = (uses: ApiUse[], c: Companion): Used[] => { const chosen = new Set(c.import.chosen), all = new Map(uses.map(u => [JSON.stringify([u.at, u.inside, u.method, u.address, u.part, u.status, u.media, u.name]), u])); return [...all.values()].map(u => ({ ...u, chosen: u.taken && u.key !== undefined && chosen.has(u.key) })); };

/** Finds a definition by its place. The parameters of the path, of the query and the headers all come from one operation, so
 *  these are told apart by the places of their fields. Nothing if it is not certain. */
export function byPlace(all: Definition[], places: (id: string) => string[]) {
  const fields = (d: Definition, places: (id: string) => string[]) => 'object' in d.type ? d.type.object.elements.map(e => places(e.id)[0]).filter(p => p !== undefined) : [];
  const at = Map.groupBy(all, d => places(d.id)[0]);
  return (d: Definition, now: (id: string) => string[]): Definition | undefined => {
    const same = at.get(now(d.id)[0]) ?? [];
    if (same.length < 2) return same[0];
    const own = new Set(fields(d, now)), fit = same.filter(x => fields(x, places).some(p => own.has(p)));
    return fit.length === 1 ? fit[0] : undefined;
  };
}

/** Something in the original stands behind this that the plan did not see. It is said at the change, not hidden. */
export function check(rows: Row[], rest: Change[]): Row[] {
  const text = (c: Change) => `With this change, reading the original again gives something else: ${c.at} ${c.text}. So the original has a rule here that is not followed yet`, hit = rows.some(r => rest.some(c => c.id === r.id));
  return rows.map(r => { const mine = rest.filter(c => c.id === r.id || !hit); return mine.length ? { ...r, state: 'unsupported', reasons: mine.slice(0, 3).map(c => ({ text: text(c) })) } : r; });
}

export const stateOf = (all: Reason[]): Row['state'] => all.some(r => r.kind === 'conflict') ? 'conflict' : all.some(r => r.kind === 'unsupported') ? 'unsupported' : all.length ? 'confirm' : 'updated';
export function rowsOf(changes: Change[], plan: Pick<Plan, 'reasons' | 'notes'>, old: (id: string) => string, now: (id: string) => string, line: (p?: At) => number | undefined): Row[] {
  const left = new Map(plan.reasons), why = (all: Reason[]): Why[] => all.map(r => ({ text: r.text, ...r.place && { file: r.place.file, line: line(r.place) }, ...r.also && { also: r.also } })), rows = changes.map((c): Row => {
    const id = old(c.id), reasons = left.get(id) ?? left.get(c.id) ?? left.get(`new ${c.id}`) ?? [];
    for (const k of [id, c.id, `new ${c.id}`]) left.delete(k);
    return { ...c, state: stateOf(reasons), reasons: why(reasons), notes: plan.notes.get(id) ?? plan.notes.get(c.id) ?? [] };
  });
  // A reason can also belong to something that a change leads to.
  for (const [id, reasons] of left) rows.push({ id: now(id), at: steps(reasons[0].place?.pointer ?? '').filter(s => s !== 'properties').slice(-2).join(' / ') || 'The schema', text: 'has to be changed too', state: stateOf(reasons), reasons: why(reasons), notes: [] });
  return rows;
}
