import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { resolved, undone } from '../../src/domain/convert/decide';
import { kept } from '../../src/domain/convert/jsonKept';
import { updateOriginal } from '../../src/domain/convert/update';
import type { Definition } from '../../src/domain/formats';
import { bytes, imported, textOf, update, type Udm } from './updating';

// Formats, digits, exclusive limits, examples and the like, written into the original JSON Schema, beside rules that only
// the original has.

const S = 'https://json-schema.org/draft/2020-12/schema', four = 'http://json-schema.org/draft-04/schema#', seven = 'http://json-schema.org/draft-07/schema#';
const T = { type: 'string' };
const ORDER = {
  title: 'Order', description: 'An order', type: 'object', required: ['id'],
  properties: {
    id: { type: 'string', format: 'uuid', examples: ['a-1'], readOnly: true, 'x-key': 1 },
    price: { type: 'number', exclusiveMinimum: 0, maximum: 99.5, multipleOf: 0.01, 'x-unit': 'EUR' },
    step: { type: 'number', multipleOf: 0.05 }, count: { type: 'integer', exclusiveMinimum: 0 },
    tags: { type: 'array', uniqueItems: true, items: { type: 'string', maxLength: 9, description: 'One tag' }, contains: { const: 'x' } }, note: { type: 'string', deprecated: true },
  },
};
type Props = Record<string, Record<string, unknown>>;
const run = async (change: (u: Udm) => void, more: object = {}, $schema = S, properties: object = ORDER.properties) => {
  const text = JSON.stringify({ $schema, ...ORDER, properties, ...more }, null, 2), i = (await imported([{ path: 'o.json', bytes: bytes(text) }]))!, { answer } = await update(i, change);
  return { text, answer, why: [...answer.problem ? [answer.problem] : [], ...answer.rows.flatMap(r => r.reasons.map(x => `${r.state}: ${x.text}`))], out: answer.files && textOf(answer.files[0].bytes), says: answer.rows.map(r => r.text) };
};
const only = async (field: string, change: (u: Udm) => void, more: object = {}, $schema = S, properties: Props = ORDER.properties as unknown as Props) => {
  const r = await run(change, more, $schema, properties);
  expect(r.why).toEqual([]);
  const v = JSON.parse(r.out!) as { properties: Props }, { [field]: mine, ...rest } = v.properties, { [field]: _, ...others } = properties;
  expect(rest).toEqual(JSON.parse(JSON.stringify(others)));
  return mine;
};

test('without a change, the file is the same, byte for byte', async () => { const r = await run(() => {}); expect([r.answer.rows, r.out]).toEqual([[], r.text]); });

describe('written, and nothing else is different', () => {
  const { id, price, tags, note } = ORDER.properties;
  test.each<[string, string, (u: Udm) => void, object]>([
    ['another format', 'id', u => u.limit('Order/id', 'format', 'ulid'), { ...id, format: 'ulid' }],
    ['no format', 'id', u => u.limit('Order/id', 'format', undefined), (({ format: _, ...x }) => x)(id)],
    ['a new format', 'note', u => u.limit('Order/note', 'format', 'email'), { ...note, format: 'email' }],
    ['a date instead of a format', 'id', u => { u.field('Order/id').type = { builtin: 'date' }; u.tidy(); }, { ...id, format: 'date' }],
    ['more digits', 'price', u => u.limit('Order/price', 'fractionDigits', 3), { ...price, multipleOf: 0.001 }],
    ['very many digits', 'price', u => u.limit('Order/price', 'fractionDigits', 9), { ...price, multipleOf: 1e-9 }],
    ['no digits', 'price', u => u.limit('Order/price', 'fractionDigits', 0), { ...price, multipleOf: 1 }],
    ['any digits', 'price', u => u.limit('Order/price', 'fractionDigits', undefined), (({ multipleOf: _, ...x }) => x)(price)],
    ['more than another number', 'price', u => u.limit('Order/price', 'exclusiveMinimum', 5), { ...price, exclusiveMinimum: 5 }],
    ['at least instead of more than', 'price', u => { u.limit('Order/price', 'exclusiveMinimum', undefined); u.limit('Order/price', 'minimum', 1); }, (({ exclusiveMinimum: _, ...x }) => ({ ...x, minimum: 1 }))(price)],
    ['less than instead of at most', 'price', u => { u.limit('Order/price', 'maximum', undefined); u.limit('Order/price', 'exclusiveMaximum', 99.5); }, (({ maximum: _, ...x }) => ({ ...x, exclusiveMaximum: 99.5 }))(price)],
    ['a whole number keeps "at least"', 'count', u => u.limit('Order/count', 'minimum', 3), { type: 'integer', minimum: 3 }],
    ['entries can be there twice', 'tags', u => u.limit('Order/tags', 'uniqueItems', undefined), (({ uniqueItems: _, ...x }) => x)(tags)],
    ['other examples', 'id', u => { u.field('Order/id').examples = ['b', 'c']; }, { ...id, examples: ['b', 'c'] }],
    ['no examples', 'id', u => { delete u.field('Order/id').examples; }, (({ examples: _, ...x }) => x)(id)],
    ['new examples', 'price', u => { u.field('Order/price').examples = [1.5]; }, { ...price, examples: [1.5] }],
    ['only for requests', 'id', u => { u.field('Order/id').access = 'writeOnly'; }, (({ readOnly: _, ...x }) => ({ ...x, writeOnly: true }))(id)],
    ['for both', 'id', u => { delete u.field('Order/id').access; }, (({ readOnly: _, ...x }) => x)(id)],
    ['not deprecated', 'note', u => { delete u.field('Order/note').deprecated; }, T],
    ['deprecated', 'price', u => { u.field('Order/price').deprecated = true; }, { ...price, deprecated: true }],
    ['the text of the entries', 'tags', u => { u.behindList('Order/tags').description = 'A label'; }, { ...tags, items: { type: 'string', maxLength: 9, description: 'A label' } }],
  ])('%s', async (_, field, change, expected) => expect(await only(field, change)).toEqual(expected));
  test('the description of a definition: another one, none, a new one', async () => {
    const of = async (change: (u: Udm) => void, more = {}) => { const r = await run(change, more); expect(r.why).toEqual([]); return JSON.parse(r.out!) as Record<string, unknown> & { $defs: Props }; };
    expect((await of(u => { u.named('Order').description = 'All of it'; })).description).toBe('All of it');
    expect(await of(u => { delete u.named('Order').description; })).not.toHaveProperty('description');
    expect((await of(u => { u.add('Order', 'x', u.define({ name: 'New', description: 'It is new', type: { builtin: 'string' } })); })).$defs.New).toEqual({ ...T, description: 'It is new' });
  });
  test('a new field with everything', async () => {
    const r = await run(u => u.add('Order', 'net', u.define({ type: { builtin: 'decimal' }, constraints: [{ kind: 'fractionDigits', value: 2 }, { kind: 'exclusiveMinimum', value: 0 }, { kind: 'format', value: 'money' }] }), { examples: [1], deprecated: true, access: 'readOnly', description: 'Net' }));
    expect(r.why).toEqual([]);
    expect((JSON.parse(r.out!) as { properties: Props }).properties.net).toEqual({ type: 'number', multipleOf: 0.01, exclusiveMinimum: 0, format: 'money', description: 'Net', examples: [1], deprecated: true, readOnly: true });
  });
  test('draft 4: one number, and a word that says which of them it is', async () => {
    const p = { a: { type: 'number', minimum: 5, exclusiveMinimum: true, 'x-a': 1 }, b: { type: 'number' } };
    expect(await only('a', u => u.limit('Order/a', 'exclusiveMinimum', 7), {}, four, p)).toEqual({ ...p.a, minimum: 7 });
    expect(await only('a', u => { u.limit('Order/a', 'exclusiveMinimum', undefined); u.limit('Order/a', 'minimum', 5); }, {}, four, p)).toEqual({ type: 'number', minimum: 5, 'x-a': 1 });
    expect(await only('b', u => u.limit('Order/b', 'exclusiveMaximum', 2), {}, four, p)).toEqual({ type: 'number', maximum: 2, exclusiveMaximum: true });
  });
  test('a type that changes takes along what UDM knows, and nothing else', async () => {
    expect(await only('price', u => { u.field('Order/price').type = { builtin: 'string' }; u.tidy(); })).toEqual({ type: 'string', 'x-unit': 'EUR' });
    expect(await only('id', u => { u.field('Order/id').type = { builtin: 'integer' }; u.tidy(); })).toEqual({ type: 'integer', examples: ['a-1'], readOnly: true, 'x-key': 1 });
  });
  test('a whole number with "more than" becomes an amount, and means the same', async () => expect(await only('count', u => u.limit3('Order/count', { builtin: 'decimal' }))).toEqual({ type: 'number', minimum: 1 }));
});

describe('not written, with a reason', () => {
  test.each<[string, (u: Udm) => void, RegExp, string?, object?]>([
    ['digits beside another step', u => u.limit('Order/step', 'fractionDigits', 2), /^conflict: The original has another step for this number: 0.05/],
    ['how many digits in all', u => u.limit('Order/price', 'totalDigits', 5), /^unsupported: JSON Schema cannot say how many digits/],
    ['"more than" for a whole number', u => { u.limit('Order/count', 'minimum', undefined); u.limit('Order/count', 'exclusiveMinimum', 3); }, /^conflict: For a whole number, "more than 3" and "at least 4" are the same/],
    ['a format that is a type', u => u.limit('Order/note', 'format', 'date'), /^conflict: The format "date" is a type in the schema/],
    ['a list with another rule becomes a text', u => { u.field('Order/tags').type = { builtin: 'string' }; u.tidy(); }, /^conflict: The original has the rule "contains"/],
    ['deprecated in draft 7', u => { u.field('Order/a').deprecated = true; }, /^unsupported: This draft of JSON Schema has no "deprecated"/, seven, { a: T }],
    ['examples in draft 4', u => { u.field('Order/a').examples = ['x']; }, /^unsupported: This draft of JSON Schema has no "examples"/, four, { a: T }],
    ['two kinds of lowest value in draft 4', u => { u.limit('Order/a', 'exclusiveMinimum', 1); }, /^unsupported: This version of JSON Schema has only one number/, four, { a: { type: 'number', minimum: 2 } }],
  ])('%s', async (_, change, reason, $schema, properties) => { const r = await run(change, {}, $schema, properties); expect(r.out).toBeUndefined(); expect(r.why.join('\n')).toMatch(reason); });
});

test('what an architect sees about a change does not show the examples', async () => {
  const r = await run(u => { u.field('Order/id').examples = ['jane@x.test']; u.field('Order/note').access = 'writeOnly'; u.named('Order').description = 'x'; });
  expect(r.says.sort()).toEqual(['has another description', 'has other examples', 'is only for requests now ("writeOnly")']);
});
test('long examples and descriptions are only a checksum in the file with the links, and are still compared', async () => {
  const long = 'x'.repeat(500), i = (await imported([{ path: 'o.json', bytes: bytes(JSON.stringify({ $schema: S, title: 'O', description: long, type: 'object', properties: { a: { ...T, examples: [long] } } })) }]))!;
  expect(JSON.stringify(i.companion)).not.toContain(long);
  expect((await updateOriginal(i)).rows).toEqual([]);
  const { answer } = await update(i, u => { u.field('O/a').examples = ['y']; u.named('O').description = 'y'; });
  expect([answer.problem, answer.rows.flatMap(r => r.reasons)]).toEqual([undefined, []]);
  expect(answer.rows.map(r => r.text).sort()).toEqual(['has another description', 'has other examples']);
  expect(JSON.parse(textOf(answer.files![0].bytes))).toMatchObject({ description: 'y', properties: { a: { examples: ['y'] } } });
});

test('each change can be taken back, and nothing else is', async () => {
  const text = JSON.stringify({ $schema: S, ...ORDER }), i = (await imported([{ path: 'o.json', bytes: bytes(text) }]))!;
  const { answer, udm } = await update(i, u => {
    u.field('Order/id').examples = ['z']; u.field('Order/id').access = 'writeOnly'; u.limit('Order/price', 'fractionDigits', 4); u.limit('Order/tags', 'uniqueItems', undefined);
    delete u.field('Order/note').deprecated; u.named('Order').description = 'x'; u.field('Order/count').description = 'stays';
  });
  let doc = udm.doc;
  for (const r of answer.rows.filter(r => r.text !== 'has a description now')) { const next = undone(doc, i.companion, new Set([r.id])); expect(next, r.at).toBeDefined(); doc = next!; }
  const left = await updateOriginal({ ...i, doc });
  expect(left.rows.map(r => r.text)).toEqual(['has a description now']);
  expect(JSON.parse(textOf(left.files![0].bytes))).toEqual({ $schema: S, ...ORDER, properties: { ...ORDER.properties, count: { ...ORDER.properties.count, description: 'stays' } } });
});
test('at a shared place, "for all" changes the same facts everywhere', async () => {
  const base = { type: 'object', properties: { code: { type: 'string', format: 'a', examples: ['1'] } } }, text = JSON.stringify({ $schema: S, $defs: { Base: base, A: { type: 'object', allOf: [{ $ref: '#/$defs/Base' }], properties: { x: T } }, B: { type: 'object', allOf: [{ $ref: '#/$defs/Base' }], properties: { y: T } } } });
  const i = (await imported([{ path: 'o.json', bytes: bytes(text) }]))!, { answer, udm } = await update(i, u => { const e = u.field('A/code'); e.examples = ['2']; e.deprecated = true; e.access = 'readOnly'; u.limit('A/code', 'format', 'b'); });
  const row = answer.rows.find(r => r.options?.some(o => o.choice === 'for-all'))!, next = resolved(udm.doc, i.companion, row.id, row.options!.find(o => o.choice === 'for-all') as Parameters<typeof resolved>[3]), out = await updateOriginal({ ...i, ...next });
  expect(out.rows.flatMap(r => r.reasons)).toEqual([]);
  expect(JSON.parse(textOf(out.files![0].bytes)).$defs.Base.properties.code).toEqual({ type: 'string', format: 'b', examples: ['2'], deprecated: true, readOnly: true });
});
test('a rule that only the original has goes on standing beside digits that UDM knows', async () => {
  const r = await run(u => { u.field('Order/step').type = { builtin: 'string' }; });
  expect(r.why).toEqual([expect.stringMatching(/^conflict: The original has the rule "multipleOf"/)]);
  expect(r.answer.rows[0].options!.map(o => o.choice)).toContain('take-out');
});

test('definitions in a group with a name can be changed, and what else is in the group is still compared', async () => {
  const schema = { $schema: S, title: 'A', type: 'object', properties: { t: { $ref: '#/$defs/fields/time' }, w: { $ref: '#/$defs/fields/who' } }, $defs: { fields: { 'x-group': 1, time: { type: 'integer', minimum: 0, 'x-unit': 'ms' }, who: { type: 'object', properties: { id: T } } } } };
  const i = (await imported([{ path: 'o.json', bytes: bytes(JSON.stringify(schema)) }]))!, { answer } = await update(i, u => { u.field('who/id').description = 'Who'; });
  expect([answer.problem, answer.rows.map(r => r.state)]).toEqual([undefined, ['updated']]);
  expect(JSON.parse(textOf(answer.files![0].bytes))).toEqual({ ...schema, $defs: { fields: { ...schema.$defs.fields, who: { type: 'object', properties: { id: { ...T, description: 'Who' } } } } } });
  const read = (v: unknown) => new Map([['o.json', v]]), none = { moved: (a: { file: string; pointer: string }) => a, gone: () => false, named: () => false, taken: () => false, names: new Map<string, Set<string>>() };
  const lost = (change: (v: typeof schema) => void) => { const v = structuredClone(schema); change(v); return kept(read(schema), read(v), none).lost.map(l => l.key); };
  expect([lost(() => {}), lost(v => { v.$defs.fields['x-group'] = 2; }), lost(v => { v.$defs.fields.time['x-unit'] = 's'; }), lost(v => { delete (v.$defs.fields as { who?: unknown }).who; })]).toEqual([[], ['x-group'], ['x-unit'], ['everything']]);
});
test('a format beside a reference is read and written', async () => {
  const schema = (more: object) => ({ $schema: S, title: 'A', type: 'object', properties: { a: { $ref: '#/$defs/U', ...more }, b: { $ref: '#/$defs/U' } }, $defs: { U: { type: 'string', pattern: '^a' } } });
  const i = (await imported([{ path: 'o.json', bytes: bytes(JSON.stringify(schema({ format: 'x' }))) }]))!, { answer } = await update(i, u => { u.limit('A/a', 'format', 'y'); });
  expect(answer.rows.map(r => [r.text, r.state])).toEqual([['format was x, is y', 'updated']]);
  expect(JSON.parse(textOf(answer.files![0].bytes))).toEqual(schema({ format: 'y' }));
});

describe('numbers as they are written', () => {
  const doc = (definitions: Definition[]) => ({ udmVersion: '0.2', id: 'u', version: '1', name: 'X', definitions });
  const read = async (type: string, rules: string) => (await importSchema({ files: [{ path: 'a.json', bytes: bytes(`{"$schema":"${S}","title":"A","type":"object","properties":{"v":{"type":"${type}",${rules}}}}`) }], main: 'a.json', used: [] })).conversion;
  const xsd = async (type: string, facets: string) => (await importSchema({ files: [{ path: 'a.xsd', bytes: bytes(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:element name="v"><xs:simpleType><xs:restriction base="xs:${type}">${facets.replace(/(\w+)=(\S+)/g, '<xs:$1 value="$2"/>')}</xs:restriction></xs:simpleType></xs:element></xs:schema>`) }], main: 'a.xsd', used: [] })).conversion;
  const limits = (c: { result?: Definition[] }) => JSON.parse(JSON.stringify(Object.fromEntries(c.result!.flatMap(d => d.constraints ?? []).map(x => [x.kind, x.value])))) as Record<string, unknown>, notes = (c: { notes: { code: string; significant: boolean }[] }) => c.notes.filter(n => n.significant).map(n => n.code);
  test('another way to write a number changes nothing', async () => {
    for (const [rules, expected] of [['"multipleOf":0.010', { fractionDigits: 2 }], ['"multipleOf":10e-3', { fractionDigits: 2 }], ['"multipleOf":1.0', { fractionDigits: 0 }], ['"minimum":-0.0,"exclusiveMaximum":0.10', { minimum: 0, exclusiveMaximum: 0.1 }], ['"exclusiveMinimum":-19.990,"maximum":-0.01', { exclusiveMinimum: -19.99, maximum: -0.01 }]] as const) { const c = await read('number', rules); expect([limits(c), notes(c)]).toEqual([expected, []]); }
    for (const [facets, expected] of [['fractionDigits=2 minExclusive=-0.00', { fractionDigits: 2, exclusiveMinimum: 0 }], ['minInclusive=-19.990 maxExclusive=+0100.50', { minimum: -19.99, exclusiveMaximum: 100.5 }], ['maxInclusive=0.0000001', { maximum: 1e-7 }]] as const) {
      const c = await xsd('decimal', facets), again = exportSchema({ format: 'xsd', doc: doc(c.result!) });
      expect([limits(c), notes(c)]).toEqual([expected, []]); expect(again.result).not.toMatch(/value="[^"]*e/i);
    }
  });
  test('what a number cannot hold is said, and never counts as exact', async () => {
    const step = await read('number', '"multipleOf":0.01000000000000000001'); expect([limits(step), notes(step)]).toEqual([{}, ['no-multipleOf']]);
    for (const rules of ['"minimum":12345678901234567890.12', '"exclusiveMaximum":0.1000000000000000055', '"default":0.12345678901234567891']) expect(notes(await read('number', rules)), rules).toEqual(['number']);
    for (const rules of ['"exclusiveMinimum":9007199254740992', '"exclusiveMaximum":-9007199254740992']) expect(notes(await read('integer', rules)), rules).toEqual(['number']);
    expect(notes(await read('integer', '"exclusiveMinimum":9007199254740991'))).toEqual([]);
    expect(notes(await xsd('integer', 'minExclusive=9007199254740992'))).toEqual(['number']);
  });
  test('digits only become limits of JSON Schema that mean the same', async () => {
    const out = async (type: string, facets: string) => { const c = exportSchema({ format: 'json-schema', doc: doc((await xsd(type, facets)).result!) }), { type: _, $schema, $comment, ...rest } = JSON.parse(c.result!) as Record<string, unknown>; return [Object.values((rest.$defs ?? { v: rest }) as object)[0], notes(c)]; };
    expect(await out('integer', 'totalDigits=5')).toEqual([{ type: 'integer', minimum: -99999, maximum: 99999 }, []]);
    expect(await out('decimal', 'totalDigits=5 fractionDigits=0')).toEqual([{ type: 'number', multipleOf: 1, minimum: -99999, maximum: 99999 }, []]);
    expect(await out('decimal', 'totalDigits=5 fractionDigits=2')).toEqual([{ type: 'number', multipleOf: 0.01 }, ['total-digits']]);
    expect(await out('integer', 'totalDigits=16')).toEqual([{ type: 'integer' }, ['total-digits']]);
    expect(await out('decimal', 'fractionDigits=400')).toEqual([{ type: 'number' }, ['too-many-digits']]);
  });
});
