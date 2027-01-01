import type { Composition, Definition, Element, Type, UdmDocument } from '../formats';
import { allParts, usesNew } from '../project';
import { leftOf, ruleTexts } from '../rules';
import { elementName } from '../schema';
import { changesSince, companionOf, idsOf, type Change, type Companion } from './companion';
import { importSchema } from './convert';
import { isDecision, placeIn, stateOf } from './decide';
import { READING } from './jsonRead';
import { isObject } from './read';
import type { Note } from './report';
import { asImported } from './update';
import { compareVersions, others, withIds, type Comparison } from './versions';

// "Read the original again": a schema that an older way of reading has made gets what the newest one finds in the same
// original. Three states are compared, thing by thing: what the import gave, what UDM says now, and what an import would
// give now. What only the new reading says is taken over. What only the architect has changed stays. Where both say
// something, or where a mapping uses what would change its structure, the architect decides. There is no standard answer.

export interface RereadRequest { doc: UdmDocument; companion: Companion; files: { path: string; bytes: Uint8Array }[]; /** All IDs of the project. */ used: string[]; /** What was chosen from the alternatives in a note, if it is not the same as before. */ picked?: Record<string, number> }
export interface Read { definitions: Definition[]; links: Record<string, string[]>; notes: Note[]; preserved: number }
export interface RereadAnswer {
  /** Why it cannot be done at all. */ problem?: string;
  /** With the IDs that the schema had after the import. */ before?: Read;
  /** Missing if the original cannot be imported any more. */ next?: Read;
  /** What stands against it, and everything else that the new report says. */ notes: Note[]; preserved: number;
  import?: Companion['import'];
}
/** If there is a newer way of reading than the one that has made this schema. */
export const older = (c: Companion) => (c.import.reading ?? 0) < READING;

/** Reads the original in both ways. It takes long, so it runs in the background. */
export async function readAgain({ doc, companion, files, used, picked = companion.import.picked ?? {} }: RereadRequest): Promise<RereadAnswer> {
  const no = (problem: string, notes: Note[] = []): RereadAnswer => ({ problem, notes, preserved: 0 });
  if (!older(companion)) return no('The original was read in the newest way already');
  // Nothing has written this list so far. What is in it can say the same as UDM in the new reading, and nobody could tell.
  if (companion.changes.length) return no('The file with the links contains changes that this application does not know. They could say the same as the new reading, or something else');
  if (!files.length || files.length !== companion.files.length) return no('Not all originals of this schema are there');
  const as = await asImported({ doc, companion, files });
  if ('problem' in as) return no(as.problem);
  if (compareVersions(as.was, as.imported, Object.fromEntries(as.b.map(x => [x, x]))).different.length) return no('This version of the application reads the original in another way than the one that imported it. Connect the schema with its original again');
  const { chosen, version } = companion.import, a = await importSchema({ files, main: files[0].path, chosen, version, picked, used: [...used, ...as.b, ...idsOf(doc.definitions)] }), { conversion: c } = a;
  const gone = chosen.filter(k => !a.choices.some(x => x.key === k));
  if (gone.length) return no(`What was taken over at the import is not offered any more: ${gone.slice(0, 5).join(', ')}`, c.notes);
  const before = { definitions: as.imported, links: Object.fromEntries(as.a.map(x => [as.id(x), as.start.answer.links[x] ?? []])), notes: as.start.answer.conversion.notes, preserved: as.start.answer.conversion.preserved };
  const all = { before, notes: c.notes, preserved: c.preserved };
  if (!c.result) return { ...all, problem: 'The original cannot be read in the new way, see what is blocking. The schema stays as it is, and can be used as before' };
  if (JSON.stringify(a.originals.map(o => o.file)) !== JSON.stringify(files.map(f => f.path))) return { ...all, problem: 'The new reading uses other files than the originals of this schema' };
  return { ...all, next: { definitions: c.result, links: a.links, notes: c.notes, preserved: c.preserved }, import: { chosen, ...version && { version }, ...Object.keys(picked).length && { picked }, reading: a.reading } };
}

// ---- what a type is made of ----

type Things = Map<string, { x: Thing; kind: 'field' | 'option' | 'entries' | 'key' | 'value'; owner: Definition }>;
/** Anything with an ID that belongs to a definition, as it is in the file. */
type Thing = { id: string; type?: Type } & Partial<Omit<Element, 'id' | 'type'>>;
const things = (all: Definition[]): Things => new Map(all.flatMap(d => {
  const own = (kind: 'field' | 'option' | 'entries' | 'key' | 'value') => (x: Thing) => [x.id, { x, kind, owner: d }] as const;
  if ('union' in d.type) return d.type.union.options.map(own('option'));
  if (!('object' in d.type)) return [];
  const { elements, entries: e } = d.type.object;
  return [...elements.map(own('field')), ...e ? [own('entries')(e as unknown as Thing), own('key')(e.key), own('value')(e.value)] : []];
}));
/** The types of its parts. Not "allParts": that remembers what a value had, and here it changes. */
const inner = (t: Type): Type[] => 'object' in t ? [...t.object.elements.map(e => e.type), ...t.object.entries ? [t.object.entries.key.type, t.object.entries.value.type] : []] : 'union' in t ? t.union.options.map(o => o.type) : [];
const refs = (t: Type): string[] => 'ref' in t ? [t.ref.definition] : 'array' in t ? refs(t.array.items) : inner(t).flatMap(refs);
const canon = (x: unknown): string => JSON.stringify(x, (_, v: unknown) => isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v) ?? '';
const kindOf = (t: Type) => 'object' in t ? 'object' : 'union' in t ? 'union' : undefined;
type All = Map<string, Definition>;
const byId = (all: Definition[]): All => new Map(all.map(d => [d.id, d]));
/** Limits that say one thing together. "More than 5" can take the place of "at least 5". */
const GROUPS: Record<string, string> = { minimum: 'lower limit', exclusiveMinimum: 'lower limit', maximum: 'upper limit', exclusiveMaximum: 'upper limit' };
const LISTS = ['minItems', 'maxItems', 'nullableItems', 'uniqueItems'] as const;
/** A type without the definitions that have no name: each list, and what is in the innermost one, with what is said about each. */
interface Layer { holder?: Definition; list?: boolean; facts: Map<string, unknown> }
interface Shape { layers: Layer[]; end: Type }
function shapeOf(all: All, t: Type, self?: Definition): Shape {
  const layers: Layer[] = [], seen = new Set<string>();
  const put = (holder: Definition | undefined, list?: { [K in typeof LISTS[number]]?: unknown }) => {
    const facts = new Map<string, unknown>(LISTS.flatMap(k => list?.[k] === undefined || list[k] === false ? [] : [[k, list[k]] as const]));
    if (holder?.description !== undefined) facts.set('description', holder.description);
    for (const [k, c] of Map.groupBy(holder?.constraints ?? [], c => GROUPS[c.kind] ?? c.kind)) facts.set(k, c);
    layers.push({ holder, ...list && { list: true }, facts });
  };
  for (let holder = self, end = t; ;) {
    const d = 'ref' in end ? all.get(end.ref.definition) : undefined;
    if (d && !d.name && !kindOf(d.type) && !seen.has(d.id)) { seen.add(d.id); if (holder) put(holder); holder = d; end = d.type; } else if ('array' in end) { put(holder, end.array); holder = undefined; end = end.array.items; } else { put(holder); return { layers, end }; }
  }
}
function endKey(all: All, t: Type) {
  if (!('ref' in t)) return kindOf(t) ?? canon(t);
  const d = all.get(t.ref.definition);
  return `${d && !d.name ? kindOf(d.type) : 'ref'} ${t.ref.definition}`;
}
const outline = (all: All, s: Shape) => `${s.layers.map(l => l.list ? 'list ' : 'of ').join('')}${endKey(all, s.end)}`;
const whole = (all: All, s: Shape) => canon([outline(all, s), s.layers.map(l => [...l.facts].sort(([a], [b]) => a < b ? -1 : 1))]);

// ---- in words ----

const cut = (v: string) => v.length > 80 ? `${v.slice(0, 80)}…` : v;
const said = (v: unknown) => cut(typeof v === 'string' ? `"${v}"` : JSON.stringify(v));
const LABELS: Record<string, string> = { minItems: 'at least this many entries', maxItems: 'at most this many entries', nullableItems: 'null in the list', uniqueItems: 'no entry twice' };
function factText(k: string, v: unknown): string {
  if (v === undefined) return `no ${LABELS[k] ?? k}`;
  if (k === 'nullableItems') return 'entries can be null';
  if (k === 'uniqueItems') return 'no entry can be there twice';
  return Array.isArray(v) && v.every(isObject) ? v.map(c => `${String(c.kind)} ${said(c.value)}`).join(', ') : `${LABELS[k] ?? k} ${said(v)}`;
}
function typeText(all: All, t: Type): string {
  const { layers, end } = shapeOf(all, t), d = 'ref' in end ? all.get(end.ref.definition) : undefined, facts = layers.flatMap(l => [...l.facts].filter(([k]) => k !== 'description').map(([k, v]) => factText(k, v)));
  const words = d?.name ?? ('builtin' in end ? end.builtin : 'union' in (d?.type ?? end) ? `one of several kinds: ${((d?.type ?? end) as { union: { options: { name: string }[] } }).union.options.map(o => o.name).join(', ')}` : 'object' in (d?.type ?? end) ? 'an object' : 'a definition that is missing');
  return `${layers.map(l => l.list ? 'list of ' : '').join('')}${words}${facts.length ? ` (${facts.join('; ')})` : ''}`;
}

// ---- the merge ----

export type Choice = 'mine' | 'next';
/** An answer counts for what was asked, and not for another question about the same thing. */
export type Choices = Record<string, { choice: Choice; for: string }>;
export interface Ask {
  key: string; /** What it is about. It can be something that only the new reading has. */ id: string; at: string;
  /** Why it is asked. */ why: 'both' | 'used' | 'gone' | 'removed' | 'same' | 'rule';
  text: string; mine: string; next: string; /** What the old file said, if there is another one. */ before?: string; for: string; chosen?: Choice;
}
/** Something that was made by hand and that the original has too, and the ID that it has in the new reading. */
export interface Twin { id: string; at: string }
/** The new state is another file, and not another reading of the same one. */
export interface OtherFile { /** What the architect has decided: from an ID of the schema to one of the new file. */ same: Record<string, string>; /** What was changed by hand since the import. */ changed: Set<string> }
export interface Merged { definitions: Definition[]; asks: Ask[]; /** From the IDs of the new reading to the ones of the schema. */ ids: Map<string, string>; twins: Twin[]; /** Something that should go is still needed. */ kept: string[] }

class Merge {
  readonly asks: Ask[] = [];
  readonly kept: string[] = [];
  readonly out: Definition[];
  private readonly b: All; private readonly m: All; private readonly n: All; private o: All;
  private readonly B: Things; private readonly M: Things; private readonly N: Things; private O: Things;
  private readonly drop = new Set<string>();
  constructor(private readonly base: Definition[], private readonly mine: Definition[], private readonly next: Definition[], private readonly used: { has: (id: string) => boolean }, private readonly choices: Choices, asks: Ask[], private readonly other?: OtherFile) {
    this.asks.push(...asks);
    this.out = structuredClone(mine);
    [this.b, this.m, this.n, this.o] = [base, mine, next, this.out].map(byId);
    [this.B, this.M, this.N, this.O] = [base, mine, next, this.out].map(things);
  }
  private get source() { return this.other ? 'The new file' : 'The new reading'; }
  private fresh() { this.o = byId(this.out); this.O = things(this.out); }
  /** Names of fields that the new reading alone knows are found there. */
  private at(id: string) { return placeIn({ definitions: this.mine }, id) ?? placeIn({ definitions: this.next }, id) ?? id; }
  private readonly name = (id: string) => { const x = (this.O.get(id) ?? this.M.get(id) ?? this.N.get(id) ?? this.B.get(id))?.x; return x?.name !== undefined ? elementName(x as Element) : 'the dynamic entries'; };
  private ask(q: Omit<Ask, 'at' | 'for' | 'chosen'>, state: unknown): Choice | undefined {
    const mark = canon([q.why, q.mine, q.next, state]), c = this.choices[q.key], chosen = c?.for === mark ? c.choice : undefined;
    this.asks.push({ ...q, at: this.at(q.id), for: mark, chosen });
    return chosen;
  }
  /** One fact. Nothing is asked if only one side has changed it, or if both say the same. */
  private fact(id: string, what: string, b: unknown, m: unknown, n: unknown, text: (v: unknown) => string, label: string): Choice {
    const [x, y, z] = [canon(b), canon(m), canon(n)];
    if (x === z || y === z) return 'mine';
    if (x === y) return 'next';
    return this.ask({ key: `${id} ${what}`, id, why: 'both', text: label, mine: text(m), next: text(n), ...this.other && (this.B.has(id) || this.b.has(id)) && { before: text(b) } }, [b, m, n]) ?? 'mine';
  }

  // ---- what has to come along with a type ----
  private clone(d: Definition): Definition { const x = structuredClone(d), was = this.m.get(d.id); return was ? { ...x, ...structuredClone(others(was)) } : x; }
  private put(d: Definition) { const i = this.out.findIndex(x => x.id === d.id); if (i < 0) this.out.push(d); else this.out[i] = d; this.o.set(d.id, d); }
  /** The definitions with a name that something needs and that are not there. */
  private lacking(t: Type, seen = new Set<string>()): Definition[] {
    if ('array' in t) return this.lacking(t.array.items, seen);
    if ('object' in t || 'union' in t) return inner(t).flatMap(x => this.lacking(x, seen));
    const d = 'ref' in t ? this.n.get(t.ref.definition) : undefined;
    if (!d || seen.has(d.id)) return [];
    seen.add(d.id);
    if (!d.name) return this.o.has(d.id) && kindOf(d.type) && kindOf(this.o.get(d.id)!.type) === kindOf(d.type) ? [] : this.lacking(d.type, seen);
    return this.o.has(d.id) ? [] : [d, ...this.lacking(d.type, seen)];
  }
  private bring(t: Type) {
    if ('array' in t) { this.bring(t.array.items); return; }
    if ('object' in t || 'union' in t) { for (const x of inner(t)) this.bring(x); return; }
    const d = 'ref' in t ? this.n.get(t.ref.definition) : undefined, there = d && this.o.get(d.id);
    if (!d || (d.name && there) || (there && kindOf(d.type) && kindOf(there.type) === kindOf(d.type)) || this.brought.has(d.id)) return;
    this.brought.add(d.id);
    this.put(this.clone(d));
    this.bring(d.type);
  }
  private readonly brought = new Set<string>();
  /** Something new. If it needs what the architect has removed, this is asked first. */
  private mayAdd(id: string, type: Type, what: string): boolean {
    const back = this.lacking(type).filter(d => this.b.has(d.id));
    return !back.length || this.ask({ key: `${id} needs`, id, why: 'removed', text: `${this.source} has ${what}. It needs ${back.map(d => `"${d.name}"`).join(', ')}, which you removed`, mine: 'Leave it out', next: `Take it over, and bring ${back.map(d => `"${d.name}"`).join(', ')} back` }, back.map(d => d.id)) === 'next';
  }

  /** The fields of the objects without a name that a type has. They go away with it. */
  private within(all: All, t: Type, seen = new Set<string>()): string[] {
    if ('array' in t) return this.within(all, t.array.items, seen);
    const d = 'ref' in t ? all.get(t.ref.definition) : undefined, own = 'object' in t ? [...t.object.elements, ...t.object.entries ? [t.object.entries, t.object.entries.key, t.object.entries.value] : []] : 'union' in t ? t.union.options : [];
    if (d && (d.name || seen.has(d.id))) return [];
    if (d) { seen.add(d.id); return [d.id, ...this.within(all, d.type, seen)]; }
    return [...own.map(e => e.id), ...inner(t).flatMap(x => this.within(all, x, seen))];
  }

  // ---- a type ----
  /** "self" is the definition itself, if it has the type and not a field. */
  private type(id: string, b: Type | undefined, m: Type, n: Type, slot: { type?: Type }, self?: { b?: Definition; m: Definition; n: Definition; o: Definition }): boolean {
    const [B, M, N] = [b && shapeOf(this.b, b, self?.b), shapeOf(this.m, m, self?.m), shapeOf(this.n, n, self?.n)], [wb, wm, wn] = [B && whole(this.b, B), whole(this.m, M), whole(this.n, N)], [ob, om, on] = [B && outline(this.b, B), outline(this.m, M), outline(this.n, N)];
    if (wb === wn || wm === wn) return false;
    // Something that had no name has one in the new file. It is still the same.
    if (this.other && wb === wm && this.named(m, n)) { slot.type = structuredClone(n); return true; }
    if (om !== on || (ob !== undefined && ob !== on)) {
      const back = this.lacking(n).filter(d => this.b.has(d.id)), within = wb === wm && this.other && ob !== on && this.within(this.m, m).some(x => this.other!.changed.has(x) && !this.N.has(x)), why = wb !== wm || within ? 'both' : this.used.has(id) || this.within(this.m, m).some(x => this.used.has(x) && !this.N.has(x)) ? 'used' : back.length ? 'removed' : undefined, more = back.length ? `, and bring ${back.map(d => `"${d.name}"`).join(', ')} back` : '';
      if (why && this.ask({ key: `${id} type`, id, why, text: 'Its type', mine: typeText(this.m, m), next: typeText(this.n, n) + more, ...this.other && b && { before: typeText(this.b, b) } }, [wb, wm, wn]) !== 'next') return false;
      // The definitions without a name that the type has now are replaced by those of the new reading.
      for (const l of N.layers) if (l.holder && l.holder !== self?.n) { this.brought.add(l.holder.id); this.put(this.clone(l.holder)); }
      this.bring(N.end);
      if (self) { const x = this.clone(self.n); for (const k of ['type', 'constraints', 'description'] as const) if (x[k] === undefined) delete self.o[k]; else Object.assign(self.o, { [k]: x[k] }); this.bring(self.n.type); } else slot.type = structuredClone(n);
      return true;
    }
    // Lists of the same depth with the same things inside: each limit by itself.
    const O = shapeOf(this.o, slot.type!, self?.o);
    let changed = false;
    N.layers.forEach((l, i) => {
      const now = O.layers[i].facts, other = B?.layers[i]?.facts, order = [...new Set([...l.facts.keys(), ...now.keys(), ...other?.keys() ?? []])], out = new Map<string, unknown>();
      for (const k of order) {
        const v = this.fact(id, `${i} ${k}`, other?.get(k), now.get(k), l.facts.get(k), x => factText(k, x), k === 'description' ? 'The description of its type' : LABELS[k] ? 'How many entries, and which' : `The limits: ${k}`) === 'next' ? l.facts.get(k) : now.get(k);
        if (v !== undefined) out.set(k, v);
        if (v !== now.get(k)) changed = true;
      }
      O.layers[i].facts = out;
    });
    if (!changed) return false;
    const shared = (d: Definition) => this.out.flatMap(x => [x.type, ...inner(x.type)]).filter(t => { while ('array' in t) t = t.array.items; return 'ref' in t && t.ref.definition === d.id; }).length > 1;
    let t: Type = O.end;
    for (let i = O.layers.length - 1; i >= 0; i--) {
      const { facts, list, holder } = O.layers[i], own = Object.fromEntries(LISTS.flatMap(k => facts.has(k) ? [[k, facts.get(k)]] : [])), limits = [...facts].filter(([k]) => k !== 'description' && !(LISTS as readonly string[]).includes(k)).flatMap(([, v]) => v as NonNullable<Definition['constraints']>), description = facts.get('description') as string | undefined;
      if (list) t = { array: { items: t, ...own } };
      if (!holder && !limits.length && description === undefined) continue;
      const wanted = N.layers[i].holder?.id ?? `${id}_type`, d: Definition = holder && (holder === self?.o || !shared(holder)) ? holder : { ...holder && structuredClone(holder), id: this.freeId(wanted), type: t };
      d.type = t;
      delete d.constraints; delete d.description;
      if (description !== undefined) d.description = description;
      if (limits.length) d.constraints = structuredClone(limits);
      if (d === self?.o) return false;
      if (d !== holder) this.put(d);
      t = { ref: { definition: d.id } };
    }
    slot.type = t;
    return false;
  }
  private freeId(id: string) { let x = id; for (let n = 2; this.o.has(x) || this.O.has(x); n++) x = `${id}_${n}`; return x; }

  // ---- things ----
  private thing(id: string) {
    const [b, m, n, o] = [this.B, this.M, this.N, this.O].map(all => all.get(id)?.x) as [Thing | undefined, Thing, Thing, Thing], kind = this.N.get(id)!.kind;
    if (!o || !m || this.M.get(id)!.kind !== kind) return;
    // What was made by hand has no state before. What it does not say can be added; what it says is compared.
    const NEW = '\0', before = (k: keyof Element) => b ? b[k] : ['name', 'role', 'required', 'nullable'].includes(k) ? NEW : undefined;
    const facts: [keyof Element, string, (v: unknown) => string][] = [['name', 'Its name', said], ['role', 'What it is', said], ['required', 'If it has to be there', v => v ? 'required' : 'optional'], ['nullable', 'Null', v => v ? 'can be null' : 'cannot be null'], ['default', 'Its default', v => v === undefined ? 'none' : said(v)], ['description', 'Its description', v => v === undefined ? 'none' : said(v)],
      ['examples', 'Its examples', v => v === undefined ? 'none' : `${(v as unknown[]).length} ${(v as unknown[]).length === 1 ? 'example' : 'examples'}`], ['deprecated', 'Deprecated', v => v ? 'deprecated' : 'not deprecated'], ['access', 'Only for requests or for responses', v => v === undefined ? 'for both' : v === 'writeOnly' ? 'only for requests' : 'only for responses']];
    for (const [k, label, text] of facts) {
      if ([b, m, n].every(x => x?.[k] === undefined) || (k === 'required' && this.ruled.has(id)) || this.fact(id, k, before(k), m[k], n[k], text, label) !== 'next') continue;
      if (n[k] === undefined) delete o[k]; else Object.assign(o, { [k]: structuredClone(n[k]) });
    }
    if (n.type && m.type) this.type(id, b?.type, m.type, n.type, o);
  }
  /** Puts it where it is in the new reading: after what is before it there. */
  private insert<T extends { id: string }>(list: T[], x: T, order: T[]) {
    const i = order.indexOf(order.find(y => y.id === x.id)!), has = (y: T) => list.findIndex(z => z.id === y.id), prior = order.slice(0, i).findLast(y => has(y) >= 0), after = order.slice(i + 1).find(y => has(y) >= 0);
    list.splice(prior ? has(prior) + 1 : after ? has(after) : list.length, 0, structuredClone(x));
  }
  /** The definition behind a type is the same in both files, and only its name is new. */
  private named(m: Type, n: Type): boolean {
    const d = 'ref' in n ? this.n.get(n.ref.definition) : undefined;
    return Boolean(d?.name && 'ref' in m && m.ref.definition === d.id && !this.m.get(d.id)?.name);
  }
  /**
   * Fields that the architect has connected although they are in another object now. They go there with what was changed
   * by hand. Then only what the new file says is compared, as for all others.
   */
  private move(late = false) {
    for (const [id, { owner, kind }] of this.N) {
      const from = this.M.get(id), to = this.o.get(owner.id);
      if (!from || !this.B.has(id) || from.owner.id === owner.id || from.kind !== kind || (kind !== 'field' && kind !== 'option') || this.moved.has(id) || !to) continue;
      const list = (d: Definition | undefined): Thing[] => !d ? [] : 'object' in d.type ? d.type.object.elements : 'union' in d.type ? d.type.union.options : [], put = (d: Definition, all: Thing[]) => { if ('object' in d.type) d.type.object.elements = all as Element[]; else if ('union' in d.type) d.type.union.options = all as typeof d.type.union.options; };
      const old = this.o.get(from.owner.id), there = list(to), i = there.findIndex(y => y.id === id);
      this.moved.add(id);
      if (old) put(old, list(old).filter(y => y.id !== id));
      if (i >= 0) there[i] = structuredClone(from.x); else this.insert(there, from.x, list(owner));
      if (late || !this.m.has(owner.id)) this.late.push(id);
    }
    this.fresh();
  }
  private readonly moved = new Set<string>();
  private readonly late: string[] = [];
  /** What the new file says about a field is not what the old one said. */
  private differs(id: string): boolean {
    const [b, n] = [this.B, this.N].map(all => all.get(id)!.x), plain = ({ type: _, ...x }: Thing) => canon(x);
    return plain(b) !== plain(n) || (b.type !== undefined && n.type !== undefined && whole(this.b, shapeOf(this.b, b.type)) !== whole(this.n, shapeOf(this.n, n.type)));
  }
  private members(d: Definition) {
    const o = this.o.get(d.id)!, kind = kindOf(d.type);
    if (!kind || kindOf(o.type) !== kind) return;
    const list = (x: Definition | undefined): Thing[] => !x ? [] : 'object' in x.type ? x.type.object.elements : 'union' in x.type ? x.type.union.options : [];
    for (const x of list(d)) {
      if (this.M.has(x.id)) this.thing(x.id);
      else if (this.other && this.B.has(x.id) && this.differs(x.id) && this.ask({ key: `${x.id} back`, id: x.id, why: 'removed', text: 'You removed it, and it is different in the new file', mine: 'It stays removed', next: 'Take it from the new file' }, [this.B.get(x.id)!.x, x]) === 'next') { this.insert(list(o), x, list(d)); this.bring(x.type!); }
      else if (!this.B.has(x.id) && this.mayAdd(x.id, x.type!, kind === 'union' ? `the kind "${x.name}"` : `the field "${x.name}"`)) { this.insert(list(o), x, list(d)); this.bring(x.type!); }
    }
    for (const x of list(this.b.get(d.id))) if (!this.N.has(x.id) && this.M.has(x.id) && this.gone(x.id)) this.drop.add(x.id);
    if ('union' in d.type && 'union' in o.type) { const b = this.b.get(d.id)?.type, m = this.m.get(d.id)?.type; if (m && 'union' in m && this.fact(d.id, 'kind', b && 'union' in b ? b.union.kind : undefined, m.union.kind, d.type.union.kind, said, 'How the kinds exclude each other') === 'next') o.type.union.kind = d.type.union.kind; }
    if (!('object' in d.type) || !('object' in o.type)) return;
    const e = d.type.object.entries, was = this.b.get(d.id)?.type, before = was && 'object' in was ? was.object.entries : undefined, now = o.type.object.entries;
    if (e && now && e.id === now.id) { this.thing(e.key.id); this.thing(e.value.id); } else if (e && !now && !before && this.mayAdd(e.id, d.type, 'dynamic entries')) { o.type.object.entries = structuredClone(e); this.bring(e.key.type); this.bring(e.value.type); }
    if (!e && before && now?.id === before.id && this.gone(now.id)) delete o.type.object.entries;
  }
  /** Asked also if nobody uses it. A reading that got better should not lose anything. */
  private gone(id: string) {
    if (this.other && !this.touched(id)) return true;
    return this.ask({ key: `${id} gone`, id, why: 'gone', text: `${this.source} does not have it${this.other ? ', and you changed it' : ''}`, mine: 'Keep it. It then counts as added by you', next: 'Remove it' }, 0) === 'next';
  }
  /** It was changed by hand, or something in it that has no other place was. */
  private touched(id: string): boolean {
    const { changed } = this.other!, d = this.m.get(id), t = this.M.get(id)?.x.type, all = [id, ...t ? this.within(this.m, t) : [], ...d ? this.within(this.m, d.type) : []];
    return all.some(x => changed.has(x) && !this.N.has(x));
  }
  private definition(d: Definition) {
    const [b, m, o] = [this.b, this.m, this.o].map(all => all.get(d.id));
    if (!m || !o) return;
    if (d.name && m.name && this.fact(d.id, 'name', b ? b.name : '\0', m.name, d.name, said, 'Its name') === 'next') o.name = d.name;
    else if (this.other && d.name && !b?.name && !m.name) o.name = d.name;
    if (this.other && !d.name && b?.name && m.name === b.name) this.nameless.push(d.id);
    if (!this.type(d.id, b?.type, m.type, d.type, o, { b, m, n: d, o })) this.members(d);
  }

  private readonly nameless: string[] = [];

  // ---- the rules between fields ----
  /**
   * Fields in a rule that the new reading has and the old one did not, or the other way round. "Required" means something
   * else for them: "always", or "if this one is chosen". So it is decided together with the rules, and never alone.
   */
  private readonly ruled = new Set<string>();
  private couple() {
    for (const d of this.next) {
      const [b, n] = [this.b.get(d.id)?.type, d.type].map(t => new Map(rulesOf(t).map(c => [ruleKey(c), c])));
      for (const [x, y] of [[b, n], [n, b]]) for (const [k, c] of x) if (!y.has(k)) for (const f of names(c)) this.ruled.add(f);
    }
  }
  private rules(d: Definition) {
    const [b, m, o] = [this.b, this.m, this.o].map(all => all.get(d.id)?.type), of = rulesOf;
    if (!('object' in d.type) || !o || !('object' in o)) return;
    const [bs, ms, ns] = [of(b), of(m), of(d.type)].map(all => new Map(all.map(c => [ruleKey(c), c]))), same = (x: Map<string, unknown>, y: Map<string, unknown>) => x.size === y.size && [...x.keys()].every(k => y.has(k));
    const text = (all: Composition[]) => all.flatMap(c => ruleTexts(c, this.name).map(([k, t]) => `${k}: ${t}`)).join('; ') || 'no rule', id = d.id;
    let list = of(o), from: Choice = 'mine', added = false;
    // Whether these fields have to be there is a part of the rules. The architect can have changed it for some of them.
    const own = d.type.object.elements.filter(e => this.ruled.has(e.id) && this.M.has(e.id)), touched = own.filter(e => this.B.get(e.id)?.x.required !== this.M.get(e.id)!.x.required), presence = (all: Things) => touched.map(e => `${this.name(e.id)} is ${all.get(e.id)!.x.required ? 'required' : 'optional'}`).join(', ');
    if (!same(bs, ns) && !same(ms, ns)) {
      const [mine, news] = [ms, ns].map(all => [...all].filter(([k]) => !bs.has(k)).map(([, c]) => c)), fields = (all: Composition[]) => new Set(all.flatMap(names));
      if (same(ms, bs) && !touched.length) from = 'next';
      else if (!touched.length && [...bs.keys()].every(k => ms.has(k) && ns.has(k)) && ![...fields(mine)].some(x => fields(news).has(x))) { list = [...list, ...structuredClone(news)]; from = 'next'; added = true; } else from = this.ask({ key: `${id} rules`, id, why: 'both', text: 'The rules between its fields', mine: [presence(this.M), text(of(m))].filter(Boolean).join('; '), next: text(of(d.type)) }, [touched.map(e => [e.id, this.M.get(e.id)!.x.required]), ...bs.keys(), 0, ...ms.keys(), 0, ...ns.keys()]) ?? 'mine';
      if (from === 'next' && !added) list = structuredClone(of(d.type));
    }
    const there = new Set([...o.object.elements.map(e => e.id), ...this.out.flatMap(x => 'union' in x.type ? x.type.union.options.map(y => y.id) : [])]), without = [...new Set(list.flatMap(names))].filter(x => !there.has(x));
    if (without.length) {
      const left = leftOf(list, there) ?? [];
      // A rule about something that is gone. If it is a rule of now, the field has just been removed by an answer.
      if (from === 'next' && this.ask({ key: `${id} part`, id, why: 'rule', text: `${this.source} has a rule about ${without.map(x => `"${this.name(x)}"`).join(', ')}, which this schema does not have: ${text(list)}`, mine: 'Leave the rules as they are', next: left.length ? `Take what is left of it: ${text(left)}` : 'Take it out completely, because nothing is left of it' }, [...ns.keys(), 0, ...without]) !== 'next') { list = leftOf(of(o), there) ?? []; from = 'mine'; } else list = left;
    }
    const say = (e: Element, required: boolean) => { const x = this.O.get(e.id)?.x; if (x) x.required = required; };
    if (from === 'next') for (const e of own) say(e, e.required);
    // The same rules on both sides: then it is a fact like the others.
    else if (same(ms, ns)) for (const e of own) if (this.fact(e.id, 'required', this.B.get(e.id)?.x.required ?? '\0', this.M.get(e.id)!.x.required, e.required, v => v ? 'required' : 'optional', 'If it has to be there') === 'next') say(e, e.required);
    if (list.length) o.object.composition = list; else delete o.object.composition;
  }

  run(): Definition[] {
    this.couple();
    // New definitions come first, because fields can refer to them.
    for (const d of this.next) if (d.name && !this.b.has(d.id) && !this.o.has(d.id) && this.mayAdd(d.id, d.type, `the definition "${d.name}"`)) { this.insert(this.out, d, this.next.filter(x => x.name)); this.o.set(d.id, this.out.find(x => x.id === d.id)!); this.bring(d.type); }
    this.fresh();
    if (this.other) this.move();
    for (const d of this.next) if (this.m.has(d.id) && (d.name || kindOf(d.type))) this.definition(d);
    if (this.other) { this.fresh(); this.move(true); for (const id of this.late) this.thing(id); }
    for (const d of this.base) if (d.name && !this.n.has(d.id) && this.m.has(d.id) && this.gone(d.id)) this.drop.add(d.id);
    for (const d of this.out) { if ('object' in d.type) d.type.object.elements = d.type.object.elements.filter(e => !this.drop.has(e.id)); if ('union' in d.type) d.type.union.options = d.type.union.options.filter(e => !this.drop.has(e.id)); }
    this.fresh();
    for (const d of this.next) if (this.o.has(d.id)) this.rules(d);
    return this.tidy();
  }
  /** A simple type had a definition only for its limits. Without them, the new file has the type itself. */
  private unwrap() {
    const plain = new Map(this.out.flatMap(d => !d.name && 'builtin' in d.type && !this.n.has(d.id) && Object.keys(d).every(k => k === 'id' || k === 'type') && Object.keys(this.b.get(d.id) ?? {}).length > 2 ? [[d.id, d.type] as const] : []));
    const now = (t: Type): Type => 'ref' in t ? structuredClone(plain.get(t.ref.definition)) ?? t : 'array' in t ? { array: { ...t.array, items: now(t.array.items) } } : t;
    if (plain.size) for (const d of this.out) { d.type = now(d.type); for (const e of allParts(d.type)) if (e.type) e.type = now(e.type); }
  }
  /** Without what nothing leads to any more. What nothing led to before stays. */
  private tidy() {
    const reached = (all: Definition[]) => { const by = byId(all), seen = new Set<string>(), open = all.filter(d => d.name).map(d => d.id); for (let id = open.pop(); id !== undefined; id = open.pop()) { const d = by.get(id); if (!d || seen.has(id)) continue; seen.add(id); open.push(...refs(d.type)); } return seen; };
    const was = reached(this.mine), without = this.out.filter(d => !this.drop.has(d.id)), still = reached(without), stays = (d: Definition) => still.has(d.id) || (this.m.has(d.id) && !was.has(d.id));
    // What nothing leads to any more needs nothing.
    const needed = new Set(without.filter(stays).flatMap(d => refs(d.type)));
    // What is needed can need something itself, also through a definition without a name.
    for (let n = -1; n !== needed.size;) { n = needed.size; for (const d of this.out) if (needed.has(d.id)) for (const r of refs(d.type)) needed.add(r); }
    // A definition has no name in the new file, and only one thing uses it.
    for (const id of this.nameless) if (without.filter(stays).flatMap(d => refs(d.type)).filter(r => r === id).length === 1) delete this.o.get(id)!.name;
    if (this.other) this.unwrap();
    const all = this.out.filter(d => { if (!this.drop.has(d.id)) return true; if (needed.has(d.id)) this.kept.push(this.at(d.id)); return needed.has(d.id); }), now = reached(all);
    return structuredClone(all.filter(d => d.name || now.has(d.id) || (this.m.has(d.id) && !was.has(d.id))));
  }
}
const rulesOf = (t: Type | undefined) => t && 'object' in t ? t.object.composition ?? [] : [];
/** A rule as something to compare. The order in its lists says nothing. */
function ruleKey(c: Composition): string {
  const sorted = (x: string[] | undefined) => x && [...x].sort(), by = (x: unknown, y: unknown) => canon(x) < canon(y) ? -1 : 1;
  return canon('cases' in c ? { ...c, only: sorted(c.only), cases: c.cases.map(x => ({ ...x, elements: sorted(x.elements), required: sorted(x.required) })).sort(by) } : { ...c, options: c.options.map(x => [...x].sort()).sort(by) });
}
/** Everything that a rule names: fields, and kinds of a value. */
const names = (c: Composition): string[] => 'cases' in c ? [c.by, ...c.only ?? [], ...c.cases.flatMap(x => [...x.elements ?? [], ...x.required ?? [], ...Object.entries(x.options ?? {}).flat()])] : c.options.flat();

/** What belongs to what. Only the same name at the same place counts, and both have to come from the same place of the original. */
export function merged(doc: UdmDocument, before: Pick<Read, 'definitions' | 'links'>, next: Pick<Read, 'definitions' | 'links'>, used: { has: (id: string) => boolean }, choices: Choices, other?: OtherFile): Merged {
  const mine = doc.definitions, there = new Set(idsOf(mine)), was = idsOf(before.definitions), same = (ids: Iterable<string>) => Object.fromEntries([...ids].map(x => [x, x]));
  // An ID that is still there is the same thing, whatever it is called now.
  const back = new Map([...compareVersions(before.definitions, mine, same(was.filter(x => there.has(x)))).ids].map(([now, old]) => [old, now]));
  const now = (x: string) => back.get(x) ?? (there.has(x) ? `was ${x}` : x), base = withIds(before.definitions, now);
  const found = compareVersions(before.definitions, next.definitions, other?.same).ids, owner = new Map(next.definitions.flatMap(d => allParts(d.type).map(e => [e.id, d.id] as const)));
  // Places in two files say nothing about each other.
  if (!other) for (const [n, b] of found) { const [x, y] = [next.links[n] ?? [], before.links[b] ?? []]; if ((x.length || y.length) && !x.some(p => y.includes(p))) found.delete(n); }
  if (!other) for (const n of found.keys()) if (owner.has(n) && !found.has(owner.get(n)!)) found.delete(n);
  const ids = new Map([...found].map(([n, b]) => [n, now(b)])), own = (x: string) => ids.get(x) ?? x;
  // What the architect has made by hand, and what the original has too: the same name in the same object. A definition
  // can have the same name and be something else, so this is asked.
  const byHand = Object.fromEntries(Object.entries(other?.same ?? {}).filter(([o]) => !was.includes(o)).map(([o, n]) => [n, o]));
  const asks: Ask[] = [], twins: Twin[] = [], apart = new Set<string>(), known = new Set(idsOf(base));
  for (;;) {
    const news = withIds(next.definitions, own).map(d => apart.has(d.id) ? { ...d, name: `\0${d.name}` } : d), more = [...compareVersions(news, mine, { ...same(idsOf(news).filter(x => there.has(x))), ...byHand }).ids].filter(([m, n]) => m !== n && !known.has(m) && !known.has(n));
    const open = more.filter(([m, n]) => byHand[n] !== m && mine.some(d => d.id === m && d.name) && !asks.some(a => a.key === `${m} same`));
    for (const [m, n] of open) {
      const d = mine.find(d => d.id === m)!, mark = canon([m, n]), c = choices[`${m} same`], chosen = c?.for === mark ? c.choice : undefined;
      asks.push({ key: `${m} same`, id: m, at: d.name!, why: 'same', text: `You made it by hand, and the new ${other ? 'file' : 'reading'} has a definition with this name`, mine: 'They are not the same. Both stay', next: 'They are the same. Yours stays, and is connected with the original', for: mark, chosen });
      if (chosen !== 'next') apart.add(n);
    }
    if (open.some(([, n]) => apart.has(n))) continue;
    for (const [m, n] of more) { for (const [k, v] of ids) if (v === n) ids.set(k, m); if (!ids.has(n)) ids.set(n, m); twins.push({ id: m, at: '' }); }
    break;
  }
  const merge = new Merge(base, mine, withIds(next.definitions, own), used, choices, asks, other), definitions = merge.run();
  return { definitions, asks: merge.asks, ids, twins: twins.filter(t => !mine.some(d => d.id === t.id && !d.name)).map(t => ({ ...t, at: placeIn(doc, t.id) ?? t.id })), kept: merge.kept };
}

// ---- the whole step ----

/** What happens with a decision about a conflict with the original. */
export interface Moved { at: string; /** As it is in the file with the links. */ decision: { choice: string; rule: string; about: string }; state: 'stays' | 'ends' | 'ended'; text: string }
export interface Reconciled {
  asks: Ask[]; /** How many are not answered yet. */ open: number;
  /** What is different in the schema after this step. It is found by comparing the two states, not taken from the plan. */ difference: Comparison;
  /** Changes since the import that are still changes afterwards. "before" is what they were, if they say something else against the new reading. */ kept: (Change & { before?: string })[];
  /** They are no changes any more: the original says the same in the new reading, or it was chosen. */ settled: Change[];
  /** Nothing was changed here, and it is a change only now: the new reading says something that was not taken over. The next export would write them. */ fresh: Change[];
  twins: Twin[]; stay: string[]; decisions: Moved[];
  /** Definitions without a name that go away. The comparison does not name them, because they belong to a field. */ unnamed: { id: string; at: string }[];
  /** How many IDs stay, are new, and are gone. */ ids: { same: number; added: number; gone: number };
  /** What the new report says and the old one did not, and the other way round. */ notes: { added: Note[]; gone: Note[] };
  /** A defect of the application. */ problem?: string;
  doc: UdmDocument; companion: Companion;
}
export function reconcile(doc: UdmDocument, companion: Companion, { before, next, import: decided }: Required<Pick<RereadAnswer, 'before' | 'next' | 'import'>>, used: { has: (id: string) => boolean }, choices: Choices = {}): Reconciled {
  const { definitions, asks, ids, twins, kept: stay } = merged(doc, before, next, used, choices), result: UdmDocument = { ...doc, ...usesNew(definitions) && { udmVersion: '0.2' }, definitions };
  const { sourceVersion: _v, document: _d, version: _w, files: _f, import: _i, imported: _m, changes: _c, decisions, ...more } = companion, made = companionOf(doc, companion.files, { links: next.links, definitions: next.definitions, import: decided }, ids);
  const was = changesSince(companion, doc), now = changesSince(made, result), key = (c: Change) => `${c.id} ${c.text}`, [a, b] = [was, now].map(all => new Set(all.map(key)));
  const text = (all: Change[], id: string) => all.filter(c => c.id === id && !c.own).map(c => c.text).join();
  const moved: Moved[] = [], left = decisions.map(d => {
    if (!isDecision(d)) return d;
    const [old, state] = [stateOf(doc, d.on), stateOf(result, d.on)], at = placeIn(doc, d.on) ?? 'A field that is gone', say = (state: Moved['state'], text: string) => { moved.push({ at, decision: d, state, text }); };
    if (d.for !== old) { say('ended', 'It was made for another state of this field, so it did not count before either'); return d; }
    if (!text(now, d.on)) { say('ends', 'What it was about is no change any more, because the schema and the original say the same'); return state === old ? { ...d, for: 'the original says the same' } : d; }
    if (text(was, d.on) !== text(now, d.on)) { say('ends', 'What is different from the original is not the same as when it was made. If it is still needed, the export asks again'); return state === old ? { ...d, for: 'another difference' } : d; }
    say('stays', state === old ? 'Nothing about this field is different' : 'The change that it was made for is the same. The field only says more now');
    return { ...d, for: state };
  });
  const [x, y] = [new Set(idsOf(doc.definitions)), new Set(idsOf(definitions))], noteKey = (n: Note) => [n.outcome, n.code, n.at, n.text].join('\n'), [p, q] = [before.notes, next.notes].map(all => new Set(all.map(noteKey)));
  return {
    asks, open: asks.filter(q => !q.chosen).length, difference: compareVersions(doc.definitions, definitions, Object.fromEntries([...x].filter(i => y.has(i)).map(i => [i, i]))),
    kept: now.filter(c => was.some(w => w.id === c.id)).map(c => ({ ...c, ...!a.has(key(c)) && { before: was.filter(w => w.id === c.id).map(w => w.text).join('; ') } })), settled: was.filter(c => !b.has(key(c)) && !now.some(n => n.id === c.id)), fresh: now.filter(c => !was.some(w => w.id === c.id)), twins, stay, decisions: moved,
    unnamed: doc.definitions.filter(d => !d.name && !y.has(d.id)).map(d => ({ id: d.id, at: placeIn(doc, d.id) ?? d.id })),
    ids: { same: [...x].filter(i => y.has(i)).length, added: [...y].filter(i => !x.has(i)).length, gone: [...x].filter(i => !y.has(i)).length },
    notes: { added: next.notes.filter(n => !p.has(noteKey(n))), gone: before.notes.filter(n => !q.has(noteKey(n))) },
    problem: sound(doc.definitions, definitions), doc: result, companion: { ...more, ...made, decisions: left } as Companion,
  };
}
/** Every reference leads somewhere, every rule is about fields of its object, and every ID is there once. This does not know how the result was made. */
export function sound(was: Definition[], now: Definition[]): string | undefined {
  const wrong = (all: Definition[]) => {
    const ids = idsOf(all), seen = new Set<string>(), there = new Set(all.map(d => d.id)), options = new Set(all.flatMap(d => 'union' in d.type ? d.type.union.options.map(o => o.id) : []));
    return new Set([...ids.filter(x => seen.has(x) || !seen.add(x)).map(x => `"${x}" is there twice`), ...all.flatMap(d => [...refs(d.type).filter(r => !there.has(r)).map(r => `"${r}" is missing`), ...'object' in d.type ? (d.type.object.composition ?? []).flatMap(names).filter(x => !options.has(x) && !(d.type as { object: { elements: Element[] } }).object.elements.some(e => e.id === x)).map(x => `a rule names "${x}"`) : []])]);
  };
  const before = wrong(was), found = [...wrong(now)].filter(x => !before.has(x));
  return found.length ? `The result was checked, and it is not what it should be (${found[0]}). So nothing can be applied. This is a defect of the application` : undefined;
}
