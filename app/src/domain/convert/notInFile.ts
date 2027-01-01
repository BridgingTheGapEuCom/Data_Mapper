import type { Definition, Type, UdmDocument } from '../formats';
import { allParts } from '../project';
import { SchemaModel } from '../schema';
import type { FormatId } from './adapter';
import type { Effect, OriginalFact, OriginalFacts } from './onlyOriginal';

// A file that is made from UDM cannot say what UDM does not have. The report of the export compares the file with UDM, so
// it cannot know about this. It is what the original says and UDM does not, for the definitions that are in the file.

export interface MissingPlace { /** The field or definition to show. Without it, this is about the original as a whole. */ id?: string; at?: string; /** How many others say the same with the same line of the original. */ more: number; file: number; line?: number }
export interface MissingRule { title: string; value?: string; text: string; effect: Effect; /** UDM says something similar, and so the file can. */ similar: boolean; places: MissingPlace[] }
export interface Missing { /** What decides about messages comes first. */ rules: MissingRule[]; count: Record<Effect, number>; /** They are about something that is not in the file. */ elsewhere: number }

const targets = (t: Type): string[] => 'ref' in t ? [t.ref.definition] : 'array' in t ? targets(t.array.items) : allParts(t).flatMap(e => targets(e.type));
/** The definitions that are in the file: all of them, or the one that it starts with and what this one needs. */
function inFile(doc: UdmDocument, start?: string): Definition[] {
  const all = new Map(doc.definitions.map(d => [d.id, d])), first = start === undefined ? doc.definitions.filter(d => d.name) : [all.get(start)].filter(d => d !== undefined), found = new Set(first);
  for (const d of found) for (const id of targets(d.type)) { const x = all.get(id); if (x) found.add(x); }
  return [...found];
}
/** The new file says it all the same, because its format always does, or because it was given for the export. */
const saysAnyway = (f: OriginalFact, format: FormatId, namespace = '') => format === 'xsd' && (f.code === 'closed' || (f.code === 'namespaces' && namespace !== '' && f.text.endsWith(`: ${namespace}.`)));

/** JSON Schema writes limits for the names of dynamic entries as a rule for all names. Only a pattern alone is written in another way, which allows other names. */
function namesWritten(doc: UdmDocument, id: string): boolean {
  const definition = (x: string) => doc.definitions.find(d => d.id === x);
  const type = (t: Type | undefined, seen = new Set<string>()): Type | undefined => { if (!t || !('ref' in t) || seen.has(t.ref.definition)) return t; seen.add(t.ref.definition); return type(definition(t.ref.definition)?.type, seen); };
  const at = doc.definitions.find(d => d.id === id || ('object' in d.type && d.type.object.entries && [d.type.object.entries.id, d.type.object.entries.key.id, d.type.object.entries.value.id].includes(id)))?.type ?? doc.definitions.flatMap(d => allParts(d.type)).find(e => e.id === id)?.type;
  const own = type(at), key = own && 'object' in own ? own.object.entries?.key : undefined;
  if (!key) return false;
  const d = 'ref' in key.type ? definition(key.type.ref.definition) : undefined, limits = d?.constraints ?? [];
  return Boolean(d?.name) || key.description !== undefined || d?.description !== undefined || (limits.length > 0 && !(limits.length === 1 && limits[0].kind === 'pattern'));
}

export function notInFile({ facts, whole }: OriginalFacts, doc: UdmDocument, { format, start, namespace }: { format: FormatId; start?: string; namespace?: string }): Missing {
  const model = new SchemaModel(doc), all = inFile(doc, start), named = new Set(all.filter(d => d.name).map(d => d.id)), parts = new Set(all.flatMap(d => allParts(d.type).map(e => e.id))), nameless = new Set(all.filter(d => !d.name).map(d => d.id));
  const rules = new Map<string, MissingRule>(), out: Missing = { rules: [], count: { rule: 0, maybe: 0, none: 0 }, elsewhere: 0 };
  const add = (f: OriginalFact, ids: string[]) => {
    const key = JSON.stringify([f.title, f.value, f.text, f.effect, f.state]), [id] = ids, own = id === undefined ? undefined : model.own(id);
    const r = rules.get(key) ?? { title: f.title, ...f.value !== undefined && { value: f.value }, text: f.text, effect: f.effect, similar: f.state === 'simpler', places: [] };
    rules.set(key, r);
    r.places.push({ ...own !== undefined && { id, at: model.trail(own) }, more: Math.max(0, ids.length - 1), file: f.file, ...f.line !== undefined && { line: f.line } });
    out.count[f.effect]++;
  };
  for (const f of facts) {
    if (saysAnyway(f, format, namespace) || (format !== 'xsd' && f.code === 'closed' && f.key === 'propertyNames' && f.on.length > 0 && f.on.every(id => namesWritten(doc, id)))) continue;
    // A definition with a name is where the original says it once for all. One without a name is a part of its field.
    const ids = [named, parts, nameless].flatMap(of => f.on.filter(id => of.has(id))), clear = ids.filter(id => !nameless.has(id));
    if (ids.length) add(f, clear.length ? clear : ids); else out.elsewhere++;
  }
  for (const f of whole) if (!saysAnyway(f, format, namespace)) add(f, []);
  const order: Effect[] = ['rule', 'maybe', 'none'];
  out.rules = [...rules.values()].sort((x, y) => order.indexOf(x.effect) - order.indexOf(y.effect));
  return out;
}
