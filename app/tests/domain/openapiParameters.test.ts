import { describe, expect, test } from 'vitest';
import type { Element } from '../../src/domain/formats';
import { ALL, answer, api, asText, param, valid, type Json, type V } from './apis';
import { clone, get, header, ok, open, other, out, shared, text, texts, up } from './parameters';
import { agreed, textOf, type Udm } from './updating';

// Parameters and headers, at each place where they can be, in each version. What the file should say after a change is written
// here a second time, by hand and without the application, and the whole file is compared with it. So a change at a wrong
// place, or one more change, is always found.

// ---- each change at each place ----
type Where = 'query' | 'header' | 'response';
interface Place { where: Where; versions?: V[]; /** The definition of UDM. */ of: string; put: (v: V, x: Json) => Json; at: (v: V, x: Json) => Json; /** How many operations have it. */ uses: number; /** The object with its name as a key. */ list?: (v: V, x: Json) => Json }
const base = (): Json => ({ type: 'integer', minimum: 1, maximum: 100, default: 10, 'x-kept': [1] });
const made = (v: V, where: string, s: Json) => param(v, 'X-One', where, s, { description: 'Old', 'x-more': { a: 1 } });
const PLACES: Record<string, Place> = {
  ...Object.fromEntries((['query', 'header'] as const).flatMap((where): [string, Place][] => {
    const of = `a ${where === 'query' ? 'query' : 'headers'}`;
    return [
      [`${where}, of the operation`, { where, of, uses: 1, put: (v, s) => api(v, { '/o': { get: get({ parameters: [param(v, 'first', where, text), made(v, where, s)] }), post: other(v) } }), at: (_, x) => x.paths['/o'].get.parameters[1] }],
      [`${where}, of the address`, { where, of, uses: 2, put: (v, s) => api(v, { '/o': { parameters: [made(v, where, s)], get: get({ parameters: [param(v, 'first', where, text)] }), post: other(v) } }), at: (_, x) => x.paths['/o'].parameters[0] }],
      [`${where}, shared`, { where, of, uses: 3, put: (v, s) => api(v, { '/o': { get: get({ parameters: [up(v, 'parameters', 'P')] }), post: other(v, { parameters: [param(v, 'first', where, text), up(v, 'parameters', 'P')] }) }, '/p': { parameters: [up(v, 'parameters', 'P')], get: { responses: { 200: ok } } } }, {}, { parameters: { P: made(v, where, s) } }), at: (v, x) => shared(v, x, 'parameters').P }],
    ];
  })),
  'header of a good response': { where: 'response', of: 'a 200 headers', uses: 1, put: (v, s) => api(v, { '/o': { get: get({ responses: { 200: answer(v, text, undefined, { headers: { First: header(v, text), 'X-One': header(v, s, { description: 'Old', 'x-more': 1 }) } }), 404: { ...ok, headers: { 'X-One': header(v, s) } } } }) } }), at: (_, x) => x.paths['/o'].get.responses[200].headers['X-One'], list: (_, x) => x.paths['/o'].get.responses[200].headers },
  'header of an error': { where: 'response', of: 'a 404 headers', uses: 1, put: (v, s) => api(v, { '/o': { get: get({ responses: { 200: { ...ok, headers: { 'X-One': header(v, s) } }, 404: { ...ok, headers: { 'X-One': header(v, s, { description: 'Old' }) } } } }) } }), at: (_, x) => x.paths['/o'].get.responses[404].headers['X-One'], list: (_, x) => x.paths['/o'].get.responses[404].headers },
  'header of a shared response': { where: 'response', of: 'Bad headers', uses: 2, put: (v, s) => api(v, { '/o': { get: get({ responses: { 200: ok, default: up(v, 'responses', 'Bad') } }), post: other(v, { responses: { 400: up(v, 'responses', 'Bad') } }) } }, {}, { responses: { Bad: { ...ok, headers: { 'X-One': header(v, s, { description: 'Old' }) } } } }), at: (v, x) => shared(v, x, 'responses').Bad.headers['X-One'], list: (v, x) => shared(v, x, 'responses').Bad.headers },
  'shared header': { where: 'response', versions: ['3.0', '3.1'], of: 'a 200 headers', uses: 3, put: (v, s) => api(v, { '/o': { get: get({ responses: { 200: { ...ok, headers: { 'X-One': up(v, 'headers', 'H'), Same: header(v, text) } }, 404: { ...ok, headers: { 'X-Else': up(v, 'headers', 'H') } } } }), post: other(v, { responses: { 200: { ...ok, headers: { 'X-One': up(v, 'headers', 'H') } } } }) } }, {}, { headers: { H: header(v, s, { description: 'Old' }) } }), at: (v, x) => shared(v, x, 'headers').H, list: (_, x) => x.paths['/o'].get.responses[200].headers },
};
const rekey = (o: Json, from: string, to: string) => { const all = Object.entries(o); for (const k of Object.keys(o)) delete o[k]; for (const [k, v] of all) o[k === from ? to : k] = v; };
/** "p" is the parameter as it should be, and "s" is where its schema is. A text is why it is refused. */
interface Edit { change: (e: Element, u: Udm, path: string) => void; want: (p: Json, s: Json, v: V) => void; refused?: (v: V, w: Where) => RegExp | undefined; remark?: true; schema?: Json }
const EDITS: Record<string, Edit> = {
  'a new description': { change: e => { e.description = 'New: "a"\nb'; }, want: p => { p.description = 'New: "a"\nb'; }, remark: true },
  'no description': { change: e => { delete e.description; }, want: p => { delete p.description; }, remark: true },
  required: { change: e => { e.required = true; }, want: p => { p.required = true; }, refused: (v, w) => v === '2.0' && w === 'response' ? /cannot say whether a header/ : undefined },
  'another limit': { change: (_, u, p) => u.limit(p, 'maximum', 50), want: (_, s) => { s.maximum = 50; } },
  'a new limit': { change: (_, u, p) => u.limit(p, 'enum', [10, 20]), want: (_, s) => { s.enum = [10, 20]; } },
  'no limit': { change: (_, u, p) => u.limit(p, 'minimum', undefined), want: (_, s) => { delete s.minimum; } },
  'another default': { change: e => { e.default = 20; }, want: (_, s) => { s.default = 20; } },
  'no default': { change: e => { delete e.default; }, want: (_, s) => { delete s.default; } },
  'another single type': { change: (_, u, p) => u.limit3(p, { builtin: 'decimal' }), want: (_, s) => { s.type = 'number'; } },
  'a format': { schema: text, change: e => { e.type = { builtin: 'date' }; }, want: (_, s) => { s.format = 'date'; } },
  'a text with limits': { schema: { type: 'string', pattern: '^a+$' }, change: (_, u, p) => { u.limit(p, 'maxLength', 5); u.limit(p, 'pattern', undefined); }, want: (_, s) => { s.maxLength = 5; delete s.pattern; } },
  'a default that does not fit': { change: e => { e.default = 'a'; }, want: () => {}, refused: () => /default "a" does not fit the type "integer"/ },
  'a default outside of the limits': { change: e => { e.default = 101; }, want: () => {}, refused: () => /default 101 does not fit the limit "maximum"/ },
  'a limit that the default does not fit': { change: (_, u, p) => u.limit(p, 'maximum', 5), want: () => {}, refused: () => /default 10 does not fit the limit "maximum"/ },
  'a type that the default does not fit': { schema: { type: 'integer', default: 1 }, change: e => { e.type = { builtin: 'string' }; }, want: () => {}, refused: () => /default 1 does not fit the type "string"/ },
  'null': { change: e => { e.nullable = true; }, want: () => {}, refused: v => v === '2.0' ? /cannot say that a value can be null/ : /how null is written/ },
  'a list': { schema: text, change: e => { e.type = { array: { items: { builtin: 'string' } } }; }, want: () => {}, refused: () => /a list, the original also has to say how it is written/ },
  'an object': { schema: text, change: (e, u) => { e.type = u.define({ type: { object: { elements: [] } } }); }, want: () => {}, refused: () => /an object, the original also has to say how it is written/ },
  'anything': { schema: text, change: e => { e.type = { builtin: 'any' }; }, want: () => {}, refused: () => /how .* written/ },
  deprecated: { change: e => { e.deprecated = true; }, want: p => { p.deprecated = true; }, refused: v => v === '2.0' ? /cannot say that a field is deprecated/ : undefined },
  'an example': { change: e => { e.examples = [20]; }, want: p => { p.example = 20; }, refused: v => v === '2.0' ? /has no place for an example/ : undefined, remark: true },
  'two examples': { change: e => { e.examples = [20, 30]; }, want: p => { p.examples = { example1: { value: 20 }, example2: { value: 30 } }; }, refused: v => v === '2.0' ? /has (no place for an|a place for only one) example/ : undefined, remark: true },
  'read only': { change: e => { e.access = 'readOnly'; }, want: () => {}, refused: () => /./ },
};
describe.each(ALL.flatMap(v => (['json', 'yaml'] as const).map(end => [v, end] as const)))('OpenAPI %s as %s', (v, end) => {
  const yaml = end === 'yaml';
  describe.each(Object.entries(PLACES).filter(([, p]) => !p.versions || p.versions.includes(v)))('%s', (_, place) => {
    const path = `${place.of}/X-One`;
    test.each(Object.entries(EDITS))('%s', async (_, edit) => {
      const was = place.put(v, edit.schema ?? base()), i = await open(asText(was, yaml), `api.${end}`);
      expect(await valid(was)).toBe(true);
      const { answer: a, asked } = await agreed(i, u => edit.change(u.field(path), u, path), true), why = edit.refused?.(v, place.where);
      if (why) { expect([a.files, a.problem, a.rows.length > 0 && a.rows.every(r => r.state !== 'updated')]).toEqual([undefined, undefined, true]); expect(texts(a).join('\n')).toMatch(why); return; }
      expect([a.problem, texts(a)]).toEqual([undefined, []]);
      const want = clone(was), p = place.at(v, want);
      edit.want(p, v === '2.0' ? p : p.schema, v);
      expect(out(a, yaml)).toEqual(want);
      expect(await valid(want)).toBe(true);
      // Nobody has to agree to words that only a reader sees, unless another field of UDM shares them.
      const said = asked[0]?.options!.find(o => o.impact)!.impact!.api!.uses;
      if (edit.remark && (place.uses === 1 || place.of === 'Bad headers')) expect(asked).toEqual([]);
      else expect(new Set(said!.map(u => `${u.method} ${u.address} ${u.status}`)).size).toBe(place.uses);
    });
    test('another name', async () => {
      const was = place.put(v, base()), i = await open(asText(was, yaml), `api.${end}`), { answer: a, asked } = await agreed(i, u => { u.field(path).name = 'X-Two'; }, true), want = clone(was);
      if (place.list) rekey(place.list(v, want), 'X-One', 'X-Two'); else place.at(v, want).name = 'X-Two';
      expect([a.problem, texts(a), out(a, yaml), await valid(want)]).toEqual([undefined, [], want, true]);
      // The name of a header stands in its response, also if the header itself is shared.
      expect(asked[0].options!.find(o => o.impact)!.impact!.api!.uses.every(u => u.name === 'X-One')).toBe(true);
      const [x, y] = [i.files[0].bytes, a.files![0].bytes].map(b => textOf(b).split('\n'));
      expect(y.filter((l, n) => l !== x[n])).toHaveLength(1);
    });
    test('several changes at once', async () => {
      const was = place.put(v, base()), i = await open(asText(was, yaml), `api.${end}`), can = v !== '2.0' || place.where !== 'response';
      const { answer: a } = await agreed(i, u => { u.limit(path, 'maximum', 50); const e = u.field(path); e.description = 'New'; e.default = 5; if (can) e.required = true; e.name = 'X-Two'; }, true), want = clone(was), p = place.at(v, want);
      Object.assign(v === '2.0' ? p : p.schema, { maximum: 50, default: 5 }); p.description = 'New'; if (can) p.required = true;
      if (place.list) rekey(place.list(v, want), 'X-One', 'X-Two'); else p.name = 'X-Two';
      expect([a.problem, texts(a)]).toEqual([undefined, []]);
      expect(out(a, yaml)).toEqual(want);
    });
  });
});
