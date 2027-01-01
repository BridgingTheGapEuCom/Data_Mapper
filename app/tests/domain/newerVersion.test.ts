import { describe, expect, test } from 'vitest';
import { companionText, idsOf, readCompanion } from '../../src/domain/convert/companion';
import { importSchema, type ImportAnswer } from '../../src/domain/convert/convert';
import { newerVersion, type NewerVersion } from '../../src/domain/convert/newerVersion';
import type { Choice, Choices } from '../../src/domain/convert/reread';
import { updateOriginal } from '../../src/domain/convert/update';
import { importedSchema } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { Definition, UdmDocument } from '../../src/domain/formats';
import { openProject } from '../../src/domain/project';
import { bytes, imported, textOf, Udm, type Imported } from './updating';

// A newer file of a schema that was changed by hand: each row of the table in PLAN_5_DESIGN.md, for each format.

interface F { max?: number; say?: string; need?: boolean; int?: boolean }
type Fields = Record<string, F>;
const FORMATS = ['JSON Schema', 'OpenAPI', 'XSD'] as const;
type Format = typeof FORMATS[number];
/** An "Order" with these fields. */
function source(format: Format, fields: Fields, say?: string): string {
  const all = Object.entries(fields), json = { type: 'object', ...say && { description: say }, properties: Object.fromEntries(all.map(([k, f]) => [k, { type: f.int ? 'integer' : 'string', ...f.say && { description: f.say }, ...f.max && { [f.int ? 'maximum' : 'maxLength']: f.max } }])), required: all.filter(([, f]) => f.need).map(([k]) => k) };
  if (format === 'JSON Schema') return JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', ...json }, null, 2);
  if (format === 'OpenAPI') return JSON.stringify({ openapi: '3.1.0', info: { title: 'Shop', version: '1' }, paths: { '/o': { get: { responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } } } } } }, components: { schemas: { Order: json } } }, null, 2);
  const note = (t?: string) => t ? `<xs:annotation><xs:documentation>${t}</xs:documentation></xs:annotation>` : '';
  return `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">\n  <xs:element name="Order"><xs:complexType>${note(say)}<xs:sequence>\n${all.map(([k, f]) => `    <xs:element name="${k}"${f.need ? '' : ' minOccurs="0"'}>${note(f.say)}<xs:simpleType><xs:restriction base="xs:${f.int ? 'integer' : 'string'}">${f.max ? f.int ? `<xs:maxInclusive value="${f.max}"/>` : `<xs:maxLength value="${f.max}"/>` : ''}</xs:restriction></xs:simpleType></xs:element>`).join('\n')}\n  </xs:sequence></xs:complexType></xs:element>\n</xs:schema>\n`;
}
const fileOf = (format: Format) => format === 'XSD' ? 'order.xsd' : 'order.json';
interface Case { i: Imported; u: Udm; next: ImportAnswer; now: string; path: string }
async function files(path: string, before: string, after: string, change: (u: Udm) => void): Promise<Case> {
  const i = (await imported([{ path, bytes: bytes(before) }]))!, u = new Udm(i.doc);
  change(u);
  const next = await importSchema({ files: [{ path, bytes: bytes(after) }], main: path, used: [...idsOf(i.doc.definitions), ...idsOf(u.doc.definitions)] });
  return { i, u, next, now: after, path };
}
const open = (format: Format, before: Fields, after: Fields, change: (u: Udm) => void) => files(fileOf(format), source(format, before), source(format, after), change);
const merge = ({ i, u, next }: Case, same?: Record<string, string>, choices?: Choices) => newerVersion(u.doc, i.companion, { definitions: next.conversion.result!, links: next.links }, same, choices);
/** All questions answered in one way. An answer can lead to another question. */
function answered(c: Case, choice: Choice, same?: Record<string, string>): NewerVersion {
  let r = merge(c, same), choices: Choices = {};
  for (let n = 0; r.open && n < 6; n++) { choices = { ...choices, ...Object.fromEntries(r.asks.map(a => [a.key, { choice, for: a.for }])) }; r = merge(c, same, choices); }
  expect([r.open, r.problem]).toEqual([0, undefined]);
  return r;
}
const fieldsOf = (all: Definition[], name = 'Order') => { const d = all.find(d => d.name === name) ?? all.find(d => d.name?.startsWith(name))!; if (!('object' in d.type)) throw new Error('No object'); return d.type.object.elements; };
/** The fields as they were put in. */
function say(all: Definition[], name?: string): Fields {
  return Object.fromEntries(fieldsOf(all, name).map(e => { const t = e.type, d = 'ref' in t ? all.find(d => d.id === (t as { ref: { definition: string } }).ref.definition) : undefined, max = d?.constraints?.find(c => ['maxLength', 'maximum'].includes(c.kind))?.value, type = d?.type ?? t; return [e.name, { ...'builtin' in type && type.builtin === 'integer' && { int: true }, ...max !== undefined && { max: Number(max) }, ...e.description !== undefined && { say: e.description }, ...e.required && { need: true } }]; }));
}
const nameOf = (u: Udm) => u.all.find(d => d.name?.startsWith('Order'))!.name!;
const at = (name: string) => (u: Udm) => u.field(`${nameOf(u)}/${name}`);
/** The new version in a project, and what its updated original is. */
async function exported(c: Case, r: NewerVersion) {
  const doc = { udmVersion: '0.1', ...c.u.doc, source: { format: 'x', main: 'originals/a', links: 'it.source.json' } } as UdmDocument, project = openProject([{ path: 'schemas/it.udm.json', text: JSON.stringify(doc) }]);
  const made = importedSchema(project, { name: 'It', file: 'schemas/it-2.udm.json', format: c.next.format!.id, definitions: r.definitions, originals: [{ path: c.path, bytes: bytes(c.now) }], links: { links: c.next.links, definitions: c.next.conversion.result!, import: { chosen: c.next.choices.map(x => x.key), reading: c.next.reading } }, ids: r.ids, newer: { path: 'schemas/it.udm.json', version: '2' } });
  if ('refused' in made) throw new Error(made.refused);
  const after = withFiles(project, new Map([[made.edit.path, made.edit.text], ...(made.edit.also ?? []).map(f => [f.path, f.text] as const)])), s = after.schemas.find(s => s.path === made.edit.path)!.doc, links = readCompanion(JSON.parse((made.edit.also!.find(f => f.path.endsWith('.source.json'))!.text) as string), s);
  if ('problem' in links) throw new Error(links.problem);
  expect(after.schemas.find(x => x.path === 'schemas/it.udm.json')!.doc, 'the old version stays').toEqual(project.schemas[0].doc);
  return updateOriginal({ doc: s, companion: links, files: [{ path: s.source!.main, bytes: bytes(c.now) }] });
}

describe.each(FORMATS)('%s', format => {
  const A: Fields = { id: { need: true }, name: { max: 50, say: 'Old words' } };
  type Row = [string, Fields, Fields, (u: Udm) => void, { ask?: string[]; mine: Fields; next?: Fields; kept: string[] }];
  test.each<Row>([
    ['nothing is different', A, A, () => {}, { mine: A, kept: [] }],
    ['only the new file is different', A, { id: {}, name: { max: 60, say: 'New words' }, more: {} }, () => {}, { mine: { id: {}, name: { max: 60, say: 'New words' }, more: {} }, kept: [] }],
    ['only I changed it', A, A, u => { at('name')(u).description = 'Mine'; u.limit(`${nameOf(u)}/name`, 'maxLength', 80); }, { mine: { id: { need: true }, name: { max: 80, say: 'Mine' } }, kept: ['name'] }],
    ['different facts of one field', A, { ...A, name: { max: 60, say: 'Old words' } }, u => { at('name')(u).description = 'Mine'; }, { mine: { ...A, name: { max: 60, say: 'Mine' } }, kept: ['name'] }],
    ['both the same', A, { ...A, name: { max: 60, say: 'Old words' } }, u => u.limit(`${nameOf(u)}/name`, 'maxLength', 60), { mine: { ...A, name: { max: 60, say: 'Old words' } }, kept: [] }],
    ['both, and different', A, { ...A, name: { max: 60, say: 'Old words' } }, u => u.limit(`${nameOf(u)}/name`, 'maxLength', 80), { ask: ['both'], mine: { ...A, name: { max: 80, say: 'Old words' } }, next: { ...A, name: { max: 60, say: 'Old words' } }, kept: ['name'] }],
    ['both changed the description', A, { ...A, name: { max: 50, say: 'New words' } }, u => { at('name')(u).description = 'Mine'; }, { ask: ['both'], mine: { ...A, name: { max: 50, say: 'Mine' } }, next: { ...A, name: { max: 50, say: 'New words' } }, kept: ['name'] }],
    ['gone, and not changed', A, { id: { need: true } }, () => {}, { mine: { id: { need: true } }, kept: [] }],
    ['gone, and I changed it', A, { id: { need: true } }, u => { at('name')(u).description = 'Mine'; }, { ask: ['gone'], mine: { id: { need: true }, name: { max: 50, say: 'Mine' } }, next: { id: { need: true } }, kept: ['name'] }],
    ['I added it', A, A, u => u.add(nameOf(u), 'own', { builtin: 'string' }, { role: fieldsOf(u.all, nameOf(u))[0].role }), { mine: { ...A, own: {} }, kept: ['own'] }],
    ['I added it, and the new file has the same', A, { ...A, own: {} }, u => u.add(nameOf(u), 'own', { builtin: 'string' }, { role: fieldsOf(u.all, nameOf(u))[0].role }), { mine: { ...A, own: {} }, kept: [] }],
    ['I added it, and the new file has another one', A, { ...A, own: { int: true } }, u => u.add(nameOf(u), 'own', { builtin: 'string' }, { role: fieldsOf(u.all, nameOf(u))[0].role }), { ask: ['both'], mine: { ...A, own: {} }, next: { ...A, own: { int: true } }, kept: ['own'] }],
    ['I removed it', A, { ...A, id: {} }, u => u.drop(`${nameOf(u)}/name`), { mine: { id: {} }, kept: ['name'] }],
    ['I removed it, and the new file changed it', A, { ...A, name: { max: 60, say: 'Old words' } }, u => u.drop(`${nameOf(u)}/name`), { ask: ['removed'], mine: { id: { need: true } }, next: { ...A, name: { max: 60, say: 'Old words' } }, kept: ['name'] }],
  ])('%s', async (_, before, after, change, want) => {
    const c = await open(format, before, after, change), first = merge(c);
    expect(first.asks.map(a => a.why)).toEqual(want.ask ?? []);
    expect(first.asks.every(a => a.chosen === undefined), 'nothing is chosen beforehand').toBe(true);
    const mine = answered(c, 'mine');
    expect(say(mine.definitions)).toEqual(want.mine);
    expect(mine.kept.map(k => k.at.split(' / ').at(-1))).toEqual(want.kept);
    if (want.next) { const next = answered(c, 'next'); expect(say(next.definitions)).toEqual(want.next); expect(next.kept).toEqual([]); }
    // Every field that is there in both versions has its ID.
    const was = new Map(fieldsOf(c.u.all, nameOf(c.u)).map(e => [e.name, e.id]));
    for (const e of fieldsOf(mine.definitions)) if (was.has(e.name)) expect(e.id).toBe(was.get(e.name));
    // What stays is a change against the new file, and can be written into it.
    const x = await exported(c, mine);
    expect([x.problem, x.rows.length]).toEqual([undefined, want.kept.length]);
    if (!want.kept.length) expect(textOf(x.files![0].bytes)).toBe(c.now);
    else if (x.files) { const again = await imported([{ path: c.path, bytes: x.files[0].bytes }]); expect(say(again!.doc.definitions)).toEqual(want.mine); } else expect(x.rows.every(r => r.reasons.length)).toBe(true);
  });

  test('a renamed field that I connect keeps its ID, and my change', async () => {
    const c = await open(format, A, { id: { need: true }, title: { max: 60, say: 'Old words' } }, u => { at('name')(u).description = 'Mine'; }), old = at('name')(c.u).id, to = fieldsOf(c.next.conversion.result!).find(e => e.name === 'title')!.id, r = merge(c, { [old]: to });
    expect(r.asks).toEqual([]);
    expect(say(r.definitions)).toEqual({ id: { need: true }, title: { max: 60, say: 'Mine' } });
    expect(fieldsOf(r.definitions)[1].id).toBe(old);
  });
  test('a question says what the old file said, and what is gone can be connected', async () => {
    const c = await open(format, A, { id: { need: true }, name: { max: 60, say: 'Old words' } }, u => u.limit(`${nameOf(u)}/name`, 'maxLength', 80));
    expect(merge(c).asks[0].before).toContain('50');
    const g = await open(format, A, { id: { need: true } }, u => { at('name')(u).description = 'Mine'; }), r = merge(g);
    expect([r.lost.map(t => t.id), r.difference.gone, r.asks[0].before]).toEqual([[at('name')(g.u).id], [], undefined]);
  });
  test('an answer counts only for what was asked', async () => {
    const c = await open(format, A, { ...A, name: { max: 60, say: 'Old words' } }, u => u.limit(`${nameOf(u)}/name`, 'maxLength', 80)), [a] = merge(c).asks;
    expect(merge(c, {}, { [a.key]: { choice: 'mine', for: a.for } }).open).toBe(0);
    c.u.limit(`${nameOf(c.u)}/name`, 'maxLength', 81);
    expect(merge(c, {}, { [a.key]: { choice: 'mine', for: a.for } }).open).toBe(1);
  });
});

describe('the structure', () => {
  const T = { type: 'string' }, obj = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more }), root = (properties: object, more: object = {}) => JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', ...obj(properties), ...more });
  const json = (before: string, after: string, change: (u: Udm) => void = () => {}) => files('a.json', before, after, change);

  test('a change inside of something that the new file replaces is asked about', async () => {
    const c = await json(root({ to: obj({ city: T }) }), root({ to: T }), u => { u.field('Order/to/city').description = 'Mine'; }), r = merge(c);
    expect(r.asks.map(a => [a.why, a.at])).toEqual([['both', 'Order / to']]);
    expect(JSON.stringify(answered(c, 'mine').definitions)).toContain('Mine');
    expect(JSON.stringify(answered(c, 'next').definitions)).not.toContain('Mine');
  });
  test('without a change inside, it is replaced and not asked about', async () => {
    const c = await json(root({ to: obj({ city: T }) }), root({ to: T })), r = merge(c);
    expect([r.asks.length, r.kept.length, r.definitions.length]).toEqual([0, 0, 1]);
  });
  test('a field that I connect in another object goes there with my change', async () => {
    const c = await json(root({ from: obj({ city: T, zip: T }), to: obj({ x: T }) }), root({ from: obj({ zip: T }), to: obj({ x: T, town: { ...T, maxLength: 9 } }) }), u => { u.field('Order/from/city').description = 'Mine'; }), n = new Udm({ id: '', version: '', definitions: c.next.conversion.result! });
    const old = c.u.field('Order/from/city').id, r = merge(c, { [old]: n.field('Order/to/town').id }), out = new Udm({ ...c.u.doc, definitions: r.definitions });
    expect([r.asks, r.problem]).toEqual([[], undefined]);
    expect(out.field('Order/to/town')).toMatchObject({ id: old, description: 'Mine' });
    expect(JSON.stringify(out.field('Order/to/town').type) + JSON.stringify(r.definitions)).toContain('maxLength');
    expect(() => out.field('Order/from/city')).toThrow();
    expect(r.kept.map(k => k.at.split(' / ').at(-1))).toEqual(['town']);
  });
  test('a question about such a field is asked once', async () => {
    const c = await json(root({ from: obj({ city: { ...T, maxLength: 5 } }), to: obj({ x: T }) }), root({ from: obj({}), to: obj({ x: T, town: { ...T, maxLength: 9 } }) }), u => u.limit('Order/from/city', 'maxLength', 7)), n = new Udm({ id: '', version: '', definitions: c.next.conversion.result! });
    expect(merge(c, { [c.u.field('Order/from/city').id]: n.field('Order/to/town').id }).asks.map(a => [a.why, a.mine, a.next])).toEqual([['both', 'maxLength 7', 'maxLength 9']]);
  });
  test('the same, if the other object is new', async () => {
    const c = await json(root({ city: T }), root({ to: obj({ town: T }) }), u => { u.field('Order/city').description = 'Mine'; }), n = new Udm({ id: '', version: '', definitions: c.next.conversion.result! });
    const old = c.u.field('Order/city').id, r = merge(c, { [old]: n.field('Order/to/town').id }), out = new Udm({ ...c.u.doc, definitions: r.definitions });
    expect([r.asks, r.problem]).toEqual([[], undefined]);
    expect(out.field('Order/to/town')).toMatchObject({ id: old, description: 'Mine' });
    expect(out.object(out.named('Order')).elements.map(e => e.name)).toEqual(['to']);
  });
  test('an object gets a name in the new file', async () => {
    const c = await json(root({ to: obj({ city: T }) }), root({ to: { $ref: '#/$defs/Place' } }, { $defs: { Place: obj({ city: T }) } }), u => { u.field('Order/to/city').description = 'Mine'; }), r = merge(c), out = new Udm({ ...c.u.doc, definitions: r.definitions });
    expect([r.asks, r.problem]).toEqual([[], undefined]);
    expect(out.object(out.named('Place')).elements[0]).toMatchObject({ id: c.u.field('Order/to/city').id, description: 'Mine' });
  });
  test('a definition that is gone goes completely, and one that I still use stays', async () => {
    const before = root({ a: { $ref: '#/$defs/P' } }, { $defs: { P: obj({ q: { $ref: '#/$defs/Q' } }), Q: obj({ p: { $ref: '#/$defs/P' } }) } }), after = root({ a: T });
    expect(merge(await json(before, after)).definitions.map(d => d.name)).toEqual(['Order']);
    const r = merge(await json(before, after, u => u.add('Order', 'mine', u.ref('P'))));
    expect([r.definitions.map(d => d.name), r.stay.sort(), r.problem]).toEqual([['Order', 'P', 'Q'], ['P', 'Q'], undefined]);
  });
  test('something without a name that goes does not hold a definition', async () => {
    const r = merge(await json(root({ a: obj({ q: { $ref: '#/$defs/P' } }) }, { $defs: { P: obj({ x: T }) } }), root({ a: T })));
    expect([r.definitions.map(d => d.name), r.stay]).toEqual([['Order'], []]);
  });
  test('what stays brings everything that it needs, also through an object without a name', async () => {
    const before = root({ a: { $ref: '#/$defs/P' } }, { $defs: { P: obj({ q: obj({ r: { $ref: '#/$defs/Q' } }) }), Q: obj({ s: T }) } }), c = await json(before, root({ a: T }), u => { u.field('P/q').description = 'Mine'; });
    expect(merge(c).asks.map(a => [a.why, a.at])).toEqual([['gone', 'P']]);
    const r = answered(c, 'mine');
    expect(r.definitions.flatMap(d => d.name ?? []).sort()).toEqual(['Order', 'P', 'Q']);
    expect(answered(c, 'next').definitions.map(d => d.name)).toEqual(['Order']);
  });
  test('a simple type without its limits needs no definition any more', async () => {
    const limited = { ...T, maxLength: 5 }, c = await json(root({ a: limited, b: { type: 'array', items: limited } }), root({ a: T, b: { type: 'array', items: T } })), r = merge(c);
    expect(r.definitions.length).toBe(c.next.conversion.result!.length);
    expect(r.kept).toEqual([]);
  });
  test('a default of null goes too', async () => {
    const c = await json(root({ a: { type: ['string', 'null'], default: null } }), root({ a: { type: ['string', 'null'] } }));
    expect('default' in new Udm({ ...c.u.doc, definitions: merge(c).definitions }).field('Order/a')).toBe(false);
  });
  test('a long description is stored only as a checksum, and that is enough', async () => {
    const long = 'word '.repeat(80).trim(), other = `${long} more`, a = { a: { ...T, description: long } };
    const mine = (u: Udm) => { u.field('Order/a').description = 'Mine'; };
    const c = await json(root(a), root(a), mine);
    expect(companionText(c.i.companion)).not.toContain(long);
    expect(merge(c).asks).toEqual([]);
    expect(merge(await json(root(a), root({ a: { ...T, description: other } }), mine)).asks.map(x => [x.why, x.mine])).toEqual([['both', '"Mine"']]);
  });
  test('"sensitive", and what the application does not know, stay without being a change', async () => {
    const c = await json(root({ a: T }), root({ a: { ...T, maxLength: 5 } }), u => { Object.assign(u.field('Order/a'), { sensitive: true, 'x-own': 1 }); }), r = merge(c);
    expect(new Udm({ ...c.u.doc, definitions: r.definitions }).field('Order/a')).toMatchObject({ sensitive: true, 'x-own': 1 });
    expect([r.asks, r.kept]).toEqual([[], []]);
  });
  test('nothing that is given is changed', async () => {
    const c = await json(root({ a: T, b: obj({ c: T }) }), root({ a: { type: 'integer' } }), u => { u.field('Order/b/c').name = 'd'; }), before = JSON.stringify([c.u.doc, c.i.companion, c.next.conversion.result]);
    answered(c, 'mine'); answered(c, 'next');
    expect(JSON.stringify([c.u.doc, c.i.companion, c.next.conversion.result])).toBe(before);
  });
});
