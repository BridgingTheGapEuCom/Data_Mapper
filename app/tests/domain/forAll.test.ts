import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { changesSince, companionText, idsOf, readCompanion, type Companion } from '../../src/domain/convert/companion';
import { resolved, undone, validDecisions, withoutDecision, type Step } from '../../src/domain/convert/decide';
import { updateOriginal, type Option } from '../../src/domain/convert/update';
import type { UdmDocument } from '../../src/domain/formats';
import { projectImpact } from '../../src/domain/impact';
import { openProject } from '../../src/domain/project';
import { Random } from './random';
import { bytes, imported, textOf, Udm, update, type Imported } from './updating';

// "Change for all uses": everything that it would do is known before, or it is not offered.

const S = 'https://json-schema.org/draft/2020-12/schema', T = { type: 'string' }, own = (...names: string[]) => ({ chosen: names.map(n => n && `/$defs/${n}`) });
type Files = Record<string, object>;
const from = async (files: Files, more: Parameters<typeof imported>[1] = {}) => (await imported(Object.entries(files).map(([path, s]) => ({ path, bytes: bytes(JSON.stringify(s, null, 2)) })), more))!;
type Answer = Awaited<ReturnType<typeof updateOriginal>>;
const forAll = (a: Answer, row = 0): Option | undefined => a.rows[row].options?.find(o => o.choice === 'for-all');
const why = (a: Answer) => a.rows.flatMap(r => r.reasons.map(x => x.text));
/** What the original says in a line, so that a number is never only a number. */
const lineOf = (i: Imported, file: string, line?: number) => textOf(i.files.find(f => f.path === file)!.bytes).split('\n')[(line ?? 0) - 1]?.trim();
const uses = (i: Imported, o: Option) => o.impact!.usages.map(u => [u.why, u.name, lineOf(i, u.file, u.line), ...u.over ? [u.over] : []]);
const take = async (i: Imported, doc: UdmDocument, a: Answer, o: Option, row = 0) => { const next = resolved(doc, i.companion, a.rows[row].id, o as Step)!; return { ...next, answer: await updateOriginal({ ...i, ...next }) }; };
const json = (a: Answer, n = 0) => { expect(why(a)).toEqual([]); return JSON.parse(textOf(a.files![n].bytes)); };

const PRICE = { type: 'object', properties: { amount: { type: 'number', maximum: 900 }, note: T }, required: ['amount'] }, ref = { $ref: '#/$defs/Price' };
const obj = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more });
/** "Order" and "Refund" copy the fields of "Price". "Discount" refers to it, and "Coupon" uses it only over that. */
const SHOP = { $schema: S, $defs: { Price: PRICE, Order: { ...obj({ id: T }), allOf: [ref] }, Refund: { ...obj({ reason: T }), allOf: [ref] }, Discount: obj({ off: ref }), Coupon: obj({ code: T, gives: { $ref: '#/$defs/Discount' } }) } };

describe('what would change is known', () => {
  const CHANGES: [string, (u: Udm) => void, string, (p: any) => unknown, unknown][] = [
    ['a name', u => { u.field('Order/amount').name = 'total'; }, 'is called total now', p => p.properties.total, { type: 'number', maximum: 900 }],
    ['a type', u => { u.field('Order/note').type = { builtin: 'integer' }; }, 'integer', p => p.properties.note, { type: 'integer' }],
    ['a limit', u => u.limit('Order/amount', 'maximum', 500), 'maximum', p => p.properties.amount.maximum, 500],
    ['required', u => { u.field('Order/note').required = true; }, 'required', p => p.required, ['amount', 'note']],
  ];
  test.each(CHANGES)('%s, in one file', async (_, change, text, at, value) => {
    const i = await from({ 'o.json': SHOP }), { answer, udm } = await update(i, change), o = forAll(answer)!, before = idsOf(udm.doc.definitions);
    expect(answer.files).toBeUndefined();
    expect(o.impact!.source.map(s => lineOf(i, s.file, s.line))).toEqual(expect.arrayContaining([expect.stringMatching(/^"(Price|amount|note)": \{$/)]));
    expect(o.follow.map(f => f.at.split(' / ')[0]).sort()).toEqual(['Price', 'Refund']);
    for (const f of o.follow) expect(f.text).toContain(text);
    // Everything was imported, so there is nothing to acknowledge.
    expect(o.impact!.usages).toEqual([]);
    const done = await take(i, udm.doc, answer, o), out = json(done.answer);
    expect(at(out.$defs.Price)).toEqual(value);
    expect({ ...out.$defs, Price: 0 }).toEqual({ ...SHOP.$defs, Price: 0 });
    expect(idsOf(done.doc.definitions)).toEqual(before);
  });
  const FILES = { 'order.json': { $schema: S, title: 'Order', ...obj({ id: T }), allOf: [{ $ref: 'common.json#/$defs/Price' }], $defs: { Refund: { ...obj({}), allOf: [{ $ref: 'common.json#/$defs/Price' }] } } }, 'common.json': { $schema: S, $defs: { Price: PRICE } } };
  test('the shared part is in another file, and only this one is written', async () => {
    const i = await from(FILES), { answer, udm } = await update(i, u => u.limit('Order/amount', 'maximum', 500)), o = forAll(answer)!;
    expect(o.impact!.source.map(s => s.file)).toEqual(['common.json']);
    expect([o.follow.map(f => f.at), o.impact!.usages]).toEqual([['Refund / amount'], []]);
    const done = await take(i, udm.doc, answer, o);
    expect(done.answer.files!.filter(f => f.hunks).map(f => f.path)).toEqual(['common.json']);
    expect(json(done.answer, 1).$defs.Price.properties.amount.maximum).toBe(500);
  });
  test('uses that were not imported are found in every file', async () => {
    const files = { ...FILES, 'common.json': { $schema: S, $defs: { Price: PRICE, Unused: obj({ p: ref }) } } }, i = await from(files, { chosen: [''] }), { answer, udm } = await update(i, u => u.limit('Order/amount', 'maximum', 500)), o = forAll(answer)!;
    expect(uses(i, o)).toHaveLength(2);
    expect(uses(i, o)).toEqual(expect.arrayContaining([['apart', 'Refund', '{'], ['apart', 'Unused', '"p": {']]));
    expect(o.impact!.usages.map(u => u.file).sort()).toEqual(['common.json', 'order.json']);
    expect((await take(i, udm.doc, answer, o)).answer.files!.filter(f => f.hunks).map(f => f.path)).toEqual(['common.json']);
  });
  test('what was not imported is listed completely, with its line, also over something else', async () => {
    const i = await from({ 'o.json': SHOP }, own('Order')), { answer, udm } = await update(i, u => u.limit('Order/amount', 'maximum', 500)), o = forAll(answer)!;
    expect(uses(i, o)).toEqual(expect.arrayContaining([['apart', 'Refund', '{'], ['apart', 'Discount', '"off": {'], ['apart', 'Coupon', '"gives": {', 'Discount']]));
    expect(o.impact!.usages).toHaveLength(3);
    expect(answer.rows[0].reasons[0].also!.toSorted()).toEqual(['Coupon', 'Discount', 'Refund']);
    expect(json((await take(i, udm.doc, answer, o)).answer).$defs.Price.properties.amount.maximum).toBe(500);
  });
  test('two uses in one definition are two lines', async () => {
    const i = await from({ 'o.json': { ...SHOP, $defs: { Price: PRICE, Order: SHOP.$defs.Order, Discount: obj({ off: ref, min: ref }) } } }, own('Order')), { answer } = await update(i, u => u.limit('Order/amount', 'maximum', 500));
    expect(uses(i, forAll(answer)!)).toEqual([['apart', 'Discount', '"off": {'], ['apart', 'Discount', '"min": {']]);
  });
  test('a use in a condition is said, because the schema does not show it', async () => {
    const i = await from({ 'o.json': { $schema: S, $defs: { Price: PRICE, Order: { ...obj({ id: T }), allOf: [ref] }, Refund: obj({ reason: T }), Discount: { ...obj({ x: T }), if: ref, then: { required: ['x'] } } } } }), { answer } = await update(i, u => { u.field('Order/note').description = 'N'; }), o = forAll(answer);
    if (o) expect(uses(i, o)).toEqual([['condition', 'Discount', '"if": {']]); else expect(why(answer).length).toBeGreaterThan(0);
  });
  test('definitions that lead to each other are followed once', async () => {
    const i = await from({ 'o.json': { ...SHOP, $defs: { ...SHOP.$defs, Discount: obj({ off: ref, again: { $ref: '#/$defs/Coupon' } }) } } }, own('Order')), { answer } = await update(i, u => u.limit('Order/amount', 'maximum', 500));
    expect(new Set(uses(i, forAll(answer)!).map(u => u[1]))).toEqual(new Set(['Refund', 'Discount', 'Coupon']));
  });
  test('in any graph of references, exactly the uses that lead there are listed', async () => {
    let checked = 0;
    for (let n = 0; n < 60; n++) {
      const r = new Random(n), names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'], refs = Object.fromEntries(names.map(a => [a, ['Price', ...names].filter(() => r.chance(0.25))]));
      const $defs = Object.fromEntries(names.map(a => [a, obj(Object.fromEntries(refs[a].map((b, k) => [`r${k}`, { $ref: `#/$defs/${b}` }])))]));
      const i = await from({ 'o.json': { $schema: S, $defs: { Price: PRICE, Order: { ...obj({ id: T }), allOf: [ref] }, ...$defs } } }, own('Order')), { answer } = await update(i, u => u.limit('Order/amount', 'maximum', 500));
      const want = new Set<string>(), open = ['Price'];
      for (let x = open.pop(); x; x = open.pop()) for (const a of names) refs[a].forEach((b, k) => { if (b === x && !want.has(`${a} r${k}`)) { want.add(`${a} r${k}`); open.push(a); } });
      const o = forAll(answer);
      if (!want.size) { expect(answer.files, String(n)).toBeDefined(); continue; }
      checked++;
      expect(new Set(o!.impact!.usages.map(u => `${u.name} ${u.pointer.split('/').at(-1)}`)), String(n)).toEqual(want);
    }
    expect(checked).toBeGreaterThan(30);
  });
});

describe('when it is not offered', () => {
  test('a reference that depends on the way to it can mean the same part', async () => {
    const schema = { $schema: S, $defs: { Price: { $dynamicAnchor: 'p', ...PRICE }, Order: { ...obj({ id: T }), allOf: [ref] }, Refund: { ...obj({}), allOf: [ref] }, Far: { $id: 'far.json', $defs: { P: { $dynamicAnchor: 'p', ...T } }, ...obj({ x: { $dynamicRef: '#p' } }) } } };
    const i = await from({ 'o.json': schema }, own('Order')), { answer } = await update(i, u => u.limit('Order/amount', 'maximum', 500));
    expect(answer.files === undefined).toBe(true);
    expect(forAll(answer)).toBeUndefined();
    expect(why(answer).join()).toContain('it is not certain what that is: "#p" in o.json, line');
  });
  test('one that leads to an address outside can mean this file', async () => {
    const i = await from({ 'o.json': { ...SHOP, $defs: { ...SHOP.$defs, Discount: obj({ off: { $ref: 'https://example.com/shop/o.json#/$defs/Price' } }) } } }, own('Order')), { answer } = await update(i, u => u.limit('Order/amount', 'maximum', 500));
    expect(forAll(answer)).toBeUndefined();
    expect(why(answer).join()).toContain('"https://example.com/shop/o.json#/$defs/Price" in o.json, line');
  });
  test('alternatives and conditions stay refused, with the reason', async () => {
    const kind = (is: string) => ({ ...obj({ kind: { const: is } }, { required: ['kind'] }), allOf: [ref] });
    const i = await from({ 'o.json': { $schema: S, $defs: { Price: PRICE, Order: { oneOf: [{ ...obj({ a: T }), allOf: [ref] }, { ...obj({ b: T }), allOf: [ref] }] }, Kinds: { oneOf: [kind('x'), kind('y')] } } } });
    const { answer } = await update(i, u => { u.field('Price/amount').type = { builtin: 'string' }; });
    expect(answer.files).toBeUndefined();
    expect(forAll(answer)).toBeUndefined();
    expect(why(answer).length).toBeGreaterThan(0);
  });
  test('what leads to a question without an answer is refused at once', async () => {
    // "kind" is described by both versions. The change of one would need the other one, and that is another field.
    const v = (n: number, more: object) => obj({ version: { const: n }, kind: T, ...more }, { required: ['version'] });
    const i = await from({ 'o.json': { $schema: S, title: 'File', oneOf: [{ $ref: '#/$defs/V1' }, { $ref: '#/$defs/V2' }], $defs: { V1: v(1, { a: T }), V2: v(2, { b: T }) } } }), { answer } = await update(i, u => { u.field('File/kind').name = 'sort'; });
    expect(answer.files).toBeUndefined();
    expect(forAll(answer)).toBeUndefined();
    expect(why(answer).join()).toContain('another place has to change too, and this is not possible');
  });
});

// 51 changes of real schemas were offered before, and only led to a question without an answer. These are their forms.
describe('the forms of what is not offered any more', () => {
  const v = (n: number, more: object, keys: object = {}) => ({ ...obj({ version: { const: n }, kind: T, ...more }, { required: ['version'] }), ...keys }), two = (keys: object = {}, more: object = {}) => ({ $schema: S, title: 'File', oneOf: [{ $ref: '#/$defs/V1' }, { $ref: '#/$defs/V2' }], $defs: { V1: v(1, { a: T }, keys), V2: v(2, { b: T }, keys), ...more } });
  const FORMS: [string, object, Parameters<typeof from>[1], boolean][] = [
    ['two versions of one object', two(), {}, true],
    ['the same, and nothing can be copied because it has a name of its own', { ...two(), $defs: { V1: v(1, { a: T }, { $anchor: 'one' }), V2: v(2, { b: T }, { $anchor: 'two' }) } }, {}, false],
    ['the same, and something that was not imported uses one of them', two({}, { Old: obj({ was: { $ref: '#/$defs/V1' } }) }), own('', 'V1', 'V2'), true],
  ];
  const CHANGES: [string, (u: Udm) => void, string][] = [['a name', u => { u.field('File/kind').name = 'sort'; }, '#/$defs/V1'], ['a description', u => { u.field('File/kind').description = 'D'; }, '#/$defs/V1/properties/kind'], ['a type', u => { u.field('File/kind').type = { builtin: 'integer' }; }, '#/$defs/V1/properties/kind']];
  test.each(FORMS.flatMap(f => CHANGES.map(c => [`${f[0]}: ${c[0]}`, f, c] as const)))('%s', async (_, [, schema, chosen, copies], [, change, place]) => {
    const i = await from({ 'o.json': schema }, chosen), { answer, udm } = await update(i, change), id = answer.rows[0].id;
    expect(answer.files).toBeUndefined();
    expect(forAll(answer)).toBeUndefined();
    expect(why(answer).join()).toContain('another place has to change too, and this is not possible');
    // Taken by hand, as it was possible before: no file, and no second question that can be answered for all.
    const forced = resolved(udm.doc, i.companion, id, { choice: 'for-all', rule: 'shared', about: `0${place}` })!, after = await updateOriginal({ ...i, ...forced });
    expect(after.files).toBeUndefined();
    expect(after.rows.some((_, n) => forAll(after, n))).toBe(false);
    // The way that does work is still there, to its end.
    let state = { doc: udm.doc, companion: i.companion }, now = answer;
    for (let n = 0; n < 4 && !now.files; n++) { const o = now.rows.find(r => r.id === id)?.options?.find(x => x.choice === 'only-here'); if (!o) break; state = resolved(state.doc, state.companion, id, o as Step)!; now = await updateOriginal({ ...i, ...state }); }
    expect(Boolean(now.files)).toBe(copies);
    if (now.files) expect(json(now).$defs).toEqual((schema as { $defs: object }).$defs);
  });
});

describe('one decision', () => {
  test('taken, taken back, and read from a file again', async () => {
    const i = await from({ 'o.json': SHOP }, own('Order')), { answer, udm } = await update(i, u => u.limit('Order/amount', 'maximum', 500)), done = await take(i, udm.doc, answer, forAll(answer)!);
    const doc = JSON.parse(JSON.stringify(done.doc)) as UdmDocument, opened = readCompanion(JSON.parse(companionText(done.companion)), doc) as Companion;
    expect(textOf((await updateOriginal({ ...i, doc, companion: opened })).files![0].bytes)).toBe(textOf(done.answer.files![0].bytes));
    let back = opened;
    for (const d of validDecisions(opened, doc)) back = readCompanion(JSON.parse(withoutDecision(back, d)), doc) as Companion;
    expect((await updateOriginal({ ...i, doc, companion: back })).files).toBeUndefined();
  });
  test('without a change, the originals stay as they are, letter for letter', async () => {
    const i = await from({ 'o.json': SHOP }, own('Order')), { answer } = await update(i, () => {});
    expect(answer.files).toEqual(i.files);
  });
  test('it can need several places of the original, and they are one answer', async () => {
    const one = (min: number) => ({ $ref: '#/$defs/Limits', minimum: min });
    const i = await from({ 'o.json': { $schema: S, $defs: { Base: obj({ mode: T, n: T }), More: { allOf: [{ $ref: '#/$defs/Base' }], ...obj({ mode: { maxLength: 9 }, k: { type: 'integer', minimum: one(1).minimum } }) }, X: { allOf: [{ $ref: '#/$defs/More' }], ...obj({ x: T }) }, Y: { allOf: [{ $ref: '#/$defs/More' }], ...obj({ y: T }) } } } }, own('X', 'Y')), { answer, udm } = await update(i, u => { u.field('X/mode').name = 'way'; }), o = forAll(answer);
    expect(o, JSON.stringify(answer.rows)).toBeDefined();
    const done = await take(i, udm.doc, answer, o!), out = json(done.answer).$defs;
    expect([Object.keys(out.Base.properties), Object.keys(out.More.properties)]).toEqual([['way', 'n'], ['way', 'k']]);
    expect([o!.then?.length, o!.impact!.source.length]).toEqual([1, 2]);
    expect(o!.follow.map(f => f.at)).toEqual(['Y / mode']);
  });
});

describe('older imports', () => {
  test.each([1, 2, 3, 4, 5])('of reading %i: the same decision, with its consequences', async reading => {
    const all = JSON.parse(readFileSync(new URL(`../samples/old-imports${reading === 1 ? '' : `-${reading}`}.json`, import.meta.url), 'utf8')) as { name: string; original: string; schema: UdmDocument; links: Companion; exported: string }[], o = all.find(x => x.name.includes('decided: for-all'))!;
    const companion = readCompanion(o.links, o.schema) as Companion, files = [{ path: o.schema.source!.main, bytes: bytes(o.original) }], r = { doc: o.schema, companion, files };
    // The decision that was taken then still counts.
    expect(textOf((await updateOriginal(r)).files![0].bytes)).toBe(o.exported);
    // Before it: only the field that it is about was changed.
    const on = (companion.decisions[0] as { on: string }).on, others = changesSince(companion, o.schema).filter(c => c.id !== on).map(c => c.id), open = { ...r, doc: undone(o.schema, companion, new Set(others))!, companion: { ...companion, decisions: [] } }, answer = await updateOriginal(open), n = answer.rows.findIndex((_, k) => forAll(answer, k));
    expect(n, JSON.stringify(answer.rows)).toBeGreaterThanOrEqual(0);
    expect(forAll(answer, n)!.impact!.source.length).toBeGreaterThan(0);
    const next = await take(open, open.doc, answer, forAll(answer, n)!, n);
    expect(textOf(next.answer.files![0].bytes)).toBe(o.exported);
  });
});

describe('mappings and integrations', () => {
  const PATH = 'schemas/it.udm.json', DOC = 'udm_it';
  interface M { id: string; reads?: string; fills?: string; type?: [string, string]; use?: string; whole?: boolean; path?: string }
  const el = (u: Udm, at: string) => u.field(at).id;
  function project(u: Udm, mappings: Record<string, M[]>, integrations: Record<string, { parts: string[]; files?: string[] }> = {}, more: [string, string][] = []) {
    const def = (n: string) => ({ document: DOC, definition: u.named(n).id });
    const bmdl = Object.entries(mappings).map(([file, all]) => [file, JSON.stringify({ bmdlVersion: '0.1', id: `bmdl_${file}`, version: '1', name: file, mappings: all.map(m => ({ id: m.id, name: m.id, schemas: [{ document: DOC, version: '1', path: m.path ?? '../schemas/it.udm.json' }], inputs: [{ name: 'in', type: def(m.type?.[0] ?? 'Refund') }], output: def(m.type?.[1] ?? 'Order'), operations: [m.use ? { id: `${m.id}_op`, use: { mapping: m.use, inputs: { in: { from: 'in' } } } } : m.whole ? { id: `${m.id}_op`, map: { source: { from: 'in' } } } : { id: `${m.id}_op`, map: { source: { from: 'in', path: [el(u, m.reads!)] }, target: [el(u, m.fills!)] } }] })) })] as [string, string]);
    const units = Object.entries(integrations).map(([folder, x]) => [`${folder}/integration.json`, JSON.stringify({ integrationVersion: '0.1', id: `int_${folder}`, version: '1', name: folder, systems: [{ id: `sys_${folder}`, name: 'S', interfaces: [{ id: `if_${folder}`, name: 'I', messages: [{ kind: 'request', parts: x.parts.map((p, k) => ({ id: `part_${folder}_${k}`, kind: 'body', schema: def(p) })) }] }] }], schemas: [{ document: DOC, version: '1', path: '../schemas/it.udm.json' }], mappingFiles: (x.files ?? []).map(f => ({ document: `bmdl_${f}`, version: '1', path: `../${f}` })), flow: { calls: [] } })] as [string, string]);
    return openProject([[PATH, JSON.stringify(u.doc)] as [string, string], ...bmdl, ...units, ...more].map(([path, text]) => ({ path, text })));
  }
  async function impactOf(change: (u: Udm) => void, make: (u: Udm) => ReturnType<typeof project>, chosen: Parameters<typeof imported>[1] = {}) {
    const i = await from({ 'o.json': SHOP }, chosen), { answer, udm } = await update(i, change), o = forAll(answer)!, p = make(udm), next = resolved(udm.doc, i.companion, answer.rows[0].id, o as Step)!.doc;
    const files = JSON.stringify([...p.files]), out = projectImpact(p, PATH, { ids: [answer.rows[0].id, ...o.follow.map(f => f.id), ...o.impact!.stay.map(x => x.id)], next, before: undone(udm.doc, i.companion, new Set([answer.rows[0].id])) });
    // Looking changes nothing.
    expect(JSON.stringify([...p.files])).toBe(files);
    expect(out.lost).toEqual([]);
    return out;
  }
  const smaller = (u: Udm) => u.limit('Order/amount', 'maximum', 500), who = (all: { user: { name: string }; how: string }[]) => all.map(a => [a.user.name, a.how]);

  test('a mapping that names a part that was not selected, one with an object around it, and one that reuses it', async () => {
    const r = await impactOf(smaller, u => project(u, { 'm/a.bmdl.json': [{ id: 'direct', reads: 'Refund/amount', fills: 'Order/id' }, { id: 'around', reads: 'Refund/reason', fills: 'Order/id' }, { id: 'again', use: 'direct' }], 'm/b.bmdl.json': [{ id: 'whole', type: ['Refund', 'Refund'], whole: true }] }));
    expect(who(r.mappings)).toEqual(expect.arrayContaining([['direct', 'names'], ['around', 'inside'], ['whole', 'inside']]));
    expect(r.mappings.map(m => m.user.name)).toContain('again');
    expect(r.mappings.find(m => m.user.name === 'direct')!.at.join()).toContain('reads in.amount');
    expect(r.integrations).toEqual([]);
  });
  test('a mapping of other parts is not listed', async () => {
    const i = await from({ 'o.json': { ...SHOP, $defs: { ...SHOP.$defs, Other: obj({ a: T, b: T }) } } }), { answer, udm } = await update(i, smaller), o = forAll(answer)!, p = project(udm, { 'm/a.bmdl.json': [{ id: 'other', type: ['Other', 'Other'], reads: 'Other/a', fills: 'Other/b' }] });
    expect(projectImpact(p, PATH, { ids: [answer.rows[0].id, ...o.follow.map(f => f.id)], next: resolved(udm.doc, i.companion, answer.rows[0].id, o as Step)!.doc }).mappings).toEqual([]);
  });
  test('the references stay valid, and the checker still finds something new', async () => {
    const r = await impactOf(u => { u.field('Order/note').type = { builtin: 'integer' }; }, u => project(u, { 'm/a.bmdl.json': [{ id: 'text', type: ['Refund', 'Refund'], reads: 'Refund/reason', fills: 'Refund/note' }, { id: 'same', type: ['Refund', 'Refund'], reads: 'Refund/note', fills: 'Refund/note' }] })), by = new Map(r.mappings.map(m => [m.user.name, m]));
    expect(by.get('text')!.worse).toBeGreaterThan(0);
    expect(by.get('same')!.worse).toBe(0);
    const mine = r.added.filter(x => x.mapping === 'text');
    expect(mine.map(x => x.finding.severity)).toEqual(expect.arrayContaining([expect.stringMatching(/error|warning/)]));
    // The decision brings it: the architect had only changed "Order".
    expect(mine.every(x => !x.yours)).toBe(true);
  });
  test('what the own change has brought already is told apart', async () => {
    const r = await impactOf(u => { u.field('Order/note').type = { builtin: 'integer' }; }, u => project(u, { 'm/a.bmdl.json': [{ id: 'mine', reads: 'Refund/reason', fills: 'Order/note' }] }));
    expect(r.added.filter(x => x.mapping === 'mine').map(x => x.yours)).toContain(true);
  });
  test('more required fields make a mapping incomplete', async () => {
    const r = await impactOf(u => { u.field('Order/note').required = true; }, u => project(u, { 'm/a.bmdl.json': [{ id: 'less', type: ['Refund', 'Refund'], reads: 'Refund/amount', fills: 'Refund/amount' }] }));
    expect(r.mappings[0].worse + r.mappings[0].notes).toBeGreaterThan(0);
  });
  test('several integrations: by a message, by an object around it, and by a mapping', async () => {
    const r = await impactOf(smaller, u => project(u, { 'm/a.bmdl.json': [{ id: 'direct', reads: 'Refund/amount', fills: 'Order/id' }] }, { one: { parts: ['Order'] }, two: { parts: ['Refund'] }, three: { parts: [], files: ['m/a.bmdl.json'] } }));
    expect(who(r.integrations).sort()).toEqual([['one', 'inside'], ['three', 'reuses'], ['two', 'inside']]);
    expect(who(r.mappings)).toEqual([['direct', 'names']]);
  });
  test('what cannot be known is said', async () => {
    const r = await impactOf(smaller, u => project(u, { 'm/a.bmdl.json': [{ id: 'lost', reads: 'Refund/amount', fills: 'Order/id', path: '../elsewhere/it.udm.json' }] }, { one: { parts: [], files: ['m/none.bmdl.json'] } }, [['m/broken.bmdl.json', '{ "mappings": ']]));
    expect(r.unsure.join('\n')).toContain('m/broken.bmdl.json cannot be read');
    expect(r.unsure.join('\n')).toContain('one lists the mapping file');
  });
  test('another version of the schema has nothing to do with it', async () => {
    const r = await impactOf(smaller, u => { const p = project(u, { 'm/a.bmdl.json': [{ id: 'old', reads: 'Refund/amount', fills: 'Order/id' }] }), files = [...p.files.values()].map(f => ({ path: f.path, text: f.path.endsWith('.bmdl.json') ? f.text!.replace('"version":"1","path"', '"version":"0","path"').replace('it.udm', 'it-0.udm') : f.text })); return openProject([...files, { path: 'schemas/it-0.udm.json', text: JSON.stringify({ ...u.doc, version: '0' }) }]); });
    expect([r.mappings, r.unsure]).toEqual([[], []]);
  });
});
