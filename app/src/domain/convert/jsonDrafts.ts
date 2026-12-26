import { isObject, step } from './read';
import { Blocked } from './report';
import type { Area, Reference } from './sources';

// What the drafts of JSON Schema have in common, and where they differ.

/** 2 and 3 are OpenAPI 2.0 and 3.0, which have a JSON Schema of their own, close to draft 4. OpenAPI 3.1 uses draft 2020-12. */
export type Draft = 2 | 3 | 4 | 6 | 7 | 2019 | 2020;
export const drafts: { value: string; label: string; draft: Draft }[] = [
  { value: '2020', label: 'Draft 2020-12', draft: 2020 }, { value: '2019', label: 'Draft 2019-09', draft: 2019 },
  { value: '7', label: 'Draft 7', draft: 7 }, { value: '6', label: 'Draft 6', draft: 6 }, { value: '4', label: 'Draft 4', draft: 4 },
];
/** The draft that a file says it uses. Nothing if it does not say. */
export function draftOf(value: unknown): Draft | undefined {
  const uri = isObject(value) ? value.$schema : undefined;
  if (uri === undefined) return undefined;
  if (typeof uri === 'string' && /^https:\/\/spec\.openapis\.org\/oas\/3\.1\/dialect\//.test(uri)) return 2020;
  // The address without a version meant the newest one, which was another one each year. So it is asked.
  if (typeof uri === 'string' && /^https?:\/\/json-schema\.org\/schema#?$/.test(uri)) return undefined;
  const found = typeof uri === 'string' && /^https?:\/\/json-schema\.org\/(?:draft-0([467])|draft\/(2019-09|2020-12))\/schema#?$/.exec(uri);
  if (!found) throw new Blocked('draft', `"$schema" is ${JSON.stringify(uri)}. Drafts 4, 6, 7, 2019-09 and 2020-12 can be read.`);
  return Number(found[1] ?? found[2].slice(0, 4)) as Draft;
}

export const LISTS = ['$defs', 'definitions'];
/** Says something about the file or for a reader, and nothing about a message. */
export const REMARKS = ['title', '$comment', 'examples', 'example', 'deprecated', 'contentMediaType', 'contentSchema', '$vocabulary'];
export const ADDRESS = ['$schema', '$id', 'id', '$anchor'];
/** Give a place a name, so that a reference finds it. */
export const NAMES = ['$anchor', '$dynamicAnchor', '$recursiveAnchor'];
export const REFERENCES = ['$ref', '$dynamicRef', '$recursiveRef'];
/** The first and the last draft that knows a keyword. A validator ignores it in another one. */
const KNOWN: Record<string, [Draft, Draft?]> = {
  const: [6], contains: [6], propertyNames: [6], examples: [6], if: [7], then: [7], else: [7], readOnly: [7], writeOnly: [7], contentEncoding: [7], contentMediaType: [7],
  dependentRequired: [2019], dependentSchemas: [2019], minContains: [2019], maxContains: [2019], unevaluatedProperties: [2019], unevaluatedItems: [2019], deprecated: [2019], $anchor: [2019], $recursiveAnchor: [2019, 2019], $recursiveRef: [2019, 2019],
  prefixItems: [2020], $dynamicRef: [2020], $dynamicAnchor: [2020], additionalItems: [4, 2019], dependencies: [4, 7],
};
/** What OpenAPI 2.0 and 3.0 have and draft 4 has not, and the other way round. */
const OPENAPI: Record<string, Draft[]> = { readOnly: [2, 3], writeOnly: [3], deprecated: [3], nullable: [3], oneOf: [3], anyOf: [3], not: [3], patternProperties: [], additionalItems: [], dependencies: [] };
export const means = (key: string, draft: Draft) => { if (draft < 4 && Object.hasOwn(OPENAPI, key)) return OPENAPI[key].includes(draft); const k = Object.hasOwn(KNOWN, key) ? KNOWN[key] : undefined; return !k || (draft >= k[0] && draft <= (k[1] ?? 2020)); };

/** Properties whose names are free. */
export const SCHEMA_MAPS = ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas', 'dependencies'];
/** Values that are no schemas. */
export const DATA = ['enum', 'const', 'default', 'examples', 'example'];
/** In an OpenAPI file, these have free names too. A response can be called "default". */
export const OPENAPI_MAPS = [...SCHEMA_MAPS, 'schemas', 'responses', 'parameters', 'requestBodies', 'headers', 'paths', 'pathItems', 'content', 'callbacks', 'links', 'webhooks', 'securitySchemes', 'securityDefinitions', 'encoding'];
export type Kind = 'string' | 'integer' | 'decimal' | 'boolean' | 'object' | 'array';
/** The keywords that only say something about one kind of value. */
export const ABOUT: Record<string, Kind> = {
  minLength: 'string', maxLength: 'string', pattern: 'string', format: 'string', contentEncoding: 'string', minimum: 'decimal', maximum: 'decimal', exclusiveMinimum: 'decimal', exclusiveMaximum: 'decimal', multipleOf: 'decimal',
  properties: 'object', required: 'object', additionalProperties: 'object', patternProperties: 'object', propertyNames: 'object', minProperties: 'object', maxProperties: 'object', dependencies: 'object', dependentRequired: 'object', dependentSchemas: 'object', unevaluatedProperties: 'object',
  items: 'array', prefixItems: 'array', additionalItems: 'array', minItems: 'array', maxItems: 'array', uniqueItems: 'array', contains: 'array', minContains: 'array', maxContains: 'array', unevaluatedItems: 'array',
};
export const CANNOT = ['multipleOf', 'uniqueItems', 'not', 'if', 'then', 'else', 'contains', 'minContains', 'maxContains', 'dependencies', 'dependentRequired', 'dependentSchemas', 'patternProperties', 'propertyNames', 'minProperties', 'maxProperties', 'unevaluatedItems', 'readOnly', 'writeOnly'];
export const RULES = new Set([...Object.keys(ABOUT).filter(k => k !== 'format'), ...CANNOT.filter(k => !/^(read|write)Only$/.test(k)), 'type', 'enum', 'const', 'allOf', 'oneOf', 'anyOf', '$ref', '$dynamicRef', '$recursiveRef']);
const WORDS = new Set([...RULES, ...Object.keys(ABOUT), ...CANNOT, ...LISTS, ...REMARKS, ...ADDRESS, ...NAMES, ...Object.keys(KNOWN), 'default', 'description', 'nullable']), LOWER = new Set([...WORDS].map(w => w.toLowerCase()));
/** A word that JSON Schema does not have. A validator ignores it. One that is only written in another way was meant as a rule, and OpenAPI 2.0 and 3.0 do not allow other words. */
export const ignored = (key: string, draft: Draft) => draft >= 4 && !LOWER.has(key.toLowerCase());
/** Says something about a message. */
export const says = (s: Record<string, unknown>) => Object.keys(s).some(k => RULES.has(k));

/** Says that a file means the same in every draft. */
export function sameInAll(value: unknown): boolean {
  let same = true, addresses = false, refers = false;
  visit(value, (s, at) => {
    const id = at.length ? [s.$id, s.id].find(x => typeof x === 'string') as string | undefined : undefined;
    if (id && !id.startsWith('#')) addresses = true;
    if (typeof s.$ref === 'string') refers = true;
    if (NAMES.some(k => Object.hasOwn(s, k)) || (id && /^#[^/]/.test(id))) same = false;
    if (Object.keys(s).some(k => Object.hasOwn(KNOWN, k) && !REMARKS.includes(k) && !ADDRESS.includes(k)) || 'exclusiveMinimum' in s || 'exclusiveMaximum' in s || Array.isArray(s.items) || (typeof s.$ref === 'string' && Object.keys(s).some(k => k !== '$ref' && RULES.has(k)))) same = false;
  });
  return same && !(addresses && refers);
}
/** Visits every object that can be a schema, also in files that have another structure around them. */
export function visit(value: unknown, see: (schema: Record<string, unknown>, pointer: string[]) => void, maps = SCHEMA_MAPS) {
  const open: { x: unknown; named: boolean; at: string[] }[] = [{ x: value, named: false, at: [] }];
  for (let o = open.pop(); o; o = open.pop()) {
    if (typeof o.x !== 'object' || o.x === null) continue;
    if (isObject(o.x) && !o.named) see(o.x, o.at);
    for (const [k, v] of Object.entries(o.x)) if (typeof v === 'object' && v !== null && (o.named || !DATA.includes(k))) open.push({ x: v, named: !o.named && isObject(v) && maps.includes(k), at: [...o.at, k] });
  }
}

export function references(value: unknown, maps = SCHEMA_MAPS): Reference[] {
  const all: Reference[] = [];
  visit(value, (s, at) => { for (const k of REFERENCES) { const reference = s[k]; if (typeof reference === 'string') all.push({ reference, at: at.map(step).join('') }); } }, maps);
  return all;
}

/** The parts of a file that have an address of their own, and the names in them. How both are written depends on the draft. Without one, every way counts. */
export function areas(value: unknown, fallback?: Draft, maps = SCHEMA_MAPS): Area[] {
  const all = new Map<string, Area>();
  visit(value, (s, at) => {
    const root = !at.length, text = (k: string) => typeof s[k] === 'string' ? s[k] as string : undefined;
    if (!root && !['$id', 'id', ...NAMES].some(k => Object.hasOwn(s, k))) return;
    const pointer = at.map(step).join('');
    let around: Area | undefined, unknown: Blocked | undefined;
    for (let p = pointer; p && !around; ) { p = p.slice(0, p.lastIndexOf('/')); around = all.get(p); }
    let draft = around?.draft ?? fallback;
    if (root || text('$id') || text('id')) try { draft = draftOf(s) ?? draft; } catch (e) { if (!(e instanceof Blocked)) throw e; unknown = e; }
    // Beside a reference, the older drafts ignore everything. For the file itself, its address is still the only one that it has.
    const id = root ? text('$id') ?? text('id') : draft && (draft < 4 || (draft <= 7 && '$ref' in s)) ? undefined : draft === 4 ? text('id') : draft ? text('$id') : text('$id') ?? text('id'), [address, ...rest] = (id ?? '').split('#'), name = rest.join('#');
    const area = root || address || !around ? { pointer, ...address && { id: address }, names: new Map<string, string[]>(), moving: new Set<string>(), draft, unknown } : around;
    all.set(area.pointer, area);
    const called = (n: string | undefined) => { if (n && !area.names.get(n)?.includes(pointer)) area.names.set(n, [...area.names.get(n) ?? [], pointer]); };
    if ((!draft || draft <= 7) && !name.startsWith('/')) { let n = name; try { n = decodeURIComponent(name); } catch { /* It stays as it is written. */ } called(n); }
    if (!draft || draft >= 2019) called(text('$anchor'));
    if (!draft || draft === 2020) { const n = text('$dynamicAnchor'); called(n); if (n) area.moving.add(n); }
    if (draft === 2019 && s.$recursiveAnchor === true && pointer === area.pointer) area.moving.add('');
  }, maps);
  return all.size ? [...all.values()] : [{ pointer: '', names: new Map(), moving: new Set(), draft: fallback }];
}
