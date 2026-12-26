import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { changesSince, companionOf, companionText, readCompanion, type Companion } from '../../src/domain/convert/companion';
import { importSchema } from '../../src/domain/convert/convert';
import { READING } from '../../src/domain/convert/jsonRead';
import { older, readAgain, reconcile, type Choice, type Choices, type Reconciled } from '../../src/domain/convert/reread';
import { sha256 } from '../../src/domain/convert/sha256';
import { updateOriginal } from '../../src/domain/convert/update';
import { idsOf } from '../../src/domain/convert/companion';
import { rereadSchema } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { UdmDocument } from '../../src/domain/formats';
import { openProject } from '../../src/domain/project';
import { consequences, usedIn } from '../../src/domain/schemaUse';
import { exportSchema } from '../../src/domain/convert/convert';
import { judge, near, Random } from './random';
import { bytes, textOf, Udm, type Imported } from './updating';

// An original that an older version of the application imported is read again, in the way of today.

interface Old { name: string; original: string; file: string; schema: UdmDocument; links: Companion; rows: [string, string][]; exported: string }
const samples = ['', '-2', '-3', '-4', '-5'].flatMap((g, i) => (JSON.parse(readFileSync(new URL(`../samples/old-imports${g}.json`, import.meta.url), 'utf8')) as Old[]).map(o => ({ reading: i + 1, o })));
const none = new Set<string>();
const opened = (o: Old): Imported => { const c = readCompanion(o.links, o.schema); if ('problem' in c) throw new Error(c.problem); return { doc: o.schema, companion: c, files: [{ path: o.schema.source!.main, bytes: bytes(o.original) }] }; };
/** Files as an older version of the application imported them. */
async function old(reading: number, files: Record<string, string>, picked?: Record<string, number>): Promise<Imported> {
  const list = Object.entries(files).map(([path, text]) => ({ path, bytes: bytes(text) })), a = await importSchema({ files: list, main: list[0].path, used: [], reading, ...picked && { picked } });
  const originals = a.originals.map(o => ({ path: o.path, bytes: list.find(f => f.path === o.file)!.bytes })), [main, ...others] = originals.map(o => o.path);
  const doc: UdmDocument = { udmVersion: '0.1', id: 'udm_it', version: '1', name: 'It', source: { format: a.format!.id, main, ...others.length && { others }, links: 'it.source.json' }, definitions: a.conversion.result! };
  return { doc, files: originals, companion: companionOf(doc, originals.map(o => ({ path: o.path, sha256: sha256(o.bytes) })), { links: a.links, definitions: doc.definitions, import: { chosen: a.choices.map(c => c.key), reading, ...picked && { picked } } }) };
}
async function again(i: Imported) { const r = await readAgain({ ...i, used: idsOf(i.doc.definitions) }); if (r.problem || !r.before || !r.next || !r.import) throw new Error(r.problem ?? 'No answer'); return { before: r.before, next: r.next, import: r.import }; }
/** All questions answered in one way. An answer can lead to another question. */
async function done(i: Imported, answer: Choice = 'mine', used: { has: (id: string) => boolean } = none): Promise<{ first: Reconciled; last: Reconciled }> {
  const r = await again(i), first = reconcile(i.doc, i.companion, r, used);
  let last = first, choices: Choices = {};
  for (let n = 0; last.open && n < 6; n++) { choices = { ...choices, ...Object.fromEntries(last.asks.map(a => [a.key, { choice: answer, for: a.for }])) }; last = reconcile(i.doc, i.companion, r, used, choices); }
  expect([last.open, last.problem]).toEqual([0, undefined]);
  return { first, last };
}
const exported = async (r: { doc: UdmDocument; companion: Companion }, i: Imported) => { const u = await updateOriginal({ doc: r.doc, companion: r.companion, files: i.files }); return u.files ? u.files.map(f => textOf(f.bytes)) : u.rows.flatMap(r => r.reasons.map(x => x.text)); };
const edited = (i: Imported, change: (u: Udm) => void): Imported => { const u = new Udm(i.doc); change(u); return { ...i, doc: u.doc }; };

describe.each([1, 2, 3, 4, 5])('imported with reading %i', reading => {
  const all = samples.filter(s => s.reading === reading).map(s => [s.o.name, s.o] as const);
  test.each(all)('%s', async (_, o) => {
    const i = opened(o), before = JSON.stringify([i.doc, i.companion]), { first, last } = await done(i);
    expect(older(i.companion)).toBe(true);
    expect([last.companion.import.reading, older(last.companion)]).toEqual([READING, false]);
    // Every ID that was there is there, and so is every change of the architect.
    const ids = new Set(idsOf(last.doc.definitions));
    expect(idsOf(i.doc.definitions).filter(x => !ids.has(x))).toEqual([]);
    const changed = new Set(changesSince(last.companion, last.doc).map(c => c.id));
    for (const c of changesSince(i.companion, i.doc)) expect(changed.has(c.id) || last.settled.some(s => s.id === c.id) || first.asks.length, c.at + c.text).toBeTruthy();
    // Each decision is accounted for.
    expect(last.decisions).toHaveLength(o.links.decisions.length);
    // Looking changes nothing.
    expect(JSON.stringify([i.doc, i.companion])).toBe(before);
    // The links that it writes can be read again.
    expect('problem' in readCompanion(JSON.parse(companionText(last.companion)), last.doc)).toBe(false);
    if (!o.rows.length) {
      expect([first.asks, last.kept, last.fresh, changesSince(last.companion, last.doc)]).toEqual([[], [], [], []]);
      expect(await exported(last, i)).toEqual([o.original]);
    }
  });
});
test('what the earlier versions exported comes out the same, apart from two that are refused now because a rule is known', async () => {
  const other: string[] = [];
  for (const { o } of samples) { const i = opened(o); if ((await exported((await done(i)).last, i))[0] !== o.exported) other.push(o.name); }
  expect(other).toEqual(['alternatives, a field of one of them is required', 'payment by kind, without a field']);
});

const FACTS = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', type: 'object', properties: { id: { type: 'string', format: 'uuid' }, price: { type: 'number', exclusiveMinimum: 0 }, ref: { type: ['string', 'integer'] }, tags: { type: 'array', items: { type: ['string', 'null'] } }, note: { type: 'string' } } }, null, 2);

describe('what is merged', () => {
  test('new facts come in, and nothing is asked when nothing was changed', async () => {
    const i = await old(3, { 'o.json': FACTS }), { first, last } = await done(i);
    expect(first.asks).toEqual([]);
    expect(last.difference.different.map(d => `${d.at}: ${d.text}`).join('\n')).toMatch(/id: format "?uuid"? is new[\s\S]*price: minimum 0 is gone; exclusiveMinimum 0 is new/);
    expect(last.difference.different.find(d => d.at === 'Order / ref')!.text).toContain('its kinds are integer, string');
    expect(last.doc.udmVersion).toBe('0.2');
    expect(last.difference.gone).toEqual([]);
  });
  test('a change stays beside a new fact of the same field', async () => {
    const i = edited(await old(3, { 'o.json': FACTS }), u => { u.field('Order/id').name = 'number'; u.field('Order/price').description = 'In EUR'; }), { first, last } = await done(i), u = new Udm(last.doc);
    expect([first.asks, last.kept.length]).toEqual([[], 2]);
    expect(u.field('Order/price').description).toBe('In EUR');
    expect(JSON.stringify(last.doc)).toContain('uuid');
  });
  test('both changed: it is asked, nothing is chosen, and both answers can be given', async () => {
    const i = edited(await old(3, { 'o.json': FACTS }), u => { u.field('Order/ref').type = { builtin: 'boolean' }; }), { first } = await done(i);
    expect(first.asks.map(a => [a.at, a.why, a.chosen])).toEqual([['Order / ref', 'both', undefined]]);
    expect(first.open).toBe(1);
    const mine = (await done(i, 'mine')).last, next = (await done(i, 'next')).last;
    expect(new Udm(mine.doc).field('Order/ref').type).toEqual({ builtin: 'boolean' });
    expect(changesSince(mine.companion, mine.doc).map(c => c.at)).toEqual(['Order / ref']);
    expect(changesSince(next.companion, next.doc)).toEqual([]);
    expect(await exported(next, i)).toEqual([FACTS]);
  });
  test('an answer to a question that is another one now does not count', async () => {
    const i = edited(await old(3, { 'o.json': FACTS }), u => { u.field('Order/ref').type = { builtin: 'boolean' }; }), r = await again(i), [ask] = reconcile(i.doc, i.companion, r, none).asks;
    const later = edited(i, u => { u.field('Order/ref').type = { builtin: 'date' }; });
    expect(reconcile(later.doc, later.companion, r, none, { [ask.key]: { choice: 'mine', for: ask.for } }).open).toBe(1);
  });
  test('the structure of something that a mapping uses is asked too, and the ID stays with both answers', async () => {
    const i = await old(3, { 'o.json': FACTS }), id = new Udm(i.doc).field('Order/ref').id, used = new Set([id]), { first } = await done(i, 'mine', used);
    expect(first.asks.map(a => [a.at, a.why])).toEqual([['Order / ref', 'used']]);
    for (const answer of ['mine', 'next'] as const) expect(idsOf((await done(i, answer, used)).last.doc.definitions)).toContain(id);
  });
  test('a definition that is used in two places, and one that contains itself', async () => {
    const text = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Tree', type: 'object', properties: { a: { $ref: '#/$defs/Node' }, b: { $ref: '#/$defs/Node' } }, $defs: { Node: { type: 'object', properties: { key: { type: 'string', format: 'email' }, next: { $ref: '#/$defs/Node' }, all: { type: 'array', items: { $ref: '#/$defs/Node' } } }, additionalProperties: { type: 'integer' } } } }, null, 1);
    for (const reading of [2, 3, 4, 5]) {
      const i = edited(await old(reading, { 't.json': text }), u => { u.field('Node/key').name = 'code'; }), { first, last } = await done(i), u = new Udm(last.doc);
      expect([first.asks, last.ids.gone, last.doc.definitions.filter(d => d.name === 'Node').length]).toEqual([[], 0, 1]);
      expect(u.object(u.named('Node')).entries).toBeDefined();
      expect(await exported(last, i)).toEqual([text.replace('"key"', '"code"')]);
    }
  });
  test('IDs of kinds and of dynamic entries that were there stay', async () => {
    const text = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'P', type: 'object', properties: { kind: { enum: ['a', 'b'] }, v: { type: ['string', 'integer'] }, x: { type: 'string' } }, additionalProperties: { type: 'string', format: 'email' }, if: { properties: { kind: { const: 'a' } }, required: ['kind'] }, then: { required: ['x'] } }, null, 1);
    const i = await old(4, { 'p.json': text }), was = idsOf(i.doc.definitions), { last } = await done(i), now = new Set(idsOf(last.doc.definitions));
    const u = new Udm(i.doc);
    expect(u.object(u.named('P')).entries && JSON.stringify(i.doc).includes('"union"')).toBeTruthy();
    expect([was.filter(x => !now.has(x)), last.difference.gone, last.difference.unclear]).toEqual([[], [], []]);
    expect(JSON.stringify(last.doc)).toContain('"when"');
  });
  test('a field with the name of another one is not taken for it', async () => {
    const text = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'P', type: 'object', properties: { a: { type: 'object', properties: { code: { type: 'string', format: 'uuid' } } }, b: { type: 'object', properties: { code: { type: 'string', format: 'email' } } } } });
    const i = await old(4, { 'p.json': text }), a = new Udm(i.doc), { last } = await done(i), b = new Udm(last.doc);
    for (const f of ['P/a/code', 'P/b/code']) expect(b.field(f).id).toBe(a.field(f).id);
    expect(last.difference.different.map(d => d.text).sort()).toEqual(['format email is new', 'format uuid is new']);
  });
});

describe('the original', () => {
  test('what only the older reading stood against can be written afterwards', async () => {
    const i = edited(await old(3, { 'o.json': FACTS }), u => { const e = u.field('Order/id'); e.type = u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'format', value: 'email' }] }); });
    const before = await exported(i, i), after = await exported((await done(i)).last, i);
    expect(before[0]).not.toBe(FACTS.replace('uuid', 'email'));
    expect(after).toEqual([FACTS.replace('uuid', 'email')]);
  });
  test('several files come back byte for byte, and a change goes into the right one', async () => {
    const main = '{\n  "$schema": "https://json-schema.org/draft/2020-12/schema",\n  "title": "Order", "type": "object",\n  "properties": { "buyer": { "$ref": "party.json" }, "at": { "type": "string", "format": "date-time" } }\n}\n', party = '{ "$schema": "https://json-schema.org/draft/2020-12/schema", "title": "Party",  "type": "object",\n "properties": { "mail": { "type": "string", "format": "email" } } }';
    const i = await old(3, { 'order.json': main, 'party.json': party }), clean = (await done(i)).last;
    expect(await exported(clean, i)).toEqual([main, party]);
    const { last } = await done(edited(i, u => { u.field('Party/mail').name = 'email'; }));
    expect(await exported(last, i)).toEqual([main, party.replace('"mail"', '"email"')]);
  });
  test.each([['XSD', 'orders-xsd', ['orders.xsd', 'lines.xsd', 'common/types.xsd']], ['OpenAPI', 'shop', ['shop.yaml', ...readdirSync(new URL('../samples/shop/common', import.meta.url)).map(f => `common/${f}`)]]] as const)('%s with several files is read again too, and comes back byte for byte', async (_, folder, names) => {
    const files = Object.fromEntries(names.map(n => [n, readFileSync(new URL(`../samples/${folder}/${n}`, import.meta.url), 'utf8')])), fresh = await importSchema({ files: Object.entries(files).map(([path, t]) => ({ path, bytes: bytes(t) })), main: names[0], used: [] });
    expect(fresh.reading).toBe(READING);
    for (const reading of [3, 4, 5]) {
      const i = await old(reading, files), { first, last } = await done(i);
      expect([first.asks, last.ids.gone, changesSince(last.companion, last.doc), older(last.companion)]).toEqual([[], 0, [], false]);
      expect(await exported(last, i)).toEqual(i.files.map(f => textOf(f.bytes)));
    }
  });
  test('an independent validator finds the same in the original and in the schema after it was read again', async () => {
    const texts = [FACTS, ...samples.filter(s => s.reading > 3 && !s.o.rows.length && !s.o.file.endsWith('yaml')).map(s => s.o.original)], r = new Random(7);
    let no = 0, yes = 0;
    for (const text of texts) {
      const i = await old(4, { 'o.json': text }), { last } = await done(i), source = JSON.parse(text) as Record<string, unknown>;
      const again = JSON.parse(exportSchema({ doc: last.doc, format: 'json-schema', start: last.doc.definitions[0].id }).result!) as unknown;
      const messages = Array.from({ length: 60 }, () => near(r, source, source)), [a, b] = [await judge(source, messages), await judge(again, messages)];
      // UDM may allow more, and the report says where. It never refuses what the original allows.
      for (const [n, ok] of a.entries()) { if (ok) { yes++; expect(b[n], JSON.stringify(messages[n])).toBe(true); } else if (!b[n]) no++; }
    }
    expect(Math.min(yes, no)).toBeGreaterThan(20);
  });
  test('an original that is another one now is not read, and neither is one that is missing', async () => {
    const i = await old(3, { 'o.json': FACTS });
    expect((await readAgain({ ...i, used: [], files: [{ ...i.files[0], bytes: bytes(FACTS.replace('note', 'text')) }] })).problem).toBeTruthy();
    expect((await readAgain({ ...i, used: [], files: [] })).problem).toBeTruthy();
  });
});

describe('the project', () => {
  const path = 'schemas/it.udm.json';
  const project = (i: Imported, more: [string, string][] = []) => openProject([{ path, text: `${JSON.stringify(i.doc, null, 2)}\n` }, { path: 'schemas/it.source.json', text: companionText(i.companion) }, ...i.files.map(f => ({ path: `schemas/${f.path}`, bytes: f.bytes })), ...more.map(([path, text]) => ({ path, text }))]);
  const next = async (i: Imported, p = project(i)) => { const c = rereadSchema(p, path, (await done(i)).last); if ('refused' in c) throw new Error(c.refused); return c.edit; };
  test('the links are a new file, the old one and the original are not touched, and all is one step', async () => {
    const i = await old(3, { 'o.json': FACTS }), p = project(i), edit = await next(i, p), files = new Map([[edit.path, edit.text], ...(edit.also ?? []).map(f => [f.path, f.text] as const)]);
    expect([...files.keys()]).toEqual([path, 'schemas/it-2.source.json']);
    expect((JSON.parse(edit.text) as UdmDocument).source).toEqual({ ...i.doc.source, links: 'it-2.source.json' });
  });
  test('if saving ends after the links, the schema in the folder still has the old ones', async () => {
    const i = await old(3, { 'o.json': FACTS }), p = project(i), edit = await next(i, p);
    const half = withFiles(p, new Map((edit.also ?? []).map(f => [f.path, f.text]))), full = withFiles(half, new Map([[edit.path, edit.text]]));
    for (const [q, reading] of [[half, 3], [full, READING]] as const) {
      const doc = q.schemas.find(s => s.path === path)!.doc, c = readCompanion(JSON.parse(q.files.get(`schemas/${doc.source!.links}`)!.text!), doc);
      if ('problem' in c) throw new Error(c.problem);
      expect([c.import.reading, changesSince(c, doc)]).toEqual([reading, []]);
    }
    // And after that it can be done again, beside the file that was left.
    expect((await next(i, half)).also!.map(f => f.path)).toEqual(['schemas/it-3.source.json']);
  });
  test('mappings are not changed, and what the checker says about them now is shown', async () => {
    const i = await old(3, { 'o.json': FACTS }), u = new Udm(i.doc), order = u.named('Order').id, el = (n: string) => u.field(`Order/${n}`).id, type = { document: 'udm_it', definition: order };
    const mapping = JSON.stringify({ bmdlVersion: '0.1', id: 'bmdl_m', version: '1', name: 'M', mappings: [{ id: 'map_m', name: 'M', schemas: [{ document: 'udm_it', version: '1', path: '../schemas/it.udm.json' }], inputs: [{ name: 'order', type }], output: type, operations: [{ id: 'op_1', map: { source: { from: 'order', path: [el('ref')] }, target: [el('note')] } }] }] }, null, 2);
    const p = project(i, [['m/a.bmdl.json', mapping]]), used = usedIn(p, path), { last } = await done(i, 'next', used), c = rereadSchema(p, path, last);
    if ('refused' in c) throw new Error(c.refused);
    const after = withFiles(p, new Map([[c.edit.path, c.edit.text], ...(c.edit.also ?? []).map(f => [f.path, f.text] as const)]));
    expect(after.files.get('m/a.bmdl.json')!.text).toBe(mapping);
    expect(consequences(p, p, path)).toEqual({ added: [], gone: [] });
    expect(used.size).toBeGreaterThan(0);
    expect(consequences(p, after, path).added.map(x => x.finding.severity)).not.toEqual([]);
    expect(consequences(p, after, path).added.every(x => x.path === 'm/a.bmdl.json' || x.path === path)).toBe(true);
  });
});

describe('what was accepted with checkpoint 6 stays as it is', () => {
  const S = 'https://json-schema.org/draft/2020-12/schema', kind = (is: string, what: string) => ({ allOf: [{ $ref: `#/$defs/${what}` }], properties: { kind: { const: is } }, required: ['kind'] });
  const COPIED = JSON.stringify({ $schema: S, title: 'Event', oneOf: [kind('a', 'Chunk'), kind('b', 'Chunk'), kind('c', 'Call')], $defs: { Block: { oneOf: [{ type: 'object', properties: { text: { type: 'string', maxLength: 9 } } }] }, Chunk: { properties: { content: { allOf: [{ $ref: '#/$defs/Block' }] } } }, Call: { properties: { content: { type: 'array', items: { type: 'string' } } } } } });
  // An object that was a copy is a reference now, so the IDs of the copy have no place any more.
  test.each([4, 5])('IDs that go away (reading %i) are all named, and each one that a mapping uses is asked about', async reading => {
    const i = await old(reading, { 'e.json': COPIED }), { first } = await done(i), now = new Set(idsOf(first.doc.definitions)), gone = idsOf(i.doc.definitions).filter(x => !now.has(x));
    expect(gone.length).toBeGreaterThan(1);
    expect(first.ids.gone).toBe(gone.length);
    expect(new Set([...first.difference.gone, ...first.difference.unclear, ...first.unnamed].map(t => t.id))).toEqual(new Set(gone));
    for (const t of first.unnamed) expect(t.at).not.toBe(t.id);
    for (const id of gone) {
      const used = new Set([id]), asked = (await done(i, 'mine', used)).first.asks;
      expect([asked.length > 0, asked.every(a => a.why === 'used')], id).toEqual([true, true]);
      // With "keep", everything is still there.
      expect(idsOf((await done(i, 'mine', used)).last.doc.definitions)).toEqual(expect.arrayContaining(gone));
    }
  });
  test('a mapping that uses such an ID is not changed, and the checker says that it leads nowhere', async () => {
    const i = await old(5, { 'e.json': COPIED }), { first } = await done(i), now = new Set(idsOf(first.doc.definitions)), top = i.doc.definitions.find(d => d.name === 'Event')!, copy = first.unnamed.find(u => i.doc.definitions.find(d => d.id === u.id && 'object' in d.type))!.id;
    expect(now.has(copy)).toBe(false);
    const mapping = JSON.stringify({ bmdlVersion: '0.1', id: 'bmdl_m', version: '0.1', name: 'M', mappings: [{ id: 'map_m', name: 'M', schemas: [{ document: i.doc.id, version: '1', path: 'it.udm.json' }], inputs: [{ name: 'in', type: { document: i.doc.id, definition: copy } }], output: { document: i.doc.id, definition: top.id }, operations: [] }] });
    const project = openProject([{ path: 'it.udm.json', text: JSON.stringify(i.doc) }, { path: 'm.bmdl.json', text: mapping }]), next = withFiles(project, new Map([['it.udm.json', JSON.stringify(first.doc)]]));
    expect(usedIn(project, 'it.udm.json').has(copy)).toBe(true);
    expect(consequences(project, next, 'it.udm.json').added.map(c => [c.finding.severity, c.mapping])).toContainEqual(['error', 'map_m']);
    expect(next.files.get('m.bmdl.json')!.text).toBe(mapping);
  });

  const refused = async (i: Imported) => {
    const { last } = await done(i), u = await updateOriginal({ doc: last.doc, companion: last.companion, files: i.files });
    expect([u.files, u.problem]).toEqual([undefined, undefined]);
    const rows = u.rows.filter(r => r.state !== 'updated');
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.reasons.length, r.at).toBeGreaterThan(0);
    return rows.map(r => r.reasons[0].text);
  };
  test('refused, and not written in another way: a field goes that a condition of the original names', async () => {
    const text = JSON.stringify({ $schema: S, title: 'P', type: 'object', properties: { kind: { enum: ['a', 'b'] }, x: { type: 'string' } }, required: ['kind'], if: { properties: { kind: { const: 'a' } } }, then: { required: ['x'] } });
    expect(await refused(edited(await old(4, { 'p.json': text }), u => { u.drop('P/x'); }))).toEqual([expect.stringMatching(/condition|rule/)]);
  });
  test('refused, and not written in another way: null in a field that a rule for all names also stands for', async () => {
    const text = JSON.stringify({ $schema: S, title: 'P', type: 'object', properties: { x: { type: 'string' } }, patternProperties: { '.+': { type: 'string' } } });
    expect(await refused(edited(await old(4, { 'p.json': text }), u => { u.field('P/x').nullable = true; }))).toEqual([expect.stringContaining('.+')]);
  });
});
