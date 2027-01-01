import { describe, expect, test } from 'vitest';
import { changesSince, companionText, readCompanion } from '../../src/domain/convert/companion';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { resolved } from '../../src/domain/convert/decide';
import { READING } from '../../src/domain/convert/jsonRead';
import { significant, type Conversion } from '../../src/domain/convert/report';
import { updateOriginal } from '../../src/domain/convert/update';
import { compareVersions } from '../../src/domain/convert/versions';
import { importedSchema } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { Definition, Entries, UdmDocument } from '../../src/domain/formats';
import { openProject } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import { judge } from './random';
import { bytes, imported, textOf, Udm, update } from './updating';

// Objects whose field names are not known before: "entries" in UDM, and what JSON Schema and OpenAPI say about them.

type Json = Record<string, any>;
const S = 'https://json-schema.org/draft/2020-12/schema', T = { type: 'string' }, N = { type: 'integer' };
const obj = (properties: object | undefined, more: object = {}): Json => ({ $schema: S, title: 'Item', type: 'object', ...properties && { properties }, ...more });
const read = (schema: unknown) => importSchema({ files: [{ path: 's.json', bytes: bytes(JSON.stringify(schema)) }], main: 's.json', used: [] });
const codes = (c: Conversion<unknown>) => c.notes.filter(n => n.code !== 'remark').map(n => `${n.outcome}${n.significant ? '!' : ''} ${n.code}`).sort();
/** The dynamic entries in words, without IDs. */
function said(all: Definition[], name = 'Item') {
  const u = new Udm({ id: 'x', version: '1', definitions: all }), type = (t: Definition['type'], more: object = {}): unknown => {
    if ('builtin' in t) return Object.keys(more).length ? { is: t.builtin, ...more } : t.builtin;
    if ('array' in t) return { list: type(t.array.items) };
    if ('object' in t) return t.object.entries ? { map: type(t.object.entries.value.type) } : { fields: t.object.elements.map(e => e.name) };
    if ('union' in t) return { [t.union.kind]: t.union.options.map(o => type(o.type)) };
    const d = all.find(d => d.id === t.ref.definition)!;
    return d.name ? { uses: d.name } : type(d.type, Object.fromEntries((d.constraints ?? []).map(c => [c.kind, c.value])));
  }, x = u.free(u.named(name));
  return x && { name: type(x.key.type), value: type(x.value.type), ...x.value.nullable && { nullable: true }, ...x.value.description && { description: x.value.description } };
}

describe('from JSON Schema', () => {
  test.each<[string, object, unknown, string[]]>([
    ['every other name', obj({ id: T }, { additionalProperties: N }), { name: 'string', value: 'integer' }, []],
    ['only free names', obj(undefined, { additionalProperties: { ...T, maxLength: 5, description: 'A label' } }), { name: 'string', value: { is: 'string', maxLength: 5 }, description: 'A label' }, []],
    ['a value that can be null', obj(undefined, { additionalProperties: { type: ['string', 'null'] } }), { name: 'string', value: 'string', nullable: true }, []],
    ['an object as the value', obj(undefined, { additionalProperties: { type: 'object', properties: { x: N } } }), { name: 'string', value: { fields: ['x'] } }, []],
    ['a definition as the value', obj(undefined, { additionalProperties: { $ref: '#/$defs/P' }, $defs: { P: { type: 'object', properties: { x: N } } } }), { name: 'string', value: { uses: 'P' } }, []],
    ['a map of maps', obj(undefined, { additionalProperties: { type: 'object', additionalProperties: N } }), { name: 'string', value: { map: 'integer' } }, []],
    ['one pattern', obj({ id: T }, { patternProperties: { '^x-': N } }), { name: { is: 'string', pattern: 'x-[\\s\\S]*' }, value: 'integer' }, []],
    ['a pattern for anything', obj({ id: T }, { patternProperties: { '^x-': {} }, additionalProperties: false }), { name: { is: 'string', pattern: 'x-[\\s\\S]*' }, value: 'any', nullable: true }, ['lost! closed']],
    ['several patterns that say the same', obj(undefined, { patternProperties: { '^x-': N, '^y-': N } }), { name: { is: 'string', pattern: '[\\s\\S]*((?:^x-)|(?:^y-))[\\s\\S]*' }, value: 'integer' }, []],
    ['several patterns with different values', obj(undefined, { patternProperties: { '^x-': N, '-y$': T } }), { name: { is: 'string', pattern: '[\\s\\S]*((?:^x-)|(?:-y$))[\\s\\S]*' }, value: 'any' }, ['approximated! several-patterns']],
    ['different limits: only the type is common', obj(undefined, { patternProperties: { '^x-': { ...N, minimum: 1 }, '-y$': { ...N, maximum: 9 } } }), { name: { is: 'string', pattern: '[\\s\\S]*((?:^x-)|(?:-y$))[\\s\\S]*' }, value: 'integer' }, ['approximated! several-patterns']],
    ['a pattern and all others', obj(undefined, { patternProperties: { '^x-': N }, additionalProperties: T }), { name: 'string', value: 'any' }, ['approximated! several-patterns']],
    ['a field that a pattern also means', obj({ 'x-a': { ...N, minimum: 1 } }, { patternProperties: { '^x-': N } }), { name: { is: 'string', pattern: 'x-[\\s\\S]*' }, value: 'integer' }, ['approximated! rule-on-field']],
    ['a rule for the names', obj({ id: T }, { additionalProperties: T, propertyNames: { maxLength: 9 } }), { name: { is: 'string', maxLength: 9 }, value: 'string' }, ['lost! closed']],
    ['names that are not allowed', obj({ id: T }, { patternProperties: { '^x-': false } }), undefined, ['lost! no-names']],
    ['other fields, whatever they are', obj({ id: T }, { additionalProperties: true }), undefined, []],
    ['no other fields', obj({ id: T }, { additionalProperties: false }), undefined, ['lost! closed']],
    ['a rule of only one part', { $schema: S, title: 'Item', allOf: [{ type: 'object', properties: { a: T } }, { type: 'object', properties: { b: N }, additionalProperties: N }] }, { name: 'string', value: 'integer' }, ['approximated! rule-on-field']],
    ['different alternatives', { $schema: S, title: 'Item', oneOf: [{ type: 'object', properties: { a: T }, required: ['a'], additionalProperties: T }, { type: 'object', properties: { b: T }, required: ['b'], additionalProperties: N }] }, { name: 'string', value: 'any' }, ['approximated! oneOf', 'approximated! several-patterns']],
  ])('%s', async (_, schema, entries, notes) => {
    const { conversion: c } = await read(schema);
    expect(codes(c)).toEqual(notes);
    expect(said(c.result!)).toEqual(entries);
  });
  test('patterns that can both fit one name are never called alternatives', async () => {
    const { conversion: c } = await read(obj(undefined, { patternProperties: { '^x': N, 'y$': { minimum: 3 } } })), n = c.notes.find(n => n.code === 'several-patterns')!;
    expect(n.text).toContain('A name can fit several of them, and then all of them hold');
    expect(JSON.stringify(c.result)).not.toContain('oneOf');
  });
  test('in a version without patterns, they mean nothing', async () => {
    const c = (await importSchema({ files: [{ path: 'a.json', bytes: bytes(JSON.stringify({ openapi: '3.0.3', info: { title: 'x', version: '1' }, paths: {}, components: { schemas: { Item: { type: 'object', patternProperties: { a: N }, additionalProperties: T } } } })) }], main: 'a.json', used: [] })).conversion;
    expect([said(c.result!), codes(c)]).toEqual([{ name: 'string', value: 'string' }, ['lost other-draft']]);
  });
  test('the ID of an entry, its name and its value lead to their places', async () => {
    const a = await read(obj({ id: T }, { additionalProperties: N, propertyNames: { maxLength: 9 } })), x = new Udm({ id: 'x', version: '1', definitions: a.conversion.result! }), e = x.free(x.named('Item'))!;
    expect([e.id, e.key.id, e.value.id].map(i => a.links[i])).toEqual([['0#/additionalProperties'], ['0#/propertyNames'], ['0#/additionalProperties']]);
  });
});

describe('to JSON Schema and OpenAPI', () => {
  const made = (entries: Omit<Entries, 'id'>, more: Definition[] = [], fields: string[] = ['id']): UdmDocument => ({ udmVersion: '0.2', id: 'udm_x', version: '1', definitions: [{ id: 'd', name: 'Item', type: { object: { elements: fields.map(n => ({ id: `el_${n}`, name: n, role: 'property', required: false, nullable: false, type: { builtin: 'string' } })), entries: { id: 'e', ...entries } } } }, ...more] });
  const key = (c: { kind: string; value: unknown }[]): Definition => ({ id: 'k', type: { builtin: 'string' }, constraints: c }), names = { id: 'n', type: { ref: { definition: 'k' } } }, value = { id: 'v', type: { builtin: 'integer' }, nullable: false };
  const write = (doc: UdmDocument, format: 'json-schema' | 'openapi') => { const c = exportSchema({ format, doc }), all = JSON.parse(c.result!) as Json; return { item: (all.$defs ?? all.components.schemas).Item as Json, codes: codes(c), text: c.result! }; };
  test.each(['json-schema', 'openapi'] as const)('%s: an object stays an object', format => {
    const w = write(made({ key: { id: 'n', type: { builtin: 'string' } }, value: { ...value, nullable: true, description: 'How many' } }), format);
    expect([w.item, w.codes]).toEqual([{ type: 'object', properties: { id: T }, additionalProperties: { type: ['integer', 'null'], description: 'How many' } }, []]);
    expect(w.text).not.toMatch(/entries|\(name\)|\(value\)/);
  });
  test('a pattern of the names becomes one, and leaves the fields with a name alone', async () => {
    expect(write(made({ key: names, value }, [key([{ kind: 'pattern', value: 'x-.*' }])]), 'json-schema').item.patternProperties).toEqual({ '^(?:x-.*)$': N });
    const both = write(made({ key: names, value }, [key([{ kind: 'pattern', value: 'x.*' }])], ['id', 'x.a']), 'json-schema');
    expect([Object.keys(both.item.patternProperties), both.codes.filter(c => c !== 'approximated! pattern-signs')]).toEqual([['^(?!(?:x\\.a)$)(?:x.*)$'], ['approximated pattern-aside']]);
    expect(await judge({ $schema: S, ...both.item }, [{ 'x.a': 'text' }, { xb: 'text' }, { xb: 1 }, { 'x-a': 'text' }])).toEqual([true, false, true, false]);
  });
  test('other limits of the names become a rule for all names, and this is said', async () => {
    const w = write(made({ key: names, value }, [key([{ kind: 'maxLength', value: 3 }])], ['id', 'longer']), 'json-schema');
    expect([w.item.propertyNames, w.codes]).toEqual([{ anyOf: [{ enum: ['longer'] }, { maxLength: 3 }] }, ['approximated! names-closed']]);
    expect(await judge({ $schema: S, ...w.item }, [{ longer: 'x', abc: 1 }, { abcd: 1 }])).toEqual([true, false]);
  });
  test('XSD says that it cannot do it, and makes nothing up', () => {
    const c = exportSchema({ format: 'xsd', doc: made({ key: { id: 'n', type: { builtin: 'string' } }, value }) });
    expect(significant(c).map(n => n.code)).toContain('dynamic-entries');
    expect(c.result).toMatch(/name="id"/);
  });
});

describe('the original', () => {
  const PLAIN = obj({ id: T, code: T }, { required: ['id'], additionalProperties: { ...T, maxLength: 5, 'x-kept': 1 }, 'x-owner': 'Sales' });
  const PATTERN = obj({ id: T }, { patternProperties: { '^x-': { ...N, 'x-kept': 1 } }, additionalProperties: false });
  const SEVERAL = obj({ id: T }, { patternProperties: { '^x-': { ...N, multipleOf: 5 }, '-y$': { minimum: 3 } }, additionalProperties: T, propertyNames: { minLength: 2 } });
  const change = async (schema: Json, edit: (u: Udm, e: Entries) => void) => {
    const i = (await imported([{ path: 's.json', bytes: bytes(JSON.stringify(schema, null, 2)) }]))!, r = await update(i, u => edit(u, u.free(u.named('Item'))!));
    return { ...r, i, text: r.answer.files && textOf(r.answer.files[0].bytes), why: [...r.answer.problem ? [r.answer.problem] : [], ...r.answer.rows.flatMap(x => x.reasons.map(y => `${x.state}: ${y.text}`))] };
  };
  const more = (id = 'z'): Entries => ({ id: `el_${id}1`, key: { id: `el_${id}2`, type: { builtin: 'string' } }, value: { id: `el_${id}3`, type: { builtin: 'integer' }, nullable: false } });

  test.each([['plain', PLAIN], ['pattern', PATTERN], ['several', SEVERAL]])('%s: without a change, it is byte for byte the same', async (_, schema) => {
    const r = await change(schema, () => {});
    expect([r.answer.rows, r.text]).toEqual([[], JSON.stringify(schema, null, 2)]);
  });
  test.each<[string, Json, (u: Udm, e: Entries) => void, (s: Json) => void]>([
    ['a new name of a field with a name', PLAIN, u => { u.field('Item/code').name = 'number'; }, s => { s.properties = { id: T, number: T }; }],
    ['a field beside several patterns', SEVERAL, u => u.limit('Item/id', 'maxLength', 8), s => { s.properties.id = { ...T, maxLength: 8 }; }],
    ['a field goes', PLAIN, u => u.drop('Item/code'), s => { delete s.properties.code; }],
    ['another type of the value', PATTERN, (_, e) => { e.value.type = { builtin: 'boolean' }; }, s => { s.patternProperties['^x-'].type = 'boolean'; }],
    ['another limit of the value', PLAIN, u => { u.all.find(d => d.constraints)!.constraints![0].value = 9; }, s => { s.additionalProperties.maxLength = 9; }],
    ['null and a description', PLAIN, (_, e) => { e.value.nullable = true; e.value.description = 'A label'; }, s => { s.additionalProperties.type = ['string', 'null']; s.additionalProperties.description = 'A label'; }],
    ['an object as the value', PATTERN, (u, e) => { e.value.type = u.define({ type: { object: { elements: [{ id: 'el_q', name: 'q', role: 'property', required: true, nullable: false, type: { builtin: 'string' } }] } } }); }, s => { s.patternProperties['^x-'] = { type: 'object', properties: { q: T }, required: ['q'], additionalProperties: false, 'x-kept': 1 }; }],
    ['another pattern of the names', PATTERN, u => { u.all.find(d => d.constraints)!.constraints![0].value = 'z-[a-z]+'; }, s => { s.patternProperties = { '^(?:z-[a-z]+)$': s.patternProperties['^x-'] }; }],
    ['a limit of the names', PLAIN, (u, e) => { e.key.type = u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 9 }] }); }, s => { s.propertyNames = { maxLength: 9 }; }],
    ['a rule for the names that is there', obj({ id: T }, { additionalProperties: T, propertyNames: { maxLength: 5, 'x-kept': 1 } }), u => { u.all.find(d => d.constraints)!.constraints![0].value = 7; }, s => { s.propertyNames.maxLength = 7; }],
    ['they go', PATTERN, (u) => { delete u.object(u.named('Item')).entries; u.tidy(); }, s => { delete s.patternProperties; }],
    ['they come', obj({ id: T }), u => { u.object(u.named('Item')).entries = more(); }, s => { s.additionalProperties = N; }],
    ['they come with a pattern into a closed object', obj({ id: T }, { additionalProperties: false }), u => { const e = u.object(u.named('Item')).entries = more(); e.key.type = u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'pattern', value: 'x-.*' }] }); }, s => { s.patternProperties = { '^(?:x-.*)$': N }; }],
    ['inside of a value', obj(undefined, { additionalProperties: { type: 'object', properties: { a: T }, 'x-kept': 1 } }), u => { u.all.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === 'a')!.name = 'b'; }, s => { s.additionalProperties.properties = { b: T }; }],
  ])('written: %s', async (_, schema, edit, expected) => {
    const want = structuredClone(schema), r = await change(schema, edit);
    expected(want);
    expect(r.why).toEqual([]);
    expect(JSON.parse(r.text!)).toEqual(want);
  });
  test.each<[string, Json, (u: Udm, e: Entries) => void, RegExp]>([
    ['the common value of several patterns', SEVERAL, (_, e) => { e.value.type = { builtin: 'boolean' }; }, /^unsupported: The original has several different rules for fields with any name/],
    ['several patterns go', SEVERAL, u => { delete u.object(u.named('Item')).entries; u.tidy(); }, /^unsupported: The original has several different rules/],
    ['a field gets a name that a pattern means', PATTERN, u => { u.field('Item/id').name = 'x-id'; }, /^conflict: The original has rules for all names that fit "\^x-"/],
    ['a pattern that a field with a name also fits', PATTERN, u => { u.all.find(d => d.constraints)!.constraints![0].value = 'i.*'; }, /^conflict: The rule of the original would also hold for the field "id"/],
    ['a rule goes that also holds for a field', obj({ 'x-a': { ...N, minimum: 1 } }, { patternProperties: { '^x-': N } }), u => { delete u.object(u.named('Item')).entries; u.tidy(); }, /^conflict: The rule of the original also holds for the field "x-a", and would be gone for it too/],
    ['a limit that a field with a name does not fit', PLAIN, (u, e) => { e.key.type = u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 3 }] }); }, /^conflict: In JSON Schema, a rule for names is for all of them, and the field "code" would not fit it/],
    ['they come, and no other fields are allowed', obj({ id: T }, { additionalProperties: false }), u => { u.object(u.named('Item')).entries = more(); }, /^conflict: The original allows no other fields/],
  ])('refused: %s', async (_, schema, edit, reason) => {
    const r = await change(schema, edit);
    expect(r.text).toBeUndefined();
    expect(r.why.some(w => reason.test(w)), r.why.join('\n')).toBe(true);
    expect(r.answer.rows.some(x => x.options?.some(o => o.choice === 'undo'))).toBe(true);
  });
  test('a decision opens an object that allows no other fields', async () => {
    const r = await change(obj({ id: T }, { additionalProperties: false }), u => { u.object(u.named('Item')).entries = more(); }), row = r.answer.rows[0], o = row.options!.find(o => o.choice === 'take-out')!;
    const done = resolved(r.udm.doc, r.i.companion, row.id, { ...o, choice: 'take-out' })!, after = await updateOriginal({ ...r.i, ...done });
    expect(JSON.parse(textOf(after.files![0].bytes)).additionalProperties).toEqual(N);
  });
});

describe('the file with the links, and versions', () => {
  test('it says how the original was read, and what the entries were', async () => {
    const i = (await imported([{ path: 's.json', bytes: bytes(JSON.stringify(obj({ id: T }, { additionalProperties: N }))) }]))!, c = JSON.parse(companionText(i.companion));
    expect([c.sourceVersion, c.import.reading]).toEqual(['0.2', READING]);
    const back = readCompanion(c, i.doc);
    if ('problem' in back) throw new Error(back.problem);
    expect(changesSince(back, i.doc)).toEqual([]);
    const u = new Udm(i.doc), e = u.free(u.named('Item'))!;
    e.value.type = { builtin: 'string' }; e.value.description = 'New';
    expect(changesSince(back, u.doc).map(x => [x.id, x.at, x.text])).toEqual([[e.value.id, 'Item / (value)', 'was integer, is string; has a description now']]);
    delete u.object(u.named('Item')).entries;
    expect(changesSince(back, u.doc).map(x => [x.at, x.text])).toEqual([['Item / (dynamic entries)', 'was removed']]);
  });
  test('only a schema that uses them has the new version of UDM', async () => {
    const project = openProject([]), add = async (schema: Json) => {
      const a = await read(schema), c = importedSchema(project, { name: 'Item', file: 'item.udm.json', format: 'json-schema', definitions: a.conversion.result!, originals: [{ path: 's.json', bytes: bytes('{}') }], links: { links: a.links, definitions: a.conversion.result!, import: { chosen: [], reading: a.reading } } });
      if ('refused' in c) throw new Error(c.refused);
      return c.edit.text;
    };
    const [used, not] = [await add(obj(undefined, { additionalProperties: T })), await add(obj({ a: T }))];
    expect([used, not].map(t => JSON.parse(t).udmVersion)).toEqual(['0.2', '0.1']);
    for (const t of [used, not]) expect(checkSchema(withFiles(project, new Map([['x.udm.json', t]])), 'x.udm.json').filter(f => f.severity === 'error')).toEqual([]);
  });
  test('the same entries keep their IDs in the next version', async () => {
    const one = (await read(obj({ id: T }, { additionalProperties: N }))).conversion.result!, two = (await importSchema({ files: [{ path: 's.json', bytes: bytes(JSON.stringify(obj({ id: T, more: T }, { additionalProperties: { type: 'number' } }))) }], main: 's.json', used: ['el_item_entries', 'el_item_key', 'el_item_value', 'def_item'] })).conversion.result!;
    const [a, b] = [one, two].map(d => { const u = new Udm({ id: 'x', version: '1', definitions: d }); return u.free(u.named('Item'))!; }), c = compareVersions(one, two), u = new Udm({ id: 'x', version: '1', definitions: c.definitions }), e = u.free(u.named('Item'))!;
    expect(b.id).not.toBe(a.id);
    expect([e.id, e.key.id, e.value.id]).toEqual([a.id, a.key.id, a.value.id]);
    expect([c.different.map(d => [d.at, d.text]), c.added.map(t => t.at)]).toEqual([[['Item / (value)', 'was integer, is decimal']], ['Item / more']]);
  });
});
