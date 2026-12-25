import { isObject } from './read';
import { Blocked } from './report';

// What the drafts of JSON Schema have in common, and where they differ.

export type Draft = 4 | 6 | 7 | 2019 | 2020;
export const drafts: { value: string; label: string; draft: Draft }[] = [
  { value: '2020', label: 'Draft 2020-12', draft: 2020 }, { value: '2019', label: 'Draft 2019-09', draft: 2019 },
  { value: '7', label: 'Draft 7', draft: 7 }, { value: '6', label: 'Draft 6', draft: 6 }, { value: '4', label: 'Draft 4', draft: 4 },
];
/** The draft that a file says it uses. Nothing if it does not say. */
export function draftOf(value: unknown): Draft | undefined {
  const uri = isObject(value) ? value.$schema : undefined;
  if (uri === undefined) return undefined;
  const found = typeof uri === 'string' && /^https?:\/\/json-schema\.org\/(?:draft-0([467])|draft\/(2019-09|2020-12))\/schema#?$/.exec(uri);
  if (!found) throw new Blocked('draft', `"$schema" is ${JSON.stringify(uri)}. Drafts 4, 6, 7, 2019-09 and 2020-12 can be read.`);
  return Number(found[1] ?? found[2].slice(0, 4)) as Draft;
}

export const LISTS = ['$defs', 'definitions'];
/** Says something about the file or for a reader, and nothing about a message. */
export const REMARKS = ['title', '$comment', 'examples', 'example', 'deprecated', 'contentMediaType', 'contentSchema', '$vocabulary'];
export const ADDRESS = ['$schema', '$id', 'id', '$anchor'];
/** The first and the last draft that knows a keyword. A validator ignores it in another one. */
const KNOWN: Record<string, [Draft, Draft?]> = {
  const: [6], contains: [6], propertyNames: [6], examples: [6], if: [7], then: [7], else: [7], readOnly: [7], writeOnly: [7], contentEncoding: [7], contentMediaType: [7],
  dependentRequired: [2019], dependentSchemas: [2019], minContains: [2019], maxContains: [2019], unevaluatedProperties: [2019], unevaluatedItems: [2019], deprecated: [2019], $anchor: [2019], $recursiveRef: [2019, 2019],
  prefixItems: [2020], $dynamicRef: [2020], $dynamicAnchor: [2020], additionalItems: [4, 2019], dependencies: [4, 7],
};
export const means = (key: string, draft: Draft) => { const k = Object.hasOwn(KNOWN, key) ? KNOWN[key] : undefined; return !k || (draft >= k[0] && draft <= (k[1] ?? 2020)); };

/** Properties whose names are free, and values that are no schemas. */
const MAPS = ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas', 'dependencies'], DATA = ['enum', 'const', 'default', 'examples', 'example'];
export type Kind = 'string' | 'integer' | 'decimal' | 'boolean' | 'object' | 'array';
/** The keywords that only say something about one kind of value. */
export const ABOUT: Record<string, Kind> = {
  minLength: 'string', maxLength: 'string', pattern: 'string', format: 'string', contentEncoding: 'string', minimum: 'decimal', maximum: 'decimal', exclusiveMinimum: 'decimal', exclusiveMaximum: 'decimal', multipleOf: 'decimal',
  properties: 'object', required: 'object', additionalProperties: 'object', patternProperties: 'object', propertyNames: 'object', minProperties: 'object', maxProperties: 'object', dependencies: 'object', dependentRequired: 'object', dependentSchemas: 'object', unevaluatedProperties: 'object',
  items: 'array', prefixItems: 'array', additionalItems: 'array', minItems: 'array', maxItems: 'array', uniqueItems: 'array', contains: 'array', minContains: 'array', maxContains: 'array', unevaluatedItems: 'array',
};
export const CANNOT = ['multipleOf', 'uniqueItems', 'not', 'if', 'then', 'else', 'contains', 'minContains', 'maxContains', 'dependencies', 'dependentRequired', 'dependentSchemas', 'patternProperties', 'propertyNames', 'minProperties', 'maxProperties', 'unevaluatedItems', 'readOnly', 'writeOnly'];
export const RULES = new Set([...Object.keys(ABOUT).filter(k => k !== 'format'), ...CANNOT.filter(k => !/^(read|write)Only$/.test(k)), 'type', 'enum', 'const', 'allOf', 'oneOf', 'anyOf', '$ref', '$dynamicRef', '$recursiveRef']);
/** Says something about a message. */
export const says = (s: Record<string, unknown>) => Object.keys(s).some(k => RULES.has(k));

/** Says that a file means the same in every draft. */
export function sameInAll(value: unknown): boolean {
  let same = true;
  visit(value, s => {
    if (Object.keys(s).some(k => Object.hasOwn(KNOWN, k) && !REMARKS.includes(k) && !ADDRESS.includes(k)) || 'exclusiveMinimum' in s || 'exclusiveMaximum' in s || Array.isArray(s.items) || (typeof s.$ref === 'string' && Object.keys(s).some(k => k !== '$ref' && RULES.has(k)))) same = false;
  });
  return same;
}
/** Visits every object that can be a schema, also in files that have another structure around them. */
export function visit(value: unknown, see: (schema: Record<string, unknown>, pointer: string[]) => void) {
  const open: { x: unknown; named: boolean; at: string[] }[] = [{ x: value, named: false, at: [] }];
  for (let o = open.pop(); o; o = open.pop()) {
    if (typeof o.x !== 'object' || o.x === null) continue;
    if (isObject(o.x) && !o.named) see(o.x, o.at);
    for (const [k, v] of Object.entries(o.x)) if (typeof v === 'object' && v !== null && (o.named || !DATA.includes(k))) open.push({ x: v, named: !o.named && isObject(v) && MAPS.includes(k), at: [...o.at, k] });
  }
}
