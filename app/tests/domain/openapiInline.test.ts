import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { companionText, readCompanion } from '../../src/domain/convert/companion';
import { resolved, undone } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import { WRITTEN } from './apiChanges';
import { ALL, answer, api, asText, param, randomApi, ref, send, valid, type Json, type V } from './apis';
import { judge, Random } from './random';
import { agreed, bytes, imported, textOf, update, type Imported, type Udm } from './updating';

// Schemas that are written into a request or a response. A content can be there once for each of its types: only what was
// chosen changes. If the messages are right is said by an independent validator, and not only that the file is valid.

const text = { type: 'string' }, J = 'application/json', X = 'application/xml', T = 'text/plain';
const read = (t: string, yaml = false) => (yaml ? parse(t) : JSON.parse(t)) as Json, esc = (s: string) => s.replaceAll('~', '~0').replaceAll('/', '~1');
const open = async (x: Json | string, name = 'api.json') => (await imported([{ path: name, bytes: bytes(typeof x === 'string' ? x : asText(x, name.endsWith('yaml'))) }]))!;
const texts = (a: { rows: { reasons: { text: string }[] }[] }) => a.rows.flatMap(r => r.reasons.map(x => x.text));
const out = (a: { files?: { bytes: Uint8Array }[] }, yaml = false) => read(textOf(a.files![0].bytes), yaml);
const own = (): Json => ({ type: 'object', properties: { id: text, n: { type: 'integer' } } });
/** "Order" is the schema in an operation. */
const as = (u: Udm, name: string): Udm => { const x = Object.create(u) as Udm; x.named = n => u.named(n === 'Order' ? name : n); return x; };

// ---- each change in each place ----
const order = (v: V): Json => ({ type: 'object', properties: { id: { type: 'string', 'x-id': 1 }, line: ref(v, 'Line'), amount: { type: 'number' }, code: ref(v, 'Code'), list: { type: 'array', items: text } } });
const rest = () => ({ Line: { type: 'object', properties: { a: text } }, Code: text, Free: { type: 'object', properties: {} } });
const bad = (v: V) => ({ $ref: v === '2.0' ? '#/responses/Bad' : '#/components/responses/Bad' });
const PLACES: Record<string, { name: string; put: (v: V, x: Json) => Json; at: (v: V) => (string | number)[] }> = {
  request: { name: 'POST /o request', put: (v, s) => api(v, { '/o': { post: { ...send(v, s, [J, X, T]), responses: { 200: { description: 'x' } } } } }, rest()), at: v => ['paths', '/o', 'post', ...v === '2.0' ? ['parameters', 0] : ['requestBody']] },
  'good response': { name: 'GET /o 200 response', put: (v, s) => api(v, { '/o': { get: { responses: { 200: answer(v, s, [J, X, T]), 500: answer(v, own()) } } } }, rest()), at: () => ['paths', '/o', 'get', 'responses', '200'] },
  'error response': { name: 'GET /o 404 response', put: (v, s) => api(v, { '/o': { get: { responses: { 200: answer(v, own(), [J, X, T]), 404: answer(v, s, [J, X, T]) } } } }, rest()), at: () => ['paths', '/o', 'get', 'responses', '404'] },
  'shared response': { name: 'Bad response', put: (v, s) => api(v, { '/o': { get: { responses: { default: bad(v) } }, post: { responses: { default: bad(v) } } } }, rest(), { responses: { Bad: answer(v, s, [J, X, T]) } }), at: v => v === '2.0' ? ['responses', 'Bad'] : ['components', 'responses', 'Bad'] },
};
const inside = (x: Json, way: (string | number)[]) => way.reduce<Json>((y, k) => y[k] as Json, x);
/** The schema of one type of a content. */
const way = (v: V, place: string, media: string) => [...PLACES[place].at(v), ...v === '2.0' ? ['schema'] : ['content', media, 'schema']];
const check = (v: V, x: Json, at: (string | number)[], m: unknown) => v === '2.0' ? judge({ $schema: 'http://json-schema.org/draft-04/schema#', definitions: x.definitions, allOf: [inside(x, at)] }, [m]) : judge(x, [m], `#${at.map(k => `/${esc(String(k))}`).join('')}`);
/** Everything but the schemas in question, and the named ones. */
const around = (v: V, x: Json, place: string) => { const y = structuredClone(x); for (const m of v === '2.0' ? [J] : [J, X, T]) { const w = way(v, place, m); inside(y, w.slice(0, -1)).schema = 0; } delete y.definitions; delete y.components?.schemas; return y; };

describe.each(ALL.flatMap(v => (['json', 'yaml'] as const).flatMap(end => Object.keys(PLACES).map(p => [v, end, p] as const))))('%s as %s, %s', (v, end, place) => {
  const yaml = end === 'yaml', was = PLACES[place].put(v, order(v)), file = asText(was, yaml);
  // With "text/plain" only: one that changes beside one that does not.
  test.each(WRITTEN)('%s', async (kind, change, versions, wrong, right) => {
    for (const some of v === '2.0' ? [[J]] : [[J], [J, X, T], [J, T]]) {
      const { answer: a } = await agreed(await open(file, `api.${end}`), u => change(as(u, PLACES[place].name)), false, m => some.includes(m));
      if (!versions.includes(v)) { expect([a.files, a.problem, a.rows.every(r => r.state !== 'updated' && r.reasons[0].text)]).toEqual([undefined, undefined, true]); return; }
      // A type that stays as it is still needs the schema.
      if (kind === 'schema that goes' && v !== '2.0' && some.length < 3) { expect([a.files, a.problem]).toEqual([undefined, undefined]); expect(texts(a).length).toBeGreaterThan(0); continue; }
      expect([a.problem, texts(a)]).toEqual([undefined, []]);
      const x = out(a, yaml);
      expect([await valid(x), around(v, x, place)]).toEqual([true, around(v, was, place)]);
      for (const m of v === '2.0' ? [J] : [J, X, T]) {
        const at = way(v, place, m);
        // A new name of a named schema is in every reference to it. Everything else of a type that was not chosen is as before.
        if (!some.includes(m)) { if (kind !== 'name of a schema') expect(inside(x, at)).toEqual(inside(was, at)); continue; }
        expect(inside(x, at)).toEqual(inside(x, way(v, place, J)));
        if (wrong !== undefined) expect(await check(v, x, at, wrong)).toEqual([false]);
        if (right !== undefined) expect(await check(v, x, at, right)).toEqual([true]);
      }
    }
  });
});

// ---- which types ----
const name = (u: Udm) => { u.object(u.named('GET /o 200 response')).elements[0].name = 'key'; };
const several = (content: Json, v: V = '3.0', schemas: Json = { A: own() }) => api(v, { '/o': { get: { responses: { 200: { description: 'x', content } } } } }, schemas);
const content = (x: Json) => x.paths['/o'].get.responses[200].content as Record<string, { schema: Json }>;
const keys = (x: Json) => Object.fromEntries(Object.entries(content(x)).map(([m, c]) => [m, Object.keys(c.schema.properties ?? {})[0]]));

describe('a content that is written once for each type', () => {
  const three = () => several({ [J]: { schema: own() }, [X]: { schema: own() }, [T]: { schema: own() } });
  test('nothing is written before it was decided for each of them, and each is shown with its place', async () => {
    const { answer: a } = await update(await open(three()), name), [row] = a.rows, m = row.options![0].impact!.media!;
    expect([a.files, row.state]).toEqual([undefined, 'confirm']);
    expect([m.of.media, ...m.others.map(o => o.media)]).toEqual([J, X, T]);
    for (const o of [m.of, ...m.others]) expect([o.file, o.line! > 1, o.uses.map(u => [u.method, u.address, u.part, u.status, u.media])]).toEqual(['api.json', true, [['GET', '/o', 'response', '200', o.media]]]);
    expect(new Set([m.of, ...m.others].map(o => o.line)).size).toBe(3);
  });
  test.each([[[]], [[X]], [[T]], [[X, T]]] as string[][][])('exactly %j change too, and all other bytes stay', async some => {
    const i = await open(three()), { answer: a } = await agreed(i, name, false, m => some.includes(m));
    expect(keys(out(a))).toEqual({ [J]: 'key', [X]: some.includes(X) ? 'key' : 'id', [T]: some.includes(T) ? 'key' : 'id' });
    const [before, after] = [i.files[0].bytes, a.files![0].bytes].map(b => textOf(b).split('\n'));
    expect(after.filter((l, n) => l !== before[n])).toHaveLength(1 + some.length);
    expect(a.rows[0].uses!.map(u => u.media).sort()).toEqual([J, ...some].sort());
  });
  test('it is asked for words that only a reader sees too', async () => {
    const f = (u: Udm) => { u.object(u.named('GET /o 200 response')).elements[0].description = 'New'; }, i = await open(three()), { answer: first } = await update(i, f);
    expect([first.files, first.rows[0].state, first.rows[0].reasons[0].text]).toEqual([undefined, 'confirm', expect.stringMatching(/^The original describes this content twice/)]);
    const x = out((await agreed(i, f, false, m => m === T)).answer);
    expect(Object.values(content(x)).map(c => c.schema.properties.id.description)).toEqual(['New', undefined, 'New']);
  });
  test('two changes of one content can be decided differently, if they are apart', async () => {
    const i = await open(three()), u = (u: Udm) => { name(u); u.object(u.named('GET /o 200 response')).elements[1].description = 'New'; };
    // The first question is for the name, the second for the description.
    const first = await update(i, u), ids = first.answer.rows.map(r => r.id);
    expect(new Set(ids).size).toBe(2);
    const { answer: a } = await agreed(i, u, false, m => m === X);
    expect(keys(out(a))).toEqual({ [J]: 'key', [X]: 'key', [T]: 'id' });
  });
  test('types that refer to one schema are one schema', async () => {
    const i = await open(several({ [J]: { schema: ref('3.0', 'A') }, [X]: { schema: ref('3.0', 'A') } })), { answer: a, asked } = await agreed(i, u => { u.field('A/id').name = 'key'; }), impact = asked[0].options![0].impact!;
    expect([impact.media, impact.owner, impact.api!.uses.map(u => u.media)]).toEqual([undefined, { kind: 'schema', name: 'A' }, [J, X]]);
    expect(content(out(a))).toEqual({ [J]: { schema: ref('3.0', 'A') }, [X]: { schema: ref('3.0', 'A') } });
  });
  test('a type with other rules is not offered, is not changed, and is mentioned', async () => {
    const i = await open(several({ [J]: { schema: own() }, [X]: { schema: { type: 'object', properties: { id: { type: 'integer' } } } } })), { answer: a, asked } = await agreed(i, name);
    expect([asked[0].options![0].impact!.media, keys(out(a))]).toEqual([undefined, { [J]: 'key', [X]: 'id' }]);
    expect(a.rows[0].notes.join()).toMatch(/other rules for application\/xml \(line \d+\)\. They were not changed/);
  });
  test('one text for two types in YAML changes for both or not at all', async () => {
    const yaml = (b: string) => `openapi: 3.0.3\ninfo: { title: T, version: '1' }\npaths:\n  /o:\n    get:\n      responses:\n        '200':\n          description: x\n          content:\n            application/json:\n              schema: &a\n                type: object\n                properties:\n                  id: { type: string }\n            application/xml:\n              ${b}\n`;
    for (const b of ['schema: *a', 'schema: { type: object, properties: { id: { type: string } } }']) for (const both of [true, false]) {
      const i = await open(yaml(b), 'api.yaml'), { answer: a } = await agreed(i, name, false, () => both);
      if (b.includes('*') && !both) { expect([a.files, a.rows.every(r => r.reasons.length > 0)]).toEqual([undefined, true]); continue; }
      if (a.files) expect(keys(out(a, true))).toEqual({ [J]: 'key', [X]: both ? 'key' : 'id' });
      else expect([b.includes('*'), a.rows.every(r => r.reasons.length > 0)]).toEqual([true, true]);
    }
  });
  test('the decision is kept in the file beside the schema, and does not count for another change', async () => {
    for (const both of [true, false]) {
      const i = await open(three()), { now, answer: a } = await agreed(i, name, false, () => both), again = readCompanion(JSON.parse(companionText(now.companion)), now.doc) as Imported['companion'];
      expect([again, now.companion.sourceVersion]).toEqual([now.companion, i.companion.sourceVersion]);
      expect((await updateOriginal({ ...now, companion: again })).files![0].bytes).toEqual(a.files![0].bytes);
      const doc = structuredClone(now.doc);
      doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === 'key')!.name = 'code';
      expect([(await updateOriginal({ ...now, doc })).files, (await updateOriginal({ ...now, doc })).rows[0].state]).toEqual([undefined, 'confirm']);
      const back = undone(now.doc, now.companion, new Set([a.rows[0].id]))!;
      // Done again after that, the same decision counts again.
      expect((await updateOriginal({ ...now, doc: structuredClone(now.doc) })).files![0].bytes).toEqual(a.files![0].bytes);
      expect((await updateOriginal({ ...now, doc: back })).files![0].bytes).toEqual(i.files[0].bytes);
    }
  });
});

// ---- occurrence and definition ----
describe.each(ALL)('shared parts, in %s', v => {
  test('a shared response changes for all of its operations, and this is said', async () => {
    const i = await open(PLACES['shared response'].put(v, own())), { answer: a, asked } = await agreed(i, u => { u.object(u.named('Bad response')).elements[0].name = 'key'; }), impact = asked[0].options![0].impact!;
    expect([impact.owner, [...new Set(impact.api!.uses.map(u => `${u.method} ${u.status}`))].sort()]).toEqual([{ kind: 'part', name: 'Bad' }, ['GET default', 'POST default']]);
    expect([out(a).paths, await valid(out(a))]).toEqual([PLACES['shared response'].put(v, own()).paths, true]);
  });
  test('the same content in two operations is two places, and only one of them changes', async () => {
    const x = api(v, { '/o': { get: { responses: { 200: answer(v, own()), 404: answer(v, own()) } }, post: { ...send(v, own()), responses: { 200: answer(v, own()) } } } }), { answer: a, asked } = await agreed(await open(x), name), want = structuredClone(x);
    const at = inside(want, ['paths', '/o', 'get', 'responses', '200', ...v === '2.0' ? [] : ['content', J]]).schema as Json;
    at.properties = { key: text, n: { type: 'integer' } };
    expect([out(a), asked[0].options![0].impact!.api!.uses.length]).toEqual([want, 1]);
  });
  test('a rule that comes from a named schema: the operation gets its own copy, or the schema changes for all', async () => {
    const x = api(v, { '/o': { get: { responses: { 200: answer(v, { type: 'object', allOf: [ref(v, 'A')], properties: { z: text } }) } }, post: { ...send(v, ref(v, 'A')), responses: { 200: { description: 'x' } } } } }, { A: own() });
    const change = (u: Udm) => { u.object(u.named('GET /o 200 response')).elements.find(e => e.name === 'id')!.name = 'key'; }, i = await open(x), { answer: a, udm } = await update(i, change), options = a.rows[0].options!.map(o => o.choice);
    expect([a.files, options]).toEqual([undefined, expect.arrayContaining(['only-here', 'for-all', 'undo'])]);
    const next = resolved(udm.doc, i.companion, a.rows[0].id, a.rows[0].options!.find(o => o.choice === 'only-here') as Parameters<typeof resolved>[3])!;
    let now: Imported = { ...i, ...next }, b = await updateOriginal(now);
    // The operation still has to be confirmed. That is a second decision, and both count.
    expect([b.files, b.rows.map(r => r.state)]).toEqual([undefined, ['confirm']]);
    { const o = b.rows[0].options!.find(o => o.impact)!; now = { ...now, ...resolved(now.doc, now.companion, b.rows[0].id, o as Parameters<typeof resolved>[3])! }; b = await updateOriginal(now); }
    const y = out(b), named = (z: Json) => z.definitions ?? z.components.schemas, m = [...PLACES['good response'].at(v), ...v === '2.0' ? ['schema'] : ['content', J, 'schema']];
    // The named schema, and the operation that uses it as it is, are not touched.
    expect([named(y).A, y.paths['/o'].post, await valid(y)]).toEqual([own(), x.paths['/o'].post, true]);
    expect([await check(v, y, m, { key: 1 }), await check(v, y, m, { key: 'x' }), await check(v, y, m, { id: 1 })]).toEqual([[false], [true], [true]]);
  });
});

test('no copy for one operation is offered while its content is there for several types', async () => {
  const both = () => ({ type: 'object', allOf: [ref('3.0', 'A')], properties: { z: text } }), { answer: a } = await update(await open(several({ [J]: { schema: both() }, [X]: { schema: both() } })), u => { u.object(u.named('GET /o 200 response')).elements.find(e => e.name === 'id')!.name = 'key'; });
  expect([a.files, a.rows[0].options!.map(o => o.choice)]).toEqual([undefined, expect.not.arrayContaining(['only-here'])]);
});
test('in 2.0, the types of the operation are shown with its one schema', async () => {
  const x = { ...api('2.0', { '/o': { post: { ...send('2.0', own()), consumes: [J, X], responses: { 200: answer('2.0', own()) } } } }), produces: [J, T] };
  const uses = async (n: string) => (await update(await open(x), u => { u.object(u.named(n)).elements[0].name = 'key'; })).answer.rows[0].options![0].impact!.api!.uses.map(u => [u.types, u.media]);
  expect([await uses('POST /o request'), await uses('POST /o 200 response')]).toEqual([[[[J, X], undefined]], [[[J, T], undefined]]]);
});

describe.each(ALL)('what stays refused, in %s', v => {
  const x = api(v, { '/o/{a}': { post: { ...send(v, own()), responses: { 200: answer(v, own(), undefined, { headers: { H: v === '2.0' ? text : { schema: text } } }) } }, get: { parameters: [param(v, 'a', 'path', text), param(v, 'q', 'query', text)], responses: { 200: { description: 'x' } } } } });
  test.each<[string, (u: Udm) => void, RegExp]>([
    ['the content goes', u => { u.doc.definitions = u.all.filter(d => d.name !== 'POST /o/{a} request'); }, /Taking it out has to be done in the original/],
    ['a name that the application made', u => { u.named('POST /o/{a} 200 response').name = 'Done'; }, /The application made its name/],
    ['the name of a path parameter', u => { u.object(u.named('GET /o/{a} path')).elements[0].name = 'b'; }, /part of the address/],
    ['a header goes', u => { u.object(u.named('POST /o/{a} 200 headers')).elements = []; }, /Taking a header out changes how the API is called/],
  ])('%s', async (_, change, want) => { const { answer: a } = await agreed(await open(x), change); expect([a.files, a.problem]).toEqual([undefined, undefined]); expect(texts(a).join()).toMatch(want); });
});

// ---- anything ----
test.each(ALL)('random contents of random APIs in %s: only what was chosen is different', async v => {
  const tally = { written: 0, refused: 0, copies: 0 };
  for (let seed = 1; seed <= 150; seed++) {
    const r = new Random(seed), x = randomApi(r, v), i = (await imported([{ path: 'api.json', bytes: bytes(asText(x, false)) }]))!;
    // Many of the random APIs contradict themselves and cannot be imported.
    if (!i) continue;
    const places = i.doc.definitions.filter(d => d.name && / (request|response)$/.test(d.name) && 'object' in d.type && (d.type.object.elements.length > 0));
    if (!places.length) continue;
    const d = r.one(places), k = r.below(3), pick = new Map<string, boolean>(), { answer: a } = await agreed(i, u => { const e = u.object(u.named(d.name!)).elements[0]; if (k === 0) e.name = 'zz'; else if (k === 1) e.required = !e.required; else e.description = 'New'; }, false, m => { if (!pick.has(m)) pick.set(m, r.chance(0.5)); return pick.get(m)!; });
    expect(a.problem).toBeUndefined();
    if (!a.files) { tally.refused++; expect(a.rows.every(r => r.state === 'updated' || r.reasons.length)).toBe(true); continue; }
    tally.written++;
    const y = out(a), pointer = i.companion.imported[d.id].at[0].slice(2), at = pointer.split('/').slice(1).map(s => s.replaceAll('~1', '/').replaceAll('~0', '~')), want = structuredClone(x), now = inside(y, at) as unknown, old = inside(x, at);
    expect(await valid(y)).toBe(true);
    expect(now).not.toEqual(old);
    const set = (z: Json, w: string[], s: unknown) => { inside(z, w.slice(0, -1))[w.at(-1)!] = s; };
    set(want, at, now);
    if (at.at(-3) === 'content') for (const [m, yes] of pick) { tally.copies++; if (yes) set(want, [...at.slice(0, -2), m, 'schema'], now); }
    expect(y).toEqual(want);
  }
  expect(tally.written).toBeGreaterThan(30);
  if (v !== '2.0') expect(tally.copies).toBeGreaterThan(10);
});

test.each(ALL)('a named schema that an operation uses can get a copy of its own too, in %s', async v => {
  const x = api(v, { '/o': { get: { responses: { 200: answer(v, ref(v, 'B')), 404: answer(v, ref(v, 'A')) } } } }, { A: own(), B: { type: 'object', allOf: [ref(v, 'A')], properties: { z: text } } }), i = await open(x);
  const { answer: a, udm } = await update(i, u => { u.object(u.named('B')).elements.find(e => e.name === 'id')!.name = 'key'; }), pick = (y: typeof a, choice: string) => y.rows[0].options!.find(o => o.choice === choice) as Parameters<typeof resolved>[3];
  let next = resolved(udm.doc, i.companion, a.rows[0].id, pick(a, 'only-here'))!;
  const b = await updateOriginal({ ...i, ...next });
  next = resolved(next.doc, next.companion, a.rows[0].id, pick(b, 'for-all'))!;
  const y = out(await updateOriginal({ ...i, ...next })), named = y.definitions ?? y.components.schemas;
  expect([named.A, Object.keys(named.B.allOf[0].properties), y.paths, await valid(y)]).toEqual([own(), ['key', 'n'], x.paths, true]);
});
