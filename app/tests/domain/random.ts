import type { Definition, Element, Entries, Type } from '../../src/domain/formats';
import { registerSchema, unregisterSchema, validate, type SchemaObject } from '@hyperjump/json-schema/draft-2020-12';
import '@hyperjump/json-schema/draft-2019-09';
import '@hyperjump/json-schema/draft-07';
import '@hyperjump/json-schema/draft-06';
import '@hyperjump/json-schema/draft-04';
import '@hyperjump/json-schema/openapi-3-0';
import '@hyperjump/json-schema/openapi-3-1';

// Random schemas and messages, the same ones in every run, and a validator that shares no code with the application.

export class Random {
  constructor(private seed: number) {}
  next() { this.seed = (this.seed + 0x6D2B79F5) | 0; let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  below(n: number) { return Math.floor(this.next() * n); }
  one<T>(list: readonly T[]): T { return list[this.below(list.length)]; }
  chance(p: number) { return this.next() < p; }
  some<T>(list: readonly T[], p = 0.5): T[] { return list.filter(() => this.chance(p)); }
}

let count = 0;
/** Says of each message if a schema allows it. */
export async function judge(schema: unknown, messages: unknown[], ref = ''): Promise<boolean[]> {
  const own = schema as { $id?: string; id?: string }, id = own?.$id ?? own?.id ?? `https://random.test/${++count}.json`;
  const api = (schema as { openapi?: string })?.openapi;
  registerSchema(schema as SchemaObject, id, api && (api.startsWith('3.0') ? 'https://spec.openapis.org/oas/3.0/schema' : 'https://spec.openapis.org/oas/3.1/schema-base'));
  try { const check = await validate(`${id}${ref}`); return messages.map(m => check(m as never).valid); } finally { unregisterSchema(id); }
}

const NAMES = ['a', 'b', 'c', 'd'], STRINGS = ['', 'x', 'A1', 'AB', 'ABCD', 'x-AB-x', '2026-01-01'], NUMBERS = [-1, 0, 0.5, 1, 1.5, 2, 3, 10];
export function message(r: Random, depth = 0): unknown {
  const k = r.below(depth > 2 ? 5 : 11);
  if (k === 0) return null;
  if (k === 1) return r.chance(0.5);
  if (k === 2) return r.one(NUMBERS);
  if (k < 5) return r.one(STRINGS);
  if (k < 7) return Array.from({ length: r.below(4) }, () => message(r, depth + 1));
  return Object.fromEntries(r.some(NAMES, 0.6).map(n => [n, message(r, depth + 1)]));
}
/** A message that is close to what the schema wants, so that not all of them are refused at once. */
export function near(r: Random, schema: unknown, root: Record<string, unknown>, depth = 0): unknown {
  if (typeof schema !== 'object' || schema === null || r.chance(0.08) || depth > 5) return message(r, depth);
  const s = schema as Record<string, unknown>, all = (k: string) => Array.isArray(s[k]) ? s[k] as unknown[] : [];
  if (typeof s.$ref === 'string') return near(r, s.$ref.split('/').slice(1).reduce<unknown>((x, k) => (x as Record<string, unknown>)?.[k], root), root, depth + 1);
  if ('const' in s) return s.const;
  if (all('enum').length) return r.one(all('enum'));
  const parts = [...all('allOf'), ...['oneOf', 'anyOf'].flatMap(k => all(k).length ? [r.one(all(k))] : [])], from = parts.map(p => near(r, p, root, depth + 1));
  const type = r.one([s.type].flat()) ?? (s.properties ? 'object' : s.items ? 'array' : undefined);
  if (type === 'object' || from.some(f => typeof f === 'object' && f && !Array.isArray(f))) {
    const own = Object.entries((s.properties ?? {}) as object).filter(([k]) => all('required').includes(k) || r.chance(0.5)).map(([k, v]) => [k, near(r, v, root, depth + 1)]);
    const known = (s.properties ?? {}) as object, rules = [...Object.entries((s.patternProperties ?? {}) as object), ...typeof s.additionalProperties === 'object' ? [['', s.additionalProperties] as const] : []];
    const free = r.some([...NAMES, 'zz'], rules.length ? 0.5 : 0).filter(n => !Object.hasOwn(known, n)).flatMap(n => { const hit = rules.find(([p]) => new RegExp(p).test(n)); return hit ? [[n, near(r, hit[1], root, depth + 1)]] : []; });
    return Object.assign({}, ...from.filter(f => typeof f === 'object'), Object.fromEntries([...own, ...free]));
  }
  if (type === 'array') { const n = Math.max(0, Number(s.minItems ?? 0) + r.below(3) - (r.chance(0.2) ? 1 : 0)); return Array.from({ length: n }, () => near(r, s.items, root, depth + 1)); }
  if (from.length && type === undefined) return from[0];
  if (type === 'null') return null;
  if (type === 'boolean') return r.chance(0.5);
  if (type === 'integer') return r.one(NUMBERS.filter(Number.isInteger));
  if (type === 'number') return r.one(NUMBERS);
  if (type === 'string') return r.one(STRINGS);
  return message(r, depth);
}

/** A schema of draft 2020-12 with everything that the import knows. */
export function randomSchema(r: Random): Record<string, unknown> {
  const some = (o: Record<string, () => unknown>, p = 0.25) => Object.fromEntries(Object.entries(o).filter(() => r.chance(p)).map(([k, v]) => [k, v()]));
  const text = () => ({ type: 'string', ...some({ minLength: () => r.below(3), maxLength: () => 1 + r.below(4), pattern: () => r.one(['^[A-Z]{2}$', '[A-Z]{2}', '^A', 'B$', '^x|B$', '^(?:x|AB)$', '\\d', '^$']), format: () => r.one(['date', 'email', 'uuid']) }) });
  const amount = () => ({ type: r.one(['integer', 'number']), ...some({ minimum: () => r.one(NUMBERS), maximum: () => r.one(NUMBERS), exclusiveMinimum: () => r.one(NUMBERS), exclusiveMaximum: () => r.one(NUMBERS), multipleOf: () => r.one([2, 0.01, 0.5, 1, 0.1]) }, 0.2) });
  const values = () => r.one([{ enum: ['x', 'AB'] }, { enum: ['x', 1, null] }, { type: 'string', enum: ['x', 'A1', null] }, { const: 'x' }, { type: ['string', 'null'], enum: ['AB', null] }, { enum: [1, 2, 3] }, { oneOf: [{ const: 'x' }, { const: 'AB' }] }]);
  const simple = () => r.one([text, amount, values, text, amount, () => ({ type: 'boolean' }), () => ({ type: r.one([['string', 'null'], ['integer', 'number'], ['string', 'integer'], ['string', 'number', 'boolean', 'object', 'array']]) }), () => ({}), () => true, () => ({ [r.one(['oneOf', 'anyOf'])]: r.one([[text(), amount()], [{ type: 'boolean' }, { type: 'array', items: { type: ['integer', 'null'] } }], [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/C' }], [text(), { $ref: '#/$defs/A' }, { type: 'null' }], [text(), text(), amount()]]) }), () => ({ type: ['string', 'integer'], ...some({ maxLength: () => 2, minimum: () => 1, multipleOf: () => 2 }) })])();
  const object = (d: number): Record<string, unknown> => {
    const names = r.some(NAMES, 0.7), n = Object.fromEntries(names.map(k => [k, any(d + 1)]));
    return { ...r.chance(0.92) && { type: r.chance(0.85) ? 'object' : ['object', 'null'] }, properties: n, ...some({ required: () => r.some(r.chance(0.9) ? names : NAMES, 0.4), additionalProperties: () => r.one([true, false, {}, { type: 'string' }, any(d + 1)]), minProperties: () => 1 }), ...r.chance(0.15) && { patternProperties: Object.fromEntries(r.some(['^a', '^[cd]$', 'z', '^b$'], 0.4).map(p => [p, any(d + 1)])) }, ...r.chance(0.05) && { propertyNames: r.one([{ maxLength: 1 }, { pattern: '^[a-c]$' }, { enum: ['a', 'b', 'zz'] }]) } };
  };
  const list = (d: number) => ({ type: r.chance(0.9) ? 'array' : ['array', 'null'], ...some({ minItems: () => r.below(3), maxItems: () => 1 + r.below(3), uniqueItems: () => r.chance(0.7), prefixItems: () => [simple(), simple()] }, 0.2), ...r.chance(0.85) && { items: any(d + 1) } });
  const groups = (): Record<string, unknown> => {
    const [a, b, c, e] = NAMES, one = (n: string) => ({ required: [n] }), not = (...n: string[]) => ({ not: n.length === 1 ? one(n[0]) : { anyOf: n.map(one) } }), kind = r.one(['oneOf', 'anyOf']);
    return { type: 'object', properties: Object.fromEntries(NAMES.map(n => [n, r.chance(0.8) ? simple() : any(2)])), ...r.chance(0.2) && { required: [r.one(NAMES)] }, [kind]: r.one([
      [one(a), one(b)], [one(a), one(b), one(c)], [one(a), one(b), not(a, b)], [{ required: [a, b] }, one(c)], [{ required: [a, b], ...not(c) }, { required: [c], ...not(a, b) }], [{ required: [a], ...not(c) }, { required: [c], ...not(a, b) }],
      [{ anyOf: [one(a), one(b)], ...not(c, e) }, { required: [c], ...not(a, b, e) }, { required: [e], ...not(a, b, c) }], [{ required: [a], ...not(b) }, { required: [b], ...not(a) }, not(a, b)], [{ required: [a], ...not(b) }, not(a)], [one(a), {}], [{ required: [a, b] }, one(b)], [{ anyOf: [one(a), one(b)] }, one(c)],
    ]) };
  };
  const ref = () => ({ $ref: `#/$defs/${r.one(['A', 'B', 'C'])}` });
  const several = (d: number) => {
    const k = r.one(['oneOf', 'anyOf', 'allOf', 'oneOf', 'anyOf']), of = r.one([() => object(d + 1), () => object(d + 1), simple, ref, () => list(d + 1), () => any(d + 1)]), all = Array.from({ length: 1 + r.below(3) }, of);
    return { ...r.chance(0.3) && (k === 'allOf' || r.chance(0.5) ? object(d + 1) : text()), [k]: r.chance(0.25) ? [...all, { type: 'null' }] : all };
  };
  const any = (d: number): unknown => { const s = d > 3 ? simple() : r.one([simple, simple, simple, () => object(d), () => list(d), ref, ref, groups, () => several(d), () => several(d)])(); return typeof s === 'object' && r.chance(0.1) ? { ...s, ...r.one([{ description: 'x' }, { default: 'x' }, { default: 1 }, { title: 'x' }, { not: { type: 'boolean' } }, { minimum: 1 }, { maxLength: 2 }]) } : s; };
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', ...r.one([object, object, groups, several, list, simple] as ((d: number) => Record<string, unknown>)[])(0) as object, $defs: { A: object(1), B: any(1), C: r.chance(0.5) ? groups() : any(1) } };
}

/** A UDM schema with everything that the checker accepts. Its names are its only identity. */
export function randomUdm(r: Random): Definition[] {
  const made: Definition[] = [], names = ['A', 'B/c', 'C ~'];
  let id = 0;
  const TYPES = ['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary', 'any'];
  const own = (more: Omit<Definition, 'id'>): Type => { const d = { id: `def_${++id}`, ...more }; made.push(d); return { ref: { definition: d.id } }; };
  const limits = (b: string) => {
    const text = b === 'string', number = ['integer', 'decimal'].includes(b), all = text ? [['minLength', 1], ['maxLength', 5], ['pattern', r.one(['[A-Z]{2}', 'a|b', '\\d+', '(a|b)c', '^x$'])], ['format', 'uuid']] : number ? [['minimum', 1], ['maximum', 9], ...b === 'decimal' ? [['exclusiveMinimum', r.one([0, 1.5])], ['exclusiveMaximum', 9.5], ['fractionDigits', r.one([0, 2, 8])]] : [], ['format', 'money']] : [], list = r.some(all as [string, unknown][], 0.4).map(([kind, value]) => ({ kind, value }));
    return r.chance(0.2) && (text || number) ? [...list, { kind: 'enum', value: text ? ['x', 'AB'] : [1, 2] }] : list;
  };
  const type = (d: number): Type => {
    const k = r.below(d > 3 ? 5 : 9), b = r.one(TYPES);
    if (k === 8) return union(d);
    if (k < 3) return { builtin: b };
    if (k < 5) { const c = limits(b); return c.length ? own({ type: { builtin: b }, constraints: c }) : { builtin: b }; }
    if (k === 5) return { ref: { definition: r.one(['n0', 'n1', 'n2']) } };
    return k === 6 ? own({ type: { array: { ...((items: Type) => ({ items, ...r.chance(0.3) && !('builtin' in items && items.builtin === 'any') && !('ref' in items && /^n/.test(items.ref.definition)) && { nullableItems: true } }))(type(d + 1)), ...r.chance(0.3) && { minItems: 1 }, ...r.chance(0.3) && { maxItems: 4 }, ...r.chance(0.2) && { uniqueItems: true } } } }) : own({ type: object(d + 1) });
  };
  /** One of several kinds that nobody can mix up, with the names that an import gives them. */
  const union = (d: number): Type => {
    const simple = (b: string, name = b): [string, () => Type] => [name, () => { const c = limits(b); return c.length ? own({ type: { builtin: b }, constraints: c }) : { builtin: b }; }];
    const kinds = r.some<[string, () => Type]>([r.one([simple('string'), simple('date', 'string'), simple('binary', 'string')]), r.one([simple('integer'), simple('decimal', 'number')]), simple('boolean'), ['list', () => own({ type: { array: { items: type(d + 2) } } })], r.one([['A', () => ({ ref: { definition: 'n0' } })], ['object', () => own({ type: object(d + 2) })]])], 0.5);
    if (kinds.length < 2) return { builtin: 'boolean' };
    return own({ type: { union: { kind: r.one(['types', 'oneOf', 'anyOf']), options: kinds.map(([name, make]) => ({ id: `opt_${++id}`, name, type: make() })) } } });
  };
  const object = (d: number): Type => {
    const elements: Element[] = r.some(['a', 'b/c', 'c~', '__proto__', 'e'], 0.7).map(name => {
      const t = type(d), text = 'builtin' in t && t.builtin === 'string';
      return { id: `el_${++id}`, name, role: r.chance(0.9) ? 'property' : 'attribute', required: r.chance(0.4), nullable: r.chance(0.3), type: t, ...r.chance(0.2) && { description: 'about it' }, ...r.chance(0.1) && { sensitive: true }, ...text && r.chance(0.3) && { default: 'x' }, ...r.chance(0.15) && { examples: ['x', 1.5, null] }, ...r.chance(0.1) && { deprecated: true }, ...r.chance(0.15) && { access: r.one(['readOnly', 'writeOnly'] as const) } };
    }), ids = elements.map(e => e.id);
    const options = ids.length < 2 || r.chance(0.6) ? undefined : ids.length > 3 && r.chance(0.5) ? [ids.slice(0, 2), ids.slice(2, 4)] : [[ids[0]], ids.slice(1)];
    const free: Entries | undefined = r.chance(0.7) ? undefined : { id: `el_${++id}`, key: { id: `el_${++id}`, type: r.one([() => ({ builtin: 'string' }), () => own({ type: { builtin: 'string' }, constraints: [{ kind: 'pattern', value: 'z[0-9]*' }] }), () => own({ type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 6 }] })])() }, value: { id: `el_${++id}`, type: type(d + 1), nullable: r.chance(0.3), ...r.chance(0.2) && { description: 'about it' } } };
    return { object: { elements, ...free && { entries: free }, ...options && { composition: [{ kind: 'oneOf', required: r.chance(0.5), options }] } } };
  };
  names.forEach((name, i) => { const b = r.one(TYPES), c = limits(b), more = i === 0 || r.chance(0.5) ? { type: object(0) } : { type: { builtin: b }, ...c.length && { constraints: c } }; made.push({ id: `n${i}`, name, ...r.chance(0.3) && { description: 'a type' }, ...more }); });
  return made;
}
