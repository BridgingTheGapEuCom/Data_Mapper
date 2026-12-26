import { describe, expect, test } from 'vitest';
import { companionText, readCompanion } from '../../src/domain/convert/companion';
import { resolved, undone, type Step } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import type { Definition } from '../../src/domain/formats';
import { ALL, answer, api, asText, listOf, param, randomApi, ref, send, valid, type Json } from './apis';
import { Random } from './random';
import { agreed, bytes, imported, textOf, update, type Imported, type Udm } from './updating';

// Changes of named schemas: what is asked before, which operations are shown, and names that are only a text.

const text = { type: 'string' }, open = async (x: Json) => (await imported([{ path: 'api.json', bytes: bytes(asText(x, false)) }]))!;
const reasons = (a: { rows: { reasons: { text: string }[] }[] }) => a.rows.flatMap(r => r.reasons.map(x => x.text));
const written = async (i: Imported, change: (u: Udm) => void) => { const { answer: a, asked } = await agreed(i, change); expect([a.problem, reasons(a)]).toEqual([undefined, []]); const x = JSON.parse(textOf(a.files![0].bytes)) as Json; expect(await valid(x)).toBe(true); return { x, a, asked, named: (x.definitions ?? x.components.schemas) as Json }; };
const refused = async (i: Imported, change: (u: Udm) => void) => { const { answer: a } = await agreed(i, change); expect([a.files, a.problem]).toEqual([undefined, undefined]); return a.rows; };

describe.each(ALL)('the operations of the API, in %s', v => {
  const shop = (more: Json = {}) => api(v, { '/o': { get: { responses: { 200: answer(v, ref(v, 'Order')), 404: answer(v, ref(v, 'Order')) } }, post: { ...send(v, ref(v, 'Order')), responses: { 200: { description: 'x' } } } }, '/other': { get: { responses: { 200: answer(v, ref(v, 'Other')) } } } }, { Order: { type: 'object', properties: { id: text, n: { type: 'integer' } }, ...more }, Other: { type: 'object', properties: { a: text } }, Alone: { type: 'object', properties: { a: text } } });
  test('are shown and have to be confirmed, although every reference stays right', async () => {
    const { answer: a } = await update(await open(shop()), u => { u.field('Order/id').name = 'key'; }), [row] = a.rows, impact = row.options![0].impact!;
    expect([a.files, row.state, row.options!.map(o => o.choice), row.reasons.map(r => r.text)]).toEqual([undefined, 'confirm', ['for-all', 'undo'], ['2 operations of the API use it, so this changes what is sent there']]);
    expect(row.reasons[0].line).toBeGreaterThan(1);
    expect(impact.api!.uses.map(u => [u.method, u.address, u.part, u.status, u.chosen, u.line! > 1]).sort()).toEqual([['GET', '/o', 'response', '200', true, true], ['GET', '/o', 'response', '404', true, true], ['POST', '/o', 'request', undefined, true, true]]);
    expect(impact.api!.callers).toEqual({ request: ['Calls with the old name can fail'], response: ['Who reads it may not find it under the old name'] });
  });
  test('one confirmation is enough for one change, it is recorded, and it is asked again when the change is another one', async () => {
    const i = await open(shop()), { answer: a, now, asked } = await agreed(i, u => { u.field('Order/id').name = 'key'; });
    expect([asked.length, a.files?.length]).toEqual([1, 1]);
    // It is a decision like any other. The companion file can be read again, and its version is the same.
    const again = readCompanion(JSON.parse(companionText(now.companion)), now.doc);
    expect(again).toEqual(now.companion);
    expect(now.companion.sourceVersion).toBe(i.companion.sourceVersion);
    const doc = structuredClone(now.doc);
    doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === 'key')!.name = 'code';
    expect((await updateOriginal({ ...now, doc })).rows.map(r => r.state)).toEqual(['confirm']);
  });
  test('what is only for a reader is written at once, and the operations are listed', async () => {
    for (const f of [(u: Udm) => { u.field('Order/id').description = 'New'; }, (u: Udm) => { u.field('Order/n').examples = [3]; }, (u: Udm) => { u.named('Order').name = 'Purchase'; }]) {
      const { answer: a } = await update(await open(shop()), f);
      expect([a.files?.length, a.rows.map(r => [r.state, r.uses?.length])]).toEqual([1, [['updated', 3]]]);
    }
  });
  test('a schema that no operation uses needs no confirmation', async () => {
    const { answer: a } = await update(await open(shop()), u => { u.field('Alone/a').name = 'b'; });
    expect([a.files?.length, a.rows.map(r => [r.state, r.uses])]).toEqual([1, [['updated', undefined]]]);
  });
  test.each<[string, (u: Udm) => void, string[], string[]]>([
    ['required', u => { u.field('Order/id').required = true; }, ['Calls without it can fail'], []],
    ['shorter', u => u.limit('Order/id', 'maxLength', 3), ['Calls with values of today can fail'], []],
    ['new', u => u.add('Order', 'z', { builtin: 'string' }), [], []],
    ['gone', u => u.drop('Order/id'), ['Calls that still send it can fail'], ['Who reads it may not find it']],
    ['another type', u => { u.field('Order/id').type = { builtin: 'integer' }; }, ['Calls with the old type can fail'], ['Who reads it may not understand the new type']],
  ])('what is certain for callers: %s', async (_, change, request, response) => {
    const { answer: a } = await update(await open(shop()), change);
    expect(a.rows[0].options!.find(o => o.impact)!.impact!.api!.callers).toEqual({ request, response });
  });
  test('two changes of one schema are confirmed one by one, and an operation that is not touched is not listed', async () => {
    const { asked, named } = await written(await open(shop()), u => { u.field('Order/id').name = 'key'; u.field('Other/a').required = true; });
    expect(asked.length).toBe(2);
    expect([Object.keys(named.Order.properties), named.Other.required]).toEqual([['key', 'n'], ['a']]);
  });
  test('examples are not changed, and it is said where they are', async () => {
    const { a, named } = await written(await open(shop({ example: { id: 'x', n: 1 } })), u => { u.field('Order/id').name = 'key'; });
    expect([named.Order.example, a.rows[0].notes]).toEqual([{ id: 'x', n: 1 }, [expect.stringMatching(/^An example in the original shows it as it was \(line \d+\)\. It was not changed/)]]);
  });
  test('beside a change that is not possible, the other one can still be confirmed', async () => {
    const { answer: a } = await update(await open({ ...shop(), paths: { ...shop().paths, '/x': { get: { parameters: [param(v, 'r', 'query', text)], responses: { 200: { description: 'x' } } } } } }), u => { u.field('Order/id').name = 'key'; u.object(u.named('GET /x query')).elements[0].name = 's'; });
    expect(a.rows.map(r => [r.state, r.options!.map(o => o.choice)]).sort()).toEqual([['confirm', ['for-all', 'undo']], ['unsupported', ['undo']]]);
  });
  test('taking a confirmed change back gives the original', async () => {
    const i = await open(shop()), { now, asked } = await agreed(i, u => { u.field('Order/id').name = 'key'; }), doc = undone(now.doc, now.companion, new Set([asked[0].id]))!;
    expect((await updateOriginal({ ...now, doc })).files![0].bytes).toEqual(i.files[0].bytes);
  });
});

describe.each(ALL)('names that are only a text, in %s', v => {
  const D = (mapped: boolean) => v === '2.0' ? 'kind' : { propertyName: 'kind', ...mapped && { mapping: { c: ref(v, 'Cat').$ref, d: 'Dog' } } };
  const zoo = (mapped = false) => api(v, { '/z': { get: { responses: { 200: answer(v, ref(v, 'Pet')) } } } }, { Pet: { type: 'object', discriminator: D(mapped), required: ['kind'], properties: { kind: text, name: text } }, Cat: { allOf: [ref(v, 'Pet'), { type: 'object', properties: { claws: text } }] }, Dog: { allOf: [ref(v, 'Pet'), { type: 'object', properties: { tail: text } }] } });
  test.each<[string, (u: Udm) => void, RegExp]>([
    ['the name of a schema is a value', u => { u.named('Cat').name = 'Lion'; }, /^"Cat" is a value in the messages too/], ['the name of the base too', u => { u.named('Pet').name = 'Animal'; }, /^"Pet" is a value in the messages too/],
    ['the deciding field goes', u => u.drop('Pet/kind'), /^"kind" decides which schema/], ['the deciding field is optional', u => { u.field('Pet/kind').required = false; }, /always required$/], ['its values', u => u.limit('Pet/kind', 'enum', ['Cat']), /^"kind" decides which schema.*cannot be changed here/],
    ['a kind goes', u => { u.doc.definitions = u.all.filter(d => d.name !== 'Dog'); }, /^Messages can be of this kind/],
  ])('%s', async (_, change, want) => { const rows = await refused(await open(zoo()), change); expect(rows[0].reasons[0]).toEqual(expect.objectContaining({ text: expect.stringMatching(want), line: expect.any(Number) as number })); });
  test('another name for the deciding field is written in both places', async () => {
    const i = await open(zoo()), { udm, answer: first } = await update(i, u => { u.field('Pet/kind').name = 'sort'; }), row = first.rows[0], next = resolved(udm.doc, i.companion, row.id, row.options!.find(o => o.choice === 'for-all') as Step)!, a = await updateOriginal({ ...i, ...next });
    const x = JSON.parse(textOf(a.files![0].bytes)) as Json, { Pet } = (x.definitions ?? x.components.schemas) as Json;
    expect([Pet.discriminator, Pet.required, Object.keys(Pet.properties as Json), await valid(x)]).toEqual([v === '2.0' ? 'sort' : { propertyName: 'sort' }, ['sort'], ['sort', 'name'], true]);
  });
  if (v !== '2.0') test('with a mapping, the value stays and leads to the new name', async () => {
    const { named } = await written(await open(zoo(true)), u => { u.named('Cat').name = 'Lion'; u.named('Dog').name = 'Wolf'; });
    expect([named.Pet.discriminator.mapping, Object.keys(named)]).toEqual([{ c: `#${listOf(v)}/Lion`, d: 'Wolf' }, ['Pet', 'Lion', 'Wolf']]);
  });
  if (v !== '2.0') test('alternatives beside a discriminator are not changed', async () => {
    const one = (n: string): Json => ({ type: 'object', required: ['kind'], properties: { kind: text, [n]: text } }), x = api(v, { '/z': { get: { responses: { 200: answer(v, ref(v, 'Any')) } } } }, { X: one('x'), Y: one('y'), Any: { oneOf: [ref(v, 'X'), ref(v, 'Y')], discriminator: { propertyName: 'kind' } } }), i = await open(x), shape = (u: Udm) => u.object(u.named('Any'));
    // They are one object in UDM, and the field says which part of it a message has.
    expect(shape({ named: () => i.doc.definitions.find(d => d.name === 'Any'), object: (d: Definition) => (d.type as Extract<Definition['type'], { object: unknown }>).object } as unknown as Udm).composition).toHaveLength(1);
    for (const f of [(u: Udm) => { delete shape(u).composition; }, (u: Udm) => { u.named('X').name = 'Z'; }, (u: Udm) => { u.field('Any/kind').name = 'sort'; }, (u: Udm) => { const w = shape(u).composition![0] as { cases: unknown[] }; w.cases.pop(); }])
      for (const r of await refused(i, f)) expect(['conflict', 'unsupported']).toContain(r.state);
  });
  if (v !== '2.0') test('a link and a callback name a field', async () => {
    const x = api(v, { '/o': { post: { ...send(v, ref(v, 'In')), responses: { 200: answer(v, ref(v, 'Out'), undefined, { links: { next: { operationId: 'n', parameters: { a: '$response.body#/id' } } } }) }, callbacks: { done: { '{$request.body#/url}': { post: { responses: { 200: { description: 'x' } } } } } } } } }, { In: { type: 'object', properties: { url: text, id: text } }, Out: { type: 'object', properties: { id: text, url: text } } });
    for (const [f, n] of [['In/url', '"$request.body#/url"'], ['Out/id', '"$response.body#/id"']]) expect((await refused(await open(x), u => { u.field(f).name = 'key'; }))[0].reasons[0].text).toBe(`${n} in the original names it, and this is only a text`);
    await written(await open(x), u => { u.field('In/id').name = 'key'; }); await written(await open(x), u => { u.field('Out/url').name = 'key'; });
  });
  if (v !== '2.0') test('the encoding of a form names a field', async () => {
    const x = api(v, { '/o': { post: { requestBody: { content: { 'multipart/form-data': { schema: ref(v, 'In'), encoding: { photo: { contentType: 'image/png' } } } } }, responses: { 200: { description: 'x' } } } } }, { In: { type: 'object', properties: { photo: text, b: text } } });
    expect((await refused(await open(x), u => { u.field('In/photo').name = 'key'; }))[0].reasons[0].text).toMatch(/^the encoding of a form in the original/i);
    await written(await open(x), u => { u.field('In/b').name = 'key'; });
  });
  if (v !== '2.0') test('a name that the version does not allow', async () => expect((await refused(await open(zoo(true)), u => { u.named('Cat').name = 'Big cat'; }))[0].reasons[0].text).toMatch(/^OpenAPI 3\.\d allows only letters/));
});

describe('what stays as it is', () => {
  test.each(ALL)('%s: everything around a changed schema, and an extension that has the old name', async v => {
    const x = { ...api(v, { '/o': { get: { operationId: 'o', security: [{ k: [] }], 'x-a': { id: 1 }, tags: ['t'], responses: { 200: answer(v, ref(v, 'A')) } } } }, { A: { type: 'object', properties: { id: text }, 'x-sort': ['id'], externalDocs: { url: 'http://x.test' } } }, v === '2.0' ? {} : { securitySchemes: { k: { type: 'apiKey', name: 'k', in: 'header' } } }), ...v === '2.0' && { securityDefinitions: { k: { type: 'apiKey', name: 'k', in: 'header' } } }, tags: [{ name: 't' }], 'x-last': { id: [1] } };
    const { x: y, a, named } = await written(await open(x), u => { u.field('A/id').name = 'key'; });
    expect(named.A).toEqual({ type: 'object', properties: { key: text }, 'x-sort': ['id'], externalDocs: { url: 'http://x.test' } });
    expect(a.rows[0].notes).toEqual(['"x-sort" in the original contains the text "id". It was not changed.']);
    const back = JSON.parse(JSON.stringify(y).replace('"key"', '"id"')) as Json;
    expect(back).toEqual(JSON.parse(JSON.stringify(x)));
  });
  test('beside a reference, what had no effect in 3.0 does not get one', async () => {
    const x = api('3.0', {}, { A: { type: 'object', properties: { b: { ...ref('3.0', 'B'), maxLength: 2 } } }, B: text });
    const rows = await refused(await open(x), u => { u.field('A/b').description = 'New'; });
    expect(rows[0].reasons[0].text).toMatch(/^Rules beside "\$ref" have no effect/);
  });
  test('null is taken away where 3.0 says it', async () => {
    const x = api('3.0', {}, { A: { type: 'object', properties: { b: { type: 'string', nullable: true }, c: { type: 'string', nullable: true, enum: ['x', null] } } } });
    const { named } = await written(await open(x), u => { u.field('A/b').nullable = false; u.field('A/c').nullable = false; });
    expect(named.A.properties).toEqual({ b: text, c: { type: 'string', enum: ['x'] } });
  });
  test('an API with several files is not changed yet', async () => {
    const i = (await imported([{ path: 'api.json', bytes: bytes(asText(api('3.0', { '/o': { get: { responses: { 200: answer('3.0', { $ref: 'part.json#/A' }), 201: answer('3.0', ref('3.0', 'B')) } } } }, { B: { type: 'object', properties: { b: text } } }), false)) }, { path: 'part.json', bytes: bytes(JSON.stringify({ A: { type: 'object', properties: { id: text } } })) }]))!;
    for (const f of [(u: Udm) => { u.field('B/b').name = 'c'; }, (u: Udm) => { u.named('B').name = 'C'; }]) expect((await refused(i, f)).flatMap(r => r.reasons.map(x => x.text))).toEqual(['This API has several files, and a change could concern all of them. This is not possible yet']);
  });
  test('a change that is possible is not lost beside one that is not', async () => {
    const x = api('3.0', { '/o': { get: { parameters: [param('3.0', 'r', 'query', text)], responses: { 200: { description: 'x' } } } } }, { A: { type: 'object', properties: { a: text } } });
    const rows = await refused(await open(x), u => { u.field('A/a').name = 'b'; u.object(u.named('GET /o query')).elements[0].name = 's'; });
    expect(rows.map(r => r.state).sort()).toEqual(['unsupported', 'updated']);
  });
});

test.each(ALL)('random changes of random APIs in %s are written correctly, or refused with a reason', async v => {
  const tally = { written: 0, refused: 0 };
  for (let seed = 1; seed <= 80; seed++) {
    const r = new Random(seed), x = randomApi(r, v), i = await imported([{ path: 'api.json', bytes: bytes(asText(x, false)) }]);
    if (!i) continue;
    const { answer: a } = await agreed(i, u => {
      const d = r.one(u.all.filter(d => ['A', 'B', 'C', 'D'].includes(d.name ?? '') && 'object' in d.type)), all = u.object(d).elements, e = r.one(all), k = r.below(7);
      if (k === 0) e.name = 'fresh'; else if (k === 1) e.required = !e.required; else if (k === 2) e.type = { builtin: 'integer' }; else if (k === 3) e.nullable = true; else if (k === 4) e.description = 'New'; else if (k === 5) d.name = 'Fresh'; else all.push({ id: 'el_fresh', name: 'fresh', role: 'property', required: r.chance(0.5), nullable: false, type: { builtin: 'string' } });
    });
    expect([seed, a.problem]).toEqual([seed, undefined]);
    // Nobody is asked for something that cannot be done.
    for (const r of a.rows) if (r.state === 'confirm') expect([seed, r.options?.map(o => o.choice)]).toEqual([seed, expect.arrayContaining(['for-all'])]);
    if (!a.files) { tally.refused++; expect(a.rows.some(r => r.state !== 'updated' && r.reasons.length > 0)).toBe(true); continue; }
    tally.written++;
    const y = JSON.parse(textOf(a.files[0].bytes)) as Json, around = (z: Json) => { const { definitions: _d, components, ...rest } = z, { schemas: _s, ...others } = (components ?? {}) as Json; return JSON.stringify([rest, others]).replaceAll(/#\/(definitions|components\/schemas)\/\w+/g, '#'); };
    expect([seed, await valid(y), around(y)]).toEqual([seed, await valid(x), around(x)]);
  }
  // About half of the random APIs contradict themselves and cannot be imported.
  expect([tally.written > 15, tally.refused > 8]).toEqual([true, true]);
}, 60_000);
