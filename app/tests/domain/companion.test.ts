import { choicesOf } from '../../src/domain/formats';
import { updateOriginal } from '../../src/domain/convert/update';
import { imported } from './updating';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { describe, expect, test } from 'vitest';
import { importSchema, type ImportAnswer } from '../../src/domain/convert/convert';
import { changesSince, companionOf, companionText, readCompanion, type Companion } from '../../src/domain/convert/companion';
import { READING } from '../../src/domain/convert/jsonRead';
import { parse, steps, valueAt } from '../../src/domain/convert/read';
import { sha256 } from '../../src/domain/convert/sha256';
import type { SourceFile } from '../../src/domain/convert/sources';
import { compareVersions } from '../../src/domain/convert/versions';
import type { Node } from '../../src/domain/convert/xml';
import { zip } from '../../src/domain/convert/zip';

test.each([['../a.json'], ['/a.json'], ['a/../b.json'], ['C:/a.json'], ['a\\b.json'], ['a//b.json'], ['']])('an archive never has the path "%s"', path => expect(() => zip([{ path, bytes: new Uint8Array() }])).toThrow('is no path for a file'));
test('an archive never has one path twice, also not in other letters', () => expect(() => zip(['a/B.json', 'A/b.json'].map(path => ({ path, bytes: new Uint8Array() })))).toThrow('Two of the files would be written as "A/b.json"'));
import { connectedSchema, importedSchema, usedIds } from '../../src/domain/create';
import { withFiles, withText } from '../../src/domain/edit';
import type { Change } from '../../src/domain/change';
import type { Element, UdmDocument } from '../../src/domain/formats';
import { linksOf, openProject, originalsOf, type Project } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import { SchemaEditor } from '../../src/domain/schemaEdit';
import { exampleFiles, root } from './examples';
import { Random, randomSchema } from './random';
import { randomXsd } from './xsdRandom';

const bytes = (s: string) => new TextEncoder().encode(s), samples = path.resolve(import.meta.dirname, '../samples');
const file = (dir: string, p: string): SourceFile => ({ path: p, bytes: new Uint8Array(fs.readFileSync(path.join(dir, p))) });
const edit = (c: Change) => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
const applied = (p: Project, c: Change) => { const e = edit(c); return withFiles(p, new Map([...e.also ?? [], e].map(f => [f.path, f.text]))); };
const AT = 'schemas/it.udm.json';
/** Imports into a project, as the tab does it. */
async function add(files: SourceFile[], project = openProject([])) {
  const a = await importSchema({ files, main: files[0].path, used: [...usedIds(project)] });
  if (!a.conversion.result) return { a };
  const c = importedSchema(project, { name: 'It', file: AT, format: a.format!.id, definitions: a.conversion.result, originals: a.originals.map(o => ({ path: o.path, bytes: files.find(f => f.path === o.file)!.bytes })), links: { links: a.links, definitions: a.conversion.result, import: { chosen: a.choices.map(c => c.key), ...a.reading !== undefined && { reading: a.reading } } } });
  return { a, project: applied(project, c), edit: edit(c) };
}
const companionIn = (p: Project, at = AT) => { const s = p.schemas.find(s => s.path === at)!, c = readCompanion(p.source.parse(linksOf(s)![0]), s.doc); if ('problem' in c) throw new Error(c.problem); return c; };
const changes = (p: Project, at = AT) => changesSince(companionIn(p, at), p.schemas.find(s => s.path === at)!.doc);
const isXml = (v: unknown): v is Node => typeof v === 'object' && v !== null && 'nodes' in v && 'attrs' in v;

/** Every field and definition leads to a place that is there, and that has its name. */
async function checkLinks(a: ImportAnswer, files: SourceFile[]) {
  const all = await Promise.all(a.originals.map(o => { const f = files.find(f => f.path === o.file)!; return parse(f.path, f.bytes); })), wrong: string[] = [];
  const node = (v: Node, pointer: string) => steps(pointer).filter(s => s !== 'nodes').reduce<Node | undefined>((n, i) => n?.nodes[Number(i)], v);
  const places = (id: string) => a.links[id].map(l => { const [, n, pointer] = /^(\d+)#(.*)$/s.exec(l)!, { value } = all[Number(n)]; return isXml(value) ? { pointer, xml: node(value, pointer) } : { pointer, value: valueAt(value, pointer) }; });
  const field = (e: Element) => {
    const at = places(e.id);
    if (!at.length) wrong.push(`${e.id} has no place`);
    for (const p of at) {
      if ('xml' in p) { if (!p.xml) wrong.push(`${e.id}: nothing at ${p.pointer}`); else if (e.role !== 'text' && p.xml.attrs.name !== e.name && p.xml.attrs.ref?.replace(/^(?!xml:)[^:]*:/, '') !== e.name) wrong.push(`${e.id}: another name at ${p.pointer}`); continue; }
      const key = steps(p.pointer).at(-1), named = typeof p.value === 'object' && p.value !== null && (p.value as { name?: unknown }).name === e.name;
      if (p.value === undefined) wrong.push(`${e.id}: nothing at ${p.pointer}`); else if (key !== e.name && !named) wrong.push(`${e.id}: another name at ${p.pointer}`);
    }
  };
  for (const d of a.conversion.result!) {
    const at = places(d.id);
    // Only a type of XSD itself is in no file.
    if (!at.length && !(a.format!.id === 'xsd' && d.name && d.constraints)) wrong.push(`${d.id} has no place`);
    for (const p of at) {
      if ('xml' in p ? !p.xml : p.value === undefined) wrong.push(`${d.id}: nothing at ${p.pointer}`);
      if (d.name && 'xml' in p && p.xml && d.name.replace(/ type$| \d+$/g, '') !== p.xml.attrs.name) wrong.push(`${d.id}: another name at ${p.pointer}`);
      const way = steps(p.pointer);
      if (d.name && !('xml' in p) && ['$defs', 'definitions', 'schemas'].includes(way.at(-2)!) && way.length <= 3 && d.name.replace(/ \d+$/, '') !== way.at(-1)) wrong.push(`${d.id}: another name at ${p.pointer}`);
    }
    if ('object' in d.type) d.type.object.elements.forEach(field);
  }
  return wrong;
}

const SETS: [string, () => SourceFile[]][] = [
  ['JSON Schema', () => ['schemas/orders.json', 'common/types.yaml'].map(p => file(path.join(samples, 'orders'), p))],
  ['simple JSON Schema', () => [file(samples, 'simple.json')]],
  ['OpenAPI', () => ['shop.yaml', 'common/problem.yaml'].map(p => file(path.join(samples, 'shop'), p))],
  ['XSD in three files', () => ['orders.xsd', 'lines.xsd', 'common/types.xsd'].map(p => file(path.join(samples, 'orders-xsd'), p))],
  ['the source of the example', () => [file(path.join(root, 'complex_example'), 'source.xsd')]],
  ['the target of the example', () => [file(path.join(root, 'complex_example'), 'target.xsd')]],
];

describe('checksums and archives', () => {
  test('SHA-256 is the one of everybody else, for every length around the end of a block', () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 100_000]) { const b = Uint8Array.from({ length: n }, (_, i) => i * 7 & 255); expect(sha256(b), String(n)).toBe(createHash('sha256').update(b).digest('hex')); }
    expect(sha256(bytes('abc').subarray(1))).toBe(createHash('sha256').update('bc').digest('hex'));
  });
  test('another program reads the archive, with folders and names of any language', () => {
    const files = [{ path: 'a.xsd', bytes: bytes('<a/>') }, { path: 'common/zażółć.json', bytes: Uint8Array.from({ length: 3000 }, (_, i) => i & 255) }, { path: 'empty.json', bytes: new Uint8Array() }], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'btg-zip-'));
    try {
      fs.writeFileSync(path.join(dir, 'x.zip'), zip(files));
      const read = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n:list(z.read(n)) for n in z.namelist()}))', path.join(dir, 'x.zip')], { encoding: 'utf8' })) as Record<string, number[]>;
      expect(read).toEqual(Object.fromEntries(files.map(f => [f.path, [...f.bytes]])));
    } finally { fs.rmSync(dir, { recursive: true }); }
  });
});

describe('links and the imported state', () => {
  test.each(SETS)('%s: everything has its place, and nothing is changed directly after the import', async (_, get) => {
    const files = get(), { a, project, edit } = await add(files);
    expect(await checkLinks(a, files)).toEqual([]);
    expect(changes(project!)).toEqual([]);
    expect(checkSchema(project!, AT).filter(f => f.severity === 'warning' || f.severity === 'error')).toEqual([]);
    expect(project!.payloads).toEqual([]);
    // The schema itself has one more word, and nothing about places.
    expect(edit!.text.match(/links|sha256|nodes\//g)).toEqual(['links']);
    const c = companionIn(project!), s = project!.schemas[0];
    expect(c.files.map(f => f.sha256)).toEqual(originalsOf(s).map(p => sha256(project!.files.get(p)!.bytes!)));
    expect(companionText(c)).toBe(project!.files.get('schemas/it.source.json')!.text);
  });
  test('1,000 random JSON Schemas', async () => {
    const r = new Random(11);
    let n = 0;
    for (let i = 0; i < 20_000 && n < 1000; i++) {
      const files = [{ path: 'r.json', bytes: bytes(JSON.stringify(randomSchema(r))) }], { a, project } = await add(files);
      if (!project) continue;
      n++;
      expect(await checkLinks(a, files), new TextDecoder().decode(files[0].bytes)).toEqual([]);
      expect(changes(project)).toEqual([]);
    }
    expect(n).toBe(1000);
  }, 60_000);
  test('1,000 random XSDs', async () => {
    const r = new Random(12);
    let n = 0;
    for (let i = 0; i < 20_000 && n < 1000; i++) {
      const files = [{ path: 'r.xsd', bytes: bytes(randomXsd(r).text) }], { a, project } = await add(files);
      if (!project) continue;
      n++;
      expect(await checkLinks(a, files), new TextDecoder().decode(files[0].bytes)).toEqual([]);
      expect(changes(project)).toEqual([]);
    }
    expect(n).toBe(1000);
  }, 60_000);

  const json = (v: unknown) => [{ path: 's.json', bytes: bytes(JSON.stringify(v)) }], one = async (files: SourceFile[], name: string) => { const { a } = await add(files); return a.conversion.result!.flatMap(d => 'object' in d.type ? d.type.object.elements.filter(e => e.name === name).map(e => a.links[e.id]) : []); };
  test('several places of one field are all there', async () => {
    const D = { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object' };
    expect(await one(json({ ...D, allOf: [{ properties: { q: { type: 'integer', maximum: 5 } } }, { properties: { q: { minimum: 1 } } }] }), 'q')).toEqual([['0#/allOf/0/properties/q', '0#/allOf/1/properties/q']]);
    // Alternatives that say the same, that do not, and one that only adds to what is around it.
    expect(await one(json({ ...D, anyOf: [{ properties: { q: { type: 'string' }, r: {} } }, { properties: { q: { type: 'string' } } }] }), 'q')).toEqual([['0#/anyOf/0/properties/q', '0#/anyOf/1/properties/q']]);
    expect(await one(json({ ...D, anyOf: [{ properties: { q: { type: 'string' } } }, { properties: { q: { type: 'integer' } } }] }), 'q')).toEqual([['0#/anyOf/0/properties/q', '0#/anyOf/1/properties/q']]);
    expect(await one(json({ ...D, properties: { q: { type: 'string' } }, anyOf: [{ properties: { q: { maxLength: 3 } } }, { properties: { r: {} } }] }), 'q')).toEqual([['0#/properties/q', '0#/anyOf/0/properties/q']]);
  });
  test('one place of several fields is recognised as shared', async () => {
    const xs = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:complexType name="B"><xs:sequence><xs:element name="q" type="xs:string"/></xs:sequence></xs:complexType>${['C', 'D'].map(n => `<xs:complexType name="${n}"><xs:complexContent><xs:extension base="B"/></xs:complexContent></xs:complexType>`).join('')}</xs:schema>`;
    expect(await one([{ path: 's.xsd', bytes: bytes(xs) }], 'q')).toEqual(Array(3).fill(['0#/nodes/0/nodes/0/nodes/0']));
  });
  test('a parameter and a header lead to where their name is, also when they are shared', async () => {
    const api = { openapi: '3.1.0', info: { title: 'x', version: '1' }, paths: { '/a': { parameters: [{ $ref: '#/components/parameters/P' }], get: { operationId: 'g', responses: { 200: { description: '', headers: { 'X-Left': { $ref: '#/components/headers/H' } } } } } } }, components: { parameters: { P: { name: 'page', in: 'query', schema: { type: 'integer' } } }, headers: { H: { schema: { type: 'integer' } } } } };
    expect([await one(json(api), 'page'), await one(json(api), 'X-Left')]).toEqual([[['0#/components/parameters/P']], [['0#/paths/~1a/get/responses/200/headers/X-Left']]]);
    const { a } = await add(json(api));
    expect(await checkLinks(a, json(api))).toEqual([]);
  });
});

describe('changes since the import', async () => {
  const { project } = await add(SETS[3][1]()), start = project!, doc = start.schemas[0].doc;
  const run = (p: Project, make: (e: SchemaEditor) => Change) => applied(p, make(new SchemaEditor(p, AT)));
  const field = (name: string, ok: (e: Element) => boolean = () => true) => doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === name && ok(e))!;
  const item = (e: SchemaEditor, id: string) => e.model.item(e.model.own(id)!)!;
  const first = doc.definitions.find(d => d.name && 'object' in d.type && d.type.object.elements.length > 2)!, some = ('object' in first.type ? first.type.object.elements : [])[0];
  const texts = (p: Project) => changes(p).map(c => `${c.at}: ${c.text}`), where = `${first.name} / ${some.name}`;

  test('each kind of change in the editor, and taking it back by hand', () => {
    const cases: [string, (e: SchemaEditor) => Change, (e: SchemaEditor) => Change][] = [
      ['is called other now', e => e.setField(some.id, 'name', 'other'), e => e.setField(some.id, 'name', some.name)],
      [some.required ? 'is optional now' : 'is required now', e => e.setField(some.id, 'required', !some.required), e => e.setField(some.id, 'required', some.required)],
      [some.nullable ? 'cannot be null any more' : 'can be null now', e => e.setField(some.id, 'nullable', !some.nullable), e => e.setField(some.id, 'nullable', some.nullable)],
      ['description', e => e.setField(some.id, 'description', 'New words'), e => e.setField(some.id, 'description', some.description)],
      ['list of', e => e.setList(item(e, some.id), true), e => e.setList(item(e, some.id), false)],
    ];
    for (const [text, make, back] of cases) {
      const p = run(start, make);
      expect(texts(p), text).toEqual([expect.stringContaining(text)]);
      expect(texts(p)[0]).toMatch(`${where}: `);
      expect(texts(run(p, back)), `${text}, and back`).toEqual([]);
    }
  });
  test('a type, a limit, a new and a removed field', () => {
    expect(texts(run(start, e => e.setBase(item(e, some.id), { builtin: 'boolean' })))).toEqual([expect.stringMatching(/is boolean/)]);
    const added = edit(new SchemaEditor(start, AT).addField(first.id, some.id, { name: 'brandNew', role: 'element', required: false, nullable: false, base: { builtin: 'string' }, list: false } as never)), p = withText(start, AT, added.text);
    expect(texts(p)).toEqual([`${first.name} / brandNew: was added`]);
    const gone = new SchemaEditor(start, AT).removal(item(new SchemaEditor(start, AT), some.id));
    if (!('edit' in gone)) throw new Error(gone.refused);
    expect(changes(withText(start, AT, gone.edit.text))).toContainEqual({ id: some.id, at: where, text: 'was removed', gone: true });
    const limited = doc.definitions.find(d => d.constraints?.some(c => c.kind === 'maximum' || c.kind === 'maxLength' || c.kind === 'enum' || c.kind === 'pattern'))!, kind = limited.constraints![0].kind;
    expect(texts(run(start, e => e.setConstraint({ definition: limited.id }, kind, undefined)))).toEqual([expect.stringMatching(`${kind} .*is gone`)]);
    expect(texts(run(start, e => e.setDefinitionName(first.id, 'Renamed')))).toEqual([`${first.name}: is called Renamed now`]);
  });
  test('a change in a text editor is found, and one that only UDM can say is told apart', () => {
    const text = (f: (d: UdmDocument) => void) => { const d = structuredClone(doc); f(d); return withText(start, AT, JSON.stringify(d)); }, at = (d: UdmDocument) => (d.definitions.find(x => x.id === first.id)!.type as { object: { elements: Element[] } }).object.elements;
    expect(changes(text(d => { at(d)[0].sensitive = true; }))).toEqual([{ id: some.id, at: where, text: 'is marked as sensitive', own: true }]);
    expect(changes(text(d => { Object.assign(at(d)[0], { 'x-owner': 'me' }); }))).toEqual([{ id: some.id, at: where, text: 'has "x-owner"', own: true }]);
    expect(changes(text(d => { at(d).reverse(); d.definitions.reverse(); d.name = 'Other'; }))).toEqual([]);
    const described = field('', () => false) ?? doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.description)!;
    expect(changes(text(d => { for (const x of d.definitions) if ('object' in x.type) for (const e of x.type.object.elements) if (e.id === described.id) delete e.description; }))).toEqual([expect.objectContaining({ id: described.id, text: 'has no description any more' })]);
    // The same field with another ID is not a change of the schema.
    expect(changes(text(d => { at(d)[0].id = 'el_made_by_hand'; for (const x of d.definitions) if ('object' in x.type) for (const c of choicesOf(x.type.object)) c.options = c.options.map(o => o.map(i => i === some.id ? 'el_made_by_hand' : i)); }))).toEqual([]);
  });
  test('a long description is a checksum, and is still compared', async () => {
    const long = 'word '.repeat(100), { project: p } = await add([{ path: 's.json', bytes: bytes(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: { a: { type: 'string', description: long } } })) }]), id = companionIn(p!).imported, f = Object.values(Object.values(id)[0].fields!)[0];
    expect(f.was.description).toEqual({ sha256: createHash('sha256').update(long).digest('hex') });
    expect(changes(p!)).toEqual([]);
    const other = withText(p!, AT, p!.files.get(AT)!.text!.replace('word word', 'word Word'));
    expect(changes(other)).toEqual([expect.objectContaining({ text: 'has another description' })]);
  });
  test('another number of the version keeps the links, as one step', () => {
    const e = edit(new SchemaEditor(start, AT).setDocument('version', '2.0'));
    expect(e.also!.map(f => f.path)).toEqual(['schemas/it.source.json']);
    const p = applied(start, { edit: e });
    expect([companionIn(p).version, changes(p)]).toEqual(['2.0', []]);
  });
});

describe('what is wrong with the file with the links', async () => {
  const { project } = await add(SETS[0][1]()), p = project!, at = 'schemas/it.source.json', text = p.files.get(at)!.text!, warnings = (q: Project) => checkSchema(q, AT).filter(f => f.severity !== 'info');
  const damaged: [string, string | undefined, RegExp][] = [
    ['missing', undefined, /missing/], ['no JSON', '{', /missing, or cannot be read/], ['a list', '[]', /missing, or cannot be read/], ['newer', text.replace('"sourceVersion": "0.2"', '"sourceVersion": "0.3"'), /version 0\.3/], ['read in a newer way', text.replace(`"reading": ${READING}`, `"reading": ${READING + 1}`), /in a way/],
    ['another schema', text.replace(/"document": "[^"]*"/, '"document": "udm_x"'), /another schema/], ['another file', text.replace('types.yaml', 'other.yaml'), /other files/],
  ];
  test.each(damaged)('%s: a warning and a reason, and the schema works', (_, content, problem) => {
    const q = withFiles(p, new Map([[at, content]])), s = q.schemas[0];
    expect(warnings(q)).toEqual([expect.objectContaining({ severity: 'warning', rule: 'reference' })]);
    expect(readCompanion(q.source.parse(at), s.doc)).toEqual({ problem: expect.stringMatching(problem) });
  });
  test('any damage inside is noticed, and nothing fails', () => {
    const r = new Random(5), good = JSON.parse(text) as Companion;
    for (let i = 0; i < 2000; i++) {
      const c = structuredClone(good);
      let x = c as unknown as Record<string, unknown>;
      for (;;) { const k = r.one(Object.keys(x)), v = x[k]; if (typeof v === 'object' && v !== null && Object.keys(v).length && !r.chance(0.15)) { x = v as Record<string, unknown>; continue; } if (r.chance(0.3)) delete x[k]; else x[k] = r.one([null, 3, 'x', [], {}, [null], { a: 1 }]); break; }
      // As it would be in a file: a list has no holes.
      const got = readCompanion(JSON.parse(JSON.stringify(c)), p.schemas[0].doc);
      if (!('problem' in got)) expect(() => changesSince(got, p.schemas[0].doc), JSON.stringify(c)).not.toThrow();
    }
  });
});

describe('a schema from before', () => {
  test('an example without an original is connected with one, and keeps its IDs and its text', async () => {
    for (const [at, from] of [['complex_example/order-batch.udm.json', 'source.xsd'], ['complex_example/dispatch-manifest.udm.json', 'target.xsd']]) {
      const p = openProject(exampleFiles()), f = file(path.join(root, 'complex_example'), from), a = await importSchema({ files: [f], main: from, used: [...usedIds(p)] }), old = p.schemas.find(s => s.path === at)!.doc, c = compareVersions(old.definitions, a.conversion.result!);
      const q = applied(p, connectedSchema(p, { path: at, format: 'xsd', originals: a.originals.map(o => ({ ...o, bytes: f.bytes })), links: { links: a.links, definitions: a.conversion.result!, import: { chosen: [] } }, ids: c.ids })), now = q.schemas.find(s => s.path === at)!.doc;
      expect({ ...now, source: undefined }).toEqual({ ...old, source: undefined });
      expect(now.source).toMatchObject({ format: 'xsd', links: at.split('/')[1].replace('.udm.', '.source.') });
      expect(checkSchema(q, at).filter(x => x.severity === 'warning')).toEqual(checkSchema(p, at).filter(x => x.severity === 'warning'));
      const links = companionIn(q, at), fields = Object.values(links.imported).flatMap(d => Object.keys(d.fields ?? {})), own = old.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => e.id) : []);
      expect(own.filter(id => fields.includes(id)).length, at).toBeGreaterThan(own.length * 0.9);
    }
  });
  test('one with originals only gets the links, for the same files, and can be connected again when they are lost', async () => {
    const { a, project } = await add(SETS[0][1]()), p = project!, doc = structuredClone(p.schemas[0].doc);
    delete doc.source!.links;
    const before = withFiles(p, new Map([[AT, JSON.stringify(doc, null, 2)], ['schemas/it.source.json', '{"sourceVersion":"9"}']])), files = originalsOf(before.schemas[0]).map(path => ({ path, bytes: before.files.get(path)!.bytes! }));
    const again = await importSchema({ files, main: files[0].path, used: [...usedIds(before)] }), c = compareVersions(doc.definitions, again.conversion.result!);
    expect([c.different, c.gone, c.unclear, c.added]).toEqual([[], [], [], []]);
    // Another order of the files must not lead to the wrong one.
    const e = connectedSchema(before, { path: AT, format: 'json-schema', originals: again.originals.map(o => ({ ...o, bytes: files.find(f => f.path === o.file)!.bytes })).reverse(), links: { links: Object.fromEntries(Object.entries(again.links).map(([k, v]) => [k, v.map(x => x.replace(/^\d/, n => n === '0' ? '1' : '0'))])), definitions: again.conversion.result!, import: { chosen: [] } }, ids: c.ids }), q = applied(before, e);
    // What is there already is not touched: it can be of a newer application.
    expect(q.files.get('schemas/it.source.json')!.text).toBe('{"sourceVersion":"9"}');
    expect(q.schemas[0].doc.source!.links).toBe('it-2.source.json');
    expect(changes(q)).toEqual([]);
    expect(Object.fromEntries(Object.entries(companionIn(q).imported).map(([k, v]) => [k, v.at]))).toEqual(Object.fromEntries(a.conversion.result!.map(d => [d.id, a.links[d.id]])));
  });
  test('a newer version has links of its own, with the IDs that stayed, and says what the new file says', async () => {
    const schema = (q: object, more = {}) => [{ path: 's.json', bytes: bytes(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Order', type: 'object', properties: { q, ...more } })) }];
    const { project } = await add(schema({ type: 'integer' })), d = structuredClone(project!.schemas[0].doc), q = (d.definitions[0].type as { object: { elements: Element[] } }).object.elements[0];
    Object.assign(q, { description: 'Written by hand', sensitive: true });
    const p = withText(project!, AT, JSON.stringify(d)), files = schema({ type: 'integer', maximum: 9 }, { z: { type: 'string' } }), a = await importSchema({ files, main: 's.json', used: [...usedIds(p)] }), c = compareVersions(d.definitions, a.conversion.result!);
    const next = applied(p, importedSchema(p, { name: '', file: 'schemas/it-2.udm.json', format: 'json-schema', definitions: c.definitions, originals: [{ path: 's.json', bytes: files[0].bytes }], links: { links: a.links, definitions: a.conversion.result!, import: { chosen: [] } }, ids: c.ids, newer: { path: AT, version: '2' } }));
    expect(companionIn(next, 'schemas/it-2.udm.json')).toMatchObject({ version: '2', imported: { [d.definitions[0].id]: { fields: { [q.id]: { at: ['0#/properties/q'] } } } } });
    // What was written by hand and kept is still a change by hand.
    expect(changes(next, 'schemas/it-2.udm.json').map(x => x.text)).toEqual(['has a description now', 'is marked as sensitive']);
    expect(companionIn(next)).toEqual(companionIn(p));
  });
  test('5,000 types and 50,000 fields are compared in a moment', () => {
    const definitions = Array.from({ length: 5000 }, (_, i) => ({ id: `d${i}`, name: `D${i}`, type: { object: { elements: Array.from({ length: 10 }, (_, k): Element => ({ id: `e${i}_${k}`, name: `f${k}`, role: 'property', required: true, nullable: false, type: { builtin: 'string' } })) } } })), doc: UdmDocument = { id: 'u', version: '1', definitions };
    const c = companionOf(doc, [], { links: {}, definitions, import: { chosen: [] } }), text = companionText(c), start = performance.now();
    expect(changesSince(JSON.parse(text) as Companion, doc)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe('a file with links that is damaged', () => {
  const text = JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Pay', type: 'object', properties: { kind: { enum: ['card', 'iban'] }, amount: { type: 'number' }, to: { $ref: '#/$defs/Party' }, ref: { type: ['string', 'integer'] } }, if: { properties: { kind: { const: 'card' } }, required: ['kind'] }, then: { properties: { number: { type: 'string' } }, required: ['number'] }, $defs: { Party: { type: 'object', properties: { name: { type: 'string' } } } } }, null, 1);
  const start = async () => (await imported([{ path: 'pay.json', bytes: bytes(text) }]))!;
  type Raw = { imported: Record<string, { at: string[]; fields?: Record<string, { at: string[] }>; options?: Record<string, string[]> }>; files: unknown[]; import: { chosen: unknown }; decisions: unknown };
  /** Everything that can go away or lead somewhere else, one at a time. */
  function* damaged(c: Companion): Generator<[string, unknown]> {
    const change = (f: (c: Raw) => void) => { const x = JSON.parse(companionText(c)) as Raw; f(x); return x; };
    yield ['nothing imported', change(x => { x.imported = {}; })]; yield ['no files', change(x => { x.files = []; })]; yield ['other choices', change(x => { x.import.chosen = 'all'; })]; yield ['a decision that is nothing', change(x => { x.decisions = [null]; })];
    for (const [id, d] of Object.entries(JSON.parse(companionText(c)).imported as Raw['imported'])) {
      yield [`without ${id}`, change(x => { delete x.imported[id]; })]; yield [`${id} from nowhere`, change(x => { x.imported[id].at = []; })];
      for (const f of Object.keys(d.fields ?? {})) { yield [`without ${f}`, change(x => { delete x.imported[id].fields![f]; })]; yield [`${f} from another place`, change(x => { x.imported[id].fields![f].at = ['0#/nowhere']; })]; }
      for (const o of Object.keys(d.options ?? {})) yield [`without the place of ${o}`, change(x => { delete x.imported[id].options![o]; })];
    }
  }
  test('is always noticed, and nothing is exported with it, with or without changes', async () => {
    const i = await start(), id = i.doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === 'amount')!.id, without = structuredClone(i.doc);
    for (const d of without.definitions) if ('object' in d.type) d.type.object.elements = d.type.object.elements.filter(e => e.id !== id);
    let n = 0;
    for (const doc of [i.doc, without]) for (const [what, value] of damaged(i.companion)) {
      n++;
      const c = readCompanion(value, doc);
      if ('problem' in c) { expect(c.problem, what).toMatch(/links/); continue; }
      const u = await updateOriginal({ doc, companion: c, files: i.files });
      expect([what, u.files, Boolean(u.problem)]).toEqual([what, undefined, true]);
    }
    expect(n).toBeGreaterThan(40);
  });
  test('half of the file, or nothing of it, cannot be read', async () => {
    const i = await start(), all = companionText(i.companion);
    for (const part of ['', all.slice(0, 40), all.slice(0, all.length / 2), all.slice(0, -4)]) {
      let value: unknown; try { value = JSON.parse(part); } catch { /* as the project reads it */ }
      expect(readCompanion(value, i.doc)).toEqual({ problem: 'The file with the links to the original is missing, or cannot be read' });
    }
  });
});
