import { describe, expect, test } from 'vitest';
import { companionText, readCompanion } from '../../src/domain/convert/companion';
import { undone } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import type { Element } from '../../src/domain/formats';
import { ALL, api, asText, param, randomApi, ref, valid, type Json, type V } from './apis';
import { clone, get, header, notes, ok, open, other, out, shared, text, texts, up } from './parameters';
import { judge, Random } from './random';
import { agreed, bytes, imported, update, type Imported, type Udm } from './updating';

// What a parameter or a header must keep: its name in an address, in a link and in every operation that shares it, how it
// is written in a call, and where its words and examples are.

// ---- required ----
describe.each(ALL)('required, in %s', v => {
  const one = (more: Json) => clone(api(v, { '/o/{id}': { get: get({ parameters: [param(v, 'id', 'path', text), param(v, 'q', 'query', text, more)] }) } }));
  test.each([[{}, true, true], [{ required: false }, true, true], [{ required: true }, false, false]])('%j to %j', async (more, to, want) => {
    const { answer: a } = await agreed(await open(one(more)), u => { u.field('a query/q').required = to; });
    expect(out(a)).toEqual(one({ required: want }));
  });
  test('that it is required says nothing about its type', async () => {
    for (const [x, path, at] of [[one({ required: true }), 'a query/q', 1], [one({}), 'a path/id', 0]] as const) {
      const { answer: a } = await agreed(await open(x), u => { u.field(path).type = { builtin: 'integer' }; }), want = clone(x), p = want.paths['/o/{id}'].get.parameters[at];
      (v === '2.0' ? p : p.schema).type = 'integer';
      expect([texts(a), out(a)]).toEqual([[], want]);
    }
  });
  test('a path parameter keeps its name and stays required, and everything else of it can change', async () => {
    const i = await open(one({}));
    for (const [change, why] of [[(e: Element) => { e.name = 'key'; }, /part of the address/], [(e: Element) => { e.required = false; }, /always required/]] as const) { const { answer: a } = await agreed(i, u => change(u.field('a path/id'))); expect([a.files, a.rows[0].state]).toEqual([undefined, 'unsupported']); expect(texts(a).join()).toMatch(why); }
    const { answer: a } = await agreed(i, u => { u.limit('a path/id', 'maxLength', 8); u.field('a path/id').description = 'Its number'; }), want = one({}), p = want.paths['/o/{id}'].get.parameters[0];
    p.description = 'Its number'; (v === '2.0' ? p : p.schema).maxLength = 8;
    expect(out(a)).toEqual(want);
  });
  test('no parameter and no header is added, taken out, or moved', async () => {
    const i = await open(api(v, { '/o': { get: get({ parameters: [param(v, 'q', 'query', text), param(v, 'h', 'header', text)], responses: { 200: { ...ok, headers: { 'X-N': header(v, text) } } } }) } }));
    for (const of of ['a query', 'a headers', 'a 200 headers']) {
      const { answer: a } = await agreed(i, u => u.add(of, 'more', { builtin: 'string' }));
      expect([a.files, texts(a)[0]]).toEqual([undefined, expect.stringMatching(/^Adding a (header|parameter) changes how the API is called/)]);
      const { answer: b } = await agreed(i, u => { u.object(u.named(of)).elements = []; });
      expect([b.files, texts(b)[0]]).toEqual([undefined, expect.stringMatching(/^Taking a (header|parameter) out changes how/)]);
    }
    const { answer: a } = await agreed(i, u => { const [e] = u.object(u.named('a query')).elements.splice(0, 1); u.object(u.named('a headers')).elements.push(e); });
    expect([a.files, a.rows.every(r => r.state !== 'updated')]).toEqual([undefined, true]);
    const { answer: b } = await agreed(i, u => { u.named('a query').name = 'other'; });
    expect([b.files, texts(b)[0]]).toEqual([undefined, expect.stringMatching(/no name for this/)]);
    const { answer: c } = await agreed(i, u => { u.named('a query').description = 'All'; });
    expect([c.files, texts(c)[0]]).toEqual([undefined, expect.stringMatching(/nothing for all of them together/)]);
  });
});

// ---- names ----
describe.each(ALL)('names, in %s', v => {
  const rename = async (x: Json, path: string, to: string) => (await agreed(await open(x), u => { u.field(path).name = to; }, true)).answer;
  const two = (where: string, a = 'a', b = 'b') => api(v, { '/o': { get: get({ parameters: [param(v, a, where, text), param(v, b, where, text)] }) } });
  test('two parameters of one kind cannot have one name, and of two kinds they can', async () => {
    const a = await rename(two('query'), 'a query/a', 'b');
    expect([a.files, a.rows[0].state, texts(a)[0]]).toEqual([undefined, 'unsupported', expect.stringMatching(/GET \/o has another query parameter called "b"/)].map((x, i) => i === 1 ? expect.stringMatching(/conflict|unsupported/) : x));
    expect(out(await rename(two('query'), 'a query/a', 'B')).paths['/o'].get.parameters[0].name).toBe('B');
    const mixed = api(v, { '/o': { get: get({ parameters: [param(v, 'a', 'query', text), param(v, 'b', 'header', text)] }) } });
    expect(out(await rename(mixed, 'a query/a', 'b')).paths['/o'].get.parameters.map((p: Json) => p.name)).toEqual(['b', 'b']);
  });
  test('upper and lower case do not count for headers', async () => {
    expect(texts(await rename(two('header', 'X-A', 'X-B'), 'a headers/X-A', 'x-b')).join()).toMatch(/another request header called "X-B"/);
    expect(out(await rename(two('header', 'X-A', 'X-B'), 'a headers/X-A', 'x-a')).paths['/o'].get.parameters[0].name).toBe('x-a');
    const response = api(v, { '/o': { get: get({ responses: { 200: { ...ok, headers: { 'X-A': header(v, text), 'X-B': header(v, text) } } } }) } });
    expect(texts(await rename(response, 'a 200 headers/X-A', 'x-b')).join()).toMatch(/another header called "X-B"/);
    expect(Object.keys(out(await rename(response, 'a 200 headers/X-A', 'x-a')).paths['/o'].get.responses[200].headers)).toEqual(['x-a', 'X-B']);
  });
  test('two names cannot be exchanged: each change is confirmed by itself, and alone it is not possible', async () => {
    for (const [x, of] of [[two('query'), 'a query'], [api(v, { '/o': { get: get({ responses: { 200: { ...ok, headers: { a: header(v, text), b: header(v, { type: 'integer' }) } } } }) } }), 'a 200 headers']] as const) {
      const { answer: a } = await agreed(await open(x), u => { const [p, q] = u.object(u.named(of)).elements; p.name = 'b'; q.name = 'a'; });
      expect([a.files, a.problem, texts(a).join()]).toEqual([undefined, undefined, expect.stringMatching(/has another (query parameter|header) called "b".*has another (query parameter|header) called "a"/)]);
    }
  });
  test('a header that is described twice is not changed at all', async () => {
    const response = api(v, { '/o': { get: get({ responses: { 200: { ...ok, headers: { 'X-A': header(v, text), 'x-a': header(v, text) } } } }) } });
    for (const [x, path] of [[two('header', 'X-A', 'x-a'), 'a headers/X-A'], [response, 'a 200 headers/X-A']] as const) {
      const { answer: a } = await agreed(await open(x), u => u.limit(path, 'maxLength', 3));
      expect([a.files, texts(a).join()]).toEqual([undefined, expect.stringMatching(/describes this header twice/)]);
    }
  });
  test('names that have another meaning, and names that are not possible', async () => {
    for (const n of ['Accept', 'content-type', 'Authorization']) expect(texts(await rename(two('header'), 'a headers/a', n)).join()).toMatch(/described by other parts/);
    for (const n of ['X A', 'X:A', 'Ü']) expect(texts(await rename(two('header'), 'a headers/a', n)).join()).toMatch(/not possible as the name of a header/);
    expect(out(await rename(two('query'), 'a query/a', 'filter[ü]')).paths['/o'].get.parameters[0].name).toBe('filter[ü]');
    const key = { K: { type: 'apiKey', in: 'query', name: 'key' } }, x = two('query');
    if (v === '2.0') x.securityDefinitions = key; else x.components.securitySchemes = key;
    expect(texts(await rename(x, 'a query/a', 'key')).join()).toMatch(/for its security \("K"\)/);
  });
  test('an operation that has its own form of a parameter would have both', async () => {
    const x = api(v, { '/o': { parameters: [param(v, 'q', 'query', text)], get: get({ parameters: [param(v, 'q', 'query', { type: 'integer' })] }), post: { operationId: 'b', responses: { 200: ok } } } });
    expect(texts(await rename(x, 'a query/q', 'r')).join()).toMatch(/would have both/);
    expect(texts(await rename(x, 'b query/q', 'r')).join()).toMatch(/GET \/o has a parameter of its own.*would have both/);
    // Everything else is certain: the one of the operation counts there, and the other one everywhere else.
    const { answer: a, asked } = await agreed(await open(x), u => u.limit('b query/q', 'maxLength', 3)), want = clone(x), p = want.paths['/o'].parameters[0];
    (v === '2.0' ? p : p.schema).maxLength = 3;
    expect([out(a), asked[0].options![0].impact!.api!.uses.map(u => u.method), asked[0].options![0].impact!.owner]).toEqual([want, ['POST'], { kind: 'address', name: '/o' }]);
  });
  test('a shared parameter gets a name only if it is free in every operation', async () => {
    const x = api(v, { '/o': { get: get({ parameters: [up(v, 'parameters', 'P')] }), post: other(v, { parameters: [up(v, 'parameters', 'P'), param(v, 'z', 'query', text)] }) } }, {}, { parameters: { P: param(v, 'p', 'query', text) } });
    expect(texts(await rename(x, 'a query/p', 'z')).join()).toMatch(/POST \/o has another query parameter called "z"/);
  });
});

describe.each(['3.0', '3.1'] as V[])('names that are only a text, in %s', v => {
  const x = (more: Json = {}, link: Json = { operationId: 'b', parameters: { q: '$response.body#/id' } }) => api(v, { '/o': { post: { operationId: 'a', parameters: [param(v, 'q', 'query', text), param(v, 'X-H', 'header', text)], responses: { 200: { ...ok, headers: { 'X-R': header(v, text) }, links: { next: link } } }, ...more } }, '/p': { get: { operationId: 'b', parameters: [param(v, 'q', 'query', text)], responses: { 200: ok } } } });
  test('a link that gives it a value', async () => {
    for (const parameters of [{ q: 1 }, { 'query.q': 1 }]) expect(texts((await agreed(await open(x({}, { operationId: 'b', parameters })), u => { u.field('b query/q').name = 'r'; })).answer).join()).toMatch(/A link in the original names it/);
    expect(texts((await agreed(await open(x({}, { operationRef: '#/paths/~1p/get', parameters: { q: 1 } })), u => { u.field('b query/q').name = 'r'; })).answer).join()).toMatch(/A link/);
    // The link is for the other operation.
    expect(out((await agreed(await open(x()), u => { u.field('a query/q').name = 'r'; })).answer).paths['/o'].post.parameters[0].name).toBe('r');
  });
  test('a callback or a link that reads it', async () => {
    for (const [t, path] of [['$request.query.q', 'a query/q'], ['$request.header.x-h', 'a headers/X-H'], ['$response.header.X-R', 'a 200 headers/X-R']]) {
      const { answer: a } = await agreed(await open(x({}, { operationId: 'b', parameters: { other: t } })), u => { u.field(path).name = 'r'; });
      expect([a.files, texts(a).join()]).toEqual([undefined, expect.stringContaining(`"${t}" in the original names it`)]);
    }
    const { answer: a } = await agreed(await open(x({ callbacks: { done: { 'http://x.test/{$request.query.q}/a': { post: { responses: { 200: ok } } } } } })), u => { u.field('a query/q').name = 'r'; });
    expect(texts(a).join()).toMatch(/"\$request\.query\.q" in the original names it/);
  });
});

// ---- how it is written in a call ----
describe('serialization', () => {
  const STYLE: [V, Json, Json][] = [['2.0', { type: 'array', items: { type: 'integer', collectionFormat: 'pipes' }, collectionFormat: 'multi' }, {}], ['3.0', { type: 'array', items: { type: 'integer' } }, { style: 'pipeDelimited', explode: false }], ['3.1', { type: 'array', items: { type: 'integer' } }, { style: 'spaceDelimited', explode: false, allowReserved: true }]];
  test.each(STYLE)('a list in %s stays a list, and what is said about it stays', async (v, schema, more) => {
    const x = api(v, { '/o': { get: get({ parameters: [param(v, 'q', 'query', schema, more)] }) } }), i = await open(x), s = (y: Json) => v === '2.0' ? y.paths['/o'].get.parameters[0] : y.paths['/o'].get.parameters[0].schema;
    const { answer: a } = await agreed(i, u => { u.limit('a query/q', 'maxItems', 5); }), want = clone(x);
    s(want).maxItems = 5;
    expect(out(a)).toEqual(want);
    const { answer: b } = await agreed(i, u => { u.field('a query/q').type = { array: { items: { builtin: 'string' } } }; }), next = clone(x);
    s(next).items.type = 'string';
    expect([texts(b), out(b)]).toEqual([[], next]);
    for (const type of [{ builtin: 'string' }, { array: { items: { array: { items: { builtin: 'string' } } } } }] as Element['type'][]) {
      const { answer: c } = await agreed(i, u => { u.field('a query/q').type = type; });
      expect([c.files, c.problem, texts(c).join()]).toEqual([undefined, undefined, expect.stringMatching(/how .*written in the call/)]);
    }
  });
  test.each([['2.0', { collectionFormat: 'csv' }], ['3.0', { style: 'form', explode: false, allowReserved: true }], ['3.1', { allowEmptyValue: true }]] as [V, Json][])('for a single value in %s, the rules stay and are mentioned', async (v, more) => {
    const x = api(v, { '/o': { get: get({ parameters: [param(v, 'q', 'query', text, more)] }) } }), { answer: a } = await agreed(await open(x), u => { u.field('a query/q').type = { builtin: 'integer' }; }), want = clone(x), p = want.paths['/o'].get.parameters[0];
    (v === '2.0' ? p : p.schema).type = 'integer';
    expect([out(a), notes(a).join()]).toEqual([want, expect.stringContaining(`"${Object.keys(more)[0]}"`)]);
  });
  test.each(['3.0', '3.1'] as V[])('a named schema that a parameter uses cannot become a list, in %s', async v => {
    const x = api(v, { '/o': { get: get({ parameters: [param(v, 'q', 'query', ref(v, 'S'))] }) } }, { S: text }), i = await open(x);
    const { answer: a } = await agreed(i, u => { u.named('S').type = { array: { items: { builtin: 'string' } } }; }, true);
    expect([a.files, a.problem, texts(a).join()]).toEqual([undefined, undefined, expect.stringMatching(/"GET \/o, query parameter q".*how a single value is written.*A list/)]);
    const { answer: b } = await agreed(i, u => u.limit('S', 'maxLength', 5), true);
    expect(shared(v, out(b), 'schemas').S).toEqual({ type: 'string', maxLength: 5 });
  });
  test.each(['3.0', '3.1'] as V[])('the fields of an object can be query parameters of their own, in %s', async v => {
    const x = (more: Json) => api(v, { '/o': { get: get({ parameters: [param(v, 'f', 'query', { type: 'object', properties: { a: text } }, more), param(v, 'b', 'query', text)] }) } });
    const rename = (to: string) => (u: Udm) => { u.field('a query/f/a').name = to; };
    expect(texts((await agreed(await open(x({})), rename('b'))).answer).join()).toMatch(/"b" would be there twice/);
    const { answer: a } = await agreed(await open(x({})), rename('c'));
    expect([Object.keys(out(a).paths['/o'].get.parameters[0].schema.properties), notes(a).join()]).toEqual([['c'], expect.stringMatching(/query parameters of their own/)]);
    const { answer: b } = await agreed(await open(x({ style: 'deepObject', explode: true })), rename('b'));
    expect([Object.keys(out(b).paths['/o'].get.parameters[0].schema.properties), notes(b).join()]).toEqual([['b'], expect.not.stringMatching(/query parameters of their own/)]);
  });
  test.each(['3.0', '3.1'] as V[])('a text that contains JSON has no such rules, in %s', async v => {
    const x = api(v, { '/o': { get: get({ parameters: [{ name: 'f', in: 'query', content: { 'application/json': { schema: { type: 'object', properties: { a: text } } } } }] }) } }), i = await open(x);
    const { answer: a } = await agreed(i, u => { u.field('a query/f/a').type = { array: { items: { builtin: 'string' } } }; const f = u.field('a query/f'); f.required = true; f.name = 'g'; f.nullable = true; }), want = clone(x), p = want.paths['/o'].get.parameters[0], s = p.content['application/json'].schema;
    p.name = 'g'; p.required = true; s.properties.a = { type: 'array', items: text }; if (v === '3.0') s.nullable = true; else s.type = ['object', 'null'];
    expect([texts(a), out(a), await valid(want)]).toEqual([[], want, true]);
  });
});

// ---- where words and examples are ----
describe.each(['3.0', '3.1'] as V[])('words and examples, in %s', v => {
  const x = (p: Json, more: Json = {}, second: Json = {}) => api(v, { '/o': { get: get({ parameters: [p] }), post: { operationId: 'b', responses: { 200: ok }, ...second } } }, {}, more), one = (y: Json) => y.paths['/o'].get.parameters[0] as Json;
  test('a description is changed where the import reads it', async () => {
    const say = (d?: string) => (u: Udm) => { const e = u.field('a query/q'); if (d === undefined) delete e.description; else e.description = d; };
    expect(one(out((await agreed(await open(x(param(v, 'q', 'query', { ...text, description: 'S' }))), say('N'))).answer))).toEqual(param(v, 'q', 'query', { ...text, description: 'N' }));
    const both = x(param(v, 'q', 'query', { ...text, description: 'S' }, { description: 'P' }));
    expect(one(out((await agreed(await open(both), say('N'))).answer))).toEqual(param(v, 'q', 'query', { ...text, description: 'S' }, { description: 'N' }));
    expect(texts((await agreed(await open(both), say())).answer).join()).toMatch(/another description behind this one/);
  });
  test('what an operation says beside its reference is for this operation only', async () => {
    const y = x({ ...up(v, 'parameters', 'P'), description: 'Here' }, { parameters: { P: param(v, 'q', 'query', text, { description: 'All' }) } }, { parameters: [up(v, 'parameters', 'P')] }), i = await open(y);
    const { answer: a } = await agreed(i, u => { u.field('a query/q').description = 'New'; }, true), want = clone(y);
    one(want).description = 'New';
    expect([texts(a), out(a)]).toEqual([[], want]);
    const { answer: b, now } = await agreed(i, u => { u.field('b query/q').description = 'New'; u.limit('b query/q', 'maxLength', 4); }, true), next = clone(y);
    Object.assign(next.components.parameters.P, { description: 'New', schema: { type: 'string', maxLength: 4 } });
    expect([texts(b), out(b)]).toEqual([[], next]);
    expect(now.doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => e.description) : [])).toEqual(['Here', 'New']);
  });
  const ex = (e: Json) => param(v, 'q', 'query', text, { examples: e });
  test.each([
    ['one of several', ['a', 'c'], { one: { summary: '1', value: 'a' }, two: { summary: '2', value: 'c' } }], ['one less', ['b'], { two: { summary: '2', value: 'b' } }],
    ['one more', ['a', 'b', 'c'], { one: { summary: '1', value: 'a' }, two: { summary: '2', value: 'b' }, example3: { value: 'c' } }], ['none', [], undefined],
  ] as [string, string[], Json | undefined][])('named examples: %s', async (_, next, want) => {
    const i = await open(x(ex({ one: { summary: '1', value: 'a' }, two: { summary: '2', value: 'b' } }))), { answer: a } = await agreed(i, u => { const e = u.field('a query/q'); if (next.length) e.examples = next; else delete e.examples; });
    expect([texts(a), one(out(a))]).toEqual([[], want ? ex(want) : param(v, 'q', 'query', text)]);
  });
  test('an example in the schema, and at both places', async () => {
    const key = v === '3.0' ? { example: 'a' } : { examples: ['a'] }, set = (all: string[]) => (u: Udm) => { u.field('a query/q').examples = all; };
    expect(one(out((await agreed(await open(x(param(v, 'q', 'query', { ...text, ...key }))), set(['z']))).answer))).toEqual(param(v, 'q', 'query', { ...text, ...v === '3.0' ? { example: 'z' } : { examples: ['z'] } }));
    const both = x(param(v, 'q', 'query', { ...text, ...key }, { example: 'b' }));
    expect(one(out((await agreed(await open(both), set(['z', 'a']))).answer))).toEqual(param(v, 'q', 'query', { ...text, ...key }, { example: 'z' }));
    expect(texts((await agreed(await open(both), set(['b', 'z']))).answer).join()).toMatch(/examples at two places/);
  });
  test('it is not deprecated any more', async () => {
    expect(one(out((await agreed(await open(x(param(v, 'q', 'query', text, { deprecated: true }))), u => { delete u.field('a query/q').deprecated; })).answer))).toEqual(param(v, 'q', 'query', text));
  });
  test('a type of a parameter can be a named schema with single values, and nothing else', async () => {
    const y = api(v, { '/o': { get: get({ parameters: [param(v, 'q', 'query', text)] }) } }, { S: { type: 'string', enum: ['a'] }, L: { type: 'array', items: text } }), i = await open(y), to = (n: string) => (u: Udm) => { u.field('a query/q').type = u.ref(n); };
    expect(one(out((await agreed(i, to('S'))).answer))).toEqual({ name: 'q', in: 'query', schema: ref(v, 'S') });
    const { answer: a } = await agreed(i, to('L'));
    expect([a.files, texts(a).join()]).toEqual([undefined, expect.stringMatching(/how a single value is written/)]);
  });
});

// ---- what is asked, and what is kept ----
describe.each(ALL)('decisions, in %s', v => {
  const x = () => api(v, { '/o': { get: get({ parameters: [up(v, 'parameters', 'P')] }), post: other(v, { parameters: [up(v, 'parameters', 'P')] }) } }, {}, { parameters: { P: param(v, 'p', 'query', { type: 'integer' }) } });
  const change = (u: Udm) => u.limit('a query/p', 'maximum', 5);
  test('nothing is written before it is confirmed, all operations are named, and a copy for one is not offered', async () => {
    const { answer: a } = await update(await open(x()), change), [row] = a.rows, o = row.options!.find(o => o.choice === 'for-all')!;
    expect([a.files, row.options!.map(o => o.choice), o.impact!.owner]).toEqual([undefined, ['for-all', 'undo'], { kind: 'part', name: 'P' }]);
    expect(o.impact!.api!.uses.map(u => [u.method, u.address, u.part, u.name, u.chosen, u.line! > 1])).toEqual([['GET', '/o', 'query', 'p', true, true], ['POST', '/o', 'query', 'p', true, true]]);
    expect(o.follow.map(f => f.at)).toEqual(['b query / p']);
    expect(o.impact!.api!.callers.request.join()).toMatch(/Calls with values of today can fail/);
  });
  test('an operation that was not imported is named too', async () => {
    const i = (await imported([{ path: 'api.json', bytes: bytes(asText(x(), false)) }], { chosen: ['/paths/~1o/get'] }))!, { answer: a, asked } = await agreed(i, change), want = x();
    Object.assign(v === '2.0' ? want.parameters.P : want.components.parameters.P.schema, { maximum: 5 });
    expect([asked[0].state, asked[0].options![0].impact!.api!.uses.map(u => [u.method, u.chosen]), out(a)]).toEqual(['confirm', [['GET', true], ['POST', false]], want]);
  });
  test('a decision is kept, counts only for its change, and can be taken back and made again', async () => {
    const i = await open(x()), { now, answer: a } = await agreed(i, change, true), again = readCompanion(JSON.parse(companionText(now.companion)), now.doc) as Imported['companion'];
    expect([again, again.sourceVersion]).toEqual([now.companion, i.companion.sourceVersion]);
    const same = (await updateOriginal({ ...now, companion: again })).files![0].bytes;
    expect(same).toEqual(a.files![0].bytes);
    // Undo, and redo: what was decided is there again with the state that it was made for.
    const back = undone(now.doc, now.companion, new Set(a.rows.map(r => r.id)))!;
    expect((await updateOriginal({ ...now, doc: back })).files![0].bytes).toEqual(i.files[0].bytes);
    expect((await updateOriginal({ ...now, doc: structuredClone(now.doc) })).files![0].bytes).toEqual(same);
    const { answer: b } = await update({ ...now }, u => u.limit('a query/p', 'maximum', 6));
    expect([b.files, b.rows.some(r => r.state === 'confirm' || r.state === 'conflict')]).toEqual([undefined, true]);
  });
  test('one of two fields that share it has another change: nobody can decide it for both', async () => {
    const { answer: a } = await agreed(await open(x()), u => { change(u); u.limit('b query/p', 'maximum', 6); }, true);
    expect([a.files, a.problem]).toEqual([undefined, undefined]);
    // The same change in both is one change.
    const { answer: b } = await agreed(await open(x()), u => { change(u); u.limit('b query/p', 'maximum', 5); }, true);
    expect([texts(b), b.files !== undefined]).toEqual([[], true]);
  });
  test('a link that does not lead to its parameter any more is a problem, and nothing is written', async () => {
    const i = await open(x()), links = JSON.stringify(i.companion).replaceAll('parameters/P', 'parameters/Q'), { answer: a } = await update({ ...i, companion: JSON.parse(links) }, change);
    expect([a.files, a.problem !== undefined || a.rows.every(r => r.state !== 'updated')]).toEqual([undefined, true]);
  });
  test.each([1, 2, 3, 4, 5, 6])('an import of reading %i keeps its reading', async reading => {
    const file = bytes(asText(x(), false)), { importSchema } = await import('../../src/domain/convert/convert'), { companionOf } = await import('../../src/domain/convert/companion'), { sha256 } = await import('../../src/domain/convert/sha256');
    const a = await importSchema({ files: [{ path: 'api.json', bytes: file }], main: 'api.json', used: [], reading });
    const doc = { id: 'udm_it', version: '1', name: 'It', source: { format: 'openapi', main: 'api.json', links: 'it.source.json' }, definitions: a.conversion.result! };
    const i = { doc, companion: companionOf(doc, [{ path: 'api.json', sha256: sha256(file) }], { links: a.links, definitions: a.conversion.result!, import: { chosen: a.choices.map(c => c.key), ...reading > 1 && { reading } } }), files: [{ path: 'api.json', bytes: file }] };
    const { answer: b, now } = await agreed(i, u => { change(u); const e = u.field('a query/p'); e.name = 'n'; e.required = true; e.description = 'D'; }, true), want = x(), p = v === '2.0' ? want.parameters.P : want.components.parameters.P;
    Object.assign(v === '2.0' ? p : p.schema, { maximum: 5 }); Object.assign(p, { name: 'n', required: true, description: 'D' });
    expect([b.problem, texts(b), out(b), now.companion.import.reading]).toEqual([undefined, [], want, i.companion.import.reading]);
  });
});

test('two addresses with one path are both named, and both are looked at for the name', async () => {
  const x = api('3.1', { '/o': { $ref: '#/components/pathItems/I' }, '/p': { $ref: '#/components/pathItems/I' } }, {}, { pathItems: { I: { parameters: [param('3.1', 'q', 'query', text)], get: { responses: { 200: ok } } } } }), i = await open(x), d = i.doc.definitions.find(d => d.name?.endsWith(' query'))!;
  const { answer: a, asked } = await agreed(i, u => { u.object(u.named(d.name!)).elements[0].name = 'r'; }, true), want = clone(x);
  want.components.pathItems.I.parameters[0].name = 'r';
  expect([texts(a), out(a), [...new Set(asked[0].options![0].impact!.api!.uses.map(u => u.address))].sort()]).toEqual([[], want, ['/o', '/p']]);
});
test.each(ALL)('a parameter of an API with several files is changed where it is, in %s', async v => {
  const x = api(v, { '/o': { get: get({ parameters: [param(v, 'q', 'query', text), { $ref: 'more.json#/P' }] }) } }), i = (await imported([{ path: 'api.json', bytes: bytes(asText(x, false)) }, { path: 'more.json', bytes: bytes(asText({ P: param(v, 'p', 'query', text) }, false)) }]))!;
  for (const [n, file] of [['q', 'api.json'], ['p', 'more.json']] as const) { const { answer: a } = await agreed(i, u => { u.field(`a query/${n}`).description = 'New'; }, true); expect([texts(a), a.files!.filter(f => f.hunks).map(f => f.path)]).toEqual([[], [file]]); }
});

// ---- many files ----
describe.each(ALL)('random APIs, in %s', v => {
  test('every change is right or refused, and an independent validator agrees', async () => {
    const r = new Random(4711), count = { written: 0, refused: 0 };
    for (let n = 0; n < 40; n++) {
      const x = randomApi(r, v), i = await imported([{ path: 'api.json', bytes: bytes(JSON.stringify(x, null, 2)) }]);
      if (!i) continue;
      const groups = i.doc.definitions.filter(d => / (query|headers|path)$/.test(d.name ?? '') && 'object' in d.type);
      for (const d of groups.slice(0, 3)) {
        const e = ('object' in d.type ? d.type.object.elements : [])[0], path = `Group/${e.name}`, kind = r.below(3), response = /\d+ headers$|default headers$|Bad headers$/.test(d.name!);
        const { answer: a } = await agreed(i, all => { const u = Object.create(all) as Udm; u.named = n => all.named(n === 'Group' ? d.name! : n); if (kind === 0) u.field(path).name = 'fresh'; else if (kind === 1) u.field(path).description = 'New'; else u.limit(path, 'enum', 'builtin' in e.type && e.type.builtin === 'integer' ? [1, 2] : ['s']); }, true);
        expect(a.problem).toBeUndefined();
        if (!a.files) { expect(texts(a).length).toBeGreaterThan(0); count.refused++; continue; }
        count.written++;
        const y = out(a), flat = (z: Json) => { const all: Json[] = []; JSON.stringify(z, (_, q: Json) => { if (q && typeof q === 'object' && !Array.isArray(q) && (('in' in q && 'name' in q))) all.push(q); return q; }); return all; };
        expect([await valid(y), Object.keys(y.paths)]).toEqual([await valid(x), Object.keys(x.paths)]);
        if (kind !== 0 || !response) { const [p, q] = [flat(x), flat(y)]; expect(q).toHaveLength(p.length); expect(q.filter((z, k) => JSON.stringify(z) !== JSON.stringify(p[k])).length).toBe(response ? 0 : 1); }
        if (kind === 2 && !response) { const [p, q] = [flat(x), flat(y)], at = q.findIndex((z, k) => JSON.stringify(z) !== JSON.stringify(p[k])), s = v === '2.0' ? { type: q[at].type, enum: q[at].enum } : q[at].schema; if (!JSON.stringify(s).includes('$ref')) expect(await judge({ $schema: 'https://json-schema.org/draft/2020-12/schema', ...s }, [1, 2, 's', 3, 't'])).toEqual(s.type === 'integer' ? [true, true, false, false, false] : [false, false, true, false, false]); }
      }
    }
    expect(count.written).toBeGreaterThan(count.refused);
  }, 30_000);
});
