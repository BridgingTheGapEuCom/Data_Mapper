import { describe, expect, test } from 'vitest';
import { api, asText, ref, valid, type Json } from './apis';
import { judge } from './random';
import { agreed, bytes, imported, textOf, type Udm } from './updating';

// A reference that can be null afterwards: an independent validator has to accept exactly the messages of before, and null.
// 3.0 has no null of its own, so this is where a wrong form would be easy to write and hard to notice.

const text = { type: 'string' }, object = (properties: Json, required?: string[]): Json => ({ type: 'object', properties, ...required && { required } });
const VALUES = [null, '', 'a', 'abc', 0, 1, 1.5, true, [], ['a'], [1], [null], {}, { x: 'a' }, { x: 1 }, { x: null }, { x: 'a', y: 'b' }, { zz: 'a' }, { x: { x: {} } }, { x: { x: 1 } }];
const fields = (u: Udm) => { u.field('O/f').nullable = true; };

describe.each(['3.0', '3.1'] as const)('null of a reference in %s', v => {
  const B: Record<string, Json> = {
    text, short: { type: 'string', maxLength: 2 }, values: { type: 'string', enum: ['a'] }, number: { type: 'integer', minimum: 1 }, object: object({ x: text }, ['x']), closed: { ...object({ x: text }), additionalProperties: false }, list: { type: 'array', items: text, minItems: 1 },
    all: { allOf: [ref(v, 'X'), object({ y: text }, ['y'])] }, one: { oneOf: [text, { type: 'integer' }] }, itself: object({ x: ref(v, 'B') }), other: ref(v, 'X'), without: { type: 'string', not: { enum: ['a'] } }, loose: { maxLength: 2 },
  };
  const to = ref(v, 'B'), holders: Record<string, [Json, (u: Udm) => void, (x: unknown) => unknown]> = {
    field: [object({ f: to }), fields, f => ({ f })], required: [object({ f: to }, ['f']), fields, f => ({ f })], entries: [object({ f: { type: 'array', items: to } }), u => { const t = u.field('O/f').type as { ref?: { definition: string } }, d = t.ref ? u.all.find(d => d.id === t.ref!.definition)!.type : t; (d as { array: { nullableItems?: boolean } }).array.nullableItems = true; }, f => ({ f: [f] })],
    names: [{ type: 'object', additionalProperties: to }, u => { u.free(u.named('O'))!.value.nullable = true; }, f => ({ f })], 'any of': [object({ f: { anyOf: [to, { type: 'boolean' }] } }), fields, f => ({ f })], 'one of': [object({ f: { oneOf: [to, { type: 'boolean' }] } }), fields, f => ({ f })],
  };
  const start = (o: Json, b: Json) => api(v, {}, { O: o, B: b, X: object({ x: text }, ['x']) });
  test.each(Object.keys(holders).flatMap(h => Object.keys(B).map(b => [h, b] as const)))('%s: %s', async (h, b) => {
    const [holder, change, put] = holders[h], was = start(holder, B[b]), { answer: a } = await agreed((await imported([{ path: 'a.json', bytes: bytes(asText(was, false)) }]))!, change, true);
    // Null would fit two alternatives, and "oneOf" forbids this.
    if (h === 'one of' && b === 'loose') { expect([a.files, a.rows.every(r => r.reasons.length > 0)]).toEqual([undefined, true]); return; }
    const now = JSON.parse(textOf(a.files![0].bytes)) as Json, messages = VALUES.map(put), [before, after] = [await judge(was, messages, '#/components/schemas/O'), await judge(now, messages, '#/components/schemas/O')];
    expect(await valid(now)).toBe(true);
    expect(after).toEqual(before.map((ok, i) => ok || VALUES[i] === null));
    expect(now.components.schemas.B).toEqual(B[b]);
  });
});

test('what 3.0 ignored beside a reference does not begin to count', async () => {
  const at = async (more: Json) => agreed((await imported([{ path: 'a.json', bytes: bytes(asText(api('3.0', {}, { O: object({ f: { ...ref('3.0', 'B'), ...more } }), B: text }), false)) }]))!, fields);
  for (const more of [{ maxLength: 1 }, { type: 'object' }, { enum: ['q'] }]) expect((await at(more)).answer.rows[0].reasons[0].text).toMatch(/have no effect/);
  const now = JSON.parse(textOf((await at({ nullable: true })).answer.files![0].bytes)) as Json;
  expect(await judge(now, [{ f: null }, { f: 'a' }, { f: 1 }], '#/components/schemas/O')).toEqual([true, true, false]);
});
