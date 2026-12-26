import type { Definition, Element, Type, UdmDocument } from '../formats';
import { changesSince, companionText, elementsOf, importedState, type Companion, type Decision } from './companion';
import type { Choice } from './jsonUpdate';
import { JsonText } from './jsonText';
import { isObject, step, steps } from './read';
import { sha256 } from './sha256';
import { compareVersions, others, withIds } from './versions';

// What an architect decides about a conflict. A decision is written into the file with the links, and only counts for the
// state of the field that it was made for. What it changes in UDM is an ordinary change, which undo takes back.

const objectOf = (d: Definition | undefined) => d && 'object' in d.type ? d.type.object : undefined;
/** The definitions without a name that a type is made of. */
function parts(all: Map<string, Definition>, t: Type, seen = new Set<string>()): Definition[] {
  if ('array' in t) return parts(all, t.array.items, seen);
  const d = 'ref' in t ? all.get(t.ref.definition) : undefined;
  if (!d || d.name || seen.has(d.id)) return [];
  seen.add(d.id);
  return [d, ...parts(all, d.type, seen)];
}
/** Another state of the field gives another text. What only UDM has does not count. */
export function stateOf(doc: Pick<UdmDocument, 'definitions'>, id: string): string {
  const all = new Map(doc.definitions.map(d => [d.id, d])), e = elementsOf(doc.definitions).get(id), d = all.get(id);
  const said = (x: Definition) => ({ name: x.name, type: objectOf(x) ? { composition: objectOf(x)!.composition } : x.type, constraints: x.constraints });
  const own = e ? [{ ...e, sensitive: undefined }, ...parts(all, e.type).map(said)] : d ? [said(d), ...parts(all, d.type).map(said)] : 'gone';
  return sha256(new TextEncoder().encode(JSON.stringify(own))).slice(0, 16);
}
export const isDecision = (x: unknown): x is Decision => isObject(x) && ['on', 'about', 'rule', 'choice', 'for'].every(k => typeof x[k] === 'string');
/** The decisions that still count. */
export const validDecisions = (c: Companion, doc: Pick<UdmDocument, 'definitions'>): Decision[] => c.decisions.filter(isDecision).filter(d => d.for === stateOf(doc, d.on));

// ---- changes in UDM ----

const refs = (t: Type): string[] => 'ref' in t ? [t.ref.definition] : 'array' in t ? refs(t.array.items) : 'object' in t ? t.object.elements.flatMap(e => refs(e.type)) : [];
/** Without the definitions that have no name and that nothing uses. Nothing if something is missing. */
function tidy(all: Definition[]): Definition[] | undefined {
  const byId = new Map(all.map(d => [d.id, d])), used = new Set<string>(), open = all.filter(d => d.name).map(d => d.id);
  for (let id = open.pop(); id !== undefined; id = open.pop()) { if (used.has(id)) continue; const d = byId.get(id); if (!d) return undefined; used.add(id); open.push(...refs(d.type)); }
  // Which fields belong together must not name one that is gone.
  if (all.some(d => { const o = objectOf(d), there = new Set(o?.elements.map(e => e.id)); return o?.composition?.some(c => c.options.flat().some(x => !there.has(x))); })) return undefined;
  return all.filter(d => used.has(d.id));
}
/** The import, with the IDs that its things have now. */
function before(doc: UdmDocument, c: Companion): Definition[] {
  const was = importedState(c, elementsOf(doc.definitions)), idsOf = (all: Definition[]) => all.flatMap(d => [d.id, ...objectOf(d)?.elements.map(e => e.id) ?? []]), there = new Set(idsOf(doc.definitions));
  const { ids } = compareVersions(was, doc.definitions, Object.fromEntries(idsOf(was).filter(id => there.has(id)).map(id => [id, id]))), now = new Map([...ids].map(([n, o]) => [o, n]));
  return withIds(was, id => now.get(id) ?? id);
}
/** These changes are taken back, and nothing else. Nothing if that is not possible for certain. */
export function undone(doc: UdmDocument, c: Companion, ids: Set<string>): UdmDocument | undefined {
  const from = before(doc, c), old = new Map(from.map(d => [d.id, d])), was = elementsOf(from), out: Definition[] = structuredClone(doc.definitions), here = (id: string) => out.find(d => d.id === id);
  const bring = (t: Type) => { for (const d of parts(old, t)) { const x = here(d.id), [o, p] = [objectOf(d), objectOf(x)]; if (!x) out.push(structuredClone(d)); else { delete x.name; delete x.constraints; if (d.constraints) x.constraints = structuredClone(d.constraints); if (o && p) { delete p.composition; if (o.composition) p.composition = structuredClone(o.composition); } else x.type = structuredClone(d.type); } if (o) for (const e of o.elements) if (!x) bring(e.type); } };
  for (const id of ids) {
    const e = was.get(id), d = old.get(id), holder = out.find(x => objectOf(x)?.elements.some(y => y.id === id));
    if (e) {
      if (e.description === '…') return undefined;
      const owner = from.find(x => objectOf(x)?.elements.some(y => y.id === id))!, list = objectOf(holder ?? here(owner.id))?.elements, i = list?.findIndex(y => y.id === id) ?? -1;
      if (!list || (holder && holder.id !== owner.id)) return undefined;
      const own = i >= 0 ? list[i] : undefined, put = structuredClone({ ...e, ...own && { ...own.sensitive !== undefined && { sensitive: own.sensitive }, ...others(own) } });
      if (own) list[i] = put; else { const all = objectOf(owner)!.elements, prior = all.slice(0, all.indexOf(e)).findLast(x => list.some(y => y.id === x.id)); list.splice(prior ? list.findIndex(y => y.id === prior.id) + 1 : 0, 0, put); }
      bring(e.type);
    } else if (d) {
      const x = here(id), [o, p] = [objectOf(d), objectOf(x)];
      if (!x) { out.push(structuredClone(d)); objectOf(d)?.elements.forEach(e => bring(e.type)); } else { if (d.name === undefined) delete x.name; else x.name = d.name; delete x.constraints; if (d.constraints) x.constraints = structuredClone(d.constraints); if (o && p) { delete p.composition; if (o.composition) p.composition = structuredClone(o.composition); } else x.type = structuredClone(d.type); }
      bring(d.type);
    } else if (holder) { const o = objectOf(holder)!; o.elements = o.elements.filter(y => y.id !== id); } else { const i = out.findIndex(x => x.id === id); if (i < 0) return undefined; out.splice(i, 1); }
  }
  const definitions = tidy(out);
  if (!definitions) return undefined;
  const next = { ...doc, definitions }, real = (x: UdmDocument) => changesSince(c, x).filter(y => !y.own).map(y => `${y.id} ${y.text}`).sort();
  // What is left has to be exactly what the others said.
  const left = changesSince(c, doc).filter(y => !y.own && !ids.has(y.id)).map(y => `${y.id} ${y.text}`).sort();
  return JSON.stringify(real(next)) === JSON.stringify(left) ? next : undefined;
}

/** Fields of other objects that come from the same place of the original get the same change. */
export function mirrored(doc: UdmDocument, c: Companion, id: string, required: boolean): { doc: UdmDocument; ids: string[] } | undefined {
  const from = before(doc, c), was = elementsOf(from), now = elementsOf(doc.definitions), at = new Map(Object.values(c.imported).flatMap(d => Object.entries(d.fields ?? {}).map(([k, f]) => [k, f.at[0]] as const))), out = structuredClone(doc.definitions), all = new Map(doc.definitions.map(d => [d.id, d])), taken = new Set([...all.keys(), ...now.keys()]), ids: string[] = [];
  const fresh = (base: string) => { let n = 2; while (taken.has(`${base}_${n}`)) n++; taken.add(`${base}_${n}`); return `${base}_${n}`; };
  const copy = (t: Type): Type => { const made = new Map(parts(all, t).map(d => [d.id, fresh(d.id)])), name = (x: string) => made.get(x) ?? x; for (const d of parts(all, t)) out.push(...withIds([structuredClone(d)], x => name(x) !== x ? name(x) : now.has(x) ? fresh(x) : x)); return withIds([{ id: '', type: t }], name)[0].type; };
  const a = was.get(id), b = now.get(id), twins = (x: string) => at.get(x) === undefined ? [] : [...at].filter(([k, p]) => k !== x && p === at.get(x) && now.has(k)).map(([k]) => k);
  const holder = (x: string) => out.map(objectOf).find(o => o?.elements.some(e => e.id === x));
  if (a) for (const t of twins(id)) {
    const o = holder(t)!, i = o.elements.findIndex(e => e.id === t), x = o.elements[i];
    ids.push(t);
    if (!b) { o.elements.splice(i, 1); continue; }
    const next: Element = { ...x };
    if (a.name !== b.name) next.name = b.name;
    if (a.nullable !== b.nullable) next.nullable = b.nullable;
    if (required && a.required !== b.required) next.required = b.required;
    for (const k of ['description', 'default'] as const) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { if (b[k] === undefined) delete next[k]; else (next as unknown as Record<string, unknown>)[k] = b[k]; }
    if (JSON.stringify([a.type, parts(new Map(from.map(d => [d.id, d])), a.type)]) !== JSON.stringify([b.type, parts(all, b.type)])) next.type = copy(b.type);
    o.elements[i] = next;
  } else if (b) {
    const list = doc.definitions.map(objectOf).find(o => o?.elements.some(e => e.id === id))!.elements, prior = list.slice(0, list.indexOf(b)).findLast(e => twins(e.id).length);
    if (prior) for (const t of twins(prior.id)) { const o = holder(t)!, e = { ...structuredClone(b), id: fresh(id), type: copy(b.type) }; o.elements.splice(o.elements.findIndex(x => x.id === t) + 1, 0, e); ids.push(e.id); }
  }
  const definitions = ids.length ? tidy(out) : undefined;
  return definitions && { doc: { ...doc, definitions }, ids };
}

// ---- writing it ----

/** The same document with other values, and with everything else as it was written. Entries with an ID are found by it. */
export function rewritten(text: string, next: unknown): string {
  const value = JSON.parse(text) as unknown, t = new JsonText(text, value);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), withId = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every(e => isObject(e) && typeof e.id === 'string');
  function go(a: unknown, b: unknown, at: string) {
    if (same(a, b)) return;
    if (withId(a) && withId(b) && a.length) {
      a.forEach((e, i) => { const x = b.find(y => y.id === e.id); if (x) go(e, x, `${at}/${i}`); else t.remove(`${at}/${i}`); });
      let last: number | null = null;
      const news: { e: unknown; after: number | null }[] = [];
      for (const e of b) { const i = a.findIndex(x => x.id === e.id); if (i >= 0) last = i; else news.push({ e, after: last }); }
      for (const { e, after } of news.toReversed()) t.insert(at, { value: e }, undefined, after);
    } else if (isObject(a) && isObject(b)) {
      for (const k of Object.keys(a)) if (b[k] === undefined) t.remove(at + step(k));
      let last: string | null = null;
      for (const [k, v] of Object.entries(b)) { if (v === undefined) continue; if (Object.hasOwn(a, k)) go(a[k], v, at + step(k)); else t.insert(at, { value: v }, k, last); last = k; }
    } else t.replace(at, b);
  }
  go(value, next, '');
  return t.write().text;
}
/** What the editor does when the architect has decided. It is one step, also if two files change. */
export function resolved(doc: UdmDocument, c: Companion, id: string, how: { choice: Choice; rule: string; about: string; mirror?: 'fields' | 'all' }): { doc: UdmDocument; companion: Companion } | undefined {
  const m = how.mirror ? mirrored(doc, c, id, how.mirror === 'all') : { doc };
  if (!m) return undefined;
  const decision: Decision = { on: id, about: how.about, rule: how.rule, choice: how.choice, for: stateOf(m.doc, id) };
  return { doc: m.doc, companion: withDecision(c, decision) };
}
/** A new decision about the same thing takes the place of the old one. */
export const withDecision = (c: Companion, d: Decision): Companion => ({ ...c, decisions: [...c.decisions.filter(x => !isDecision(x) || x.on !== d.on || x.about !== d.about || x.rule !== d.rule), d] });
export const withoutDecision = (c: Companion, d: Decision): string => companionText({ ...c, decisions: c.decisions.filter(x => JSON.stringify(x) !== JSON.stringify(d)) });

// ---- in words ----

/** "Order / customer / name", also for what is in an object without a name. */
export function placeIn(doc: Pick<UdmDocument, 'definitions'>, id: string): string | undefined {
  const all = new Map(doc.definitions.map(d => [d.id, d])), seen = new Set<string>(), path: string[] = [];
  for (let at = id; !seen.has(at);) {
    seen.add(at);
    const d = all.get(at);
    if (d?.name) return [d.name, ...path].join(' / ');
    const holder = doc.definitions.find(x => objectOf(x)?.elements.some(e => e.id === at)), user = holder ? undefined : doc.definitions.flatMap(x => objectOf(x)?.elements ?? []).find(e => parts(all, e.type).some(p => p.id === at));
    if (holder) { path.unshift(objectOf(holder)!.elements.find(e => e.id === at)!.name); at = holder.id; } else if (user) at = user.id; else break;
  }
  return path.length ? path.join(' / ') : undefined;
}
const sharedName = (about: string) => { const way = steps(about.slice(about.indexOf('#') + 1)); return ['$defs', 'definitions', 'properties'].includes(way.at(-2)!) ? `"${way.at(-1)}"` : 'the shared part'; };
export const optionText = (o: { choice: string; rule: string; about: string }) => o.choice === 'take-out' ? `Take "${o.rule}" out of the original` : o.choice === 'for-all' ? `Change ${sharedName(o.about)} for everything that uses it` : o.choice === 'only-here' ? 'Give this use a copy of its own' : 'Undo this change';
