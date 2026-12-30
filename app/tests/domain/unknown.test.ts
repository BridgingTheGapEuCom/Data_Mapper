// What is not known in a schema or a mapping file: the checker, the JSON Schemas and the application agree on it.
import { registerSchema, unregisterSchema, validate, type SchemaObject } from '@hyperjump/json-schema/draft-2020-12';
import { readFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vitest';
import { unknownIn } from '../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { exampleFiles, root } from './examples';

const at = (k: string) => `https://unknown.test/${k}`, kinds = ['udm', 'bmdl'] as const;
for (const k of kinds) registerSchema(JSON.parse(readFileSync(`${root}/schemas/${k}-0.2.schema.json`, 'utf8')) as SchemaObject, at(k));
afterAll(() => kinds.forEach(k => unregisterSchema(at(k))));

const rfc = [...readFileSync(`${root}/RFC_UDM_BMDL.md`, 'utf8').matchAll(/<!-- file: (.*?) -->\n```json\n([\s\S]*?)```/g)].map(m => ({ path: m[1]!, text: m[2]! }));
const files = (k: string) => [...exampleFiles(), ...rfc].filter(f => f.path.includes(`.${k}.`)).map(f => JSON.parse(f.text!));

test('nothing is unknown in the examples', () => { for (const k of kinds) for (const f of files(k)) expect(unknownIn(f)).toEqual([]); });

/** Every object and text, once for each sort of place. */
function places(doc: unknown) {
  const out = new Map<string, (string | number)[]>();
  (function visit(x: unknown, path: (string | number)[]) {
    if (x === null || (typeof x !== 'object' && typeof x !== 'string')) return;
    if (!Array.isArray(x)) out.set(`${path.filter(p => typeof p === 'string').join('.')} ${typeof x}`, path);
    if (typeof x === 'object') for (const [k, v] of Object.entries(x)) visit(v, [...path, Array.isArray(x) ? Number(k) : k]);
  })(doc, []);
  return out;
}
test.each(kinds)('a strange member or word is unknown exactly where the JSON Schema of %s refuses it', async k => {
  const seen = new Set<string>(), differ: string[] = [];
  let refused = 0;
  for (const doc of files(k)) for (const [sort, path] of places(doc)) {
    // A pattern is wrong and not unknown, and these inputs have names of their own.
    if (seen.has(sort) || /pattern string$|(use|transform|let)\.inputs object$/.test(sort)) continue;
    seen.add(sort);
    const copy = structuredClone(doc);
    let parent = copy;
    for (const p of path.slice(0, -1)) parent = parent[p];
    const x = path.length ? parent[path.at(-1)!] : copy;
    if (typeof x === 'string') parent[path.at(-1)!] = 'zzz'; else x.zzz = 'zzz';
    const fits = (await validate(at(k), copy)).valid, unknown = unknownIn(copy).length > 0;
    if (!fits) refused++;
    if (fits === unknown) differ.push(`${fits ? 'only the checker' : 'only the schema'}: ${sort}`);
  }
  expect(refused).toBeGreaterThan(15);
  expect(differ).toEqual([]);
}, 60_000);
