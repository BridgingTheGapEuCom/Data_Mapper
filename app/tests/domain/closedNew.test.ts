import { describe, expect, test } from 'vitest';
import { resolved } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import type { Type } from '../../src/domain/formats';
import { ALL, answer, ref, type Json } from './apis';
import { judge } from './random';
import { bytes, imported, textOf, update, type Udm } from './updating';

// A new object allows other fields or not, as the object around it does in the original.

const T = { type: 'string' }, SHUT = 'The object around it allows no other fields in the original, so a new object here does not allow them either';
const closed = (properties: object, more: object = {}) => ({ type: 'object', properties, additionalProperties: false, ...more }), open = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more });
const schema = (root: object, more: object = {}) => ({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', ...root, ...more });
let n = 0;
const field = (name: string, type: Type) => ({ id: `el_x${++n}`, name, role: 'property' as const, required: false, nullable: false, type });
/** A new object without a name, with the field "city" and maybe others. */
const place = (u: Udm, ...more: ReturnType<typeof field>[]) => u.define({ type: { object: { elements: [field('city', { builtin: 'string' }), ...more] } } });
async function changed(s: object, change: (u: Udm) => void, confirm = false) {
  const i = await imported([{ path: 'a.json', bytes: bytes(JSON.stringify(s, null, 2)) }]), first = await update(i!, change), asked = confirm && first.answer.rows.find(r => r.options?.length), o = asked && asked.options!.find(o => o.choice === 'for-all');
  const a = asked && o ? await updateOriginal({ ...i!, ...resolved(first.udm.doc, i!.companion, asked.id, { ...o, choice: 'for-all' })! }) : first.answer;
  expect([a.problem, a.rows.filter(r => r.state !== 'updated').flatMap(r => r.reasons.map(x => x.text))]).toEqual([undefined, []]);
  return { now: JSON.parse(textOf(a.files![0].bytes)) as Json, notes: a.rows.map(r => r.notes.filter(x => x === SHUT).length) };
}

describe('a new object in the original', () => {
  test.each<[string, object, (u: Udm) => void, (now: Json) => unknown, object, number]>([
    ['in a closed object', schema(closed({ a: T })), u => u.add('Order', 'ship', place(u)), s => s.properties.ship, closed({ city: T }), 1],
    ['in an open object', schema(open({ a: T })), u => u.add('Order', 'ship', place(u)), s => s.properties.ship, open({ city: T }), 0],
    ['where the original says that others are allowed', schema(open({ a: T }, { additionalProperties: true })), u => u.add('Order', 'ship', place(u)), s => s.properties.ship, open({ city: T }), 0],
    ['with "unevaluatedProperties"', schema(open({ a: T }, { unevaluatedProperties: false })), u => u.add('Order', 'ship', place(u)), s => s.properties.ship, closed({ city: T }), 1],
    ['the nearest object counts, closed in open', schema(open({ in: closed({ a: T }) })), u => u.add('Order/in', 'ship', place(u)), s => s.properties.in.properties.ship, closed({ city: T }), 1],
    ['the nearest object counts, open in closed', schema(closed({ in: open({ a: T }) })), u => u.add('Order/in', 'ship', place(u)), s => s.properties.in.properties.ship, open({ city: T }), 0],
    ['where only names with a pattern are allowed too', schema(closed({ a: T }, { patternProperties: { '^x-': T } })), u => u.add('Order', 'ship', place(u)), s => s.properties.ship, closed({ city: T }), 1],
    ['in the values of any names', schema(open({ a: T }, { additionalProperties: closed({ b: T }) })), u => u.object(u.behind(u.free(u.named('Order'))!.value.type)).elements.push(field('ship', place(u))), s => s.additionalProperties.properties.ship, closed({ city: T }), 1],
    ['in one of several kinds', schema(open({ k: { oneOf: [closed({ b: T }, { title: 'B' }), { type: 'string' }] } })), u => u.object(u.all.find(d => 'object' in d.type && d.type.object.elements.some(e => e.name === 'b'))!).elements.push(field('ship', place(u))), s => s.properties.k.oneOf[0].properties.ship, closed({ city: T }), 1],
    ['in the closed entries of a list', schema(open({ l: { type: 'array', items: closed({ a: T }) } })), u => u.add('Order/l', 'ship', place(u)), s => s.properties.l.items.properties.ship, closed({ city: T }), 1],
    ['a new object inside of a new one', schema(closed({ a: T })), u => u.add('Order', 'ship', place(u, field('geo', place(u)))), s => s.properties.ship, closed({ city: T, geo: closed({ city: T }) }), 1],
    ['a list of new objects', schema(closed({ a: T })), u => u.add('Order', 'ship', u.define({ type: { array: { items: place(u) } } })), s => s.properties.ship, { type: 'array', items: closed({ city: T }) }, 1],
    ['a field that becomes an object', schema(closed({ a: T })), u => { u.field('Order/a').type = place(u); }, s => s.properties.a, closed({ city: T }), 1],
    ['a new object with any names', schema(closed({ a: T })), u => { const t = place(u); u.behind(t).type = { object: { elements: [], entries: { id: 'el_f', key: { id: 'el_k', type: { builtin: 'string' } }, value: { id: 'el_v', type: { builtin: 'string' }, nullable: false } } } }; u.add('Order', 'ship', t); }, s => s.properties.ship, { type: 'object', properties: {}, additionalProperties: T }, 0],
  ])('%s', async (_, s, change, of, want, notes) => {
    const r = await changed(s, change);
    expect(of(r.now)).toEqual(want);
    expect(r.notes.reduce((a, b) => a + b, 0)).toBe(notes);
  });

  // A definition holds for all its uses, so all of them have to agree.
  const named = (u: Udm) => { const t = place(u); u.behind(t).name = 'Place'; return t; };
  test.each<[string, object, (u: Udm) => void, boolean]>([
    ['used in closed objects', schema(closed({ a: T, in: closed({ b: T }) })), u => { const t = named(u); u.add('Order', 'x', t); u.add('Order/in', 'y', t); }, true],
    ['used in a closed and in an open object', schema(closed({ a: T, in: open({ b: T }) })), u => { const t = named(u); u.add('Order', 'x', t); u.add('Order/in', 'y', t); }, false],
    ['that contains itself', schema(closed({ a: T })), u => { const t = named(u); u.add('Order', 'x', t); u.object(u.behind(t)).elements.push(field('next', t)); }, true],
    ['that nothing uses', schema(closed({ a: T })), u => { named(u); }, false],
  ])('a new definition %s', async (_, s, change, shut) => {
    const r = await changed(s, change);
    expect(r.now.$defs.Place.additionalProperties).toBe(shut ? false : undefined);
    expect(r.notes.reduce((a, b) => a + b, 0)).toBe(shut ? 1 : 0);
  });

  test('a validator of its own sees the difference, and old messages keep their answer', async () => {
    const s = schema(closed({ a: T })), { now } = await changed(s, u => u.add('Order', 'ship', place(u))), old = [{}, { a: 'x' }, { a: 1 }, { b: 1 }];
    expect(await judge(now, old)).toEqual(await judge(s, old));
    expect(await judge(now, [{ ship: { city: 'x' } }, { ship: {} }, { ship: { city: 'x', other: 1 } }])).toEqual([true, true, false]);
  });

  test.each(ALL)('in OpenAPI %s', async v => {
    const api = { ...v === '2.0' ? { swagger: '2.0' } : { openapi: v === '3.0' ? '3.0.3' : '3.1.0' }, info: { title: 'Shop', version: '1' }, paths: { '/o': { get: { responses: { 200: answer(v, ref(v, 'Order')) } } } }, ...v === '2.0' ? { definitions: { Order: closed({ a: T }) } } : { components: { schemas: { Order: closed({ a: T }) } } } };
    const r = await changed(api, u => u.add('Order', 'ship', place(u)), true);
    expect((v === '2.0' ? r.now.definitions : r.now.components.schemas).Order.properties.ship).toEqual(closed({ city: T }));
    expect(r.notes).toEqual([1]);
  });
});
