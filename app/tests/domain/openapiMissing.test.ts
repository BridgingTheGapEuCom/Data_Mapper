import { describe, expect, test } from 'vitest';
import { ALL, answer, api, param, ref, type Json, type V } from './apis';
import { clone, text, texts } from './parameters';
import { openAll, outAll } from './severalFiles';
import { agreed, type Udm } from './updating';

// A reference that leads out of the chosen files. What is behind it can use only what a part of its kind can refer to, by
// the rules of OpenAPI. A change of something else is possible. A change of what it could use is not.

const P = '/paths/~1orders/get', GONE = { $ref: 'gone.json#/X' };
/** Where the reference is. The operation that has it was not imported. */
const PLACES: Record<string, (v: V, x: Json) => void> = {
  schema: (v, x) => { x.paths['/lost'].get.responses[200] = answer(v, GONE); },
  response: (_, x) => { x.paths['/lost'].get.responses[200] = GONE; },
  parameter: (_, x) => { x.paths['/lost'].get.parameters = [GONE]; },
  'whole address': (_, x) => { x.paths['/lost'] = GONE; },
  header: (v, x) => { x.paths['/lost'].get.responses[200] = answer(v, text, undefined, { headers: { 'X-L': GONE } }); },
  request: (_, x) => { x.paths['/lost'].get.requestBody = GONE; },
  link: (v, x) => { x.paths['/lost'].get.responses[200] = answer(v, text, undefined, { links: { next: GONE } }); },
  callback: (_, x) => { x.paths['/lost'].get.callbacks = { done: GONE }; },
  example: (_, x) => { x.paths['/lost'].get.responses[200] = { description: 'x', content: { 'application/json': { schema: text, examples: { one: GONE } } } }; },
};
const CHANGES: Record<string, (u: Udm) => void> = {
  'name of a parameter': u => { u.field('list query/q').name = 'r'; }, 'shared parameter': u => { u.field('list query/shared').required = true; }, 'limit of a parameter': u => u.limit('list query/q', 'maxLength', 5),
  'name of a header': u => { u.field(`${u.all.find(d => /headers$/.test(d.name ?? ''))!.name}/X-N`).name = 'X-M'; },
  'field inside of an operation': u => { u.field(`${u.all.find(d => 'object' in d.type && d.type.object.elements.some(e => e.name === 'own'))!.name}/own`).name = 'mine'; },
  'field of a named schema': u => { u.field('Named/id').name = 'key'; }, 'name of a schema': u => { u.named('Named').name = 'Other'; },
};
const all = Object.keys(CHANGES), PARTS = ['name of a parameter', 'shared parameter', 'name of a header'];
/** What can still be changed. In 2.0, a parameter is described without a schema, and a response has no links. */
const POSSIBLE: Record<string, Partial<Record<V, string[]>>> = {
  schema: { '2.0': [...PARTS, 'limit of a parameter'], '3.0': PARTS, '3.1': PARTS },
  response: { '2.0': ['name of a parameter', 'shared parameter', 'limit of a parameter'], '3.0': [], '3.1': [] },
  parameter: { '2.0': ['name of a header'], '3.0': ['name of a header'], '3.1': ['name of a header'] },
  'whole address': { '2.0': [], '3.0': [], '3.1': [] },
  header: { '3.0': PARTS, '3.1': PARTS }, request: { '3.0': PARTS, '3.1': PARTS },
  link: { '3.0': [], '3.1': [] }, callback: { '3.0': [], '3.1': [] }, example: { '3.0': all, '3.1': all },
};
const make = (v: V): Json => api(v, { '/orders': { get: { operationId: 'list', parameters: [param(v, 'q', 'query', text), { $ref: v === '2.0' ? '#/parameters/S' : '#/components/parameters/S' }], responses: { 200: answer(v, { type: 'object', properties: { own: text, named: ref(v, 'Named') } }, undefined, { headers: { 'X-N': v === '2.0' ? text : { schema: text } } }) } } }, '/lost': { get: { responses: { 200: { description: 'x' } } } } }, { Named: { type: 'object', properties: { id: text } } }, { parameters: { S: param(v, 'shared', 'query', text) } });

describe.each(ALL.flatMap(v => Object.keys(PLACES).filter(k => POSSIBLE[k][v]).map(k => [v, k] as const)))('in %s, a missing %s', (v, place) => {
  test.each(all)('and a change: %s', async what => {
    const x = make(v);
    PLACES[place](v, x);
    const i = await openAll({ 'api.json': x }, { chosen: [P] }), { answer: a, asked } = await agreed(i, CHANGES[what], true);
    if (!POSSIBLE[place][v]!.includes(what)) { expect([a.files, texts(a)]).toEqual([undefined, [expect.stringMatching(/^It is not certain what else uses this.*gone\.json#\/X/)]]); return; }
    expect(texts(a)).toEqual([]);
    // The reference itself stays as it was, and nobody is told that it could use this.
    const now = outAll(a.files!)['api.json'], was = clone(x);
    expect(now.paths['/lost']).toEqual(was.paths['/lost']);
    expect(now).not.toEqual(was);
    expect(asked.flatMap(r => r.options!.flatMap(o => o.impact?.api?.unsure ?? []))).toEqual([]);
  });
});
test.each(ALL)('a reference in a place that nobody understands could use everything, in %s', async v => {
  const x = make(v);
  x['x-more'] = { some: GONE };
  for (const what of all) expect((await agreed(await openAll({ 'api.json': x }, { chosen: [P] }), CHANGES[what], true)).answer.files, what).toBeUndefined();
});
