// What a conversion says about itself. An import and an export use the same report, so they are shown and confirmed in
// the same way. Nothing can be forgotten: a property that a converter has not dealt with is reported by itself.

export type Outcome = 'approximated' | 'lost' | 'blocking';

/** A place. "at" says it in words; the others are there when they are known. */
export interface Place {
  at: string;
  /** In the external file: the one that was read, or the one that was made. */
  external?: { file?: string; pointer: string; line?: number };
  /** In UDM: in the result of an import, or in the source of an export. */
  udm?: { definition: string; element?: string };
}

/** What the architect can choose from, where the format allows more than UDM can say. "picked" is a place in the options. */
export interface Alternatives { key: string; options: string[]; picked?: number }

export interface Note extends Place {
  outcome: Outcome;
  /** The rule that applies. Notes that say the same are shown together. */
  code: string;
  text: string;
  /** The result accepts or forbids other messages than the source, or a protection is lost. */
  significant: boolean;
  alternatives?: Alternatives;
  /** The property of the source that it is about. */ key?: string;
  /** For what is said once for a whole file: each place in it. */ each?: Place[];
}

/** There is a result only if nothing is blocking. What is preserved is counted. */
export interface Conversion<T> { result?: T; preserved: number; notes: Note[] }

/** Explicit limits, so that a file which is too large or too deep ends with a reason. Sizes are in bytes. */
export const LIMITS = { file: 25_000_000, all: 50_000_000, files: 500, fields: 50_000, depth: 200, nesting: 1000, output: 50_000_000, seconds: 60 };

/** There is no result that makes sense for one thing. The rest is still looked at, so that all problems are listed. */
export class Blocked extends Error { constructor(readonly code: string, text: string, readonly alternatives?: Alternatives) { super(text); } }
/** It makes no sense to go on at all. */
export class Stop extends Blocked {}

/** One object of the source. Each of its properties has to be dealt with. */
export class Look {
  private readonly open: Set<string>;
  constructor(private readonly report: Report, readonly value: Record<string, unknown>, readonly place: Place) { this.open = new Set(Object.keys(value)); }
  get(key: string): unknown { return Object.hasOwn(this.value, key) ? this.value[key] : undefined; }
  /** The result says the same. */
  take(...keys: string[]) { for (const k of keys) if (this.open.delete(k)) this.report.preserved++; return this.get(keys[0]); }
  /** It says nothing about the messages, such as an ID, or it is dealt with somewhere else. */
  skip(...keys: string[]) { keys.forEach(k => this.open.delete(k)); }
  /** The result says something else, or nothing. */
  note(key: string, outcome: 'approximated' | 'lost', code: string, text: string, significant: boolean) {
    if (this.open.delete(key)) this.report.note({ outcome, code, text, significant, key, ...this.place });
  }
  rest() { return [...this.open]; }
}

export class Report {
  preserved = 0;
  readonly notes: Note[] = [];
  private readonly looks: Look[] = [];
  private fields = 0;
  /** "unknown" is the text for a property that nothing has dealt with. */
  constructor(private readonly unknown: (key: string) => string) {}

  /** Does something only for its result. */
  quietly<T>(action: () => T): T {
    const [notes, looks, { preserved, fields }] = [this.notes.length, this.looks.length, this];
    try { return action(); } finally { this.notes.length = notes; this.looks.length = looks; Object.assign(this, { preserved, fields }); }
  }
  look(value: Record<string, unknown>, place: Place) { const l = new Look(this, value, place); this.looks.push(l); return l; }
  note(note: Note) { this.notes.push(note); }
  /** Counted while they are made, so that a small file which would grow without end stops here. */
  field() { if (++this.fields > LIMITS.fields) throw new Stop('too-many-fields', `The result would have more than ${LIMITS.fields.toLocaleString('en')} fields. Take over less.`); }
  /** Does something that can be blocked. */
  attempt(place: Place, action: () => void) {
    const from = this.looks.length;
    try { action(); } catch (e) {
      if (!(e instanceof Blocked) || e instanceof Stop) throw e;
      // The rest of what is blocked was not looked at, so nothing is said about it.
      for (const l of this.looks.slice(from)) if (l.place.at === place.at) l.skip(...l.rest());
      this.note({ outcome: 'blocking', code: e.code, text: e.message, significant: true, ...e.alternatives && { alternatives: e.alternatives }, ...place });
    }
  }
  finish<T>(result: T | undefined): Conversion<T> {
    for (const l of this.looks) for (const k of l.rest()) l.note(k, 'lost', 'not-understood', this.unknown(k), true);
    return { ...result !== undefined && !this.notes.some(n => n.outcome === 'blocking') && { result }, preserved: this.preserved, notes: this.notes };
  }
}

/** A conversion that ended before there was anything to report about. */
export function blocked<T>(e: unknown, place: Place): Conversion<T> {
  // A structure that is too deep for the engine is a reason to stop, not a defect.
  const found = e instanceof Blocked ? e : e instanceof RangeError ? new Blocked('too-deep', 'This is nested too deep') : undefined;
  if (!found) throw e;
  return { preserved: 0, notes: [{ outcome: 'blocking', code: found.code, text: found.message, significant: true, ...place }] };
}

export const isBlocked = (c: Conversion<unknown>) => c.notes.some(n => n.outcome === 'blocking');
/** What changes the meaning. */
export const significant = (c: Conversion<unknown>) => c.notes.filter(n => n.significant && n.outcome !== 'blocking');
/** Rules that say nothing about how a field is mapped. If the original is kept, nothing is lost with them. */
const IN_ORIGINAL = ['closed', 'order', 'namespaces'];
export const onlyKept = (n: Note) => n.outcome === 'lost' && IN_ORIGINAL.includes(n.code);
/** What has to be confirmed. "kept" is an import that keeps the original beside the schema. */
export const toConfirm = (c: Conversion<unknown>, kept = false) => significant(c).filter(n => !kept || !onlyKept(n));

const order: Outcome[] = ['blocking', 'approximated', 'lost'];
/** The notes by outcome, and what says the same together. The ones that matter most are first. */
export const grouped = (notes: Note[]) => order.flatMap(outcome => {
  const all = notes.filter(n => n.outcome === outcome), rules = [...Map.groupBy(all, n => `${n.code} ${n.significant} ${n.text}`).values()].map(list => ({ code: list[0].code, text: list[0].text, significant: list[0].significant, list }));
  return all.length ? [{ outcome, count: all.length, rules: rules.sort((a, b) => Number(b.significant) - Number(a.significant)) }] : [];
});
