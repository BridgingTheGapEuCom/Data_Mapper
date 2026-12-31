import type { Definition, Element, Type, UdmDocument } from '../formats';
import { fieldsIn, leftOf } from '../rules';
import { changesSince, companionText, elementsOf, idsOf, importedState, placesIn, UNKNOWN, type Companion, type Decision } from './companion';
import { allParts } from '../project';
import { isPart } from '../tree';
import { brought, type Brought } from './follow';
import type { Choice } from './jsonUpdate';
import { JsonText } from './jsonText';
import type { Twin } from './openapiParts';
import { isObject, step, steps } from './read';
import { sha256 } from './sha256';
import { compareVersions, others, withIds } from './versions';

// What an architect decides about a conflict. A decision is written into the file with the links, and only counts for the
// state of the field that it was made for. What it changes in UDM is an ordinary change, which undo takes back.

const objectOf = (d: Definition | undefined) => d && 'object' in d.type ? d.type.object : undefined;
const unionOf = (d: Definition | undefined) => d && 'union' in d.type ? d.type.union : undefined;
/** The definitions without a name that a type is made of. */
function parts(all: Map<string, Definition>, t: Type, seen = new Set<string>()): Definition[] {
  if ('array' in t) return parts(all, t.array.items, seen);
  const d = 'ref' in t ? all.get(t.ref.definition) : undefined;
  if (!d || d.name || seen.has(d.id)) return [];
  seen.add(d.id);
  return [d, ...parts(all, d.type, seen)];
}
/** The same, with what is in the fields of its objects. */
function deep(all: Map<string, Definition>, t: Type, seen = new Set<string>()): Definition[] {
  return parts(all, t, seen).flatMap(d => [d, ...allParts(d.type).flatMap(e => deep(all, e.type, seen))]);
}
/** Another state of the field gives another text. What only UDM has does not count. */
export function stateOf(doc: Pick<UdmDocument, 'definitions'>, id: string): string {
  const all = new Map(doc.definitions.map(d => [d.id, d])), e = elementsOf(doc.definitions).get(id), d = all.get(id);
  const said = (x: Definition) => ({ name: x.name, description: x.description, type: objectOf(x) ? { composition: objectOf(x)!.composition } : x.type, constraints: x.constraints });
  const own = e ? [{ ...e, sensitive: undefined }, ...parts(all, e.type).map(said)] : d ? [said(d), ...parts(all, d.type).map(said)] : 'gone';
  return sha256(new TextEncoder().encode(JSON.stringify(own))).slice(0, 16);
}
export const isDecision = (x: unknown): x is Decision => isObject(x) && ['on', 'about', 'rule', 'choice', 'for'].every(k => typeof x[k] === 'string');
/** The decisions that still count. */
export const validDecisions = (c: Companion, doc: Pick<UdmDocument, 'definitions'>): Decision[] => c.decisions.filter(isDecision).filter(d => d.for === stateOf(doc, d.on));

// ---- changes in UDM ----

const refs = (t: Type): string[] => 'ref' in t ? [t.ref.definition] : 'array' in t ? refs(t.array.items) : allParts(t).flatMap(e => refs(e.type));
/** Without the definitions that have no name and that nothing uses. Nothing if something is missing. */
function tidy(all: Definition[]): Definition[] | undefined {
  const byId = new Map(all.map(d => [d.id, d])), used = new Set<string>(), open = all.filter(d => d.name).map(d => d.id);
  for (let id = open.pop(); id !== undefined; id = open.pop()) { if (used.has(id)) continue; const d = byId.get(id); if (!d) return undefined; used.add(id); open.push(...refs(d.type)); }
  // Which fields belong together must not name one that is gone.
  if (all.some(d => { const o = objectOf(d), there = new Set(o?.elements.map(e => e.id)); return o?.composition?.some(c => fieldsIn(c).some(x => !there.has(x))); })) return undefined;
  return all.filter(d => used.has(d.id));
}
/** The import, with the IDs that its things have now. */
export function before(doc: UdmDocument, c: Companion): Definition[] {
  const was = importedState(c, elementsOf(doc.definitions), doc.definitions), there = new Set(idsOf(doc.definitions));
  const { ids } = compareVersions(was, doc.definitions, Object.fromEntries(idsOf(was).filter(id => there.has(id)).map(id => [id, id]))), now = new Map([...ids].map(([n, o]) => [o, n]));
  return withIds(was, id => now.get(id) ?? id);
}
/** These changes are taken back, and nothing else. Nothing if that is not possible for certain. */
export function undone(doc: UdmDocument, c: Companion, ids: Set<string>): UdmDocument | undefined {
  const from = before(doc, c), old = new Map(from.map(d => [d.id, d])), was = elementsOf(from), out: Definition[] = structuredClone(doc.definitions), here = (id: string) => out.find(d => d.id === id);
  let unknown = false;
  /** What a definition says beside its type. */
  const about = (x: Definition, d: Definition) => { delete x.constraints; delete x.description; if (d.constraints) x.constraints = structuredClone(d.constraints); if (d.description === UNKNOWN) unknown = true; else if (d.description !== undefined) x.description = d.description; };
  const bring = (t: Type) => { for (const d of parts(old, t)) { const x = here(d.id), [o, p] = [objectOf(d), objectOf(x)]; if (!x) out.push(structuredClone(d)); else { delete x.name; about(x, d); if (o && p) { delete p.composition; if (o.composition) p.composition = structuredClone(o.composition); } else x.type = structuredClone(d.type); } if (o && p) { delete p.entries; if (o.entries) p.entries = structuredClone(o.entries); } if (!x) for (const e of allParts(d.type)) bring(e.type); } };
  const owner = (all: Definition[], id: string) => all.find(x => allParts(x.type).some(e => e.id === id));
  // A field that comes back is in its rule again, if nobody has changed the rule itself.
  const ruled = new Set<string>(), there = elementsOf(doc.definitions);
  for (const id of ids) {
    const e = was.get(id), o = there.has(id) ? undefined : from.find(x => objectOf(x)?.composition?.some(c => fieldsIn(c).includes(id))), n = o && objectOf(doc.definitions.find(x => x.id === o.id));
    if (e && o && n && JSON.stringify(n.composition ?? []) === JSON.stringify(leftOf(objectOf(o)!.composition, there))) ruled.add(o.id);
  }
  for (const id of ids) {
    const e = was.get(id), d = old.get(id), holder = out.find(x => objectOf(x)?.elements.some(y => y.id === id)), role = (e ?? elementsOf(out).get(id))?.role;
    if (role === 'option') {
      const before = owner(from, id), all = unionOf(owner(out, id) ?? here(before!.id))?.options, was = unionOf(before)?.options, o = was?.find(x => x.id === id), i = all?.findIndex(x => x.id === id) ?? -1;
      if (!all || (before && owner(out, id) && owner(out, id)!.id !== before.id)) return undefined;
      if (!o) { all.splice(i, 1); continue; }
      if (i >= 0) all[i] = structuredClone(o); else { const prior = was!.slice(0, was!.indexOf(o)).findLast(x => all.some(y => y.id === x.id)); all.splice(prior ? all.findIndex(y => y.id === prior.id) + 1 : 0, 0, structuredClone(o)); }
      bring(o.type);
      continue;
    }
    if (role === 'entries' || role === 'entryKey' || role === 'entryValue') {
      const old = owner(from, id), o = objectOf(owner(out, id) ?? here(old!.id)), was = objectOf(old)?.entries;
      if (!o || (old && owner(out, id) && owner(out, id)!.id !== old.id)) return undefined;
      if (role === 'entries') { if (!was) delete o.entries; else if (!o.entries) o.entries = structuredClone(was); else continue; } else {
        const k = role === 'entryKey' ? 'key' : 'value', now = o.entries?.[k];
        if (!was || !now || was[k].description === UNKNOWN) return undefined;
        Object.assign(o.entries!, { [k]: structuredClone({ ...was[k], ...now.sensitive !== undefined && { sensitive: now.sensitive } }) });
      }
      if (was) for (const t of role === 'entryKey' ? [was.key.type] : role === 'entryValue' ? [was.value.type] : [was.key.type, was.value.type]) bring(t);
      continue;
    }
    if (e) {
      if (e.description === UNKNOWN || e.examples?.[0] === UNKNOWN) return undefined;
      const owner = from.find(x => objectOf(x)?.elements.some(y => y.id === id))!, list = objectOf(holder ?? here(owner.id))?.elements, i = list?.findIndex(y => y.id === id) ?? -1;
      if (!list || (holder && holder.id !== owner.id)) return undefined;
      const own = i >= 0 ? list[i] : undefined, put = structuredClone({ ...e, ...own && { ...own.sensitive !== undefined && { sensitive: own.sensitive }, ...others(own) } });
      if (own) list[i] = put; else { const all = objectOf(owner)!.elements, prior = all.slice(0, all.indexOf(e)).findLast(x => list.some(y => y.id === x.id)); list.splice(prior ? list.findIndex(y => y.id === prior.id) + 1 : 0, 0, put); }
      bring(e.type);
    } else if (d) {
      const x = here(id), [o, p] = [objectOf(d), objectOf(x)];
      if (!x) { out.push(structuredClone(d)); allParts(d.type).forEach(e => bring(e.type)); } else { if (d.name === undefined) delete x.name; else x.name = d.name; about(x, d); if (o && p) { delete p.composition; if (o.composition) p.composition = structuredClone(o.composition); } else x.type = structuredClone(d.type); }
      bring(d.type);
    } else if (holder) { const o = objectOf(holder)!; o.elements = o.elements.filter(y => y.id !== id); } else { const i = out.findIndex(x => x.id === id); if (i < 0) return undefined; out.splice(i, 1); }
  }
  for (const id of ruled) { const o = objectOf(here(id)), left = o && leftOf(objectOf(old.get(id))!.composition, new Set([...o.elements.map(e => e.id), ...out.flatMap(d => unionOf(d)?.options.map(x => x.id) ?? [])])); if (left?.length) o!.composition = left; else if (o) delete o.composition; }
  const definitions = unknown ? undefined : tidy(out);
  if (!definitions) return undefined;
  const but = (y: { id: string; text: string }) => { const text = ruled.has(y.id) ? y.text.split('; ').filter(t => !/^(oneOf|anyOf|when)( \d+)? /.test(t)).join('; ') : y.text; return text ? [`${y.id} ${text}`] : []; };
  const next = { ...doc, definitions }, real = (x: UdmDocument) => changesSince(c, x).filter(y => !y.own).flatMap(but).sort();
  // What is left has to be exactly what the others said.
  const left = changesSince(c, doc).filter(y => !y.own && !ids.has(y.id)).flatMap(but).sort();
  return JSON.stringify(real(next)) === JSON.stringify(left) ? next : undefined;
}

/** Fields of other objects that come from the same place of the original get the same change. */
export function mirrored(doc: UdmDocument, c: Companion, id: string, required: boolean, /** Parameters and headers: which ones these are, and what they do not get. */ given?: Twin[]): { doc: UdmDocument; ids: string[] } | undefined {
  const from = before(doc, c), was = elementsOf(from), now = elementsOf(doc.definitions), places = placesIn(c), at = new Map([...was.keys()].map(k => [k, places[k]?.[0]] as const)), out = structuredClone(doc.definitions), all = new Map(doc.definitions.map(d => [d.id, d])), taken = new Set([...all.keys(), ...now.keys()]), ids: string[] = [];
  const fresh = (base: string) => { let n = 2; while (taken.has(`${base}_${n}`)) n++; taken.add(`${base}_${n}`); return `${base}_${n}`; };
  /** The same type for another field. What that field has at the same places keeps its IDs, because something can refer to them. */
  const copy = (t: Type, there?: Type): Type => {
    const from = deep(all, t), kept = new Map<string, string>(), text = JSON.stringify(out), once = (x: string) => text.split(`"definition":${JSON.stringify(x)}`).length === 2, inside = (d: Definition) => allParts(d.type).map(e => e.id), same = (a: string, b: string) => places[a]?.[0] !== undefined && places[a][0] === places[b]?.[0];
    const mine = there ? deep(new Map(out.map(d => [d.id, d])), there).filter(d => once(d.id)) : [], pair = (a: string[], b: string[]) => { for (const x of a) { const y = b.find(y => same(x, y) && ![...kept.values()].includes(y)); if (y !== undefined) kept.set(x, y); } };
    pair(from.map(d => d.id), mine.map(d => d.id));
    pair(from.flatMap(inside), mine.flatMap(inside));
    // The outermost one of both is about the field itself.
    if (from[0] && mine[0] && !kept.has(from[0].id) && ![...kept.values()].includes(mine[0].id)) kept.set(from[0].id, mine[0].id);
    const made = new Map(from.map(d => [d.id, kept.get(d.id) ?? fresh(d.id)])), name = (x: string) => made.get(x) ?? x;
    for (const d of from) { const [next] = withIds([structuredClone(d)], x => made.get(x) ?? kept.get(x) ?? (now.has(x) ? fresh(x) : x)), i = out.findIndex(o => o.id === next.id); if (i < 0) out.push(next); else out[i] = next; }
    return withIds([{ id: '', type: t }], name)[0].type;
  };
  const a = was.get(id), b = now.get(id), leaves = (t: string, k: string) => given?.find(g => g.id === t)?.skip.includes(k) === true, twins = (x: string) => given ? given.map(g => g.id).filter(k => k !== x && now.has(k)) : at.get(x) === undefined ? [] : [...at].filter(([k, p]) => k !== x && p === at.get(x) && now.has(k) && was.get(k)?.role !== 'option').map(([k]) => k);
  const holder = (x: string) => out.map(objectOf).find(o => o?.elements.some(e => e.id === x));
  if ([a?.role, b?.role].some(r => r === 'entries' || r === 'option')) return undefined;
  if (a) for (const t of twins(id)) {
    if (isPart(a) && was.get(t)?.role !== a.role) return undefined;
    if (isPart(a) && b) {
      const x = out.map(d => objectOf(d)?.entries).find(e => e?.key.id === t || e?.value.id === t)!, own = x.key.id === t ? x.key : x.value;
      ids.push(t);
      if ('nullable' in own && a.nullable !== b.nullable) own.nullable = b.nullable;
      if (a.description !== b.description) { if (b.description === undefined) delete own.description; else own.description = b.description; }
      if (JSON.stringify([a.type, parts(new Map(from.map(d => [d.id, d])), a.type)]) !== JSON.stringify([b.type, parts(all, b.type)])) own.type = copy(b.type, own.type);
      continue;
    }
    const o = holder(t)!, i = o.elements.findIndex(e => e.id === t), x = o.elements[i];
    ids.push(t);
    if (!b) { o.elements.splice(i, 1); continue; }
    const next: Element = { ...x };
    if (a.name !== b.name && !leaves(t, 'name')) next.name = b.name;
    if (a.nullable !== b.nullable && !leaves(t, 'nullable')) next.nullable = b.nullable;
    if (required && a.required !== b.required && !leaves(t, 'required')) next.required = b.required;
    for (const k of ['description', 'default', 'examples', 'deprecated', 'access'] as const) if (!leaves(t, k) && JSON.stringify(a[k]) !== JSON.stringify(b[k])) { if (b[k] === undefined) delete next[k]; else (next as unknown as Record<string, unknown>)[k] = b[k]; }
    if (!leaves(t, 'type') && JSON.stringify([a.type, parts(new Map(from.map(d => [d.id, d])), a.type)]) !== JSON.stringify([b.type, parts(all, b.type)])) next.type = copy(b.type, x.type);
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
/** The same schema with what an edit of the original brings. Nothing if that is not possible for certain. */
export function withBrought(doc: UdmDocument, all: Brought[]): { doc: UdmDocument } | undefined { const next = brought(doc.definitions, all), definitions = next && tidy(next); return definitions && { doc: { ...doc, definitions } }; }
/** What the editor does when the architect has decided. It is one step, also if two files change. */
/** One answer, for one place of the original. */
export interface Step { choice: Choice; rule: string; about: string; mirror?: 'fields' | 'all'; twins?: Twin[]; /** What the original says for others afterwards, see "follow.ts". */ brings?: Brought[] }
export function resolved(doc: UdmDocument, c: Companion, id: string, { then = [], ...how }: Step & { /** What is decided with it. */ then?: Step[] }): { doc: UdmDocument; companion: Companion } | undefined {
  const m = how.brings ? withBrought(doc, how.brings) : how.mirror ? mirrored(doc, c, id, how.mirror === 'all', how.twins) : { doc };
  if (!m) return undefined;
  const decision: Decision = { on: id, about: how.about, rule: how.rule, choice: how.choice, for: stateOf(m.doc, id) };
  const done = { doc: m.doc, companion: withDecision(c, decision) };
  return then.length ? resolved(done.doc, done.companion, id, { ...then[0], then: then.slice(1) }) : done;
}
/** A new decision about the same thing takes the place of the old one. */
export const withDecision = (c: Companion, d: Decision): Companion => ({ ...c, decisions: [...c.decisions.filter(x => !isDecision(x) || x.on !== d.on || x.about !== d.about || x.rule !== d.rule), d] });
export const withoutDecision = (c: Companion, d: Decision): string => companionText({ ...c, decisions: c.decisions.filter(x => JSON.stringify(x) !== JSON.stringify(d)) });

// ---- in words ----

/** Everything of a schema that has one of these inside, from the nearest outward, also over other definitions. */
export function around(doc: Pick<UdmDocument, 'definitions'>, ids: Iterable<string>): Set<string> {
  const users = new Map<string, Set<string>>(), add = (of: string, by: string) => users.set(of, (users.get(of) ?? new Set()).add(by)), out = new Set<string>(), open = [...ids];
  const uses = (t: Type, by: string): void => { if ('array' in t) uses(t.array.items, by); else if ('ref' in t) add(t.ref.definition, by); };
  for (const d of doc.definitions) { uses(d.type, d.id); for (const e of allParts(d.type)) { add(e.id, d.id); uses(e.type, e.id); } }
  for (let id = open.shift(); id !== undefined; id = open.shift()) for (const by of users.get(id) ?? []) if (!out.has(by)) { out.add(by); open.push(by); }
  return out;
}
/** "Order / customer / name", also for what is in an object without a name. */
export function placeIn(doc: Pick<UdmDocument, 'definitions'>, id: string): string | undefined {
  const all = new Map(doc.definitions.map(d => [d.id, d])), seen = new Set<string>(), path: string[] = [];
  for (let at = id; !seen.has(at);) {
    seen.add(at);
    const d = all.get(at);
    if (d?.name) return [d.name, ...path].join(' / ');
    const holder = doc.definitions.find(x => allParts(x.type).some(e => e.id === at)), user = holder ? undefined : [...elementsOf(doc.definitions).values()].find(e => parts(all, e.type).some(p => p.id === at));
    if (holder) { path.unshift(allParts(holder.type).find(e => e.id === at)!.name); at = holder.id; } else if (user) at = user.id; else break;
  }
  return path.length ? path.join(' / ') : undefined;
}
const sharedName = (about: string) => { const way = steps(about.slice(about.indexOf('#') + 1)); return ['$defs', 'definitions', 'properties'].includes(way.at(-2)!) ? `"${way.at(-1)}"` : 'the shared part'; };
/** The type of content that a decision is about. */
export const mediaOf = (about: string) => { const way = steps(about.slice(about.indexOf('#') + 1)); return way.at(-1) === 'schema' ? way.at(-2)! : 'another type'; };
export const optionText = (o: { choice: string; rule: string; about: string }) => o.rule === 'media' ? o.choice === 'for-all' ? `Change ${mediaOf(o.about)} too` : `Leave ${mediaOf(o.about)} as it is` : o.rule === 'api' ? 'Change it for the operations that use it' : o.rule === 'name' ? 'Change the name everywhere' : o.rule === 'key' ? 'Change it, although a rule of the original uses it' : o.choice === 'take-out' ? `Take "${o.rule}" out of the original` : o.choice === 'for-all' ? `Change ${sharedName(o.about)} for everything that uses it` : o.choice === 'only-here' ? 'Give this use a copy of its own' : 'Undo this change';
