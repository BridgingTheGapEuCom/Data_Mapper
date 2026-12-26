import { describe, expect, test } from 'vitest';
import type { Type, Union } from '../../src/domain/formats';
import { bytes, imported, textOf, update, type Udm } from './updating';

// Changes of values of several kinds, written into the original JSON Schema. The expected file is the original with one
// small change, so everything else has to be there letter for letter.

const S = 'https://json-schema.org/draft/2020-12/schema', T = { type: 'string' };
type Json = Record<string, any>;
const start = (): Json => ({ $schema: S, title: 'Call', type: 'object', properties: {
  id: { type: ['string', 'integer', 'null'], maxLength: 9, 'x-kept': 1 },
  code: { type: ['string', 'integer'], pattern: '^[A-Z]+$', format: 'email', contentEncoding: 'quoted-printable' },
  params: { oneOf: [{ $ref: '#/$defs/Param', 'x-a': 1 }, { type: 'array', items: { $ref: '#/$defs/Param' }, uniqueItems: true }, { type: 'boolean', 'x-b': 1 }] },
  contact: { anyOf: [{ type: 'string', title: 'Text' }, { type: 'object', properties: { mail: T }, 'x-c': 1 }, { type: 'number' }, { type: 'null' }] },
  either: { anyOf: [{ $ref: '#/$defs/Mail' }, { $ref: '#/$defs/Phone' }] },
  notes: { type: 'array', items: { type: ['string', 'null'], 'x-d': 1 } }, tags: { type: 'array', items: T }, plain: T,
}, required: ['id'], $defs: { Param: { type: 'object', properties: { name: T } }, Mail: { type: 'object', properties: { mail: T } }, Phone: { type: 'object', properties: { phone: T } } } });
const union = (u: Udm, field: string): Union => { const t = u.behind(u.field(`Call/${field}`).type).type; if (!('union' in t)) throw new Error('No union'); return t.union; };
const option = (u: Udm, field: string, name: string) => union(u, field).options.find(o => o.name === name)!;
const array = (u: Udm, field: string) => { const t = u.field(`Call/${field}`).type, d = 'ref' in t && u.all.find(d => d.id === t.ref.definition); if (!d || !('array' in d.type)) throw new Error('No list'); return d.type.array; };
const add = (u: Udm, field: string, name: string, type: Type) => { union(u, field).options.push({ id: `opt_new_${name}`, name, type }); };
const drop = (u: Udm, field: string, name: string) => { const x = union(u, field); x.options = x.options.filter(o => o.name !== name); u.tidy(); };
async function run(change: (u: Udm) => void, source = start()) {
  const it = (await imported([{ path: 's.json', bytes: bytes(JSON.stringify(source, null, 2)) }]))!;
  return (await update(it, change)).answer;
}

describe('written', () => {
  test.each<[string, (u: Udm) => void, (s: Json) => void]>([
    ['a limit of one kind, in a list of types', u => u.limit2(option(u, 'id', 'string'), 'maxLength', 5), s => { s.id.maxLength = 5; }],
    ['a new limit of the other kind', u => u.limit2(option(u, 'id', 'integer'), 'minimum', 1), s => { s.id.minimum = 1; }],
    ['limits of two kinds at once', u => { u.limit2(option(u, 'id', 'string'), 'maxLength', 5); u.limit2(option(u, 'id', 'integer'), 'minimum', 1); }, s => { s.id.maxLength = 5; s.id.minimum = 1; }],
    ['another type, in a list of types', u => { const o = option(u, 'id', 'integer'); o.type = { builtin: 'boolean' }; o.name = 'boolean'; }, s => { s.id.type = ['string', 'boolean', 'null']; }],
    ['one more type', u => add(u, 'id', 'boolean', { builtin: 'boolean' }), s => { s.id.type = ['string', 'integer', 'null', 'boolean']; }],
    ['one type less, with its limit', u => { add(u, 'id', 'boolean', { builtin: 'boolean' }); drop(u, 'id', 'string'); }, s => { s.id.type = ['integer', 'null', 'boolean']; delete s.id.maxLength; }],
    ['it cannot be null', u => { u.field('Call/id').nullable = false; }, s => { s.id.type = ['string', 'integer']; }],
    ['it can be null, in alternatives', u => { u.field('Call/params').nullable = true; }, s => { s.params.oneOf.push({ type: 'null' }); }],
    ['it cannot be null, in alternatives', u => { u.field('Call/contact').nullable = false; }, s => { s.contact.anyOf.pop(); }],
    ['a field of an object that is one of the kinds', u => { const o = option(u, 'contact', 'object'); u.object(u.behind(o.type)).elements[0].required = true; }, s => { s.contact.anyOf[1].required = ['mail']; }],
    ['a limit in an alternative', u => u.limit2(option(u, 'contact', 'number'), 'minimum', 0), s => { s.contact.anyOf[2].minimum = 0; }],
    ['one more alternative', u => add(u, 'params', 'string', { builtin: 'string' }), s => { s.params.oneOf.push(T); }],
    ['one more alternative with a name of its own', u => add(u, 'params', 'Any text', { builtin: 'string' }), s => { s.params.oneOf.push({ title: 'Any text', ...T }); }],
    ['one more reference, where several can fit', u => add(u, 'either', 'Param', u.ref('Param')), s => { s.either.anyOf.push({ $ref: '#/$defs/Param' }); }],
    ['one alternative less', u => drop(u, 'params', 'boolean'), s => { s.params.oneOf.pop(); }],
    ['one alternative less, and a change of a later one', u => { drop(u, 'contact', 'Text'); u.limit2(option(u, 'contact', 'number'), 'minimum', 0); }, s => { s.contact.anyOf.splice(0, 1); s.contact.anyOf[1].minimum = 0; }],
    ['another name', u => { option(u, 'contact', 'Text').name = 'Words'; }, s => { s.contact.anyOf[0].title = 'Words'; }],
    ['a name where there was none', u => { option(u, 'params', 'boolean').name = 'None'; }, s => { s.params.oneOf[2].title = 'None'; }],
    ['at least one becomes exactly one', u => { union(u, 'contact').kind = 'oneOf'; }, s => { s.contact = { oneOf: s.contact.anyOf }; }],
    ['exactly one becomes at least one, with a change inside', u => { union(u, 'params').kind = 'anyOf'; option(u, 'params', 'boolean').name = 'None'; }, s => { s.params = { anyOf: s.params.oneOf }; s.params.anyOf[2].title = 'None'; }],
    ['several kinds become one', u => { u.field('Call/contact').type = { builtin: 'string' }; u.tidy(); }, s => { s.contact = { type: ['string', 'null'] }; }],
    ['one kind becomes several', u => { u.field('Call/plain').type = u.define({ type: { union: { kind: 'oneOf', options: [{ id: 'opt_x', name: 'string', type: { builtin: 'string' } }, { id: 'opt_y', name: 'Param', type: u.ref('Param') }] } } }); }, s => { s.plain = { oneOf: [T, { $ref: '#/$defs/Param' }] }; }],
    ['one kind becomes a list of types', u => { u.field('Call/plain').type = u.define({ type: { union: { kind: 'types', options: [{ id: 'opt_x', name: 'string', type: u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 4 }] }) }, { id: 'opt_y', name: 'integer', type: { builtin: 'integer' } }] } } }); }, s => { s.plain = { type: ['string', 'integer'], maxLength: 4 }; }],
    ['entries of a list can be null', u => { array(u, 'tags').nullableItems = true; }, s => { s.tags.items = { type: ['string', 'null'] }; }],
    ['entries of a list cannot be null', u => { delete array(u, 'notes').nullableItems; }, s => { s.notes.items.type = 'string'; }],
    ['a definition that is one of the kinds is called something else', u => { u.named('Param').name = 'Argument'; option(u, 'params', 'Param').name = 'Argument'; }, s => { s.params.oneOf[0].$ref = '#/$defs/Argument'; s.params.oneOf[1].items.$ref = '#/$defs/Argument'; }],
  ])('%s', async (name, change, expected) => {
    const a = await run(change), want = start();
    expected(want.properties);
    if (name.includes('a definition')) { want.$defs = Object.fromEntries(Object.entries(want.$defs).map(([k, v]) => [k === 'Param' ? 'Argument' : k, v])); }
    expect(a.problem ?? a.rows.filter(r => r.state !== 'updated').map(r => [r.at, r.text, r.reasons[0].text])).toEqual([]);
    expect(JSON.parse(textOf(a.files![0].bytes))).toEqual(want);
  });
});

describe('not written, with a reason', () => {
  test.each<[string, (u: Udm) => void, RegExp]>([
    ['a name for a type in a list of types', u => { option(u, 'id', 'integer').name = 'Number of the call'; }, /has no name for this kind/],
    ['a list of types becomes a choice', u => { union(u, 'id').kind = 'oneOf'; }, /has a list of types here/],
    ['an object in a list of types', u => add(u, 'id', 'Param', u.ref('Param')), /needs more than a type/],
    ['a type that is there already', u => add(u, 'id', 'number', { builtin: 'decimal' }), /has this type already/],
    ['a rule that only the original has', u => { add(u, 'code', 'boolean', { builtin: 'boolean' }); drop(u, 'code', 'string'); }, /"contentEncoding", which only makes sense for this kind/],
    ['a second object where exactly one has to fit', u => add(u, 'params', 'Mail', u.ref('Mail')), /A message could fit this one and "Param"/],
  ])('%s', async (_, change, reason) => {
    const a = await run(change);
    expect(a.files).toBeUndefined();
    expect(a.rows.filter(r => r.state !== 'updated').flatMap(r => r.reasons.map(x => x.text)).join()).toMatch(reason);
  });
});
test('without a change, the file is the same, byte for byte', async () => {
  const text = JSON.stringify(start(), null, 3), it = (await imported([{ path: 's.json', bytes: bytes(text) }]))!, { answer } = await update(it, () => {});
  expect([answer.rows, textOf(answer.files![0].bytes)]).toEqual([[], text]);
});
