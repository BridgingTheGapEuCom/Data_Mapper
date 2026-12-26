import { leftOf } from '../../src/domain/rules';
import { importSchema } from '../../src/domain/convert/convert';
import { companionOf, type Companion } from '../../src/domain/convert/companion';
import { sha256 } from '../../src/domain/convert/sha256';
import { resolved } from '../../src/domain/convert/decide';
import { updateOriginal, type UpdateAnswer } from '../../src/domain/convert/update';
import type { SourceFile } from '../../src/domain/convert/sources';
import type { Definition, Element, Entries, Type, UdmDocument } from '../../src/domain/formats';

// Imports a schema, changes it in UDM, and exports the updated original.

export const bytes = (s: string) => new TextEncoder().encode(s), textOf = (b: Uint8Array) => new TextDecoder().decode(b);
export interface Imported { doc: UdmDocument; companion: Companion; files: { path: string; bytes: Uint8Array }[] }
export async function imported(files: SourceFile[], more: { chosen?: string[]; picked?: Record<string, number>; version?: string } = {}): Promise<Imported | undefined> {
  const a = await importSchema({ files, main: files[0].path, used: [], ...more });
  if (!a.conversion.result) return undefined;
  const originals = a.originals.map(o => ({ path: o.path, bytes: files.find(f => f.path === o.file)!.bytes })), [main, ...others] = originals.map(o => o.path);
  const doc: UdmDocument = { id: 'udm_it', version: '1', name: 'It', source: { format: a.format!.id, main, ...others.length && { others }, links: 'it.source.json' }, definitions: a.conversion.result };
  return { doc, companion: companionOf(doc, originals.map(o => ({ path: o.path, sha256: sha256(o.bytes) })), { links: a.links, definitions: a.conversion.result, import: { chosen: more.chosen ?? a.choices.map(c => c.key), ...a.reading !== undefined && { reading: a.reading }, ...more.picked && { picked: more.picked }, ...more.version && { version: more.version } } }), files: originals };
}

/** The definitions of a schema, found by their names. */
export class Udm {
  readonly doc: UdmDocument;
  private n = 0;
  constructor(doc: UdmDocument) { this.doc = structuredClone(doc); }
  get all() { return this.doc.definitions; }
  named(name: string): Definition { const d = this.all.find(d => d.name === name); if (!d) throw new Error(`No ${name}`); return d; }
  free(d: Definition): Entries | undefined { return this.object(d).entries; }
  object(d: Definition): { elements: Element[]; composition?: unknown[]; entries?: Entries } { if (!('object' in d.type)) throw new Error('No object'); return d.type.object; }
  /** The definition behind a type, also through lists. */
  behind(t: Type): Definition { const d = 'array' in t ? undefined : 'ref' in t ? this.all.find(d => d.id === t.ref.definition) : undefined; if (d && 'array' in d.type) return this.behind(d.type.array.items); if (!d) throw new Error('No definition'); return d; }
  /** Such as "Order/lines/qty". */
  field(path: string): Element { const [first, ...rest] = path.split('/'); let d = this.named(first), e: Element | undefined; for (const n of rest) { if (e) d = this.behind(e.type); e = this.object(d).elements.find(x => x.name === n); if (!e) throw new Error(`No ${path}`); } return e!; }
  define(d: Omit<Definition, 'id'>): Type { const id = `def_new_${++this.n}`; this.all.push({ id, ...d }); return { ref: { definition: id } }; }
  ref(name: string): Type { return { ref: { definition: this.named(name).id } }; }
  add(path: string, name: string, type: Type, more: Partial<Element> = {}, after?: string) {
    const at = path.includes('/') ? this.object(this.behind(this.field(path).type)) : this.object(this.named(path)), i = after === undefined ? at.elements.length : at.elements.findIndex(e => e.name === after) + 1;
    at.elements.splice(i, 0, { id: `el_new_${++this.n}`, name, role: 'property', required: false, nullable: false, type, ...more });
  }
  /** As the Schema Editor does it: a rule goes on without the field, and needs two options. */
  drop(...paths: string[]) {
    for (const path of paths) {
      const e = this.field(path);
      for (const { type } of this.all) if ('object' in type && type.object.elements.includes(e)) {
        type.object.elements = type.object.elements.filter(x => x !== e);
        const left = leftOf(type.object.composition, { has: i => i !== e.id });
        if (left?.length) type.object.composition = left; else delete type.object.composition;
      }
    }
    this.tidy();
  }
  /** Takes out definitions without a name that nothing uses. */
  tidy() { for (;;) { const used = new Set(JSON.stringify(this.all).match(/"definition":"[^"]*"/g)?.map(x => JSON.parse(x.slice(13)) as string)), left = this.all.filter(d => d.name || used.has(d.id)); if (left.length === this.all.length) return; this.doc.definitions = left; } }
  /** The definition of what is in a list. */
  behindList(path: string): Definition { const t = this.field(path).type, d = 'ref' in t ? this.behindOwn(t) : undefined, a = d ? d.type : t; return this.behindOwn((a as { array: { items: Type } }).array.items)!; }
  /** Another type, and the limits stay. */
  limit3(path: string, type: Type) { this.behindOwn(this.field(path).type)!.type = type; }
  limit(path: string, kind: string, value: unknown) {
    const e = path.includes('/') ? this.field(path) : undefined, d = e ? 'ref' in e.type && !this.behindOwn(e.type)?.name ? this.behindOwn(e.type) : undefined : this.named(path);
    if (!d) { if (value !== undefined) e!.type = this.define({ type: e!.type, constraints: [{ kind, value }] }); return; }
    if ('array' in d.type) { Object.assign(d.type.array, { [kind]: value }); if (value === undefined) delete (d.type.array as unknown as Record<string, unknown>)[kind]; return; }
    d.constraints = [...(d.constraints ?? []).filter(c => c.kind !== kind), ...value === undefined ? [] : [{ kind, value }]];
    if (!d.constraints.length) { delete d.constraints; if (e && !d.name && 'builtin' in d.type) { e.type = d.type; this.tidy(); } }
  }
  /** A limit of a field that can have any type without a name. */
  limit2(e: { type: Type }, kind: string, value: unknown) {
    const d = this.behindOwn(e.type);
    if (!d || d.name) { if (value !== undefined) e.type = this.define({ type: e.type, constraints: [{ kind, value }] }); return; }
    d.constraints = [...(d.constraints ?? []).filter(c => c.kind !== kind), ...value === undefined ? [] : [{ kind, value }]];
    if (!d.constraints.length) { delete d.constraints; if ('builtin' in d.type) { e.type = d.type; this.tidy(); } }
  }
  private behindOwn(t: Type) { return 'ref' in t ? this.all.find(d => d.id === t.ref.definition) : undefined; }
}
export async function update(i: Imported, change: (u: Udm) => void) {
  const u = new Udm(i.doc);
  change(u);
  return { answer: await updateOriginal({ ...i, doc: u.doc }), udm: u };
}

/** The same, and everything that has to be confirmed because an API uses it is confirmed, one after the other. What was asked is kept. */
export async function agreed(i: Imported, change: (u: Udm) => void, /** Shared parts change too. */ shared = false,
  /** For a content that is written once for each type: which of them change too. Without it, all of them. */ too?: (media: string) => boolean) {
  const first = await update(i, change), asked: UpdateAnswer['rows'] = [];
  let { answer } = first, now = { ...i, doc: first.udm.doc };
  for (let n = 0; n < 50; n++) {
    const row = answer.rows.find(r => r.state === 'confirm' || (shared && r.options?.some(o => o.choice === 'for-all')));
    let option = row?.options?.find(o => o.impact);
    if (row && too && option?.impact?.media) option = (await updateOriginal({ ...now, scope: { id: row.id, media: Object.fromEntries(option.impact.media.others.map(m => [m.about, too(m.media) ? 'for-all' as const : 'only-here' as const])) } })).rows.find(r => r.id === row.id)?.options?.find(o => o.impact);
    const next = row && option && resolved(now.doc, now.companion, row.id, option as Parameters<typeof resolved>[3]);
    if (!row || !next) break;
    asked.push(row);
    now = { ...now, ...next };
    answer = await updateOriginal(now);
  }
  return { answer, asked, udm: first.udm, now };
}
