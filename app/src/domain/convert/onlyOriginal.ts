import type { Definition, Type } from '../formats';
import { allParts } from '../project';
import { isObject, step, valueAt } from './read';
import type { Note } from './report';
import { asImported, type UpdateRequest } from './update';

// What only the original says, for each field and definition. There is no list of it anywhere: it is what the report of
// the import says, made again from the original in the way that made the schema, and found by the IDs of the schema. So
// it can never say something else than the report, and nothing is stored.

/** "rule": it decides which messages are valid. "maybe": it can, or nobody can tell. "none": it does not. */
export type Effect = 'rule' | 'maybe' | 'none';
export interface OriginalFact {
  /** The fields and definitions of the schema that it is about. */ on: string[];
  /** Everything that this place of the original describes, with "on". */ shared: string[];
  /** The original says it and UDM does not, or UDM says something similar. */ state: 'only' | 'simpler';
  effect: Effect; title: string; text: string; /** The rule of the report. */ code: string;
  /** Only what is a rule itself, such as a number. Values that can be data are never here. */ value?: string;
  /** The property in the original, as it is written. */ key?: string;
  /** It is about each entry of a list, not about the list. */ entries?: true;
  /** It is in a part that the original can use in several places, also in some that this schema does not have. */ reusable?: true;
  /** The number of the original, and a pointer. */ file: number; pointer: string; line?: number;
}
export interface OriginalFacts { facts: OriginalFact[]; /** What the report says and that belongs to no field or definition. */ whole: OriginalFact[]; problem?: string }

interface Word { title: string; text: string; effect?: Effect; /** Its value is a rule, and no data. */ shown?: boolean }
const rule = (title: string, text: string, shown = false): Word => ({ title, text, effect: 'rule', shown }), remark = (title: string, text: string): Word => ({ title, text, effect: 'none' });
/** What the standard says about a word. A word that is not here is never explained. */
const WORDS: Record<string, Word> = {
  multipleOf: rule('Multiple of', 'A number has to be a multiple of this one. UDM can only say how many digits there can be after the point.', true),
  uniqueItems: rule('No entry twice', 'All entries of the list have to be different.', true),
  minProperties: rule('Smallest number of fields', 'The object needs at least this many fields, whatever they are called.', true), maxProperties: rule('Largest number of fields', 'The object can have at most this many fields, whatever they are called.', true),
  contains: rule('A certain entry', 'The list needs an entry that fits a rule of its own.'), minContains: rule('Number of certain entries', 'At least this many entries have to fit the rule for a certain entry.', true), maxContains: rule('Number of certain entries', 'At most this many entries can fit the rule for a certain entry.', true),
  not: rule('Not allowed', 'What fits the rule in here is not allowed.'),
  if: rule('Condition', 'If a message fits one rule, it has to fit another one too.'), then: rule('Condition', 'What has to hold if a condition is true.'), else: rule('Condition', 'What has to hold if a condition is not true.'),
  dependencies: rule('Fields that need others', 'If one field is there, others have to be there too, or another rule holds.'), dependentRequired: rule('Fields that need others', 'If one field is there, others have to be there too.'), dependentSchemas: rule('Fields that bring rules', 'If a certain field is there, another rule holds for the whole object.'),
  patternProperties: rule('Fields by their name', 'Fields whose names fit a pattern have rules of their own.'), propertyNames: rule('Names of fields', 'The names of all fields have to fit a rule.'),
  unevaluatedItems: rule('Other entries', 'There is a rule for the entries that nothing else describes.'), unevaluatedProperties: rule('No other fields', 'Only the fields that are described, here or in a part that belongs to it, can be there.'), additionalProperties: rule('No other fields', 'Only the fields that are described can be there. UDM does not say this.'),
  readOnly: { ...remark('Only in responses', 'The field is meant for responses. A validator does not refuse it in a request by itself.'), shown: true }, writeOnly: { ...remark('Only in requests', 'The field is meant for requests. A validator does not refuse it in a response by itself.'), shown: true },
  format: { title: 'Format', text: 'What kind of text this is. Some validators check it, and others take it as a remark.', effect: 'maybe', shown: true },
  contentEncoding: { ...remark('How the content is written', 'The text contains something that is written in another way, such as base64.'), shown: true }, contentMediaType: { ...remark('Kind of content', 'What the text contains, such as an image.'), shown: true }, contentSchema: remark('Schema of the content', 'What the content of the text looks like.'),
  title: remark('Title', 'A name for people.'), $comment: remark('Comment', 'A note for the people who maintain the original.'), description: remark('Another description', 'There is one more description than UDM keeps.'), examples: remark('Examples', 'The original has examples. They can contain personal data, so they are not shown here.'), example: remark('Example', 'The original has an example. It can contain personal data, so it is not shown here.'),
  deprecated: remark('Deprecated', 'It should not be used any more.'), default: remark('Default', 'The original has a default here that UDM does not keep. Its value is not shown.'),
  $schema: remark('Version of the format', 'Which version of JSON Schema the original uses.'), $id: remark('Address', 'The address of this part, so that others can refer to it.'), id: remark('Address', 'The address of this part, so that others can refer to it.'), $anchor: remark('Name for references', 'A name, so that others can refer to this part.'), $vocabulary: remark('Vocabulary', 'Which parts of JSON Schema a validator needs.'),
  xml: { title: 'In XML', text: 'How this is written if the message is XML, such as another name.', effect: 'maybe' }, externalDocs: remark('More documentation', 'Where more can be read.'), collectionFormat: { title: 'How a list is written', text: 'How the entries are separated.', effect: 'maybe' },
  discriminator: { title: 'Field that decides', text: 'The value of one field says which definition describes the rest.', effect: 'maybe' },
};
/** What a rule of the report is called. Its text explains the rest. */
const CODES: Record<string, string> = {
  oneOf: 'Exactly one of several', anyOf: 'At least one of several', 'implied-type': 'No type', 'several-types': 'Several types', 'one-alternative': 'Only one of several', 'only-in-some': 'More in some alternatives', 'null-twice': 'Null', 'null-by-case': 'Null', 'null-in-list': 'Null', 'type-null': 'Null', nullable: 'Null',
  'by-position': 'A type for each position', exclusive: 'Limit', number: 'A long number', 'rule-on-field': 'One more rule for this field', 'several-patterns': 'Several rules for other fields', 'name-not-allowed': 'Name that is not allowed', 'name-type': 'Names of fields', 'no-names': 'Names that are not allowed', 'second-pattern': 'One more pattern', 'required-unknown': 'Required, but not described', forbidden: 'Must not be there',
  'required-groups': 'Fields that belong together', 'groups-overlap': 'Fields that belong together', 'open-alternatives': 'Alternatives', 'differs-by-case': 'Depends on another field', 'case-rule': 'Depends on another field', 'case-entries': 'Depends on another field', 'other-values': 'Depends on another field', 'partly-forbidden': 'Depends on another field', 'no-decider': 'Depends on another field', 'depends-twice': 'Depends on another field', 'never-described': 'Depends on another field', 'impossible-case': 'Depends on another field', 'discriminator-values': 'Depends on another field', discriminator: 'Field that decides',
  order: 'Order', namespaces: 'Namespaces', identity: 'Unique values', derivation: 'Types that can take its place', derived: 'Types that can take its place', abstract: 'Types that can take its place', substitution: 'Elements that can take its place', alternative: 'Depends on an attribute', any: 'Other elements', 'any-attribute': 'Other attributes', mixed: 'Text between elements', union: 'Several types', 'list-in-text': 'A list in one text', choice: 'One of several', 'choice-inside': 'One of several', 'choice-and-field': 'One of several', 'several-times': 'Several times', 'same-field': 'Two with the same name', fixed: 'Always the same value', 'built-in': 'Type', 'no-whiteSpace': 'Spaces', version: 'Version of the format', languages: 'Languages', 'empty-default': 'Default', default: 'Default', 'type-default': 'Default', closed: 'No other fields',
  'only-empty': 'No other fields', repeats: 'Elements that repeat together', style: 'How a value is written', 'same-draft': 'Version of the format', content: 'Kind of content', 'other-content': 'More kinds of content', cookie: 'Cookie', 'optional-body': 'The request can be empty', 'ignored-header': 'Header', 'not-offered': 'About the operation or the service',
};
/** Texts of the report that have a value in them, which can be data and is not needed here, or that speak of "this file". */
const WITHOUT_VALUE: Record<string, string> = {
  default: 'The default of the original does not fit the type here, or is no simple value. UDM does not keep it.', fixed: 'It always has the same value in the original. UDM only says a part of this.', number: 'A number in the original is too long for an exact number here.',
  impossible: 'One of the alternatives can never fit here.', order: 'The elements have to be in a certain order. UDM does not say in which one.',
};
/** What XSD says about other types and elements that can take the place of these. */
const XSD_RULES = new Set(['finalDefault', 'blockDefault']);
/** They say how UDM was made, and nothing about the original. The report of the import has them. */
const MADE = new Set(['renamed', 'copied', 'recursive', 'in-text']);
/** Nothing in them decides about a message. "maybe" is for everything that is not here and is not important. */
const NONE = new Set(['not-offered', 'address', 'other-draft', 'beside-ref', 'no-effect', 'inner-description', 'kind-description', 'item-description', 'type-description', 'type-default', 'second-default', 'default', 'languages', 'impossible', 'several-times', 'encoding']);
const UNKNOWN = 'This word is not part of the standard, and it is not known here what it means. Usual validators ignore it. A tool that knows it can use it for a rule.';

/** "words": the words of the source are the ones of JSON Schema. In XSD, the same word can mean something else. */
function told({ code, key, outcome, text, significant }: Note, words: boolean): Pick<OriginalFact, 'title' | 'text' | 'effect'> & { shown?: boolean } {
  if (code === 'extension' || code === 'unknown-word') return { title: 'Addition with an unknown meaning', text: UNKNOWN, effect: 'maybe' };
  const word = words && key !== undefined && Object.hasOwn(WORDS, key) ? WORDS[key] : undefined;
  if (code === 'not-understood') return { title: word?.title ?? 'Not understood', text: `${word ? 'The application does not expect this word here.' : 'The application does not know this word.'} It is not known if it decides which messages are valid.`, effect: 'maybe' };
  const effect: Effect = significant && outcome !== 'approximated' && word?.effect ? word.effect : significant ? 'rule' : code === 'remark' ? word?.effect ?? (key !== undefined && XSD_RULES.has(key) ? 'maybe' : 'none') : NONE.has(code) || word?.effect === 'none' ? 'none' : 'maybe';
  // The report explains a special case better than the general meaning of the word.
  const plain = word && (code === `no-${key}` || ['remark', 'closed', 'address', 'format', 'encoding', 'type-default', 'second-default', 'default', 'inner-description', 'kind-description'].includes(code));
  const says = Object.hasOwn(WITHOUT_VALUE, code) ? WITHOUT_VALUE[code] : text;
  return { title: word?.title ?? (Object.hasOwn(CODES, code) ? CODES[code] : effect === 'none' ? 'Remark' : 'Rule of the original'), text: plain ? word.text : /[.!?]$/.test(says) ? says : `${says}.`, effect, shown: word?.shown };
}
/** A field can be called "items" too. */
const ENTRIES = /(?<!\/(?:properties|patternProperties|\$defs|definitions|schemas))\/items$/, REUSABLE = /^\/(?:\$defs|definitions|components\/\w+|parameters|responses)\//;
/** Only a number, yes or no, or one short word. */
const short = (v: unknown) => typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && /^[\w.+/-]{1,40}$/.test(v)) ? String(v) : undefined;

/** The field that a definition without a name belongs to. It gets another ID if it goes and comes back, and the field keeps its own. */
function owners(all: Definition[]): Map<string, string> {
  const by = new Map<string, string>(), targets = (t: Type): string[] => 'ref' in t ? [t.ref.definition] : 'array' in t ? targets(t.array.items) : [], names = new Set(all.filter(d => d.name).map(d => d.id));
  for (const d of all) { for (const e of allParts(d.type)) for (const t of targets(e.type)) if (!names.has(t)) by.set(t, e.id); for (const t of targets(d.type)) if (!names.has(t) && !by.has(t)) by.set(t, d.id); }
  const top = (id: string, n = 0): string => by.has(id) && n < 100 ? top(by.get(id)!, n + 1) : id;
  return new Map([...by.keys()].map(id => [id, top(id)]));
}

/** Reads the originals again, so it runs in the background. The schema can have changed since the import: its IDs count, and nothing else of it. */
export async function originalFacts(request: UpdateRequest): Promise<OriginalFacts> {
  const none = { facts: [], whole: [] };
  if (!request.files.length || request.files.length !== request.companion.files.length) return { ...none, problem: 'Not all originals of this schema are there' };
  const as = await asImported(request);
  if ('problem' in as) return { ...none, problem: as.problem };
  const placed = [...as.start.sources.placed.values()], files = [...as.start.sources.placed.keys()], belongs = owners(as.imported), linked = new Map<string, string[]>(), shared = new Map<string, Set<string>>(), all = new Map<string, OriginalFact>();
  for (const [id, places] of Object.entries(as.start.answer.links)) for (const p of places) linked.set(p, [...linked.get(p) ?? [], as.id(id)]);
  const json = request.doc.source?.format !== 'xsd';
  const notes = as.start.answer.conversion.notes.flatMap(n => n.each?.length ? n.each.map((p): Note => ({ ...n, each: undefined, ...p })) : [n]).filter(n => n.outcome !== 'blocking' && !MADE.has(n.code));
  for (const n of notes) {
    const file = files.indexOf(n.external?.file ?? ''), { pointer = '' } = n.external ?? {}, value = placed[file]?.parsed.value;
    // "No other fields" is written at the word itself, and everything else at the part that has the word.
    const last = n.code === 'closed' && n.each === undefined && pointer ? pointer.slice(pointer.lastIndexOf('/') + 1) : undefined, key = n.key ?? last, part = last !== undefined ? pointer.slice(0, pointer.lastIndexOf('/')) : pointer;
    const at = n.key !== undefined && isObject(value) && valueAt(value, pointer + step(n.key)) !== undefined ? pointer + step(n.key) : pointer, own = n.udm ? as.id(n.udm.element ?? n.udm.definition) : undefined;
    const on = [...new Set([...own !== undefined ? [own] : [], ...n.udm ? linked.get(`${file}#${part}`) ?? [] : []].flatMap(id => [id, ...belongs.has(id) ? [belongs.get(id)!] : []]))];
    const { shown, ...words } = told({ ...n, key }, json), v = shown && isObject(value) ? placed[file].parsed.inexact.get(at) ?? short(valueAt(value, at)) : undefined, place = `${file}#${at} ${key ?? n.code}`, id = [place, n.outcome, n.code, n.text].join('\n'), there = all.get(id);
    const together = shared.get(place) ?? new Set<string>();
    shared.set(place, together); on.forEach(x => together.add(x));
    if (there) { there.on = [...new Set([...there.on, ...on])]; continue; }
    all.set(id, { on, shared: [place], state: n.outcome === 'approximated' ? 'simpler' : 'only', ...words, code: n.code, ...v !== undefined && { value: v }, ...key !== undefined && { key: key.replace(/^\{[^}]*\}/, '') }, ...json && ENTRIES.test(part) && { entries: true as const }, ...json && REUSABLE.test(part) && { reusable: true as const }, file, pointer: at, line: file < 0 ? undefined : placed[file]?.parsed.line(at) });
  }
  // A condition is one thing, although it is written as three.
  const has = (f: OriginalFact, k: string) => { const to = f.pointer.replace(/[^/]*$/, k); return [...all.values()].some(o => o.key === k && o.pointer === to && o.file === f.file); };
  const order: Effect[] = ['rule', 'maybe', 'none'], facts = [...all.values()].filter(f => !((f.key === 'then' || f.key === 'else') && f.state === 'only' && has(f, 'if'))).map(f => ({ ...f, shared: [...shared.get(f.shared[0])!] })).sort((x, y) => order.indexOf(x.effect) - order.indexOf(y.effect));
  return { facts: facts.filter(f => f.on.length), whole: facts.filter(f => !f.on.length) };
}
