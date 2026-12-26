import type { Random } from './random';

// Random objects whose fields depend on each other, and a small validator of its own for exactly the words they use.

type Schema = Record<string, unknown>;
const T: Schema[] = [{ type: 'string' }, { type: 'integer' }, { type: 'boolean' }, { type: 'string', maxLength: 3 }, { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] }, { $ref: '#/$defs/P' }], FIELDS = ['a', 'b', 'c', 'd'], VALUES = ['x', 'y', 'z'];
const pick = <X>(r: Random, l: X[]): X => l[Math.floor(r.next() * l.length)], ch = (r: Random, p: number) => r.next() < p, some = <X>(r: Random, l: X[], p = 0.5) => l.filter(() => ch(r, p));
export function conditional(r: Random): Schema {
  const props = (l: string[], own = 0.2) => Object.fromEntries(l.map(n => [n, ch(r, own) ? pick(r, T) : T[FIELDS.indexOf(n)]])), is = (v: string[]) => v.length === 1 && ch(r, 0.7) ? { const: v[0] } : { enum: v };
  const none = (l: string[]) => l.length === 1 ? { required: l } : { anyOf: l.map(x => ({ required: [x] })) }, shut = ch(r, 0.25);
  const part = (v?: string[]): Schema => { const f = some(r, FIELDS), no = some(r, FIELDS.filter(x => !f.includes(x)), 0.3); return { type: 'object', properties: { ...props(f), ...v && { k: is(v) } }, required: [...some(r, f), ...v && ch(r, 0.93) ? ['k'] : []], ...shut && { additionalProperties: false }, ...no.length && { not: none(no) } }; };
  const root: Schema = { type: 'object', properties: {}, required: [] }, kind = pick(r, ['tag', 'tag', 'if', 'if', 'any', 'one']);
  if (kind === 'tag') root[ch(r, 0.5) ? 'oneOf' : 'anyOf'] = ch(r, 0.5) ? VALUES.map(v => part([v])) : [part(['x']), part(['y', 'z'])];
  else if (kind === 'if') {
    root.properties = { ...props(some(r, FIELDS, 0.7)), k: ch(r, 0.8) ? is(VALUES) : { type: 'string' } }; root.required = ch(r, 0.8) ? ['k'] : [];
    const side = () => { const f = some(r, FIELDS, 0.3), need = some(r, [...new Set([...Object.keys(root.properties as object).filter(x => x !== 'k'), ...f])], 0.5), no = some(r, FIELDS, 0.1).filter(x => !need.includes(x)); return { ...need.length && { required: need }, properties: { ...props(f, 0), ...Object.fromEntries(no.map(n => [n, false])) } }; };
    const all = Array.from({ length: ch(r, 0.5) ? 1 : 2 }, () => ({ if: { properties: { k: is(ch(r, 0.6) ? [pick(r, VALUES)] : ['x', 'y']) }, required: ['k'] }, then: side(), ...ch(r, 0.3) && { else: side() } }));
    if (all.length === 1) Object.assign(root, all[0]); else root.allOf = all;
  } else if (ch(r, 0.6)) { root.properties = props(FIELDS); root[kind === 'any' ? 'anyOf' : 'oneOf'] = [['a'], ch(r, 0.5) ? ['b', 'c'] : ['b'], ...ch(r, 0.3) ? [['d']] : []].map(required => ({ required })); } else root[kind === 'any' ? 'anyOf' : 'oneOf'] = [part(), part()];
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'R', ...root, $defs: { P: { type: 'object', properties: { p: { type: 'integer' } }, required: ['p'] } } };
}
export function message(r: Random): Schema {
  const usual: Schema = { a: 'ab', b: 5, c: true, d: 'ab' }, odd = ['abcdef', 5, true, { q: 'x' }, { p: 1 }, {}, null], m: Schema = {};
  if (ch(r, 0.93)) m.k = ch(r, 0.95) ? pick(r, VALUES) : pick<unknown>(r, ['w', 9, null]);
  for (const n of FIELDS) if (ch(r, 0.5)) m[n] = ch(r, 0.8) ? usual[n] : pick<unknown>(r, odd);
  return m;
}

const isObject = (v: unknown): v is Schema => typeof v === 'object' && v !== null && !Array.isArray(v), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const TYPES: Record<string, (v: unknown) => boolean> = { string: v => typeof v === 'string', integer: v => Number.isInteger(v), number: v => typeof v === 'number', boolean: v => typeof v === 'boolean', object: isObject, array: Array.isArray, null: v => v === null };
const REMARKS = ['$schema', '$comment', '$defs', 'title', 'description', '$id'];
/** If a schema accepts a message. A word that is not known here is an error, so nothing is overlooked. */
export function accepts(root: Schema, value: unknown): boolean {
  const at = (s: unknown, v: unknown): boolean => {
    if (typeof s === 'boolean') return s;
    const x = s as Schema, all = (k: string) => x[k] as unknown[];
    return Object.keys(x).every(k => {
      if (REMARKS.includes(k)) return true;
      switch (k) {
        case '$ref': return at((root.$defs as Schema)[(x.$ref as string).split('/').at(-1)!], v);
        case 'type': return [x.type].flat().some(t => TYPES[t as string](v));
        case 'const': return same(x.const, v);
        case 'enum': return all(k).some(e => same(e, v));
        case 'maxLength': return typeof v !== 'string' || v.length <= (x.maxLength as number);
        case 'required': return !isObject(v) || all(k).every(n => (n as string) in v);
        case 'properties': return !isObject(v) || Object.entries(x.properties as Schema).every(([n, p]) => !(n in v) || at(p, v[n]));
        case 'additionalProperties': return !isObject(v) || Object.keys(v).every(n => n in (x.properties as Schema ?? {}) || at(x.additionalProperties, v[n]));
        case 'allOf': return all(k).every(p => at(p, v));
        case 'anyOf': return all(k).some(p => at(p, v));
        case 'oneOf': return all(k).filter(p => at(p, v)).length === 1;
        case 'not': return !at(x.not, v);
        case 'if': { const side = at(x.if, v) ? 'then' : 'else'; return !(side in x) || at(x[side], v); }
        case 'then': case 'else': return true;
        default: throw new Error(`"${k}" is not known here`);
      }
    });
  };
  return at(root, value);
}
