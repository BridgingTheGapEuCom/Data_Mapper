import type { Composition, Definition, Element, Entries, Type, UdmDocument } from '../formats';
import { allParts } from '../project';
import { elementName, SchemaModel } from '../schema';
import type { ImportAnswer } from './convert';
import { READING } from './jsonRead';
import { isObject } from './read';
import { sha256 } from './sha256';
import { compareVersions, others, withIds } from './versions';

// The file beside a schema that says where each field comes from, and what UDM said about it directly after the import.
// UDM can be changed by anything, so a change of the architect is never recorded: it is what UDM says now and did not say
// then. What an import only approximates is in both, so it is no change.

/** A long text is only a checksum here. It has to be compared, not shown. */
type Words = string | { sha256: string };
type WasField = Omit<Element, 'id' | 'required' | 'nullable' | 'description' | 'examples'> & { required?: true; nullable?: true; description?: Words; /** Long ones are only a checksum here, too. */ examples?: unknown[] | { sha256: string } };
/** What holds for some values of a field. */
const isCase = (x: unknown) => isObject(x) && isList(x.values, v => ['string', 'number', 'boolean'].includes(typeof v)) && (['elements', 'required'] as const).every(k => x[k] === undefined || isList(x[k], isText)) && (x.options === undefined || (isObject(x.options) && Object.values(x.options).every(isText)));
interface WasDefinition { name?: string; description?: Words; type: 'object' | Type; composition?: Composition[]; constraints?: Definition['constraints'] }
interface WasPart { id: string; at: string[]; was: { type: Type; nullable?: true; description?: Words } }
/** "at" are places in the originals: the number of the file, "#" and a pointer. */
interface ImportedDefinition { at: string[]; was: WasDefinition; fields?: Record<string, { at: string[]; was: WasField }>; entries?: { id: string; at: string[]; key: WasPart; value: WasPart }; /** The places of the kinds, by their ID. What they are is in the type. */ options?: Record<string, string[]> }
export interface Companion {
  sourceVersion: string; document: string; version: string;
  files: { path: string; sha256: string }[];
  /** What was chosen, so that the import can be made again. */
  import: { chosen: string[]; version?: string; picked?: Record<string, number>; /** The way in which the original was read, see "READING". Without it, it was before anybody wrote this down: 1 or 2. */ reading?: number };
  imported: Record<string, ImportedDefinition>;
  /** For properties that UDM does not have. Nothing writes them yet. */ changes: unknown[];
  /** How conflicts were decided. What this application does not know stays, and does not count. */ decisions: unknown[];
}
/** "on" is the field or definition, "about" a place in the originals, and "for" the state of the field that was decided about. */
export interface Decision { on: string; about: string; rule: string; choice: string; for: string }
/** 0.2 says how the original was read. An application that does not know this would read it in another way, so it must not use the file. */
/** The newest way of reading that was there before the files said it. */
export const UNMARKED = 2;
const VERSIONS = { plain: '0.1', reading: '0.2' };
const LONG = 200;
const checksum = (text: string) => sha256(new TextEncoder().encode(text));
const short = (text: string): Words => text.length > LONG ? { sha256: checksum(text) } : text;
const few = (all: unknown[]) => { const text = JSON.stringify(all); return text.length > LONG ? { sha256: checksum(text) } : all; };
/** What stands for a text or for examples that are not known any more. */
export const UNKNOWN = '…';

/** What was decided for an import, and what it gave. */
export type Imported = Pick<ImportAnswer, 'links'> & { definitions: Definition[]; import: Companion['import'] };
/** "ids" are for a schema that is there already: from the IDs of the import to its own. */
export function companionOf(doc: { id: string; version: string }, files: Companion['files'], { links, definitions, import: decided }: Imported, ids = new Map<string, string>()): Companion {
  const id = (x: string) => ids.get(x) ?? x, places = new Map(Object.entries(links).map(([k, at]) => [id(k), at]));
  const part = ({ id, type, nullable, description }: { id: string; type: Type; nullable?: boolean; description?: string }): WasPart => ({ id, at: places.get(id) ?? [], was: { type, ...nullable && { nullable }, ...description !== undefined && { description: short(description) } } });
  const imported = Object.fromEntries(withIds(definitions, id).map((d): [string, ImportedDefinition] => {
    const object = 'object' in d.type ? d.type.object : undefined;
    return [d.id, {
      at: places.get(d.id) ?? [],
      was: { ...d.name !== undefined && { name: d.name }, ...d.description !== undefined && { description: short(d.description) }, type: object ? 'object' : d.type, ...object?.composition && { composition: object.composition }, ...d.constraints && { constraints: d.constraints } },
      ...object && { fields: Object.fromEntries(object.elements.map(({ id, required, nullable, description, examples, ...e }) => [id, { at: places.get(id) ?? [], was: { ...e, ...required && { required }, ...nullable && { nullable }, ...description !== undefined && { description: short(description) }, ...examples && { examples: few(examples) } } }])) },
      ...object?.entries && { entries: { id: object.entries.id, at: places.get(object.entries.id) ?? [], key: part(object.entries.key), value: part(object.entries.value) } },
      ...'union' in d.type && { options: Object.fromEntries(d.type.union.options.map(o => [o.id, places.get(o.id) ?? []])) },
    }];
  }));
  return { sourceVersion: decided.reading === undefined ? VERSIONS.plain : VERSIONS.reading, document: doc.id, version: doc.version, files, import: decided, imported, changes: [], decisions: [] };
}
/** One line for each definition and field, because the file can be long and is compared by version control. */
export function companionText({ imported, ...head }: Companion): string {
  const { changes, decisions, ...first } = head, line = (k: string, v: unknown) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`, block = (lines: string[], indent: string) => lines.length ? `{\n${lines.map(l => `${indent}  ${l}`).join(',\n')}\n${indent}}` : '{}';
  const definitions = Object.entries(imported).map(([id, { fields, ...d }]) => fields ? `${JSON.stringify(id)}: ${JSON.stringify(d).slice(0, -1)},"fields":${block(Object.entries(fields).map(([k, f]) => line(k, f)), '    ')}}` : line(id, d));
  return `${JSON.stringify(first, null, 2).slice(0, -2)},\n  "imported": ${block(definitions, '  ')},\n  ${line('changes', changes)},\n  ${line('decisions', decisions)}\n}\n`;
}

const isType = (t: unknown, depth = 0): t is Type => isObject(t) && depth < 100 && (typeof t.builtin === 'string' || (isObject(t.ref) && typeof t.ref.definition === 'string') || (isObject(t.array) && isType(t.array.items, depth + 1)) || (isObject(t.union) && isText(t.union.kind) && isList(t.union.options, o => isObject(o) && isText(o.id) && isText(o.name) && isType(o.type, depth + 1))));
const isList = (x: unknown, ok: (v: unknown) => boolean) => Array.isArray(x) && x.every(ok), isText = (x: unknown) => typeof x === 'string';
const isMap = (x: unknown, ok: (v: Record<string, unknown>) => boolean) => isObject(x) && Object.values(x).every(v => isObject(v) && isList(v.at, isText) && isObject(v.was) && ok(v));
const isWords = (x: unknown) => x === undefined || isText(x) || (isObject(x) && isText(x.sha256));
const isWas = (d: Record<string, unknown>) => {
  const w = d.was as Record<string, unknown>;
  return (w.name === undefined || isText(w.name)) && isWords(w.description) && (w.type === 'object' || isType(w.type)) && (w.constraints === undefined || isList(w.constraints, c => isObject(c) && isText(c.kind)))
    && (w.composition === undefined || isList(w.composition, c => isObject(c) && isText(c.kind) && (c.kind === 'when' ? isText(c.by) && (c.only === undefined || isList(c.only, isText)) && isList(c.cases, isCase) : isList(c.options, o => isList(o, isText)))))
    && (d.fields === undefined || isMap(d.fields, f => { const x = f.was as Record<string, unknown>; return isText(x.name) && isText(x.role) && isType(x.type) && isWords(x.description) && (Array.isArray(x.examples) || isWords(x.examples)); }))
    && (d.entries === undefined || (isObject(d.entries) && isText(d.entries.id) && isList(d.entries.at, isText) && [d.entries.key, d.entries.value].every(x => isObject(x) && isText(x.id) && isList(x.at, isText) && isObject(x.was) && isType(x.was.type) && isWords(x.was.description))))
    && (d.options === undefined || (isObject(d.options) && Object.values(d.options).every(o => isList(o, isText))));
};
/** Nothing is missing that something else in the file leads to: a definition of a type, or a field or a kind of a rule. */
function isWhole(imported: Companion['imported']): boolean {
  const refs = (t: Type): string[] => 'ref' in t ? [t.ref.definition] : 'array' in t ? refs(t.array.items) : 'union' in t ? t.union.options.flatMap(o => refs(o.type)) : [], all = Object.values(imported), kinds = new Set(all.flatMap(({ was: { type: t } }) => t !== 'object' && 'union' in t ? t.union.options.map(o => o.id) : []));
  return all.length > 0 && all.every(({ was: { type: t, composition = [] }, fields = {}, entries: e }) =>
    [...t === 'object' ? [] : refs(t), ...Object.values(fields).flatMap(f => refs(f.was.type)), ...e ? [e.key, e.value].flatMap(p => refs(p.was.type)) : []].every(r => Object.hasOwn(imported, r))
    && composition.every(c => 'cases' in c ? [c.by, ...c.only ?? [], ...c.cases.flatMap(x => [...x.elements ?? [], ...x.required ?? [], ...Object.keys(x.options ?? {})])].every(id => Object.hasOwn(fields, id)) && c.cases.every(x => Object.values(x.options ?? {}).every(o => kinds.has(o))) : c.options.flat().every(id => Object.hasOwn(fields, id))));
}
/** The companion file of a schema, or why it cannot be used. The checker says the same as a warning. */
export function readCompanion(value: unknown, doc: UdmDocument): Companion | { problem: string } {
  const no = (problem: string) => ({ problem }), c = value as Companion;
  if (!isObject(value) || !isText(value.sourceVersion)) return no('The file with the links to the original is missing, or cannot be read');
  if (!Object.values(VERSIONS).includes(value.sourceVersion as string)) return no(`The file with the links to the original has the version ${value.sourceVersion}. This application only knows ${Object.values(VERSIONS).join(' and ')}.`);
  const reading = isObject(value.import) ? value.import.reading : undefined;
  if (value.sourceVersion === VERSIONS.plain ? reading !== undefined : !Number.isInteger(reading) || (reading as number) < 1 || (reading as number) > READING) return no('The original was read in a way that this application does not know');
  if (value.document !== doc.id || value.version !== doc.version) return no('The file with the links to the original belongs to another schema, or to another version of this one');
  const paths = [doc.source?.main, ...doc.source?.others ?? []];
  if (!isList(value.files, f => isObject(f) && isText(f.path) && isText(f.sha256)) || !isObject(value.import) || !isMap(value.imported, isWas) || (value.import.chosen !== undefined && !isList(value.import.chosen, isText)) || !isList(value.decisions ?? [], isObject) || !Array.isArray(value.changes ?? []) || !isWhole(c.imported)) return no('The file with the links to the original is damaged');
  if (c.files.length !== paths.length || c.files.some((f, i) => f.path !== paths[i])) return no('The file with the links is about other files than the originals of this schema');
  return c.decisions && c.changes ? c : { ...c, decisions: c.decisions ?? [], changes: c.changes ?? [] };
}

/** Long texts and examples of definitions, by the checksum that a file with links has of them. */
export function wordsOf(all: Definition[]): Map<string, unknown> {
  const out = new Map<string, unknown>(), put = (d: unknown) => { if (typeof d === 'string' && d.length > LONG) out.set(checksum(d), d); };
  for (const d of all) { put(d.description); for (const e of allParts(d.type)) { put(e.description); if (e.examples) out.set(checksum(JSON.stringify(e.examples)), e.examples); } }
  return out;
}
/** What the import gave, as it was. Texts that are only a checksum are taken from the schema, if they are the same, or from "known". */
export function importedState(c: Companion, now: Map<string, Element>, definitions: Definition[] = [], known?: Map<string, unknown>): Definition[] {
  const own = new Map(definitions.map(d => [d.id, d.description]));
  const description = (id: string, d: Words): string => { if (typeof d === 'string') return d; const x = now.get(id)?.description ?? own.get(id); return typeof x === 'string' && x.length > LONG && checksum(x) === d.sha256 ? x : known?.get(d.sha256) as string | undefined ?? UNKNOWN; };
  const examples = (id: string, e: unknown[] | { sha256: string }): unknown[] => { if (Array.isArray(e)) return e; const x = now.get(id)?.examples; return x && checksum(JSON.stringify(x)) === e.sha256 ? x : known?.get(e.sha256) as unknown[] | undefined ?? [UNKNOWN]; };
  const part = ({ id, was: { description: d, ...e } }: WasPart) => ({ ...e, id, ...d !== undefined && { description: description(id, d) } });
  return Object.entries(c.imported).map(([id, { was: { type, composition, description: words, ...rest }, fields = {}, entries }]) => ({
    id, ...rest, ...words !== undefined && { description: description(id, words) },
    type: type !== 'object' ? type : { object: { elements: Object.entries(fields).map(([id, { was: { description: d, examples: x, ...e } }]): Element => ({ required: false, nullable: false, ...e, id, ...d !== undefined && { description: description(id, d) }, ...x && { examples: examples(id, x) } })), ...composition && { composition }, ...entries && { entries: { id: entries.id, key: part(entries.key), value: { nullable: false, ...part(entries.value) } } as Entries } } },
  }));
}

/** Something that is different from what the import gave. "own" is only in UDM: no other format has it. */
export interface Change { id: string; at: string; text: string; own?: boolean; /** It is not in the schema any more. */ gone?: boolean }
/** Everything in a definition that has an ID, in a fixed order. Dynamic entries and their two parts are elements here. */
export const elementsOf = (all: Definition[]) => new Map(all.flatMap(d => allParts(d.type).map(e => [e.id, e] as const)));
export const idsOf = (all: Definition[]) => all.flatMap(d => [d.id, ...allParts(d.type).map(e => e.id)]);
/** The places of everything in the originals, by its ID. */
export const placesIn = (c: Companion): Record<string, string[]> => Object.fromEntries(Object.entries(c.imported).flatMap(([id, { at, fields = {}, entries: x, options = {} }]) => [[id, at] as const, ...Object.entries(options), ...Object.entries(fields).map(([k, f]) => [k, f.at] as const), ...x ? [x, x.key, x.value].map(p => [p.id, p.at] as const) : []]));
/** How the original of this schema has to be read for a comparison: in the way that made the schema. */
export const readingOf = (c: Companion | undefined, doc: UdmDocument): { reading?: number; like?: Definition[] } =>
  c?.import.reading !== undefined ? { reading: c.import.reading } : { like: doc.definitions, ...c && { reading: UNMARKED } };
export function changesSince(c: Companion, doc: UdmDocument): Change[] {
  const now = elementsOf(doc.definitions), was = importedState(c, now, doc.definitions), before = elementsOf(was), model = new SchemaModel(doc);
  const ids = (all: Definition[]) => new Set(idsOf(all)), there = ids(doc.definitions);
  // An ID that is still there is the same thing, whatever it is called. Without one, the same name at the same place is.
  const { different, gone, added, unclear, ids: from } = compareVersions(was, doc.definitions, Object.fromEntries([...ids(was)].filter(id => there.has(id)).map(id => [id, id])));
  const list: Change[] = different.map(d => ({ id: d.now, at: d.at, text: d.text }));
  for (const [id, old] of from) {
    const [x, y] = [before.get(old), now.get(id)];
    if (!x || !y) continue;
    const owner = () => `${model.nameOf(doc.definitions.find(d => allParts(d.type).some(e => e.id === id))!)} / ${elementName(y)}`;
    if (x.description !== undefined && y.description === undefined) { const there = list.find(l => l.id === id); if (there) there.text += '; has no description any more'; else list.push({ id, at: owner(), text: 'has no description any more' }); }
    if (x.examples?.length && !y.examples?.length) { const there = list.find(l => l.id === id); if (there) there.text += '; has no examples any more'; else list.push({ id, at: owner(), text: 'has no examples any more' }); }
    const own = [...y.sensitive !== undefined ? [y.sensitive ? 'is marked as sensitive' : 'is marked as not sensitive'] : [], ...Object.keys(others(y)).map(k => `has "${k}"`)];
    if (own.length) list.push({ id, at: owner(), text: own.join('; '), own: true });
  }
  for (const d of doc.definitions) if (d.name && d.description === undefined && was.find(x => x.id === from.get(d.id))?.description !== undefined) { const there = list.find(l => l.id === d.id); if (there) there.text += '; has no description any more'; else list.push({ id: d.id, at: model.nameOf(d), text: 'has no description any more' }); }
  for (const d of doc.definitions) if (from.has(d.id) && Object.keys(others(d)).length) list.push({ id: d.id, at: model.nameOf(d), text: Object.keys(others(d)).map(k => `has "${k}"`).join('; '), own: true });
  return [
    ...list,
    ...added.map(t => ({ id: t.id, at: t.at, text: 'was added' })),
    ...gone.filter(t => !t.inside).map(t => ({ id: t.id, at: t.at, text: 'was removed', gone: true })),
    ...unclear.map(t => ({ id: t.id, at: t.at, text: 'cannot be found for certain, because there are several with this name', gone: true })),
  ];
}
