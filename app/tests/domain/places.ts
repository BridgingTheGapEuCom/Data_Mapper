import { choicesOf, whenOf } from '../../src/domain/formats';
import type { Definition, Type } from '../../src/domain/formats';

/** Each definition and field by its place, without IDs. */
export function places(definitions: Definition[]) {
  const all = new Map(definitions.map(d => [d.id, d])), out = new Map<string, unknown>(), kinds = (o: string) => definitions.flatMap(d => 'union' in d.type ? d.type.union.options : []).find(x => x.id === o)?.name;
  const type = (t: Type, at: string): unknown => {
    if ('ref' in t) { const d = all.get(t.ref.definition)!; return d.name ? { uses: d.name } : one(d, at); }
    if ('array' in t) return { ...t.array, items: type(t.array.items, at) };
    if ('union' in t) return { [t.union.kind]: Object.fromEntries(t.union.options.map(o => [o.name, type(o.type, `${at} / (as ${o.name})`)])) };
    if (!('object' in t)) return t.builtin;
    // A field that is alone in its option is there when the option is used, whatever it says itself.
    const name = new Map(t.object.elements.map(e => [e.id, e.name])), alone = new Set(choicesOf(t.object).flatMap(c => c.options.filter(o => o.length === 1).flat()));
    for (const e of t.object.elements) { const p = `${at} / ${e.name}`; out.set(p, [e.role, alone.has(e.id) || e.required, e.nullable, e.description, e.default, e.sensitive, type(e.type, p), ...e.examples || e.deprecated || e.access ? [{ examples: e.examples, deprecated: e.deprecated, access: e.access }] : []]); }
    const free = t.object.entries;
    if (free) for (const [k, e] of [['(name)', free.key], ['(value)', free.value]] as const) out.set(`${at} / ${k}`, ['nullable' in e && e.nullable, e.description, type(e.type, `${at} / ${k}`)]);
    return { ...free && { free: true }, fields: [...name.values()].sort(), ...choicesOf(t.object).length && { groups: choicesOf(t.object).map(c => [c.required, c.options.map(o => o.map(i => name.get(i)).sort())]) }, ...whenOf(t.object).length && { when: whenOf(t.object).map(c => Object.fromEntries([['by', name.get(c.by)], ...c.only ? [['only', c.only.map(i => name.get(i)).sort()]] : [], ...c.cases.map(x => [x.values.map(v => JSON.stringify(v)).sort().join(), Object.fromEntries([['there', x.elements?.map(i => name.get(i)).sort()], ['required', x.required?.map(i => name.get(i)).sort()], ['as', x.options && Object.entries(x.options).map(([f, o]) => `${name.get(f)}: ${kinds(o)}`).sort()]].filter(([, l]) => l))])])) } };
  };
  const one = (d: Definition, at: string): unknown => { const t = type(d.type, at), limits = Object.fromEntries([...d.constraints ?? []].sort((a, b) => a.kind.localeCompare(b.kind)).map(c => [c.kind, c.value])); return Object.keys(limits).length ? { is: t, ...limits } : t; };
  for (const d of definitions) if (d.name) { out.set(d.name, one(d, d.name)); if (d.description !== undefined) out.set(`${d.name} (description)`, d.description); }
  return out;
}
