import path from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { companionText, readCompanion, type Companion } from '../../src/domain/convert/companion';
import { importSchema } from '../../src/domain/convert/convert';
import { resolved, undone, validDecisions, withoutDecision } from '../../src/domain/convert/decide';
import { updateOriginal, type Option } from '../../src/domain/convert/update';
import type { UdmDocument } from '../../src/domain/formats';
import { judge } from './random';
import { bytes, imported, textOf, update, type Imported, type Udm } from './updating';

// What an export must not do without being asked: change what other alternatives mean, lose what only the original knows,
// or decide a conflict. And what it does when it was asked.

const S = 'https://json-schema.org/draft/2020-12/schema', T = { type: 'string' }, N = { type: 'number' };
const order = (properties: object, more: object = {}, $schema = S) => ({ $schema, title: 'Order', type: 'object', properties, ...more });
const from = async (schema: object | string, more: Parameters<typeof imported>[1] = {}, name = typeof schema === 'string' ? 'o.yaml' : 'o.json') => (await imported([{ path: name, bytes: bytes(typeof schema === 'string' ? schema : JSON.stringify(schema, null, 2)) }], more))!;
type Answer = Awaited<ReturnType<typeof updateOriginal>>;
const why = (a: Answer) => [...a.problem ? [a.problem] : [], ...a.rows.flatMap(r => r.reasons.map(x => `${r.state}: ${x.text}`))];
const text = (a: Answer, i = 0) => { expect(why(a)).toEqual([]); return textOf(a.files![i].bytes); }, json = (a: Answer) => JSON.parse(text(a)) as Record<string, any>;
const EXACTLY = /^conflict: Exactly one of several alternatives/;

describe('alternatives', () => {
  const two = (a: object, b: object, k = 'oneOf') => order({}, { properties: undefined, type: undefined, [k]: [{ type: 'object', ...a }, { type: 'object', ...b }] });
  const card = { properties: { kind: { const: 'card' }, number: T }, required: ['kind', 'number'] }, bank = { properties: { kind: { const: 'bank' }, iban: T }, required: ['kind', 'iban'] };
  test('a change in one is written if no message can fit two, before and after', async () => {
    const i = await from(two(card, bank)), { answer } = await update(i, u => { u.limit('Order/iban', 'maxLength', 34); u.field('Order/number').name = 'pan'; });
    expect(json(answer).oneOf).toEqual([{ type: 'object', properties: { kind: { const: 'card' }, pan: T }, required: ['kind', 'pan'] }, { type: 'object', properties: { kind: { const: 'bank' }, iban: { type: 'string', maxLength: 34 } }, required: ['kind', 'iban'] }]);
    expect(answer.rows.flatMap(r => r.notes)).toEqual([]);
  });
  test('without such a field it is a conflict, and never only a remark', async () => {
    const i = await from(two({ properties: { a: T }, required: ['a'] }, { properties: { b: T }, required: ['b'] }));
    for (const change of [(u: Udm) => u.limit('Order/a', 'maxLength', 5), (u: Udm) => { u.field('Order/a').type = { builtin: 'integer' }; }, (u: Udm) => { u.field('Order/a').nullable = true; }]) {
      const { answer } = await update(i, change);
      expect(answer.files).toBeUndefined();
      expect(why(answer)[0]).toMatch(EXACTLY);
      expect(answer.rows[0].reasons[0]).toMatchObject({ file: 'o.json', line: 4 });
    }
    // The same is no question for a name or a description.
    text((await update(i, u => { u.field('Order/a').name = 'z'; u.field('Order/b').description = 'x'; })).answer);
  });
  test('it really is different: a message that was allowed would be refused', async () => {
    const before = two({ properties: { a: { type: 'string', maxLength: 3 } } }, { properties: { a: { type: 'string', minLength: 5 } }, required: ['a'] }), after = structuredClone(before) as any;
    after.oneOf[0].properties.a.maxLength = 9;
    expect(await judge(JSON.parse(JSON.stringify(before)), [{ a: '123456' }])).toEqual([true]);
    expect(await judge(JSON.parse(JSON.stringify(after)), [{ a: '123456' }])).toEqual([false]);
  });
  test('the change must not take away what tells them apart', async () => {
    const i = await from(two(card, bank)), { answer } = await update(i, u => { u.field('Order/kind').required = false; });
    expect(answer.files).toBeUndefined();
    expect(why(answer).length).toBeGreaterThan(0);
  });
  test('the same change in all of them, and values of different types', async () => {
    text((await update(await from(two({ properties: { id: T, a: T } }, { properties: { id: T, b: T } })), u => u.limit('Order/id', 'maxLength', 5))).answer);
    expect(json((await update(await from(order({ a: { oneOf: [{ type: 'string', maxLength: 5 }, { type: 'null' }] } })), u => u.limit('Order/a', 'maxLength', 9))).answer).properties.a).toEqual({ oneOf: [{ type: 'string', maxLength: 9 }, { type: 'null' }] });
  });
  test('a definition that alternatives use behind references', async () => {
    const schema = order({ p: { oneOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }] } }, { $defs: { Id: T, A: { type: 'object', properties: { id: { $ref: '#/$defs/Id' } } }, B: { type: 'object', properties: { n: N } } } });
    const { answer } = await update(await from(schema), u => u.limit('Id', 'maxLength', 5));
    expect(answer.files).toBeUndefined();
    expect(why(answer)[0]).toMatch(EXACTLY);
  });
  test('"anyOf": stricter and looser is fine, but not without what it requires', async () => {
    const i = await from(two({ properties: { a: T }, required: ['a'] }, { properties: { b: T }, required: ['b'] }, 'anyOf'));
    text((await update(i, u => u.limit('Order/a', 'maxLength', 5))).answer);
  });
  test('a condition further away that depends on it', async () => {
    const i = await from(order({ a: { $ref: '#/$defs/A' }, b: T }, { if: { properties: { a: { $ref: '#/$defs/A' } } }, then: { required: ['b'] }, $defs: { A: { type: 'string', maxLength: 5 } } })), { answer } = await update(i, u => u.limit('A', 'maxLength', 9));
    expect(answer.files).toBeUndefined();
    expect(why(answer).join()).toMatch(/condition/i);
  });
});

describe('what only the original knows', () => {
  const FULL = {
    ...order({
      id: { type: 'string', $comment: 'c1', 'x-db': { column: 'ID', key: [1, 2] }, examples: ['a'], minLength: 1 },
      price: { type: 'number', multipleOf: 0.01, 'x-unit': 'EUR', deprecated: true },
      kind: { enum: ['a', 'b'], readOnly: true },
      who: { type: 'object', title: 'Who', properties: { name: { type: 'string', format: 'hostname', contentMediaType: 'text/plain' } }, unevaluatedProperties: false, minProperties: 1 },
      rows: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer', $comment: 'c2' } }, 'x-row': true }, uniqueItems: true, contains: { type: 'object' } },
    }, { required: ['id'], unevaluatedProperties: false, if: { properties: { kind: { const: 'a' } }, required: ['kind'] }, then: { required: ['price'] }, else: { properties: { extra: false } }, dependentRequired: { price: ['kind'] }, patternProperties: { '^x_': { type: 'string', $comment: 'c3' } }, 'x-owner': { team: 'Sales' }, $defs: { Free: { not: { type: 'null' }, $comment: 'c4' } } }),
    $id: 'https://example.test/order', $comment: 'c0',
  };
  const without = (v: unknown, drop: (k: string, path: string) => boolean, at = ''): unknown => Array.isArray(v) ? v.map((x, i) => without(x, drop, `${at}/${i}`)) : typeof v === 'object' && v ? Object.fromEntries(Object.entries(v).filter(([k]) => !drop(k, at)).map(([k, x]) => [k, without(x, drop, `${at}/${k}`)])) : v;
  // The change itself is taken out on both sides. The rest has to be equal, not only valid.
  test.each<[string, (u: Udm) => void, (v: any) => void]>([
    ['another name', u => { u.field('Order/price').name = 'net'; }, v => { v.properties = Object.fromEntries(Object.entries(v.properties).map(([k, x]) => [k === 'price' ? 'net' : k, x])); v.then.required = ['net']; v.dependentRequired = { net: ['kind'] }; }],
    ['another name in a condition', u => { u.field('Order/kind').name = 'sort'; }, v => { v.properties = Object.fromEntries(Object.entries(v.properties).map(([k, x]) => [k === 'kind' ? 'sort' : k, x])); v.if = { properties: { sort: { const: 'a' } }, required: ['sort'] }; v.dependentRequired = { price: ['sort'] }; }],
    ['another type', u => { u.field('Order/rows/n').type = { builtin: 'string' }; }, v => { v.properties.rows.items.properties.n.type = 'string'; }],
    ['required', u => { u.field('Order/who').required = true; }, v => { v.required.push('who'); }],
    ['null', u => { u.field('Order/price').nullable = true; }, v => { v.properties.price.type = ['number', 'null']; }],
    ['a limit', u => u.limit('Order/id', 'maxLength', 5), v => { v.properties.id.maxLength = 5; }],
    ['a limit goes', u => u.limit('Order/id', 'minLength', undefined), v => { delete v.properties.id.minLength; }],
    ['a description', u => { u.field('Order/who').description = 'x'; }, v => { v.properties.who.description = 'x'; }],
    ['a new field', u => u.add('Order/who', 'age', { builtin: 'integer' }), v => { v.properties.who.properties.age = { type: 'integer' }; }],
    ['a field goes', u => u.drop('Order/rows'), v => { delete v.properties.rows; }],
    ['another allowed value', u => u.limit('Order/kind', 'enum', ['a', 'b', 'c']), v => { v.properties.kind.enum.push('c'); }],
    ['a name for a definition', u => { u.behind(u.field('Order/who').type).name = 'Who'; }, v => { v.$defs.Who = v.properties.who; v.properties.who = { $ref: '#/$defs/Who' }; }],
  ])('%s', async (_, change, expected) => {
    const { answer } = await update(await from(FULL), change), want = structuredClone(FULL);
    expected(want);
    expect(json(answer)).toEqual(want);
    expect(answer.facts).toBeGreaterThan(20);
  });
  test('a loss is noticed, even if UDM is right and the result is valid', async () => {
    const { kept } = await import('../../src/domain/convert/jsonKept'), plainly = { moved: (p: any) => p, gone: () => false, named: () => false, taken: () => false, names: new Map() };
    for (const k of ['unevaluatedProperties', 'if', 'then', 'else', 'x-owner', '$comment', '$id', 'multipleOf', 'deprecated', 'contains', 'patternProperties', 'dependentRequired', 'format', 'examples', 'uniqueItems', 'not']) {
      const lost = kept(new Map([['o', FULL]]), new Map([['o', without(FULL, x => x === k)]]), plainly).lost;
      expect(lost.length, k).toBeGreaterThan(0);
    }
    expect(kept(new Map([['o', FULL]]), new Map([['o', structuredClone(FULL)]]), plainly).lost).toEqual([]);
  });
});

/** Does what the architect does: takes an offered decision, and exports again. */
async function decide(i: Imported, doc: UdmDocument, id: string, o: Option) {
  const next = resolved(doc, i.companion, id, { ...o, choice: o.choice as 'take-out' })!;
  expect(next).toBeDefined();
  return { ...next, answer: await updateOriginal({ ...i, ...next }) };
}
const option = (a: Answer, choice: string, n = 0) => { const o = a.rows[n].options?.find(x => x.choice === choice); expect(o, JSON.stringify(a.rows[n])).toBeDefined(); return o!; };
const choices = (a: Answer, n = 0) => a.rows[n].options?.map(o => o.choice) ?? [];
describe('decisions about conflicts', () => {
  test('a rule only goes if that was decided, and the consequence is shown before', async () => {
    const i = await from(order({ price: { type: 'number', multipleOf: 0.05, 'x-unit': 'EUR' }, b: T })), { answer, udm } = await update(i, u => { u.field('Order/price').type = { builtin: 'string' }; });
    expect(answer.files).toBeUndefined();
    expect(choices(answer)).toEqual(['take-out', 'undo']);
    const o = option(answer, 'take-out');
    expect(o.notes).toEqual(['"multipleOf": 0.05 is taken out of the original']);
    expect(o.pieces.flatMap(p => p.old).join()).toContain('"multipleOf": 0.05');
    const done = await decide(i, udm.doc, answer.rows[0].id, o);
    expect(json(done.answer).properties.price).toEqual({ type: 'string', 'x-unit': 'EUR' });
    expect(done.companion.decisions).toEqual([{ on: answer.rows[0].id, about: '0#/properties/price', rule: 'multipleOf', choice: 'take-out', for: expect.stringMatching(/^[0-9a-f]{16}$/) }]);
  });
  test('it is saved with the schema, still counts after opening it again, and can be taken back', async () => {
    const i = await from(order({ price: { type: 'number', multipleOf: 0.05 } })), { answer, udm } = await update(i, u => { u.field('Order/price').type = { builtin: 'string' }; }), done = await decide(i, udm.doc, answer.rows[0].id, option(answer, 'take-out'));
    const opened = readCompanion(JSON.parse(companionText(done.companion)), done.doc) as Companion, doc = JSON.parse(JSON.stringify(done.doc)) as UdmDocument;
    expect(json(await updateOriginal({ ...i, doc, companion: opened })).properties.price).toEqual(T);
    const back = readCompanion(JSON.parse(withoutDecision(opened, validDecisions(opened, doc)[0])), doc) as Companion;
    expect((await updateOriginal({ ...i, doc, companion: back })).files).toBeUndefined();
  });
  test('it does not count for another state of the field', async () => {
    const i = await from(order({ price: { type: 'number', multipleOf: 0.05 } })), { answer, udm } = await update(i, u => { u.field('Order/price').type = { builtin: 'string' }; }), done = await decide(i, udm.doc, answer.rows[0].id, option(answer, 'take-out'));
    const later = structuredClone(done.doc), e = later.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : [])[0];
    e.type = { builtin: 'boolean' };
    const again = await updateOriginal({ ...i, doc: later, companion: done.companion });
    expect(again.files).toBeUndefined();
    expect(choices(again)).toContain('take-out');
    // What UDM knows alone is no other state for this.
    delete (e as { type?: unknown }).type; e.type = { builtin: 'string' }; e.sensitive = true;
    expect(why(await updateOriginal({ ...i, doc: later, companion: done.companion }))).toEqual([]);
  });
  test('a decision that somebody has written by hand decides nothing else', async () => {
    const i = await from(order({ price: { type: 'number', multipleOf: 0.05 } })), { udm } = await update(i, u => { u.field('Order/price').type = { builtin: 'string' }; });
    for (const decisions of [[{ on: 'el_order_price', choice: 'take-out' }], ['x'], [{ on: 'el_order_price', about: 'nowhere', rule: 'multipleOf', choice: 'take-out', for: 'x' }]]) expect((await updateOriginal({ ...i, doc: udm.doc, companion: { ...i.companion, decisions } })).files).toBeUndefined();
  });

  const SHARED = { $schema: S, $defs: { Address: { type: 'object', 'x-a': 1, properties: { street: T, zip: { type: 'string', maxLength: 5 } }, required: ['zip'] }, Order: { type: 'object', properties: { ship: { $ref: '#/$defs/Address', description: 'To' }, bill: { allOf: [{ $ref: '#/$defs/Address' }], properties: { tax: T } } } }, Person: { type: 'object', allOf: [{ $ref: '#/$defs/Address' }], properties: { name: T } } } };
  test('a shared place: who else uses it is shown, and all of them follow in UDM too', async () => {
    const i = await from(SHARED), { answer, udm } = await update(i, u => { u.field('Person/zip').name = 'code'; });
    expect(answer.files).toBeUndefined();
    expect(answer.rows[0].reasons[0].also!.length).toBeGreaterThan(1);
    const o = option(answer, 'for-all');
    expect(o.follow.map(f => `${f.at} ${f.text}`).sort()).toEqual(['Address / zip is called code now', 'Order / bill / zip is called code now'].sort());
    const done = await decide(i, udm.doc, answer.rows[0].id, o);
    expect(json(done.answer).$defs).toEqual({ ...SHARED.$defs, Address: { type: 'object', 'x-a': 1, properties: { street: T, code: { type: 'string', maxLength: 5 } }, required: ['code'] } });
  });
  test('only this use: it gets a copy, and the shared one stays as it is', async () => {
    const i = await from(SHARED), { answer, udm } = await update(i, u => { u.field('Person/zip').name = 'code'; }), o = option(answer, 'only-here');
    expect(o.follow).toEqual([]);
    expect(o.notes.join()).toContain('"Address" is copied to this use of it');
    const done = await decide(i, udm.doc, answer.rows[0].id, o), v = json(done.answer);
    expect({ ...v.$defs, Person: 0 }).toEqual({ ...SHARED.$defs, Person: 0 });
    expect(v.$defs.Person).toEqual({ type: 'object', allOf: [{ type: 'object', 'x-a': 1, properties: { street: T, code: { type: 'string', maxLength: 5 } }, required: ['code'] }], properties: { name: T } });
  });
  test('something that was not imported uses it too', async () => {
    const schema = order({ q: { $ref: '#/$defs/Q' } }, { $defs: { Q: { type: 'integer', maximum: 5 }, Invoice: { type: 'object', properties: { n: { $ref: '#/$defs/Q' } } } } }), i = await from(schema, { chosen: [''] }), { answer, udm } = await update(i, u => u.limit('Q', 'maximum', 9)), o = option(answer, 'for-all');
    expect(o.notes.join()).toContain('also for "Invoice", which was not imported');
    expect(json((await decide(i, udm.doc, answer.rows[0].id, o)).answer).$defs.Q.maximum).toBe(9);
  });
  test('no copy of what contains itself, or has an address of its own', async () => {
    for (const more of [{ properties: { zip: T, next: { $ref: '#/$defs/Address' } } }, { $anchor: 'adr' }]) {
      const i = await from({ ...SHARED, $defs: { ...SHARED.$defs, Address: { ...SHARED.$defs.Address, ...more } } }), { answer } = await update(i, u => { u.field('Person/zip').name = 'code'; });
      expect(answer.files).toBeUndefined();
      expect(choices(answer)).not.toContain('only-here');
    }
  });
  test('undo takes back this change and nothing else', async () => {
    const i = await from(order({ price: { type: 'number', multipleOf: 0.05, description: 'P' }, b: T, c: { type: 'object', properties: { d: T } } })), { answer, udm } = await update(i, u => { u.field('Order/price').type = { builtin: 'string' }; u.field('Order/b').name = 'z'; u.field('Order/c/d').sensitive = true; });
    const n = answer.rows.findIndex(r => r.reasons.length), doc = undone(udm.doc, i.companion, new Set([answer.rows[n].id]))!;
    expect(choices(answer, n)).toEqual(['take-out', 'undo']);
    const want = structuredClone(udm.doc), e = want.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(x => x.name === 'price')!;
    e.type = { builtin: 'decimal' };
    expect(doc).toEqual(want);
    expect(json(await updateOriginal({ ...i, doc })).properties).toMatchObject({ price: { multipleOf: 0.05 }, z: T });
    for (const change of [(u: Udm) => u.drop('Order/c'), (u: Udm) => u.add('Order/c', 'x', { builtin: 'string' })]) { const r = await update(i, change); expect(undone(r.udm.doc, i.companion, new Set(r.answer.rows.map(x => x.id)))?.definitions.length).toBe(i.doc.definitions.length); }
  });
  test('nothing is offered that does not work, and never to make "oneOf" less exact', async () => {
    const i = await from(order({}, { properties: undefined, oneOf: [{ type: 'object', properties: { a: T } }, { type: 'object', properties: { b: T } }] })), { answer } = await update(i, u => u.limit('Order/a', 'maxLength', 5));
    expect(choices(answer)).toEqual(['undo']);
  });
  test('a list of dependent names can go without the field, if that is decided', async () => {
    const i = await from(order({ a: N, b: T, c: T }, { dependentRequired: { a: ['b', 'c'] } })), { answer, udm } = await update(i, u => u.drop('Order/b')), done = await decide(i, udm.doc, answer.rows[0].id, option(answer, 'take-out'));
    expect(json(done.answer).dependentRequired).toEqual({ a: ['c'] });
  });
});

const YAML = `# yaml-language-server: hints
$schema: ${S}
title: Order   # the root
type: object
required: [id, 'zip']
properties:
  # who made it
  id: &id
    type: string
    maxLength: 10  # as in the database
    x-db: ID
  other: *id
  zip: {type: string, pattern: '^[0-9]+$'}
  ship:
    $ref: '#/$defs/Address'
  note:
    <<: *id
    maxLength: 200
  price:
    type: number
    multipleOf: 0.05
$defs:
  Address:   # shared
    type: object
    properties:
      street: {type: string}
      # the end of it
    unevaluatedProperties: false
`;
test('a reference with a rule beside it moves with everything that is there', async () => {
  const { answer } = await update(await from(order({ a: { $ref: '#/$defs/A', maxLength: 2, 'x-mark': 1 } }, { $defs: { A: { type: 'object', properties: { b: T } } } })), u => { u.behind(u.field('Order/a').type).name = 'Moved'; });
  expect(json(answer)).toMatchObject({ properties: { a: { $ref: '#/$defs/Moved' } }, $defs: { Moved: { $ref: '#/$defs/A', maxLength: 2, 'x-mark': 1 } } });
});
test('a field of "one of several" does not follow, because that group would name something that is gone', async () => {
  const schema = { $schema: S, $defs: { Base: { type: 'object', properties: { a: T, b: T } }, A: { type: 'object', allOf: [{ $ref: '#/$defs/Base' }], oneOf: [{ required: ['a'] }, { required: ['b'] }], properties: { x: T } } } }, { answer } = await update(await from(schema), u => u.drop('Base/a'));
  expect(answer.files).toBeUndefined();
  expect(choices(answer)).toEqual(['undo']);
});

describe('definitions', () => {
  const schema = order({ q: { $ref: '#/$defs/Q' }, r: { $ref: '#/$defs/R' } }, { $defs: { Q: { type: 'integer', maximum: 100 }, R: T } });
  test('two of them cannot have one name', async () => {
    const { answer } = await update(await from(schema), u => { u.named('Q').name = 'R'; });
    expect(answer.files).toBeUndefined();
    expect(why(answer)).toEqual(['conflict: The original has another definition called "R"']);
  });
  test('a name that becomes free can be used', async () => {
    const { answer } = await update(await from(schema), u => { u.named('Q').name = 'X'; u.named('R').name = 'Q'; });
    expect(json(answer)).toMatchObject({ properties: { q: { $ref: '#/$defs/X' }, r: { $ref: '#/$defs/Q' } }, $defs: { X: { type: 'integer', maximum: 100 }, Q: T } });
  });
  test('a limit for one use that is looser than the definition changes nothing for messages, and that is so in UDM too', async () => {
    const v = json((await update(await from(schema), u => u.limit2(u.field('Order/q'), 'maximum', 200))).answer);
    expect(v.properties.q).toEqual({ $ref: '#/$defs/Q', maximum: 200 });
    expect(await judge(v as any, [{ q: 150 }, { q: 99 }])).toEqual([false, true]);
  });
  test.each<[string, (u: Udm) => void, RegExp]>([
    ['it loses its name', u => { delete u.named('Q').name; }, /^(conflict|unsupported): .{20,}/],
    ['a field moves to another object', u => { const o = u.object(u.named('Order')), e = o.elements.pop()!; const t = u.define({ type: { object: { elements: [e] } } }); u.add('Order', 'in', t); }, /moved into another object/],
  ])('not possible, with its reason: %s', async (_, change, reason) => {
    const { answer } = await update(await from(schema), change);
    expect(answer.files).toBeUndefined();
    expect(answer.problem).toBeUndefined();
    expect(why(answer).join('\n')).toMatch(reason);
  });
});

describe('YAML', () => {
  test.each<[string, (u: Udm) => void, [string, string][]]>([
    ['a name', u => { u.field('Order/zip').name = 'code'; }, [["'zip'", "'code'"], ['  zip:', '  code:']]],
    ['a name behind an alias', u => { u.field('Order/other').name = 'ref'; }, [['other:', 'ref:']]],
    ['a type', u => { u.field('Order/ship/street').type = { builtin: 'integer' }; }, [['street: {type: string}', 'street: {type: integer}']]],
    ['null', u => { u.field('Order/price').nullable = true; }, [['type: number', 'type: [number, \'null\']']]],
    ['a limit over "<<"', u => u.limit('Order/note', 'maxLength', 99), [['200', '99']]],
    ['a limit at all places of an anchor', u => { u.limit('Order/id', 'maxLength', 12); u.limit('Order/other', 'maxLength', 12); }, [['maxLength: 10 ', 'maxLength: 12 ']]],
    ['a new field', u => u.add('Order/ship', 'no', { builtin: 'string' }, { required: true }), []],
    ['a definition gets another name', u => { u.named('Address').name = 'Place'; }, [["$defs/Address'", "$defs/Place'"], ['  Address:', '  Place:']]],
    ['a field goes', u => u.drop('Order/price'), [['  price:\n    type: number\n    multipleOf: 0.05\n', '']]],
  ])('%s', async (_, change, edits) => {
    const { answer } = await update(await from(YAML), change), got = text(answer);
    if (edits.length) expect(got).toBe(edits.reduce((t, [a, b]) => t.replace(a, b), YAML));
    for (const c of YAML.match(/# .*/g)!) expect(got).toContain(c);
  });
  test('an anchor that stands for more than what has changed is a conflict, with its name', async () => {
    const { answer } = await update(await from(YAML), u => u.limit('Order/id', 'maxLength', 12));
    expect(answer.files).toBeUndefined();
    expect(why(answer)).toEqual(['conflict: One text of the YAML file stands for several places here ("&id"), and not all of them have this change']);
  });
  test('it is said at the change that causes it, also beside another conflict, and not at the others', async () => {
    const i = await from(YAML), one = (u: Udm) => { u.limit('Order/id', 'maxLength', 12); u.field('Order/zip').name = 'postcode'; };
    for (const change of [one, (u: Udm) => { one(u); u.field('Order/price').type = { builtin: 'string' }; }]) {
      const { answer } = await update(i, change), states = Object.fromEntries(answer.rows.map(r => [r.at, r.state]));
      expect(states).toMatchObject({ 'Order / id': 'conflict', 'Order / zip': 'updated' });
      expect(answer.unchecked).toBeUndefined();
    }
  });
  test('the same decisions as for JSON', async () => {
    const i = await from(YAML), { answer, udm } = await update(i, u => { u.field('Order/price').type = { builtin: 'string' }; }), done = await decide(i, udm.doc, answer.rows[0].id, option(answer, 'take-out'));
    expect(text(done.answer)).toBe(YAML.replace('type: number\n    multipleOf: 0.05', 'type: string'));
  });
  test('JSON and YAML files together', async () => {
    const main = JSON.stringify(order({ a: { $ref: 'types.yaml#/$defs/Address' } }), null, 2), i = (await imported([{ path: 'main.json', bytes: bytes(main) }, { path: 'types.yaml', bytes: bytes(YAML) }]))!, { answer } = await update(i, u => { u.named('Address').name = 'Place'; });
    expect([text(answer), text(answer, 1)]).toEqual([main.replace('Address', 'Place'), YAML.replace("$defs/Address'", "$defs/Place'").replace('  Address:', '  Place:')]);
  });
});

describe('an alternative that is only there for null', () => {
  const nothing = { type: 'null', 'x-why': 'unknown at first' };
  test('goes with what it says, and the report names it', async () => {
    const i = await from(order({ a: { anyOf: [T, nothing] }, b: { anyOf: [T, { type: 'null' }] } })), { answer } = await update(i, u => { u.field('Order/a').nullable = false; u.field('Order/b').nullable = false; });
    expect(json(answer).properties).toEqual({ a: { anyOf: [T] }, b: { anyOf: [T] } });
    expect(answer.rows.map(r => r.notes)).toEqual([[`The alternative for null goes, with everything that it says: ${JSON.stringify(nothing)}`], []]);
  });
  test('stays if something refers to it', async () => {
    const i = await from(order({ a: { anyOf: [T, nothing] }, b: { type: 'object', properties: { c: T }, not: { $ref: '#/properties/a/anyOf/1' } } })), { answer } = await update(i, u => { u.field('Order/a').nullable = false; });
    expect(answer.files).toBeUndefined();
    expect(answer.rows[0].state).toBe('conflict');
  });
});

test('an object that can be null and has alternatives of its own gets a name, with all of it', async () => {
  const own = { type: ['object', 'null'], properties: { a: { ...T, 'x-n': 1 } }, anyOf: [{ minProperties: 1, 'x-n': 2 }, { required: ['a'], 'x-n': 3 }], 'x-n': 4 };
  const i = await from(order({ it: own })), { answer } = await update(i, u => { u.behind(u.field('Order/it').type).name = 'It'; }), got = json(answer);
  expect(got.properties.it).toEqual({ anyOf: [{ $ref: '#/$defs/It' }, { type: 'null' }] });
  expect(got.$defs.It).toEqual({ ...own, type: 'object' });
});
test('the same if one of its alternatives is a reference or null itself', async () => {
  const own = { type: ['object', 'null'], properties: { a: { ...T, 'x-n': 1 } }, anyOf: [{ $ref: '#/$defs/Base', 'x-n': 2 }, { type: 'null', 'x-n': 3 }], 'x-n': 4 };
  const i = await from(order({ it: own }, { $defs: { Base: { type: 'object', properties: { b: T } } } })), { answer } = await update(i, u => { u.behind(u.field('Order/it').type).name = 'It'; });
  expect(json(answer).$defs.It).toEqual({ ...own, type: 'object' });
});
test('a definition can be removed together with its only use', async () => {
  const i = await from(order({ a: { $ref: '#/$defs/Old' }, b: T }, { $defs: { Old: { type: 'object', properties: { x: T } } } })), { answer } = await update(i, u => { u.field('Order/a').type = { builtin: 'string' }; u.doc.definitions = u.all.filter(d => d.name !== 'Old'); });
  expect(json(answer).properties).toEqual({ a: T, b: T });
});

describe('several changes', () => {
  test('one that a later check refuses is not called "no problem" while another one is a conflict', async () => {
    const i = await from(order({ price: { type: 'number', multipleOf: 0.05 }, pay: { oneOf: [{ type: 'object', properties: { a: T }, required: ['a'] }, { type: 'object', properties: { b: T }, required: ['b'] }] }, low: { type: 'integer', minimum: 5 }, note: T })), { answer } = await update(i, u => {
      u.field('Order/price').type = { builtin: 'string' }; u.limit('Order/pay/a', 'maxLength', 5); u.field('Order/note').name = 'remark';
    });
    expect(answer.rows.map(r => [r.at.split(' / ').at(-1), r.state])).toEqual(expect.arrayContaining([['price', 'conflict'], ['a', 'conflict'], ['note', 'updated']]));
    expect(answer.unchecked).toBeUndefined();
  });
});

describe('real files', () => {
  test('the schema of the Language Server Protocol, the parts of it that UDM can say', async () => {
    const before = readFileSync(path.resolve(import.meta.dirname, '../../node_modules/vscode-languageserver-protocol/metaModel.schema.json'), 'utf8'), files = [{ path: 'meta.json', bytes: bytes(before) }], chosen: string[] = [];
    // Much of it can be of several kinds, which UDM cannot say. What can be imported alone is taken together.
    for (const c of (await importSchema({ files, main: 'meta.json', used: [] })).choices) if (await imported(files, { chosen: [c.key] })) chosen.push(c.key);
    const i = (await imported(files, { chosen }))!;
    expect(chosen.length).toBeGreaterThan(5);
    const u = i.doc.definitions.filter(d => d.name && 'object' in d.type).flatMap(d => (d.type as any).object.elements.map((e: { name: string }) => `${d.name}/${e.name}`)) as string[];
    let written = 0, asked = 0; const refused: string[] = [];
    for (const f of u.filter((_, n) => n % 4 === 0)) for (const change of [(x: Udm) => { x.field(f).name = 'renamed_here'; }, (x: Udm) => { x.field(f).description = 'Other words'; }, (x: Udm) => { x.field(f).required = !x.field(f).required; }]) {
      const first = await update(i, change);
      let { answer } = first, state: Pick<Imported, 'doc' | 'companion'> = { doc: first.udm.doc, companion: i.companion };
      // One change can meet several shared places. Each of them is asked about.
      for (let n = 0, o; n < 5 && (o = answer.rows[0]?.options?.find(x => x.choice === 'for-all')); n++) { const next = await decide({ ...i, companion: state.companion }, state.doc, answer.rows[0].id, o); ({ answer } = next); state = next; asked++; }
      expect(answer.problem).toBeUndefined();
      if (answer.files) { written++; const a = before.split('\n'), b = new Set(textOf(answer.files[0].bytes).split('\n')); expect(a.filter(l => !b.has(l)).length, f).toBeLessThan(8); } else refused.push(...why(answer));
    }
    if (process.env.SHOW) console.log('lsp', chosen.length, u.length, asked, written, [...new Set(refused)]);
    expect(written).toBeGreaterThan(refused.length);
  }, 30_000);
  test('the result in a real folder, read back from there', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'btg-'));
    try {
      const sample = (p: string) => readFileSync(path.resolve(import.meta.dirname, '../samples/orders', p)), files = ['schemas/orders.json', 'common/types.yaml'], i = (await imported(files.map(p => ({ path: p, bytes: new Uint8Array(sample(p)) }))))!;
      const named = i.doc.definitions.find(d => d.name && 'object' in d.type && (d.type.object.elements.length ?? 0) > 0)!, { answer } = await update(i, u => { (u.all.find(d => d.id === named.id)!.type as any).object.elements[0].description = 'Also this'; });
      expect(why(answer)).toEqual([]);
      for (const f of answer.files!) { mkdirSync(path.join(dir, path.dirname(f.path)), { recursive: true }); writeFileSync(path.join(dir, f.path), f.bytes); }
      const back = answer.files!.map(f => readFileSync(path.join(dir, f.path)));
      back.forEach((b, n) => { expect(new Uint8Array(b)).toEqual(answer.files![n].bytes); parse(b.toString()); });
      const again = await imported(answer.files!.map((f, n) => ({ path: f.path, bytes: new Uint8Array(back[n]) })));
      expect(again?.doc.definitions.length).toBe(i.doc.definitions.length);
      expect(JSON.stringify(again!.doc.definitions)).toContain('Also this');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
