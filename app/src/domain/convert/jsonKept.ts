import { ADDRESS, LISTS as NAMED, references, SCHEMA_MAPS } from './jsonDrafts';
import { isNull } from './jsonReach';
import { isObject, step, steps, valueAt } from './read';
import type { At } from './jsonEffects';

// What only the original says must still be there after an export: rules that UDM does not have, extensions, remarks and
// addresses. Reading the result into UDM cannot find a loss here, because UDM never knew it. So both files are compared
// with each other, without the plan of the change: only what was removed on purpose may be missing.

/** What UDM can say, so that it can be different. Everything else is only in the original. */
const SAID = new Set(['type', 'enum', 'const', 'required', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems', 'description', 'default', '$ref']);
const ONE = ['items', 'not', 'if', 'then', 'else', 'contains', 'propertyNames', 'additionalProperties', 'unevaluatedProperties', 'additionalItems', 'unevaluatedItems'], MAPS = ['properties', 'patternProperties', 'dependentSchemas', 'dependencies', ...NAMED], LISTS = ['allOf', 'anyOf', 'oneOf', 'prefixItems', 'items'];
const decoded = (r: string) => { try { return r.startsWith('#/') ? decodeURIComponent(r.slice(1)) : ''; } catch { return ''; } };
const own = (o: Record<string, unknown>, k: string) => Object.hasOwn(o, k);
/** The order of names has no meaning. */
export const plain = (v: unknown): string => JSON.stringify(v, (_, x: unknown) => isObject(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);

export interface Intent {
  /** Where something is now. */ moved: (at: At) => At;
  /** A field or a definition that was removed, or a type that was replaced by another kind of type. */ gone: (at: At) => boolean;
  /** It got a name. So it is in the definitions now, and a reference is in its place. */ named: (at: At) => boolean;
  /** A rule that was taken out by a decision, or a format that belongs to the old type. */ taken: (at: At, key: string) => boolean;
  /** New names of fields, for the rules that name them. */ names: Map<string, Set<string>>;
  /** In OpenAPI: the places that are schemas, and the list of the named ones. Everything around them has to stay as it is. */ api?: { schemas: At[]; list: string; /** The file that new ones go to. */ main: string; maps: string[]; /** Parameters and headers that are changed themselves. */ parts: At[] };
}
export interface Kept { /** How many facts were compared. */ facts: number; lost: { at: At; key: string }[] }

export function kept(before: Map<string, unknown>, after: Map<string, unknown>, { moved, gone, named, taken, names, api }: Intent): Kept {
  const out: Kept = { facts: 0, lost: [] };
  const renamed = (a: unknown, b: unknown): boolean => typeof a === 'string' && typeof b === 'string' ? a === b || Boolean(names.get(a)?.has(b)) : Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => renamed(x, b[i])) : plain(a) === plain(b);
  // Definitions can also stand in a group that has a name itself, such as "definitions/fields/id". The group is no schema, so
  // what a reference leads to is compared like any other schema, and everything else in the group as it is.
  const targets = new Map([...before].map(([file, v]) => [file, new Set([...api?.schemas.filter(s => s.file === file).map(s => s.pointer) ?? [], ...references(v, api?.maps ?? SCHEMA_MAPS).filter(r => !api || /^\/(components\/schemas|definitions)\/[^/]+\/./.test(decoded(r.reference))).flatMap(r => { try { return r.reference.startsWith('#/') ? [decodeURIComponent(r.reference.slice(1))] : []; } catch { return []; } })])]));
  const parts = new Map([...targets].map(([file, all]) => { const up = new Set<string>(); for (const t of [...all, ...api?.parts.filter(p => p.file === file).map(p => p.pointer) ?? []]) for (let p = t; !up.has(p); p = p.slice(0, p.lastIndexOf('/'))) { up.add(p); if (!p) break; } return [file, up]; })), within = (at: At) => Boolean(parts.get(at.file)?.has(at.pointer));
  function other(x: unknown, y: unknown, at: At, lose: () => void) {
    if (targets.get(at.file)?.has(at.pointer) && isObject(x)) walk(x, y, at);
    else if (api && within(at)) around(x, y, at, lose);
    else if (isObject(x) && isObject(y) && within(at)) for (const n of Object.keys(x)) other(x[n], y[n], { file: at.file, pointer: at.pointer + step(n) }, lose);
    else { out.facts++; if (plain(x) !== plain(y)) lose(); }
  }
  /** A part of an API that has schemas in it. Only they can be different, and a named one can have another name, go, or be new. */
  function around(x: unknown, y: unknown, at: At, lose: () => void) {
    const both = [x, y];
    if (Array.isArray(x) ? !Array.isArray(y) || x.length !== y.length : !both.every(isObject)) { out.facts++; lose(); return; }
    const [a, b] = both as Record<string, unknown>[], used = new Set<string>();
    for (const n of Object.keys(a)) {
      const place: At = { file: at.file, pointer: at.pointer + step(n) }, now = steps(moved(place).pointer).at(-1)!;
      used.add(now);
      if (gone(place)) continue;
      if (taken(at, n)) { out.facts++; continue; }
      if (own(b, now)) other(a[n], b[now], place, () => out.lost.push({ at, key: n })); else out.lost.push({ at, key: n });
    }
    if (at.pointer !== api!.list || at.file !== api!.main) for (const n of Object.keys(b)) if (!used.has(n) && !taken(at, n) && (at.file !== api!.main || (!(at.pointer + step(n) + '/').startsWith(`${api!.list}/`) && !api!.list.startsWith(`${at.pointer}${step(n)}/`)))) out.lost.push({ at, key: n });
  }
  function walk(v: unknown, w: unknown, at: At) {
    if (gone(at)) return;
    const lose = (key: string) => { if (!taken(at, key)) out.lost.push({ at, key }); };
    if (!isObject(v)) { if (typeof v === 'boolean') { out.facts++; if (w !== v && !(v && isObject(w))) lose('true or false'); } return; }
    if (!isObject(w)) { lose('everything'); return; }
    let there = w;
    if (named(at)) {
      const { $ref, anyOf, ...beside } = w, ref = [$ref, ...Array.isArray(anyOf) ? anyOf.map((x: unknown) => isObject(x) ? x.$ref : undefined) : []].find(x => typeof x === 'string') as string | undefined, target = ref?.startsWith('#') ? valueAt(after.get(at.file), decodeURI(ref.slice(1)).replaceAll('%23', '#')) : undefined;
      if (!isObject(target)) { lose('everything'); return; }
      there = { ...target, ...beside };
    }
    for (const [k, x] of Object.entries(v)) {
      const inner: At = { file: at.file, pointer: at.pointer + step(k) }, y = there[k];
      if (MAPS.includes(k) && isObject(x)) {
        for (const [n, value] of Object.entries(x)) {
          const place: At = { file: at.file, pointer: inner.pointer + step(n) };
          if (gone(place)) continue;
          const name = moved(place).pointer.split('/').at(-1)!.replaceAll('~1', '/').replaceAll('~0', '~'), found = [name, ...names.get(n) ?? [], n].find(z => isObject(y) && own(y, z));
          if (found === undefined) { if (!taken(at, k)) out.lost.push({ at: place, key: n }); } else if (Array.isArray(value)) { out.facts++; if (!renamed(value, (y as Record<string, unknown>)[found]) && !taken(at, k)) lose(k); } else walk(value, (y as Record<string, unknown>)[found], place);
        }
      } else if (LISTS.includes(k) && Array.isArray(x)) {
        const all = Array.isArray(y) ? y : [], stay = x.map((o, i) => ({ o, i })).filter(({ i }) => !gone({ file: at.file, pointer: `${inner.pointer}/${i}` })), [m, n] = stay.length === all.length ? [stay, all] : [stay.filter(e => !isNull(e.o)), all.filter(o => !isNull(o))];
        // One that is only there for null may go, if it was removed on purpose or says nothing else.
        if (stay.length !== all.length) x.forEach((o, i) => { if (isNull(o) && !gone({ file: at.file, pointer: `${inner.pointer}/${i}` }) && !all.some(z => plain(z) === plain(o)) && Object.keys(o as object).some(z => !SAID.has(z))) lose(k); });
        m.forEach(({ o, i }, j) => { if (n[j] === undefined) lose(k); else walk(o, n[j], { file: at.file, pointer: `${inner.pointer}/${i}` }); });
      } else if (ONE.includes(k)) { out.facts++; if (y !== undefined && taken(at, k)) continue; if (y === undefined) { if (!gone(inner)) lose(k); } else walk(x, y, inner); } else if (k === 'dependentRequired' && isObject(x)) {
        for (const [n, value] of Object.entries(x)) { out.facts++; const found = [...names.get(n) ?? [], n].find(z => isObject(y) && own(y, z) && renamed(value, y[z])); if (found === undefined) lose(k); }
      } else if (api && k === 'discriminator') {
        // It can only get other names: of its field, and of the schemas behind its values.
        out.facts++;
        const list = [...names].flatMap(([a, all]) => [...all].map(b => [a, b])), leads = (a: unknown, b: unknown) => a === b || (typeof a === 'string' && typeof b === 'string' && list.some(([x, y]) => (a === x && b === y) || (a.endsWith(step(x)) && b === a.slice(0, -step(x).length) + step(y)) || (a.endsWith(`/${encodeURI(step(x).slice(1))}`) && b === `${a.slice(0, -encodeURI(step(x).slice(1)).length)}${encodeURI(step(y).slice(1))}`)));
        const [a, b] = [x, y].map(d => isObject(d) ? d : { propertyName: d }), [m, n] = [a.mapping, b.mapping];
        if (isObject(x) !== isObject(y) || !renamed(a.propertyName, b.propertyName) || plain({ ...a, propertyName: 0, mapping: 0 }) !== plain({ ...b, propertyName: 0, mapping: 0 }) || (isObject(m) ? !isObject(n) || Object.keys(m).join('\n') !== Object.keys(n).join('\n') || Object.entries(m).some(([v, t]) => !leads(t, n[v])) : plain(m) !== plain(n))) lose(k);
      } else if (k === 'format' || k === 'contentEncoding' || k === 'title') { out.facts++; if (!renamed(x, y)) lose(k); } else if (!SAID.has(k)) other(x, y, inner, () => lose(k));
    }
  }
  for (const [file, v] of before) { const at = { file, pointer: '' }; if (api && !targets.get(file)!.has('')) other(v, after.get(file), at, () => out.lost.push({ at, key: 'everything' })); else walk(v, after.get(file), at); }
  return out;
}
/** Something that must not be copied, because it is there only once, or because it means something else in another place. */
export function copyable(v: unknown): boolean {
  let ok = true;
  const see = (x: unknown) => { if (typeof x !== 'object' || x === null) return; if (isObject(x) && [...ADDRESS, '$dynamicAnchor', '$recursiveAnchor', '$dynamicRef', '$recursiveRef'].some(k => typeof x[k] === 'string' || x[k] === true)) ok = false; Object.values(x).forEach(see); };
  see(v);
  return ok && references(v).every(r => r.reference.startsWith('#/'));
}
