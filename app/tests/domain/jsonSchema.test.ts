import { describe, expect, test } from 'vitest';
import type { FormatId } from '../../src/domain/convert/adapter';
import { exportSchema, importSchema, type ImportRequest } from '../../src/domain/convert/convert';
import { drafts } from '../../src/domain/convert/jsonDrafts';
import { fromJson, toJson } from '../../src/domain/convert/pattern';
import { significant, type Conversion } from '../../src/domain/convert/report';
import { withFiles } from '../../src/domain/edit';
import type { Definition, Type, UdmDocument } from '../../src/domain/formats';
import { openProject } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import { exampleFiles } from './examples';
import { places } from './places';
import { judge, message, near, Random, randomSchema, randomUdm } from './random';

const NOW = 'https://json-schema.org/draft/2020-12/schema', bytes = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
const read = (schema: unknown, more: Partial<ImportRequest> = {}, name = 'root.json') => importSchema({ files: [{ path: name, bytes: bytes(schema) }], main: name, used: [], ...more });
const write = (definitions: Definition[], more: Partial<UdmDocument> = {}, start?: string) => exportSchema({ format: 'json-schema' as FormatId, doc: { id: 'udm_x', version: '1', name: 'X', definitions, source: { format: 'json-schema', main: 'x' }, ...more }, start });
const obj = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more });
const codes = (c: Conversion<unknown>) => c.notes.map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();

/** What a field with this schema becomes: its type, and what the report says. */
async function field(schema: unknown, more: object = {}, options: Partial<ImportRequest> = {}) {
  const { conversion } = await read({ $schema: NOW, ...obj({ f: schema }), ...more }, { chosen: [''], ...options }), f = conversion.result && places(conversion.result).get('root / f') as unknown[];
  return { type: f?.[6], nullable: f?.[2], default: f?.[4], notes: codes(conversion) };
}

describe('every line of the tables, in', () => {
  test.each<[string, unknown, unknown, string[]]>([
    ['text', { type: 'string' }, 'string', []], ['a whole number', { type: 'integer' }, 'integer', []], ['a number', { type: 'number' }, 'decimal', []], ['yes or no', { type: 'boolean' }, 'boolean', []],
    ['a date', { type: 'string', format: 'date' }, 'date', []], ['a time', { type: 'string', format: 'time' }, 'time', []], ['both', { type: 'string', format: 'date-time' }, 'dateTime', []], ['another format', { type: 'string', format: 'email' }, { is: 'string', format: 'email' }, []],
    ['base64', { type: 'string', contentEncoding: 'base64' }, 'binary', []], ['another encoding', { type: 'string', contentEncoding: 'quoted-printable' }, 'string', ['lost encoding']],
    ['anything', {}, 'any', []], ['anything, in short', true, 'any', []], ['a list', { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 }, { items: 'string', minItems: 1, maxItems: 3 }, []], ['a list of anything', { type: 'array' }, { items: 'any' }, []],
    ['a list in a list', { type: 'array', items: { type: 'array', items: { type: 'integer' } } }, { items: { items: 'integer' } }, []], ['a list with nothing', { type: 'array', items: false }, { items: 'any', maxItems: 0 }, []],
    ['limits of text', { type: 'string', minLength: 1, maxLength: 5, pattern: '^[A-Z]+$' }, { is: 'string', minLength: 1, maxLength: 5, pattern: '[A-Z]+' }, []], ['limits of a number', { type: 'number', minimum: 0.5, maximum: 9 }, { is: 'decimal', minimum: 0.5, maximum: 9 }, []],
    ['more than, for a whole number', { type: 'integer', exclusiveMinimum: 0, exclusiveMaximum: 10 }, { is: 'integer', minimum: 1, maximum: 9 }, []], ['a limit between whole numbers', { type: 'integer', minimum: 0.5, exclusiveMaximum: 2.5 }, { is: 'integer', minimum: 1, maximum: 2 }, []],
    ['more than, for a number', { type: 'number', exclusiveMinimum: 0 }, { is: 'decimal', exclusiveMinimum: 0 }, []], ['more than, below a stricter limit', { type: 'number', exclusiveMinimum: 0, minimum: 1 }, { is: 'decimal', minimum: 1, exclusiveMinimum: 0 }, []],
    ['allowed values', { type: 'string', enum: ['a', 'b'] }, { is: 'string', enum: ['a', 'b'] }, []], ['one value', { const: 'a' }, { is: 'string', enum: ['a'] }, []], ['values without a type', { enum: [1, 2] }, { is: 'integer', enum: [1, 2] }, []], ['values of several types', { enum: [1, 'a'] }, { types: { integer: { is: 'integer', enum: [1] }, string: { is: 'string', enum: ['a'] } } }, []],
    ['values with titles', { oneOf: [{ const: 'a', title: 'A' }, { const: 'b' }] }, { is: 'string', enum: ['a', 'b'] }, ['lost remark']], ['values that are objects', { enum: [{ a: 1 }] }, undefined, ['blocking not-yet']], ['two values that are objects', { enum: [{}, { a: 1 }] }, undefined, ['blocking not-yet']], ['a list as a value', { const: [] }, undefined, ['blocking not-yet']],
    ['a number that is too long', '{"type":"integer","maximum":9223372036854775807}', { is: 'integer', maximum: 9223372036854775807 }, ['approximated! number']], ['a long number that is exact', '{"type":"number","maximum":1.50000000000000000}', { is: 'decimal', maximum: 1.5 }, []],
    ['allOf of limits: the stricter one', { allOf: [{ type: 'string', maxLength: 5 }, { type: 'string', maxLength: 3, minLength: 1 }] }, { is: 'string', minLength: 1, maxLength: 3 }, []], ['allOf that contradicts itself', { allOf: [{ type: 'string' }, { type: 'integer' }] }, undefined, ['blocking contradiction']],
    ['limits that contradict each other', { type: 'string', minLength: 3, maxLength: 1 }, undefined, ['blocking contradiction']], ['two patterns', { allOf: [{ type: 'string', pattern: '^a$' }, { pattern: '^b$' }] }, { is: 'string', pattern: 'a' }, ['lost! second-pattern']],
    ['another type per position', { type: 'array', prefixItems: [{ type: 'string' }, { type: 'integer' }], items: false }, { items: { types: { string: 'string', integer: 'integer' } }, maxItems: 2 }, ['approximated! by-position']], ['objects per position', { type: 'array', prefixItems: [obj({})] }, undefined, ['blocking by-position']],
    ['nothing', { allOf: [false] }, undefined, ['blocking nothing']], ['only null', { type: 'null' }, undefined, ['blocking only-null']], ['rules without a type', { minLength: 3 }, { is: 'string', minLength: 3 }, ['approximated! implied-type']], ['fields without a type', { properties: { a: {} } }, { fields: ['a'] }, ['approximated! implied-type']],
    ['rules for two types', { minLength: 1, minimum: 1 }, { types: { string: { is: 'string', minLength: 1 }, number: { is: 'decimal', minimum: 1 } } }, ['approximated! implied-type']], ['a rule for another type', { type: 'string', minimum: 1 }, 'string', ['lost no-effect']],
    ['only free keys', { type: 'object', additionalProperties: { type: 'string' } }, { free: true, fields: [] }, []], ['also free keys', obj({ a: {} }, { additionalProperties: { type: 'string' } }), { free: true, fields: ['a'] }, []], ['an object about which nothing is said', { type: 'object' }, { fields: [] }, []],
    ['a field that must not be there', obj({ a: false, b: {} }), { fields: ['b'] }, ['lost! forbidden']], ['something required that is not described', obj({}, { required: ['z'] }), { fields: [] }, ['lost! required-unknown']],
    ...['multipleOf', 'not', 'contains', 'minProperties'].map((k): [string, unknown, unknown, string[]] => {
      const [base, value] = ({ multipleOf: [{ type: 'number' }, 2], contains: [{ type: 'array' }, {}], minProperties: [{ type: 'object' }, 1] } as Record<string, [object, unknown]>)[k] ?? [{ type: 'string' }, k === 'not' ? {} : true];
      return [k, { ...base, [k]: value }, expect.anything(), [`lost! no-${k}`]];
    }),
    ['if, then and else', { type: 'string', if: {}, then: {}, else: {} }, 'string', ['lost! no-else', 'lost! no-if', 'lost! no-then']], ['a remark', { type: 'string', title: 'x', $comment: 'x', examples: ['x'], deprecated: true }, 'string', Array(2).fill('lost remark')],
    ['digits after the point', { type: 'number', multipleOf: 0.01 }, { is: 'decimal', fractionDigits: 2 }, []], ['no digits after the point', { type: 'number', multipleOf: 1 }, { is: 'decimal', fractionDigits: 0 }, []], ['very many digits', { type: 'number', multipleOf: 1e-9 }, { is: 'decimal', fractionDigits: 9 }, []],
    ['a step that is no number of digits', { type: 'number', multipleOf: 0.05 }, 'decimal', ['lost! no-multipleOf']], ['a step that whole numbers have anyway', { type: 'integer', multipleOf: 0.01 }, 'integer', []], ['tens', { type: 'integer', multipleOf: 10 }, 'integer', ['lost! no-multipleOf']],
    ['a moving reference to nothing', { $dynamicRef: '#x' }, undefined, ['blocking missing-definition']],
  ])('%s', async (_, schema, type, notes) => {
    const text = typeof schema === 'string' ? `{"$schema":"${NOW}","type":"object","properties":{"f":${schema}}}` : { $schema: NOW, ...obj({ f: schema }) }, { conversion: c } = await read(text);
    expect(codes(c)).toEqual([...notes].sort());
    expect(c.result && (places(c.result).get('root / f') as unknown[])[6]).toEqual(type);
  });

  test.each<[string, unknown, boolean, unknown]>([
    ['in the type', { type: ['string', 'null'] }, true, 'string'], ['in the type and the values', { type: ['string', 'null'], enum: ['a', null] }, true, { is: 'string', enum: ['a'] }], ['only in the type', { type: ['string', 'null'], enum: ['a'] }, false, { is: 'string', enum: ['a'] }], ['only in the values', { enum: ['a', null] }, true, { is: 'string', enum: ['a'] }],
    ['as an alternative', { oneOf: [{ type: 'integer' }, { type: 'null' }] }, true, 'integer'], ['as an alternative to a definition', { anyOf: [{ $ref: '#/$defs/M' }, { type: 'null' }] }, true, { uses: 'M' }], ['in the definition', { $ref: '#/$defs/N' }, true, { uses: 'N' }], ['an object', { type: ['object', 'null'], properties: {} }, true, { fields: [] }],
  ])('null, %s', async (_, schema, nullable, type) => {
    const f = await field(schema, { $defs: { M: obj({}), N: { type: ['string', 'null'] } } });
    expect([f.nullable, f.type]).toEqual([nullable, type]);
  });
  test('null and required are independent', async () => {
    const c = await read({ $schema: NOW, ...obj(Object.fromEntries(['rn', 'r', 'n', 'x'].map(k => [k, { type: k.includes('n') ? ['string', 'null'] : 'string' }])), { required: ['rn', 'r'] }) });
    expect(['rn', 'r', 'n', 'x'].map(k => (places(c.conversion.result!).get(`root / ${k}`) as unknown[]).slice(1, 3))).toEqual([[true, true], [true, false], [false, true], [false, false]]);
    expect(codes(c.conversion)).toEqual([]);
  });
  test('defaults have to fit', async () => {
    const all: [object, unknown, string[]][] = [[{ type: 'string', default: 'x' }, 'x', []], [{ type: 'integer', default: 1.5 }, undefined, ['lost default']], [{ type: 'string', enum: ['a'], default: 'b' }, undefined, ['lost default']], [{ type: ['string', 'null'], default: null }, null, []], [{ type: 'string', default: null }, undefined, ['lost default']], [{ type: 'array', default: [] }, undefined, ['lost default']], [{ $ref: '#/$defs/E', default: 'a' }, 'a', []], [{ $ref: '#/$defs/E', default: 'z' }, undefined, ['lost default']]];
    for (const [schema, value, notes] of all) { const f = await field(schema, { $defs: { E: { enum: ['a', 'b'] } } }); expect([f.default, f.notes]).toEqual([value, notes]); }
  });
});

describe('alternatives', () => {
  const need = (...n: string[]) => ({ required: n }), none = (...n: string[]) => ({ not: { anyOf: n.map(x => need(x)) } }), four = { iban: {}, bic: {}, card: {}, name: {} };
  const root = async (more: object, picked?: Record<string, number>) => { const { conversion } = await read({ $schema: NOW, ...obj(four, more) }, { picked }); return { groups: (places(conversion.result ?? []).get('root') as { groups?: unknown } | undefined)?.groups, notes: codes(conversion) }; };
  test.each<[string, object, unknown, string[]]>([
    ['exactly one field', { oneOf: [need('iban'), need('card')] }, [[true, [['iban'], ['card']]]], []],
    ['one or both', { anyOf: [need('iban'), need('card')] }, [[true, [['iban'], ['card']]]], []],
    ['one group or a field', { oneOf: [need('iban', 'bic'), need('card')] }, [[true, [['bic', 'iban'], ['card']]]], ['approximated! groups-overlap']],
    ['the same, and nothing of the other', { oneOf: [{ ...need('iban', 'bic'), ...none('card') }, { ...need('card'), ...none('iban', 'bic') }] }, [[true, [['bic', 'iban'], ['card']]]], []],
    ['a group with an optional field', { anyOf: [{ ...need('iban'), ...none('card') }, { ...need('card'), ...none('iban', 'bic') }] }, [[true, [['bic', 'iban'], ['card']]]], []],
    ['at most one', { oneOf: [{ ...need('iban'), not: need('card') }, { ...need('card'), not: need('iban') }, none('iban', 'card')] }, [[false, [['iban'], ['card']]]], []],
    ['a field that is always required', { ...need('iban'), oneOf: [need('iban'), need('card')] }, undefined, ['approximated! required-groups']],
  ])('%s', async (_, more, groups, notes) => { expect(await root(more)).toEqual({ groups, notes }); });
  test('objects become one, and only what all require is required', async () => {
    const person = obj({ name: { type: 'string' }, kind: { const: 'p' }, birthDate: { type: 'string' } }, { title: 'Person', required: ['name', 'kind', 'birthDate'] }), company = obj({ name: { type: 'string' }, kind: { const: 'c' }, vatNumber: {} }, { title: 'Company', required: ['name', 'kind'] });
    const { conversion: c } = await read({ $schema: NOW, oneOf: [person, company] }), p = places(c.result!), at = (n: string) => p.get(`root / ${n}`) as unknown[];
    expect(p.get('root')).toEqual({ fields: ['birthDate', 'kind', 'name', 'vatNumber'], when: [{ by: 'kind', '"p"': { there: ['birthDate'], required: ['birthDate'] }, '"c"': { there: ['vatNumber'] } }] });
    expect(['name', 'kind', 'birthDate', 'vatNumber'].map(n => at(n)[1])).toEqual([true, true, false, false]);
    expect(at('kind')[6]).toEqual({ is: 'string', enum: ['p', 'c'] });
    // The original does not refuse the field of the other, and UDM does not say that it does.
    expect(codes(c).filter(c => c !== 'lost remark')).toEqual([]);
  });
  test('a restriction of only one alternative does not apply to all', async () => {
    const { conversion: c } = await read({ $schema: NOW, ...obj({ a: { type: 'string' } }), anyOf: [obj({ a: { maxLength: 1 }, b: {} }), obj({ c: {} })] });
    expect((places(c.result!).get('root / a') as unknown[])[6]).toBe('string');
    expect(codes(c)).toContain('approximated! only-in-some');
  });
  test('before values of several kinds: several simple types are any; other kinds have to be chosen, and the choice is in the report', async () => {
    const before = { reading: 3 };
    expect(await field({ oneOf: [{ type: 'string' }, { type: 'number' }] }, {}, before)).toMatchObject({ type: 'any', notes: ['approximated! oneOf'] });
    expect(await field({ type: ['string', 'number'] }, {}, before)).toMatchObject({ type: 'any', notes: ['approximated! several-types'] });
    for (const schema of [{ oneOf: [{ type: 'string' }, obj({ a: {} })] }, { type: ['string', 'object'], properties: { a: {} } }, { anyOf: [{ type: 'array' }, obj({ a: {} })] }]) {
      const a = await read({ $schema: NOW, ...obj({ f: schema }) }, before), [n] = a.conversion.notes;
      expect([a.conversion.result, n.code, n.alternatives?.options.length]).toEqual([undefined, 'several-kinds', 2]);
      const f = await field(schema, {}, { ...before, picked: { [n.alternatives!.key]: 1 } });
      expect([f.type, f.notes], JSON.stringify([schema, n])).toEqual([{ fields: ['a'] }, ['approximated! one-alternative']]);
    }
  });
  test('the empty object as the only value is an object without fields', async () => {
    const f = await field({ type: 'object', enum: [{}] });
    expect(f.notes).toEqual(['approximated! only-empty']);
    expect((await field({ type: 'object', enum: [{}, null] })).nullable).toBe(false);
    expect((await field({ type: ['object', 'null'], enum: [{}, null] })).nullable).toBe(true);
    expect((await field(obj({ a: {} }, { enum: [{}] }))).notes).toEqual(['blocking not-yet']);
    expect((await field({ type: 'object', enum: [{}], required: ['a'] })).notes).toEqual(['blocking contradiction']);
  });
  test('"one of several" for alternatives with fields of their own, only where it says the same', async () => {
    const T = { type: 'string' }, need = (p: object, required: string[], more: object = {}) => obj(p, { required, ...more }), shut = { additionalProperties: false };
    const rule = async (schema: object) => { const { conversion: c } = await read({ $schema: NOW, title: 'R', ...schema }), o = c.result!.find(d => d.name === 'R')!.type as { object: { elements: { id: string; name: string; required: boolean }[]; composition?: { kind: string; required: boolean; options: string[][] }[] } }, name = (id: string) => o.object.elements.find(e => e.id === id)!; return [o.object.composition?.map(r => [r.kind === 'oneOf' ? r.required : r.kind, r.options?.map(x => x.map(i => name(i).name + (name(i).required ? '*' : '')))]), codes(c).filter(c => c !== 'lost remark')]; };
    // Fields of the others can be there too, so only the ones that decide are in the rule.
    expect(await rule({ oneOf: [need({ iban: T, bic: T }, ['iban']), need({ card: T }, ['card'])] })).toEqual([[[true, [['iban*'], ['card*']]]], ['approximated! oneOf']]);
    // Nothing else is allowed, so the rule says all of it.
    for (const k of ['oneOf', 'anyOf']) expect(await rule({ [k]: [need({ iban: T, bic: T }, ['iban'], shut), need({ card: T }, ['card'], shut)] })).toEqual([[[true, [['iban*', 'bic'], ['card*']]]], ['lost! closed']]);
    expect(await rule({ oneOf: [need({ id: T, iban: T }, ['id', 'iban'], shut), need({ id: T, card: T }, ['id', 'card'], shut)] })).toEqual([[[true, [['iban*'], ['card*']]]], ['lost! closed']]);
    // The value of a field decides too: a card with an "iban" beside it is allowed.
    expect(await rule({ oneOf: [need({ kind: { const: 'c' }, card: T }, ['kind', 'card']), need({ kind: { const: 'i' }, iban: T }, ['kind', 'iban'])] })).toEqual([[['when', undefined]], []]);
    // Two fields are needed: one of them can be beside the other alternative. So at least one is complete, and that only one fits is lost.
    expect(await rule({ oneOf: [need({ iban: T, bic: T }, ['iban', 'bic']), need({ card: T }, ['card'])] })).toEqual([[['anyOf', [['iban', 'bic'], ['card']]]], ['approximated! oneOf']]);
    // Several can fit.
    expect(await rule({ anyOf: [need({ iban: T }, ['iban']), need({ card: T }, ['card'])] })).toEqual([[['anyOf', [['iban'], ['card']]]], ['approximated! open-alternatives']]);
    // It is described around them.
    expect(await rule({ properties: { iban: T }, oneOf: [need({ iban: T }, ['iban']), need({ card: T }, ['card'])] })).toEqual([[['anyOf', [['iban'], ['card']]]], ['approximated! oneOf']]);
    // Something else decides too. One needs nothing.
    expect((await rule({ oneOf: [need({ iban: T }, ['iban'], { minProperties: 2 }), need({ card: T }, ['card'])] }))[1]).toEqual(expect.arrayContaining(['approximated! oneOf', expect.stringMatching(/^lost! /)]));
    for (const s of [{ oneOf: [need({ iban: T }, ['iban']), obj({ card: T })] }]) {
      const [composition, notes] = await rule(s);
      expect(composition, JSON.stringify(s)).toBeUndefined();
      expect((notes as string[]).some(n => n.startsWith('approximated!'))).toBe(true);
    }
  });
  test('lists in alternatives of alternatives', async () => {
    const list = (items: object, more: object = {}) => ({ type: 'array', items, ...more });
    expect(await field({ anyOf: [list({ type: 'string' }, { minItems: 2 }), { oneOf: [list({ type: 'string' }, { minItems: 1, maxItems: 3 }), list({ type: 'string' })] }] })).toMatchObject({ type: { items: 'string' }, notes: ['approximated! anyOf', 'approximated! oneOf'] });
  });
  test('more than 20 without a common field are refused', async () => { expect((await field({ oneOf: Array.from({ length: 21 }, (_, i) => obj({ [`f${i}`]: {} })) })).notes).toEqual(['blocking too-many-alternatives']); });
  test('fields that all of allOf describe have all limits', async () => {
    const { conversion: c } = await read({ $schema: NOW, allOf: [{ $ref: '#/$defs/Base' }, obj({ a: { maxLength: 3 }, b: {} }, { required: ['b'] })], $defs: { Base: obj({ a: { type: 'string', minLength: 1 } }, { required: ['a'] }) } }, { chosen: [''] });
    expect(places(c.result!)).toEqual(new Map<string, unknown>([['root', { fields: ['a', 'b'] }], ['root / a', ['property', true, false, undefined, undefined, undefined, { is: 'string', minLength: 1, maxLength: 3 }]], ['root / b', ['property', true, true, undefined, undefined, undefined, 'any']]]));
    expect(codes(c)).toEqual(['lost copied']);
  });
  test('a reference stays a reference, also inside allOf and with a description', async () => {
    for (const f of [{ $ref: '#/$defs/M', description: 'x' }, { allOf: [{ $ref: '#/$defs/M' }], default: 1, 'x-a': 1 }, { allOf: [{ $ref: '#/$defs/M' }], title: 'x' }]) expect((await field(f, { $defs: { M: obj({}) } })).type).toEqual({ uses: 'M' });
  });
});

describe('drafts', () => {
  const uri = (d: string) => ({ 2020: NOW, 2019: 'https://json-schema.org/draft/2019-09/schema' })[d] ?? `http://json-schema.org/draft-0${d}/schema#`;
  test.each<[string, object, Record<string, unknown>]>([
    ['exclusiveMinimum', { type: 'integer', minimum: 1, exclusiveMinimum: true }, { 4: { is: 'integer', minimum: 2 } }], ['exclusiveMinimum as a number', { type: 'integer', exclusiveMinimum: 1 }, { 6: { is: 'integer', minimum: 2 }, 7: { is: 'integer', minimum: 2 }, 2019: { is: 'integer', minimum: 2 }, 2020: { is: 'integer', minimum: 2 } }],
    ['const', { type: 'string', const: 'a' }, { 4: 'string', 6: { is: 'string', enum: ['a'] }, 2020: { is: 'string', enum: ['a'] } }], ['a rule beside a reference', { $ref: '#/definitions/T', maxLength: 2 }, { 4: { uses: 'T' }, 6: { uses: 'T' }, 7: { uses: 'T' }, 2019: { is: 'string', maxLength: 2 }, 2020: { is: 'string', maxLength: 2 } }],
    ['a type per position', { type: 'array', items: [{ type: 'string' }, { type: 'string' }], additionalItems: false }, { 4: { items: 'string', maxItems: 2 }, 7: { items: 'string', maxItems: 2 }, 2019: { items: 'string', maxItems: 2 } }],
  ])('%s', async (_, schema, want) => {
    for (const [d, type] of Object.entries(want)) {
      const root = { $schema: uri(d), ...obj({ f: schema }), definitions: { T: { type: 'string' } } }, a = await read(root, { chosen: [''] });
      expect((places(a.conversion.result!).get('root / f') as unknown[])[6], d).toEqual(type);
      // The validator reads the source with the rules of its own draft.
      const messages = [1, 2, 3, 'a', 'aaa', [], ['a'], ['a', 'a'], ['a', 'a', 'a'], [1]].map(f => ({ f })), out = write(a.conversion.result!, {}, a.conversion.result![0].id), [x, y] = [await judge(root, messages), await judge(JSON.parse(out.result!), messages)];
      if (!significant(a.conversion).length) expect(y, `${d} ${JSON.stringify(schema)}`).toEqual(x);
    }
  });
  test('a file that does not say its draft is asked about, but only if it matters', async () => {
    const a = await read(obj({ f: { type: 'string', maxLength: 2 } }));
    expect([a.versions, codes(a.conversion)]).toEqual([undefined, []]);
    const schema = obj({ f: { type: 'string', const: 'a' } }), b = await read(schema);
    expect([b.versions!.map(v => v.key), b.conversion.result, codes(b.conversion)]).toEqual([drafts.map(d => d.value), undefined, ['blocking no-version']]);
    expect(codes((await read(schema, { version: '4' })).conversion)).toEqual(['lost other-draft']);
    const c = await read(schema, { version: '7' });
    expect([c.versions?.length, codes(c.conversion)]).toEqual([5, []]);
    // A name of a field is no keyword.
    // An address without a version says nothing about it either.
    for (const $schema of ['http://json-schema.org/schema#', 'https://json-schema.org/schema']) {
      expect(codes((await read({ $schema, ...obj({ a: { const: 1 } }) })).conversion)).toEqual(['blocking no-version']);
      expect((await read({ $schema, ...obj({ a: { const: 1 } }) }, { version: '7' })).conversion.result).toHaveLength(2);
      expect((await read({ $schema, ...obj({ a: { type: 'string' } }) })).versions).toBeUndefined();
    }
    expect(codes((await read({ $schema: 'http://json-schema.org/draft-03/schema#', ...obj({ a: {} }) })).conversion)).toEqual(['blocking draft']);
    expect((await read(obj({ const: { type: 'string' }, if: { type: 'string' }, $ref: { type: 'string' } }))).versions).toBeUndefined();
  });
  test('another file without a draft is read like the main one, and this is said', async () => {
    const a = await read({ $schema: uri('7'), ...obj({ f: { $ref: 'b.json' } }) }, { files: [{ path: 'root.json', bytes: bytes({ $schema: uri('7'), ...obj({ f: { $ref: 'b.json' } }) }) }, { path: 'b.json', bytes: bytes({ type: 'string', const: 'a' }) }] });
    expect(codes(a.conversion)).toEqual(['approximated same-draft']);
  });
  test('an unknown draft is refused', async () => { expect(codes((await read({ $schema: 'https://example.test/mine', type: 'string' })).conversion)).toEqual(['blocking draft']); });
});

describe('patterns', () => {
  const texts = ['', 'A', 'AB', 'ABC', 'xABx', 'a', 'b', 'ab', 'AB\n', '1', '12', 'x\ny', '^', '$', '٣'];
  test.each(['^[A-Z]{2}$', '[A-Z]{2}', '^A', 'B$', '^a|b$', '^(?:a|b)$', '^(a|b)$', 'a|b', '\\d', '^\\d+$', '(a)\\1|b', '^$', '', '[$^]', '^\\$$', '\\$', '^[^$]$', 'a\\\\$', '(^a)|(b$)', '^(?:a)(?:b)$', '.'])('"%s" is found in the same values, when it has to describe all of a value', p => {
    const whole = new RegExp(`^(?:${fromJson(p)})$`, 'u'), back = new RegExp(toJson(fromJson(p)!, 'json')!.text, 'u');
    for (const t of texts) expect([whole.test(t), back.test(t)], JSON.stringify(t)).toEqual([new RegExp(p, 'u').test(t), new RegExp(p, 'u').test(t)]);
  });
  test('the usual form is short, and goes back as it was', () => { expect([fromJson('^[A-Z]{3}$'), fromJson('[A-Z]{3}'), fromJson('('), toJson('[A-Z]{3}', 'json')]).toEqual(['[A-Z]{3}', '[\\s\\S]*([A-Z]{3})[\\s\\S]*', undefined, { text: '^(?:[A-Z]{3})$', differs: false }]); });
  test.each<[string, 'xsd' | undefined, string | undefined, boolean?]>([
    ['[A-Z]{2,4}-[0-9]{4}', 'xsd', '[A-Z]{2,4}-[0-9]{4}', false], ['\\d+', 'xsd', '\\d+', true], ['a.c', 'xsd', 'a.c', true], ['\\p{Lu}+', 'xsd', '\\p{Lu}+', false], ['^a$', 'xsd', '\\^a\\$', false], ['a\\-b', 'xsd', 'a-b', false], ['[a\\-b]', 'xsd', '[a\\-b]', false],
    ['\\i\\c*', 'xsd', undefined], ['[a-z-[aeiou]]', 'xsd', undefined], ['\\p{IsBasicLatin}', 'xsd', undefined], ['(?=a)b', 'xsd', undefined], ['a+?', 'xsd', undefined], ['\\bA', 'xsd', undefined], ['[a', 'xsd', undefined], ['a\\', 'xsd', undefined],
    ['[A-Z]{3}', undefined, '[A-Z]{3}', false], ['^[A-Z]{3}$', undefined, '[A-Z]{3}', false], ['^\\S+@\\S+\\.\\S+$', undefined, '\\S+@\\S+\\.\\S+', true], ['a^b', undefined, undefined], ['\\p{Lu}', undefined, undefined], ['(?<n>a)', undefined, undefined],
  ])('"%s" from %s', (p, from, text, differs) => { expect(toJson(p, from)).toEqual(text === undefined ? undefined : { text: `^(?:${text})$`, differs }); });
  test('one that is not certain is left out and reported, and never copied', () => {
    const d = (p: string): Definition[] => [{ id: 'd', name: 'A', type: { builtin: 'string' }, constraints: [{ kind: 'pattern', value: p }] }];
    const lost = write(d('\\i+'), { source: { format: 'xsd', main: 'x' } });
    expect([codes(lost), lost.result!.includes('\\\\i')]).toEqual([['lost! pattern'], false]);
    expect(codes(write(d('\\d'), { source: undefined }))).toEqual(['approximated! pattern-signs']);
    expect(codes(write(d('\\d')))).toEqual([]);
  });
});

describe('the export', () => {
  const at = (t: Type, more: object = {}, extra: Definition[] = []) => write([{ id: 'd', name: 'A', type: { object: { elements: [{ id: 'e', name: 'f', role: 'property', required: false, nullable: false, type: t, ...more }] } } }, ...extra], {}, 'd'), of = (c: Conversion<string>) => JSON.parse(c.result!).$defs.A.properties.f;
  test('null, limits, lists and defaults', () => {
    const own = (type: Type, constraints: Definition['constraints'] = []): [Type, Definition[]] => [{ ref: { definition: 'x' } }, [{ id: 'x', type, constraints }]], [ref, values] = own({ builtin: 'string' }, [{ kind: 'enum', value: ['a'] }]);
    expect(of(at({ builtin: 'string' }, { nullable: true, default: null }))).toEqual({ type: ['string', 'null'], default: null });
    expect(of(at(ref, { nullable: true }, values))).toEqual({ type: ['string', 'null'], enum: ['a', null] });
    expect(of(at(ref, { nullable: true }, [{ id: 'x', name: 'N', type: { builtin: 'string' } }]))).toEqual({ anyOf: [{ $ref: '#/$defs/N' }, { type: 'null' }] });
    expect(of(at({ builtin: 'any' }, { nullable: true }))).toEqual({});
    expect(of(at({ array: { items: { builtin: 'date' }, minItems: 1 } }))).toEqual({ type: 'array', items: { type: 'string', format: 'date' }, minItems: 1 });
  });
  test.each<[string, Definition['constraints'], string[]]>([['an unknown limit', [{ kind: 'step', value: 2 }], ['lost! unknown-limit']], ['a limit of another type', [{ kind: 'minimum', value: 2 }], ['lost! bad-limit']], ['one that is no number', [{ kind: 'maxLength', value: 'x' }], ['lost! bad-limit']], ['one that is there twice', [{ kind: 'maxLength', value: 2 }, { kind: 'maxLength', value: 3 }], ['lost! second-limit']]])('%s is reported', (_, constraints, notes) => {
    expect(codes(write([{ id: 'd', name: 'A', type: { builtin: 'string' }, constraints }]))).toEqual(notes);
  });
  test('an unknown rule between fields is reported', () => { expect(codes(write([{ id: 'd', name: 'A', type: { object: { elements: [], composition: [{ kind: 'allOf', required: true, options: [] }] } } }]))).toEqual(['lost! composition']); });
  test('every example schema can be exported, is a valid schema, and is the same when it is read again', async () => {
    const schemas = openProject(exampleFiles()).schemas;
    expect(schemas.length).toBeGreaterThan(5);
    for (const { doc } of schemas) {
      const out = exportSchema({ format: 'json-schema', doc });
      // XML allows an attribute and an element with one name.
      if (!out.result) { expect(codes(out).filter(c => c.startsWith('blocking')).every(c => c === 'blocking same-name'), doc.id).toBe(true); continue; }
      const back = await read(out.result), a = places(doc.definitions), b = places(back.conversion.result!), said = new Set([...out.notes, ...back.conversion.notes].map(n => n.at.replaceAll(' / (items)', '')));
      for (const d of doc.definitions) if ('object' in d.type) for (const e of d.type.object.elements) if (e.role === 'text') for (const x of [...said]) if (x.endsWith(' / (text)')) said.add(x.replace('(text)', e.name));
      expect(significant(back.conversion)).toEqual([]);
      for (const k of new Set([...a.keys(), ...b.keys()])) if (!said.has(k)) expect(b.get(k), `${doc.id} ${k}`).toEqual(a.get(k));
    }
  });
});

describe('random schemas', () => {
  test('messages are judged in the same way before and after, unless a significant note says otherwise', async () => {
    let exact = 0, converted = 0;
    for (let i = 0; i < 600; i++) {
      const r = new Random(i), schema = randomSchema(r), where = `${i} ${JSON.stringify(schema)}`, a = await read(schema, { chosen: [''] });
      if (!a.conversion.result) { expect(a.conversion.notes.some(n => n.outcome === 'blocking')).toBe(true); continue; }
      converted++;
      expect(a.conversion.notes.filter(n => n.code === 'not-understood'), where).toEqual([]);
      const definitions = a.conversion.result, udm = JSON.stringify({ udmVersion: '0.1', id: 'udm_x', version: '1', definitions });
      expect(checkSchema(withFiles(openProject([]), new Map([['x.udm.json', udm]])), 'x.udm.json').filter(f => f.severity === 'error'), where).toEqual([]);
      const out = write(definitions, {}, definitions[0].id), after = JSON.parse(out.result!);
      // Everything is said in the first trip, so the second one has nothing more to lose.
      expect(significant((await read(out.result!)).conversion).filter(n => !(n.code === 'closed' && codes(out).includes('approximated! names-closed'))), where).toEqual([]);
      if (significant(a.conversion).length + significant(out).length) continue;
      const messages = [...Array.from({ length: 20 }, () => near(r, schema, schema)), ...Array.from({ length: 10 }, () => near(r, after, after)), ...Array.from({ length: 5 }, () => message(r))];
      expect(await judge(after, messages), where).toEqual(await judge(schema, messages));
      exact++;
    }
    expect(converted).toBeGreaterThan(200); expect(exact).toBeGreaterThan(80);
  }, 30_000);
  test('UDM out and back: only the places that a report names are different', async () => {
    for (let i = 0; i < 600; i++) {
      const definitions = randomUdm(new Random(i)), out = write(definitions), back = await read(out.result!), a = places(definitions), b = places(back.conversion.result!), said = new Set([...out.notes, ...back.conversion.notes].map(n => n.at.replaceAll(' / (items)', '')));
      // What is different in one kind of a value is different in the value.
      for (const at of [...said]) for (let i = at.indexOf(' / (as '); i >= 0; i = at.indexOf(' / (as ', i + 1)) said.add(at.slice(0, i));
      for (const n of out.notes) if (n.code === 'any-entries') { const at = n.at.replace(/ \/ \(value\)$/, ''); said.add(at.replaceAll(' / (items)', '')).add(`${at} / (name)`); }
      for (const k of new Set([...a.keys(), ...b.keys()])) if (!said.has(k)) expect(b.get(k), `${i} ${k}`).toEqual(a.get(k));
    }
  }, 30_000);
});
