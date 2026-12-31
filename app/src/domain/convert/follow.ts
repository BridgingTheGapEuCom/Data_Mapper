import type { Definition, Element, Type } from '../formats';

// One place of the original can say something for several fields and definitions of UDM. Where the original is written
// first, a new import says what became different for the others. This is put into UDM too, so that both say the same.
// Nothing is put over a change that somebody made there.

/** A type with everything that has no name of its own written into it. */
type Whole = { builtin: string } | { ref: string } | { array: Record<string, unknown> & { items: Whole } } | { own: Record<string, unknown> & { type: Whole } } | { fixed: Type };
/** One thing of a field or a definition: what it was, and what it is. "definition" is a new one. */
export interface Brought { id: string; key: string; from?: unknown; to?: unknown }

const KEYS = ['name', 'role', 'required', 'nullable', 'description', 'default', 'deprecated', 'access', 'examples'] as const;
const sorted = (x: unknown): unknown => Array.isArray(x) ? x.map(sorted) : typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, k === 'constraints' && Array.isArray(v) ? (v as { kind: string }[]).toSorted((a, b) => a.kind < b.kind ? -1 : 1).map(sorted) : sorted(v)])) : x;
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

function whole(all: Map<string, Definition>, t: Type, name: (id: string) => string = x => x, seen: string[] = []): Whole {
  if ('builtin' in t) return { builtin: t.builtin };
  if ('array' in t) return { array: { ...t.array, items: whole(all, t.array.items, name, seen) } };
  if (!('ref' in t)) return { fixed: t };
  const d = all.get(t.ref.definition);
  if (!d || d.name || 'object' in d.type || 'union' in d.type || seen.includes(d.id)) return { ref: name(t.ref.definition) };
  const { id, type, ...rest } = d;
  return { own: { ...rest, type: whole(all, type, name, [...seen, id]) } };
}

/** An import writes a limit of one field together with all limits of the type that it is made from. In UDM, the field keeps this type, and only has what is new. */
function asOwn(all: Map<string, Definition>, from: Whole, to: Whole): Whole {
  if ('array' in from && 'array' in to) return { array: { ...to.array, items: asOwn(all, from.array.items, to.array.items) } };
  if (!('ref' in from) || !('own' in to) || !('builtin' in to.own.type)) return to;
  const limits = new Map<string, unknown>(), seen = new Set<string>();
  let t: Type = { ref: { definition: from.ref } };
  while ('ref' in t) { const d = all.get(t.ref.definition); if (!d || seen.has(d.id)) return to; seen.add(d.id); for (const c of d.constraints ?? []) if (!limits.has(c.kind)) limits.set(c.kind, c.value); t = d.type; }
  const own = (to.own.constraints ?? []) as { kind: string; value: unknown }[], left = own.filter(c => !same(limits.get(c.kind), c.value));
  if (!('builtin' in t) || t.builtin !== to.own.type.builtin || !left.length || [...limits.keys()].some(k => !own.some(c => c.kind === k))) return to;
  return { own: { ...to.own, constraints: left, type: from } };
}

/** What is different after an edit, by the IDs of before. Nothing if the two do not have the same parts, so that it is not certain what belongs together. "at" gives the places of something, as they are after the edit. */
export function became(before: { all: Definition[]; at: (id: string) => string[] }, after: { all: Definition[]; at: (id: string) => string[] }, /** The ID that an import gives to something, and the one that it has. */ known: Map<string, string>, /** What is new in UDM already. */ own = new Map<string, string>()): Brought[] | undefined {
  const key = (at: string[]) => at.toSorted().join(' '), kind = (d: Definition) => 'object' in d.type ? 'object' : 'value', old = new Map(before.all.map(d => [d.id, d])), now = new Map(after.all.map(d => [d.id, d])), ids = new Map<string, string>(), met = new Set<string>(), open: [next: string, prior: string][] = [], out: Brought[] = [];
  const link = (next: string, prior: string) => { if (ids.has(next) || met.has(prior)) return; ids.set(next, prior); met.add(prior); open.push([next, prior]); };
  const places = Map.groupBy(before.all.filter(d => d.name), d => `${kind(d)} ${key(before.at(d.id))}`);
  for (const d of after.all) if (d.name) {
    const at = after.at(d.id), all = at.length ? places.get(`${kind(d)} ${key(at)}`) ?? [] : before.all.filter(x => !before.at(x.id).length && x.name === d.name), one = all.length === 1 ? all[0] : all.find(x => x.id === known.get(d.id));
    if (one) link(d.id, one.id);
  }
  /** What has no name belongs together if it is in the same place of a field. Several can come from one place of the original. */
  const pair = (a: Type, b: Type): void => {
    if ('array' in a && 'array' in b) return pair(a.array.items, b.array.items);
    const [x, y] = [a, b].map((t, i) => { const d = 'ref' in t ? (i ? now : old).get(t.ref.definition) : undefined; return d && !d.name ? d : undefined; });
    if (!x || !y) { const [p, q] = [x, y].map(d => d && !('object' in d.type) ? d.type : undefined); if (p) pair(p, b); else if (q) pair(a, q); return; }
    if (kind(x) !== kind(y)) return;
    if ('object' in x.type) link(y.id, x.id); else pair(x.type, y.type);
  };
  const name = (id: string): string => {
    const there = ids.get(id);
    if (there !== undefined) return there;
    // It is new, and UDM has it already.
    if (after.at(id).length && own.has(id) && !old.has(own.get(id)!)) return own.get(id)!;
    let free = id;
    for (let n = 2; old.has(free) || met.has(free); n++) free = `${id}_${n}`;
    ids.set(id, free); met.add(free);
    const { id: _, type, ...rest } = now.get(id)!;
    void _;
    // A type of XSD that nothing used before. Anything else would be new in the original, and no edit makes that.
    if (!rest.name || after.at(id).length || !('builtin' in type)) lost = true;
    out.push({ id: free, key: 'definition', to: { id: free, ...rest, type } });
    return free;
  };
  let lost = false, fewer = false;
  const differ = (id: string, k: string, from: unknown, to: unknown) => { if (!same(from, to)) out.push({ id, key: k, ...from !== undefined && { from }, ...to !== undefined && { to } }); };
  for (let one = open.shift(); one; one = open.shift()) {
    const [next, prior] = one;
    const [a, b] = [old.get(prior)!, now.get(next)!];
    if ('object' in a.type && 'object' in b.type) {
      const [x, y] = [a.type.object, b.type.object], fields = Map.groupBy(x.elements, e => key(before.at(e.id)));
      if ((x.composition?.length ?? 0) !== (y.composition?.length ?? 0) || !same(x.entries, y.entries)) return undefined;
      const field = new Map<string, string>(), here = new Set(y.elements.flatMap(e => after.at(e.id)));
      let last: string | undefined;
      for (const e of y.elements) {
        const all = fields.get(key(after.at(e.id))) ?? [], f: Element | undefined = all.length === 1 ? all[0] : all.find(z => z.id === known.get(e.id));
        if (f && [...field.values()].includes(f.id)) return undefined;
        if (!f) {
          // Nothing of before is at this place, so it is new.
          if (all.length) return undefined;
          const { id: _, type, ...rest } = e;
          void _;
          out.push({ id: prior, key: 'field', to: { ...rest, type: whole(now, type, name), after: last } });
          continue;
        }
        field.set(e.id, f.id); last = f.id;
        for (const k of KEYS) differ(f.id, k, f[k], e[k]);
        pair(f.type, e.type);
        const was = whole(old, f.type); differ(f.id, 'type', was, asOwn(old, was, whole(now, e.type, name)));
      }
      for (const f of x.elements) if (![...field.values()].includes(f.id)) {
        // Its place is gone. If it is not, then something else is at it, and nobody knows what.
        if (before.at(f.id).some(p => here.has(p))) return undefined;
        fewer = true; out.push({ id: f.id, key: 'gone', from: { ...f, id: undefined, type: whole(old, f.type) } });
      }
      const rules = JSON.stringify(y.composition ?? []).replace(/"((?:[^"\\]|\\.)*)"/g, (t, s: string) => JSON.stringify(field.get(s) ?? s) || t);
      if (!same(x.composition ?? [], JSON.parse(rules))) return undefined;
    }
    if (!a.name) continue;
    differ(prior, 'name', a.name, b.name); differ(prior, 'description', a.description, b.description);
    if ('object' in a.type) continue;
    pair(a.type, b.type);
    for (const k of new Set([...a.constraints ?? [], ...b.constraints ?? []].map(c => c.kind))) differ(prior, `limit ${k}`, a.constraints?.find(c => c.kind === k)?.value, b.constraints?.find(c => c.kind === k)?.value);
    differ(prior, 'type', whole(old, a.type), whole(now, b.type, name));
  }
  // Without a field, its object can be nowhere any more.
  return lost || !fewer && before.all.some(d => 'object' in d.type && !met.has(d.id)) ? undefined : out;
}

/** The same with other IDs. */
export const renamed = (all: Brought[], at: (id: string) => string): Brought[] => {
  const go = (x: unknown): unknown => Array.isArray(x) ? x.map(go) : typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'ref' && typeof v === 'string' ? at(v) : go(v)])) : x;
  return all.map(b => ({ ...b, id: at(b.id), ...b.key === 'type' && { from: go(b.from), to: go(b.to) }, ...b.key === 'field' && { to: (({ after, ...f }: { after?: string }) => ({ ...go(f) as object, after: after && at(after) }))(b.to as { after?: string }) }, ...b.key === 'gone' && { from: go(b.from) } }));
};

/** UDM with what an edit of the original brings. Nothing if somebody has changed the same thing in another way. */
export function brought(definitions: Definition[], all: Brought[]): Definition[] | undefined {
  const out = structuredClone(definitions), taken = new Set(out.flatMap(d => [d.id, ...'object' in d.type ? d.type.object.elements.map(e => e.id) : []]));
  const byId = () => new Map(out.map(d => [d.id, d])), fresh = (base: string) => { let id = base; for (let n = 2; taken.has(id); n++) id = `${base}_${n}`; taken.add(id); return id; };
  /** What has no name keeps its ID, if it is of the same kind. */
  const build = (w: Whole, was: Type | undefined, owner: string): Type => {
    if ('fixed' in w) return w.fixed;
    if ('builtin' in w) return { builtin: w.builtin };
    if ('ref' in w) return { ref: { definition: w.ref } };
    if ('array' in w) { const { items, ...rest } = w.array; return { array: { ...rest, items: build(items, was && 'array' in was ? was.array.items : undefined, owner) } }; }
    const { type, ...rest } = w.own, d = was && 'ref' in was ? out.find(x => x.id === was.ref.definition && !x.name && !('object' in x.type)) : undefined, keep = d && 'array' in d.type === 'array' in type ? d : undefined, id = keep?.id ?? fresh(owner.replace(/^el_/, 'def_'));
    const next: Definition = { id, ...rest, type: build(type, keep?.type, owner) };
    if (keep) out[out.indexOf(keep)] = next; else out.push(next);
    return { ref: { definition: id } };
  };
  for (const { id, key, from, to } of all.toSorted((a, b) => Number(b.key === 'definition') - Number(a.key === 'definition'))) {
    const d = out.find(x => x.id === id);
    if (key === 'definition') { if (!d) { if (taken.has(id)) return undefined; out.push(structuredClone(to as Definition)); taken.add(id); } else if (!same(d, to)) return undefined; continue; }
    const e = d ? undefined : out.flatMap(x => 'object' in x.type ? x.type.object.elements : []).find(x => x.id === id), thing = (d ?? e) as unknown as Record<string, unknown> | undefined;
    if (!thing) return undefined;
    if (key === 'field') {
      if (!d || !('object' in d.type)) return undefined;
      const { after, type, ...f } = to as Omit<Element, 'type'> & { type: Whole; after?: string }, { elements } = d.type.object, there = elements.find(x => x.role === f.role && x.name === f.name);
      if (there) { const { id: _, sensitive: __, type: t, ...own } = there; void [_, __]; if (!same({ ...own, type: whole(byId(), t) }, { ...f, type })) return undefined; continue; }
      const id = fresh(`${d.id.replace(/^def_/, 'el_')}_${f.name.replace(/[^A-Za-z0-9_-]/g, '_')}`);
      elements.splice(after === undefined ? 0 : elements.findIndex(x => x.id === after) + 1, 0, { ...f, id, type: build(type, undefined, id) });
      continue;
    }
    if (key === 'gone') {
      const o = out.map(x => 'object' in x.type ? x.type.object : undefined).find(o => o?.elements.some(x => x.id === id)), there = o?.elements.find(x => x.id === id);
      if (!o || !there) continue;
      if (!same({ ...there, id: undefined, sensitive: undefined, type: whole(byId(), there.type) }, { ...from as object, sensitive: undefined })) return undefined;
      o.elements = o.elements.filter(x => x !== there);
      continue;
    }
    if (d && key.startsWith('limit ')) {
      const kind = key.slice(6), own = d.constraints ?? [], one = own.find(c => c.kind === kind);
      if (same(one?.value, to)) continue;
      if (!same(one?.value, from)) return undefined;
      const next = to === undefined ? own.filter(c => c !== one) : one ? own.map(c => c === one ? { ...c, value: to } : c) : [...own, { kind, value: to }];
      if (next.length) d.constraints = next as typeof own; else delete d.constraints;
      continue;
    }
    const is = key === 'type' ? whole(byId(), thing.type as Type) : thing[key];
    if (same(is, to)) continue;
    if (!same(is, from)) return undefined;
    if (key === 'type') thing.type = build(to as Whole, thing.type as Type, id); else if (to === undefined) delete thing[key]; else thing[key] = structuredClone(to);
  }
  return out;
}
