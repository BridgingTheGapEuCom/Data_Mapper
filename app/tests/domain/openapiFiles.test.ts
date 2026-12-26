import { registerSchema, unregisterSchema, validate as judge } from '@hyperjump/json-schema/draft-2020-12';
import { describe, expect, test } from 'vitest';
import { companionOf, companionText, placesIn, readCompanion } from '../../src/domain/convert/companion';
import { importSchema } from '../../src/domain/convert/convert';
import { sha256 } from '../../src/domain/convert/sha256';
import { undone } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import { ALL, param, randomApi, valid, type Json, type V } from './apis';
import { clone, ok, text, texts } from './parameters';
import { bundled, filesOf, names, openAll, outAll, tree, type Tree } from './severalFiles';
import { joined, split } from './splitApi';
import { Random } from './random';
import { agreed, imported, textOf, update, type Imported, type Udm } from './updating';

// Changes in an API that has several files: each one goes to where it is described, all operations over all files are
// known, and nothing is given out if one of the files cannot be written.

const FORMS = ALL.flatMap(v => [false, true].map(yaml => [v, yaml ? 'YAML' : 'JSON', yaml] as const));
let count = 0;
/** What an independent validator says about a message, for a schema of the API that was put together. */
async function fits(api: Json, at: string, message: unknown) {
  const id = `https://test.example/${++count}`, all = JSON.parse(JSON.stringify(api.definitions ?? api.components.schemas).replaceAll(/#\/(definitions|components\/schemas)\//g, '#/$defs/')) as Json;
  registerSchema({ $schema: 'https://json-schema.org/draft/2020-12/schema', $id: id, $defs: all, $ref: `#/$defs/${at}` } as never);
  try { return (await judge(id, message as never)).valid; } finally { unregisterSchema(id); }
}
const sent = (api: Json) => { const r = api.paths['/orders'].get.responses[200]; return ((r.schema ?? r.content['application/json'].schema).$ref as string).split('/').at(-1)!; };

describe.each(FORMS)('several files, in %s as %s', (v, _, yaml) => {
  const n = names(yaml), list = v === '2.0' ? (t: Tree) => t[n.main].definitions as Json : (t: Tree) => t[n.main].components.schemas as Json, rules = (p: Json) => v === '2.0' ? p : p.schema;
  const problem = (t: Tree) => { const p = t[n.parts].Problem; return v === '2.0' ? p.schema : p.content['application/json'].schema; };
  /** Written, valid, and nothing else is different: not a letter in the other files. */
  async function check(change: (u: Udm) => void, want: (t: Tree) => void, uses?: string[]) {
    const t = tree(v, yaml), i = await openAll(t), { answer: a, asked, now } = await agreed(i, change, true), expected = clone(t);
    want(expected);
    expect([a.problem, texts(a)]).toEqual([undefined, []]);
    expect(outAll(a.files!)).toEqual(expected);
    const changed = Object.keys(t).filter(f => JSON.stringify(t[f]) !== JSON.stringify(expected[f])).sort();
    expect(a.files!.filter(f => f.hunks).map(f => f.path).sort()).toEqual(changed);
    for (const [k, f] of a.files!.entries()) { expect(f.path).toBe(i.files[k].path); if (!f.hunks) expect(f.bytes).toEqual(i.files[k].bytes); else expect(f.places!.length).toBeGreaterThan(0); }
    const one = bundled(outAll(a.files!), n.main);
    expect(await valid(one)).toBe(true);
    if (uses) expect([...new Set(asked.flatMap(r => r.options!.flatMap(o => o.impact?.api?.uses ?? [])).map(u => `${u.method} ${u.address} ${u.part} ${u.status ?? u.name ?? ''}`.trim()))].sort()).toEqual(uses);
    if (asked.length) expect([...new Set(asked.flatMap(r => r.options!.filter(o => o.impact).at(-1)!.files))].every(f => changed.includes(f))).toBe(true);
    return { a, asked, i, now, one };
  }
  const ORDER = ['GET /items response 200', 'GET /orders response 200', 'POST /orders request'];

  test('without a change, every file is the same', async () => {
    const i = await openAll(tree(v, yaml));
    expect(i.files.map(f => f.path)).toEqual([n.main, ...i.files.slice(1).map(f => f.path)]);
    expect(i.files.length).toBe(5);
    expect((await update(i, () => {})).answer.files).toEqual(i.files);
    expect(await valid(bundled(tree(v, yaml), n.main))).toBe(true);
  });
  test('a schema that is a file of its own, over three ways to it', async () => {
    const { one } = await check(u => { u.field('Order/id').name = 'key'; }, t => { const o = t[n.order]; o.properties = { key: o.properties.id, to: o.properties.to, parent: o.properties.parent, first: o.properties.first }; o.required = ['key']; }, ORDER);
    expect([await fits(one, sent(one), { key: 'a', parent: { key: 'b' } }), await fits(one, sent(one), { id: 'a' }), await fits(one, sent(one), { key: 'a', parent: { id: 'b' } })]).toEqual([true, false, false]);
  });
  test('a schema in a list of another file, that is used over others', async () => {
    const { one } = await check(u => { u.limit('Address/city', 'maxLength', 5); }, t => { t[n.common].definitions.Address.properties.city.maxLength = 5; }, ['GET /items response 200', 'GET /items response 404', 'GET /orders response 200', 'GET /orders response 404', 'POST /orders request', 'POST /orders response 200']);
    expect([await fits(one, sent(one), { id: 'a', to: { city: '12345' } }), await fits(one, sent(one), { id: 'a', to: { city: '123456' } })]).toEqual([true, false]);
  });
  test('a new field, a field that goes, and one that is required', async () => {
    await check(u => u.add('Address', 'country', { builtin: 'string' }), t => { t[n.common].definitions.Address.properties.country = text; });
    await check(u => u.drop('Address/zip'), t => { delete t[n.common].definitions.Address.properties.zip; });
    await check(u => { u.field('Line/nr').required = true; }, t => { t[n.common].definitions.Line.required = ['nr']; });
  });
  test('the name of a schema: all files that refer to it change, and no other one', async () => {
    const { a } = await check(u => { u.named('Address').name = 'Place'; }, t => {
      const d = t[n.common].definitions, to = (s: Json) => { s.$ref = s.$ref.replace('Address', 'Place'); };
      t[n.common].definitions = { Place: d.Address, Line: d.Line };
      to(t[n.order].properties.to); to(list(t).Local.properties.home); to(problem(t).properties.at);
    });
    expect(a.files!.flatMap(f => f.places ?? []).map(p => p.how).sort()).toEqual(['name', 'reference', 'reference', 'reference']);
  });
  test('a shared parameter in another file', async () => {
    await check(u => { u.field('list query/limit').name = 'most'; }, t => { t[n.parts].Limit.name = 'most'; }, ['GET /items query limit', 'GET /orders query limit']);
    await check(u => u.limit('items query/limit', 'maximum', 9), t => { rules(t[n.parts].Limit).maximum = 9; }, ['GET /items query limit', 'GET /orders query limit']);
    await check(u => { u.field('list query/limit').required = true; }, t => { t[n.parts].Limit.required = true; });
  });
  test('the content of a shared response in another file', async () => {
    await check(u => { u.field(`${u.all.find(d => /404|Problem/.test(d.name ?? ''))!.name}/code`).name = 'type'; }, t => { const s = problem(t); s.properties = { type: s.properties.code, at: s.properties.at }; s.required = ['type']; }, ['GET /items response 404', 'GET /orders response 404']);
  });
  test('a header of a response', async () => {
    await check(u => { u.object(u.all.find(d => /headers$/.test(d.name ?? ''))!).elements[0].type = { builtin: 'string' }; }, t => { const h = t[n.main].paths['/orders'].get.responses[200].headers; if (v === '2.0') h['X-Total'].type = 'string'; else t[n.parts].Total.schema.type = 'string'; }, ['GET /orders response header 200']);
  });
  test('changes in the main file and in two others, in one export', async () => {
    const { a } = await check(u => { u.field('Local/own').name = 'mine'; u.field('Order/id').description = 'New'; u.field('Address/zip').required = true; }, t => { const l = list(t).Local; l.properties = { home: l.properties.home, mine: l.properties.own }; t[n.order].properties.id = { type: 'string', description: 'New' }; t[n.common].definitions.Address.required = ['city', 'zip']; });
    expect(a.files!.filter(f => !f.hunks).map(f => f.path).sort()).toEqual([n.parts, n.item].sort());
  });
  test('a new schema goes to the main file, and the other file refers to it', async () => {
    const { a } = await check(u => { u.define({ name: 'Fresh', type: { object: { elements: [{ id: 'el_f', name: 'f', role: 'property', required: false, nullable: false, type: { builtin: 'string' } }] } } } as never); u.add('Address', 'more', u.ref('Fresh')); }, t => { list(t).Fresh = { type: 'object', properties: { f: text } }; t[n.common].definitions.Address.properties.more = { $ref: `../${n.main}#${v === '2.0' ? '/definitions' : '/components/schemas'}/Fresh` }; });
    expect(a.files!.filter(f => f.hunks)).toHaveLength(2);
  });
  test('if one of the changes is refused, no file is given out', async () => {
    const { answer: a } = await agreed(await openAll(tree(v, yaml)), u => { u.field('Address/zip').description = 'New'; u.object(u.named('items query')).elements = []; }, true);
    expect([a.files, a.rows.map(r => r.state).sort()]).toEqual([undefined, ['unsupported', 'updated']]);
  });
  test('a decision is kept, goes with undo and comes back', async () => {
    const { now, i, a, asked } = await check(u => { u.field('Address/city').name = 'town'; }, t => { const d = t[n.common].definitions.Address; d.properties = { town: d.properties.city, zip: d.properties.zip }; d.required = ['town']; });
    const again = readCompanion(JSON.parse(companionText(now.companion)), now.doc);
    expect(again).toEqual(now.companion);
    expect((await updateOriginal({ ...now, companion: again as Imported['companion'] })).files!.map(f => f.bytes)).toEqual(a.files!.map(f => f.bytes));
    expect((await updateOriginal({ ...now, doc: undone(now.doc, now.companion, new Set([asked[0].id]))! })).files!.map(f => f.bytes)).toEqual(i.files.map(f => f.bytes));
  });
  test('a place that gives several fields names all of them', async () => {
    const { a, i } = await check(u => { u.field('list query/limit').name = 'most'; }, t => { t[n.parts].Limit.name = 'most'; }), all = Object.entries(placesIn(i.companion)).filter(([id, at]) => id.startsWith('el_') && at.some(l => l.endsWith('#/Limit'))).map(([id]) => id);
    expect(all.length).toBeGreaterThan(1);
    expect([...new Set(a.files!.flatMap(f => f.places ?? []).flatMap(p => p.ids))].sort()).toEqual(all.sort());
  });
  test('all files say where they change, with the line', async () => {
    const { a } = await check(u => { u.limit('Address/city', 'maxLength', 5); }, t => { t[n.common].definitions.Address.properties.city.maxLength = 5; }), [f] = a.files!.filter(f => f.hunks);
    expect([f.path, f.places!.map(p => [p.name, p.how, p.ids.length, p.line! > 1])]).toEqual([n.common, [['Address', 'change', 1, true]]]);
  });
});

describe.each(ALL)('what is certain about several files, in %s', v => {
  const n = names(false), reason = async (t: Tree, change: (u: Udm) => void, more = {}) => { const { answer: a } = await agreed(await openAll(t, more), change, true); return [a.files, ...texts(a)]; };
  test('a file that is missing could use everything, so only what no message has can change', async () => {
    const t = tree(v), P = '/paths/~1orders/get';
    t[n.main].paths['/lost'] = { get: { responses: { 200: { $ref: 'gone.json#/R' } } } };
    expect(await reason(t, u => { u.field('Address/city').name = 'town'; }, { chosen: [P] })).toEqual([undefined, expect.stringMatching(/^It is not certain what else uses this: "gone\.json#\/R" in api\/main\.json, line \d+ leads to something that is not among the files/)]);
    expect(await reason(t, u => { u.named('Address').name = 'Place'; }, { chosen: [P] })).toEqual([undefined, expect.stringMatching(/^It is not certain what else uses this name/)]);
    const { answer: a } = await agreed(await openAll(t, { chosen: [P] }), u => { u.field('Address/city').description = 'New'; }, true);
    expect(a.files!.filter(f => f.hunks).map(f => f.path)).toEqual([n.common]);
  });
  test('a file on the internet is not asked for, and could use it too', async () => {
    const t = tree(v);
    t[n.main].paths['/lost'] = { get: { responses: { 200: { $ref: 'https://schemas.example/gone.json#/R' } } } };
    expect(await reason(t, u => { u.field('Address/city').name = 'town'; }, { chosen: ['/paths/~1orders/get'] })).toEqual([undefined, expect.stringContaining('"https://schemas.example/gone.json#/R"')]);
  });
  test('a reference inside of the files that leads nowhere hides nothing', async () => {
    const t = tree(v);
    t[n.main].paths['/lost'] = { get: { responses: { 200: { $ref: `common/parts.json#/Gone` } } } };
    expect((await reason(t, u => { u.field('Address/city').name = 'town'; }, { chosen: ['/paths/~1orders/get'] }))[0]).toHaveLength(5);
  });
  test('another API among the files uses the same schema: its operations are shown, and were not imported', async () => {
    const t = tree(v), other: Tree = { ...t, 'api/second.json': { ...clone(t[n.main]), paths: { '/second': { get: { parameters: [param(v, 'q', 'query', text)], responses: { 200: v === '2.0' ? { description: 'x', schema: { $ref: '../schemas/order.json' } } : { description: 'x', content: { 'application/json': { schema: { $ref: '../schemas/order.json' } } } } } } } } } };
    const at = v === '2.0' ? 'definitions' : 'components/schemas';
    list(other[n.main]).Far = { type: 'object', properties: { x: { $ref: `second.json#/${at}/Local` } } };
    const { answer: a, asked } = await agreed(await openAll(other), u => { u.field('Order/id').name = 'key'; }, true), uses = asked[0].options![0].impact!.api!.uses;
    expect(uses.filter(u => u.inside).map(u => [u.inside, u.method, u.address, u.chosen])).toEqual([['the API in api/second.json', 'GET', '/second', false]]);
    expect([texts(a), a.files!.filter(f => f.hunks).map(f => f.path)]).toEqual([[], [n.order]]);
    expect(await valid(bundled(outAll(a.files!), n.main)) && await valid(bundled(outAll(a.files!), 'api/second.json'))).toBe(true);
    // One of another version is read by other rules.
    const mixed = clone(other); delete mixed['api/second.json'].swagger; mixed['api/second.json'].openapi = v === '3.0' ? '3.1.0' : '3.0.3';
    expect(await reason(mixed, u => { u.field('Order/id').name = 'key'; })).toEqual([undefined, expect.stringContaining('api/second.json is an API of another version')]);
  });
  const list = (x: Json) => (x.definitions ?? x.components.schemas) as Json;
  test('circles over files', async () => {
    const t = tree(v);
    const { answer: a } = await agreed(await openAll(t), u => { u.field('Line/order').name = 'of'; }, true), d = clone(t);
    d[n.common].definitions.Line.properties = { nr: { type: 'integer' }, of: { $ref: 'order.json' } };
    expect([texts(a), outAll(a.files!)]).toEqual([[], d]);
  });
});

test.each([1, 2, 3, 4, 5, 6])('an import of several files with reading %i keeps its reading', async reading => {
  const n = names(false), files = filesOf(tree('3.0')), a = await importSchema({ files, main: files[0].path, used: [], reading }), all = a.originals.map(o => ({ path: o.path, bytes: files.find(f => f.path === o.file)!.bytes })), [main, ...others] = all.map(f => f.path);
  const doc = { id: 'udm_it', version: '1', name: 'It', source: { format: 'openapi', main, others, links: 'l' }, definitions: a.conversion.result! } as Udm['doc'], companion = companionOf(doc, all.map(f => ({ path: f.path, sha256: sha256(f.bytes) })), { links: a.links, definitions: doc.definitions, import: { chosen: a.choices.map(c => c.key), ...reading > 1 && { reading } } });
  const { answer: b, now } = await agreed({ doc, companion, files: all }, u => { u.field('Address/zip').name = 'code'; }, true), want = tree('3.0'), d = want[n.common].definitions.Address;
  d.properties = { city: d.properties.city, code: d.properties.zip };
  expect([b.problem, texts(b), outAll(b.files!), now.companion.import.reading]).toEqual([undefined, [], want, companion.import.reading]);
});

describe('a JSON Schema with a draft of its own', () => {
  const make = (v: V, $schema: string): Tree => ({ 'api.json': { ...v === '2.0' ? { swagger: '2.0' } : { openapi: v === '3.0' ? '3.0.3' : '3.1.0' }, info: { title: 'T', version: '1' }, paths: { '/a': { get: { responses: { 200: v === '2.0' ? { ...ok, schema: { $ref: 'a.schema.json' } } : { ...ok, content: { 'application/json': { schema: { $ref: 'a.schema.json' } } } } } } } } }, 'a.schema.json': { $schema, title: 'A', type: 'object', properties: { x: text, n: { type: 'integer', exclusiveMinimum: 0 } } } });
  test.each(ALL)('null is written as the draft says it, not as OpenAPI %s', async v => {
    const { answer: a } = await agreed(await openAll(make(v, 'https://json-schema.org/draft/2020-12/schema')), u => { u.field('A/x').nullable = true; }, true);
    expect([texts(a), outAll(a.files!)['a.schema.json'].properties.x]).toEqual([[], { type: ['string', 'null'] }]);
  });
});

describe('YAML with anchors in another file', () => {
  const t = (common: string) => { const all = filesOf(tree('3.0', true)); return all.map(f => f.path === 'schemas/common.yaml' ? { path: f.path, bytes: new TextEncoder().encode(common) } : f); };
  const common = `# kept
definitions:
  Address:
    type: object
    required: [city]
    properties:
      city: &short { type: string, maxLength: 50 } # the town
      zip: *short
  Line: { type: object, properties: { nr: { type: integer }, order: { $ref: order.json } } }
`;
  test('comments and other lines stay, and an alias is not changed in secret', async () => {
    const i = (await imported(t(common)))!;
    const { answer: a } = await agreed(i, u => { u.field('Line/nr').required = true; }, true), f = a.files!.find(f => f.path === 'schemas/common.yaml')!;
    expect(texts(a)).toEqual([]);
    expect(textOf(f.bytes).split('\n').filter((l, n) => l !== common.split('\n')[n])).toHaveLength(1);
    // The text is there once for two fields. Either both change on purpose, or nothing does.
    const { answer: b } = await agreed(i, u => { u.limit('Address/city', 'maxLength', 5); });
    if (b.files) expect(outAll(b.files)['schemas/common.yaml'].definitions.Address.properties).toEqual({ city: { type: 'string', maxLength: 5 }, zip: { type: 'string', maxLength: 50 } });
    else expect(texts(b).length).toBeGreaterThan(0);
  });
});

describe.each(ALL)('random APIs in several files, in %s', v => {
  test('a change gives the same as in one file, or is refused in both', async () => {
    const plain = (x: unknown): string => JSON.stringify(x, (_, y: unknown) => y && typeof y === 'object' && !Array.isArray(y) ? Object.fromEntries(Object.entries(y).sort(([a], [b]) => a < b ? -1 : 1)) : y), r = new Random(99), count = { written: 0, refused: 0 };
    for (let n = 0; n < 25; n++) {
      // Which schema a field decides about depends on the file, so this is not the same in several files.
      const x = JSON.parse(JSON.stringify(randomApi(r, v), (k, y: unknown) => k === 'discriminator' ? undefined : y)) as Json, parts = split(x);
      expect(joined(parts)).toEqual(x);
      const one = await imported(filesOf({ 'main.json': x })), two = await imported(filesOf(parts));
      // Some have a schema that contradicts itself. If nothing uses it, only the import of the single file looks at it.
      if (one) expect(two).toBeDefined();
      if (!one || !two) continue;
      const names = one.doc.definitions.filter(d => /^[A-D]$/.test(d.name ?? '') && 'object' in d.type && two.doc.definitions.some(e => e.id === d.id && e.name === d.name)).map(d => d.name!);
      for (const name of names.slice(0, 3)) {
        const kind = r.below(4), change = (u: Udm) => { const e = u.object(u.named(name)).elements.find(e => e.name === 'kind'); if (!e) return; if (kind === 0) e.name = 'sort'; else if (kind === 1) e.required = false; else if (kind === 2) u.named(name).name = `${name}2`; else u.add(name, 'fresh', { builtin: 'integer' }); };
        const [a, b] = [await agreed(one, change, true), await agreed(two, change, true)];
        // A schema that nothing uses is not imported from another file. Then it is not known if it may change too.
        if (a.answer.files && texts(b.answer).some(t => t.endsWith('too, which was not imported'))) { count.refused++; continue; }
        expect([Boolean(b.answer.files), texts(b.answer).length > 0], `${n} ${name} ${kind} ${texts(a.answer).join()} | ${texts(b.answer).join()}`).toEqual([Boolean(a.answer.files), texts(a.answer).length > 0]);
        if (!a.answer.files) { count.refused++; continue; }
        count.written++;
        const all = outAll(b.answer.files!);
        for (const p of Object.keys(parts)) all[p] ??= parts[p];
        expect(plain(joined(all))).toBe(plain(outAll(a.answer.files)['main.json']));
      }
    }
    expect(count.written).toBeGreaterThan(20);
  }, 30_000);
});
