import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import type { Conversion } from '../../src/domain/convert/report';
import { compareVersions } from '../../src/domain/convert/versions';
import { withText } from '../../src/domain/edit';
import { whenOf, type Definition, type ObjectType, type UdmDocument } from '../../src/domain/formats';
import { checkUnit, openProject, usesNew } from '../../src/domain/project';
import { inCases, ruleMark, rulesFor, withField } from '../../src/domain/rules';
import { checkSchema } from '../../src/domain/schema';
import { SchemaEditor } from '../../src/domain/schemaEdit';
import type { Change } from '../../src/domain/change';
import { accepts, conditional, message } from './conditionalRandom';
import { places } from './places';
import { presence } from './presence';
import { Random } from './random';
import { bytes, imported, textOf, update, type Udm } from './updating';

// Rules between the fields of an object: by the value of one of them, and "at least one of". From JSON Schema and OpenAPI
// into UDM and back, into an original, between two versions, and in the Schema Editor.

const S = 'https://json-schema.org/draft/2020-12/schema', T = { type: 'string' }, tag = (v: unknown) => ({ const: v });
const obj = (properties: object, required: string[] = [], more: object = {}) => ({ type: 'object', properties, required, ...more });
const read = (schema: object, more: Record<string, object> = {}) => importSchema({ files: [{ path: 's.json', bytes: bytes(JSON.stringify(schema)) }, ...Object.entries(more).map(([path, s]) => ({ path, bytes: bytes(JSON.stringify(s)) }))], main: 's.json', used: [] });
const codes = (c: Conversion<unknown>) => c.notes.filter(n => !['remark', 'copied'].includes(n.code)).map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();
const documentOf = (definitions: Definition[]): UdmDocument => ({ udmVersion: usesNew(definitions) ? '0.2' : '0.1', id: 'udm_x', version: '1', name: 'X', definitions });
const write = (definitions: Definition[], format: 'json-schema' | 'openapi' | 'xsd' = 'json-schema') => exportSchema({ format, doc: documentOf(definitions) });
/** What is there of one definition, and what the report says. The checker has nothing against it. */
async function rules(schema: object, name = 'Pay', more?: Record<string, object>) {
  const { conversion: c } = await read({ $schema: S, title: 'Pay', ...schema }, more), doc = documentOf(c.result ?? []), p = places(doc.definitions);
  if (c.result) expect(checkSchema(openProject([{ path: 'x.udm.json', text: JSON.stringify(doc) }]), 'x.udm.json').filter(f => f.severity !== 'info')).toEqual([]);
  const { when, groups } = (p.get(name) ?? {}) as { when?: Record<string, unknown>[]; groups?: unknown };
  return { when, groups, notes: codes(c), definitions: doc.definitions, p };
}

const card = obj({ kind: tag('card'), number: T, note: T }, ['kind', 'number']), iban = obj({ kind: tag('iban'), iban: T, bic: T, note: T }, ['kind', 'iban']);
const PAY = { oneOf: [card, iban] }, PAY_RULE = [{ by: 'kind', '"card"': { there: ['number'], required: ['number'] }, '"iban"': { there: ['bic', 'iban'], required: ['iban'] } }];
const absent = (...n: string[]) => ({ not: n.length > 1 ? { anyOf: n.map(x => ({ required: [x] })) } : { required: n } });

describe('import', () => {
  test('a payment: the fields of a card or of an account, and nothing says that the others are forbidden', async () => {
    const r = await rules(PAY);
    expect([r.when, r.groups, r.notes]).toEqual([PAY_RULE, undefined, []]);
    // For "anyOf" it is the same, because two values of one field can never be there together.
    expect((await rules({ anyOf: [card, iban] })).when).toEqual(PAY_RULE);
  });
  test('only what the source forbids is limited to its cases', async () => {
    const r = await rules({ oneOf: [{ ...card, ...absent('iban', 'bic') }, { ...iban, ...absent('number') }] });
    expect([r.when, r.notes]).toEqual([[{ ...PAY_RULE[0], only: ['bic', 'iban', 'number'] }], []]);
  });
  test('an event: its kind decides what the payload is', async () => {
    const r = await rules({ oneOf: [obj({ type: tag('made'), data: { $ref: '#/$defs/Made' } }, ['type', 'data']), obj({ type: tag('gone'), data: { $ref: '#/$defs/Gone' } }, ['type', 'data'])], $defs: { Made: obj({ id: T }, ['id']), Gone: obj({ why: T }) } });
    expect(r.when).toEqual([{ by: 'type', '"made"': { as: ['data: Made'] }, '"gone"': { as: ['data: Gone'] } }]);
    expect((r.p.get('Pay / data') as unknown[])[6]).toEqual({ anyOf: { Made: { uses: 'Made' }, Gone: { uses: 'Gone' } } });
  });
  test('alternatives that overlap get no field that decides', async () => {
    const same = [obj({ kind: { enum: ['a', 'b'] }, x: T }, ['kind', 'x']), obj({ kind: { enum: ['b', 'c'] }, y: T }, ['kind', 'y'])];
    for (const k of ['oneOf', 'anyOf']) { const r = await rules({ [k]: same }); expect(r.when, k).toBeUndefined(); expect(r.notes.join(), k).toMatch(k === 'oneOf' ? /approximated! oneOf/ : /approximated/); }
    // A value that need not be there cannot decide, and one that differs in only some of them cannot either.
    expect((await rules({ oneOf: [obj({ kind: tag('a'), x: T }), obj({ kind: tag('b'), y: T })] })).when).toBeUndefined();
    expect((await rules({ oneOf: [obj({ kind: tag('a'), x: T }, ['kind', 'x']), obj({ kind: T, y: T }, ['kind', 'y'])] })).when).toBeUndefined();
  });
  test('several alternatives can fit: at least one of them is complete', async () => {
    const r = await rules({ ...obj({ mail: T, phone: T, prefix: T }), anyOf: [{ required: ['mail'] }, { required: ['phone', 'prefix'] }] });
    expect([r.when, r.groups, r.notes]).toEqual([undefined, [[true, [['mail'], ['phone', 'prefix']]]], []]);
    const only = await rules({ ...obj({ mail: T, phone: T, prefix: T }), oneOf: [{ required: ['mail'] }, { required: ['phone', 'prefix'] }] });
    expect(only.notes.filter(n => n.includes('!'))).toHaveLength(1);
  });
  test.each<[string, object, unknown, string[]]>([
    ['required for one value', { if: { properties: { kind: tag('card') } }, then: { required: ['number'] } }, [{ by: 'kind', '"card"': { required: ['number'] } }], []],
    ['for some values, and else', { if: { properties: { kind: { enum: ['card', 'cash'] } } }, then: { required: ['number'] }, else: { required: ['iban'] } }, [{ by: 'kind', '"card","cash"': { required: ['number'] }, '"iban"': { required: ['iban'] } }], []],
    ['several conditions', { allOf: [{ if: { properties: { kind: tag('card') } }, then: { required: ['number'] } }, { if: { properties: { kind: tag('iban') } }, then: { required: ['iban'], properties: { number: false } } }] }, [{ by: 'kind', only: ['number'], '"card"': { there: ['number'], required: ['number'] }, '"cash"': { there: ['number'] }, '"iban"': { required: ['iban'] } }], []],
    ['a limit in a case stays only in the report', { if: { properties: { kind: tag('card') } }, then: { properties: { number: { maxLength: 5 } } } }, undefined, ['lost! no-if', 'lost! no-then']],
    ['a condition about two fields', { if: { properties: { kind: tag('card'), number: tag('1') } }, then: { required: ['iban'] } }, undefined, ['lost! no-if', 'lost! no-then']],
    ['a condition about a field being there, not its value', { if: { required: ['number'] }, then: { required: ['iban'] } }, undefined, ['lost! no-if', 'lost! no-then']],
    ['the same in short', { dependentRequired: { number: ['iban'] } }, undefined, ['lost! no-dependentRequired']],
  ])('if, then, else: %s', async (_, more, when, notes) => {
    const r = await rules({ ...obj({ kind: { enum: ['card', 'cash', 'iban'] }, number: T, iban: T }, ['kind']), ...more });
    expect([r.when, r.notes]).toEqual([when, notes]);
  });
  test('inside of others, in several files, and in a definition that uses itself', async () => {
    const node = { oneOf: [obj({ kind: tag('leaf'), value: T }, ['kind', 'value']), obj({ kind: tag('group'), parts: { type: 'array', items: { $ref: '#/$defs/Node' } } }, ['kind', 'parts'])] };
    const r = await rules({ ...obj({ pay: { $ref: 'pay.json' }, tree: { $ref: '#/$defs/Node' }, both: obj({ way: PAY }) }), $defs: { Node: node } }, 'Node', { 'pay.json': { $schema: S, title: 'Payment', ...PAY } });
    expect(r.when).toEqual([{ by: 'kind', '"leaf"': { there: ['value'], required: ['value'] }, '"group"': { there: ['parts'], required: ['parts'] } }]);
    const all = r.definitions.flatMap(d => 'object' in d.type ? whenOf(d.type.object) : []);
    expect(all).toHaveLength(3);
    // The IDs of each rule belong to its own object.
    for (const d of r.definitions) if ('object' in d.type) for (const w of whenOf(d.type.object)) expect(d.type.object.elements.map(e => e.id)).toContain(w.by);
  });
  test('OpenAPI: with a discriminator, and values that only it knows', async () => {
    const api = (mapping?: object, own = false) => ({ openapi: '3.0.3', info: { title: 'A', version: '1' }, paths: {}, components: { schemas: { Pay: { oneOf: [{ $ref: '#/components/schemas/Card' }, { $ref: '#/components/schemas/Iban' }], discriminator: { propertyName: 'kind', ...mapping && { mapping } } },
      Card: obj({ kind: own ? { type: 'string', enum: ['card'] } : T, number: T }, ['kind', 'number']), Iban: obj({ kind: own ? { type: 'string', enum: ['iban'] } : T, iban: T }, ['kind', 'iban']) } } });
    const of = async (s: object) => { const { conversion: c } = await read(s); return [(places(c.result!).get('Pay') as { when?: unknown }).when, codes(c)]; };
    const want = (a: string, b: string) => [{ by: 'kind', [`"${a}"`]: { there: ['number'], required: ['number'] }, [`"${b}"`]: { there: ['iban'], required: ['iban'] } }];
    expect(await of(api(undefined, true))).toEqual([want('card', 'iban'), []]);
    expect(await of(api())).toEqual([want('Card', 'Iban'), ['approximated! discriminator-values']]);
    expect((await of(api({ c: '#/components/schemas/Card', i: 'Iban' })))[0]).toEqual(want('c', 'i'));
  });
  test('OpenAPI: values that only the discriminator knows are never silently stricter than the schemas', async () => {
    const kind = (n: string, more: object = {}) => obj({ kind: T, [n]: T }, ['kind', n], more), shut = { additionalProperties: false };
    for (const more of [{}, shut]) for (const word of ['oneOf', 'anyOf']) {
      const s = { openapi: '3.0.3', info: { title: 'A', version: '1' }, paths: {}, components: { schemas: { Pay: { [word]: [{ $ref: '#/components/schemas/Card' }, { $ref: '#/components/schemas/Iban' }], discriminator: { propertyName: 'kind' } }, Card: kind('number', more), Iban: kind('iban', more) } } };
      const { conversion: c } = await read(s), out = JSON.parse(write(c.result!).result!) as { $defs: Record<string, object> }, source = { [word]: [kind('number', more), kind('iban', more)] }, udm = (m: object) => accepts({ ...out, $ref: '#/$defs/Pay' }, m);
      // By its words, the source allows this, and UDM does not. So it has to be confirmed.
      expect([accepts(source, { kind: 'Card', iban: 'x' }), udm({ kind: 'Card', iban: 'x' })]).toEqual([true, false]);
      expect(c.notes.filter(n => n.code === 'discriminator-values').map(n => [n.outcome, n.significant])).toEqual([['approximated', true]]);
      // A value that it does not name is not refused, and no field is forbidden for it.
      for (const m of [{ kind: 'other', number: '1' }, { kind: 'other', iban: 'x' }, { kind: 'Card', number: '1' }]) expect([m, accepts(source, m), udm(m)]).toEqual([m, true, true]);
    }
  });
});

describe('what is there, what is needed, and what must not be there are three things', () => {
  test.each(presence.map(p => [p.what, p] as const))('%s', async (_, p) => {
    const r = await rules(p.schema), out = JSON.parse(write(r.definitions).result!) as { $defs: Record<string, object> }, schema = { $schema: S, ...p.schema };
    expect([r.when, r.groups, r.notes]).toEqual([p.when, p.groups && [[true, p.groups]], p.notes ?? []]);
    // The answers of the source are written down by hand, so the validator is checked too.
    const check = (l: object[] | undefined, source: boolean, udm: boolean) => { for (const m of l ?? []) expect([m, accepts(schema, m), accepts({ ...out, $ref: '#/$defs/Pay' }, m)]).toEqual([m, source, udm]); };
    check(p.yes, true, true); check(p.no, false, false); check(p.stricter, true, false); check(p.looser, false, true);
    // Nothing is stricter or looser without a word about it.
    if (p.stricter || p.looser) expect(r.notes.some(n => n.includes('!'))).toBe(true);
    // The generated schema says the same again.
    const again = await importSchema({ files: [{ path: 'o', bytes: bytes(JSON.stringify(out)) }], main: 'o', used: [] }), at = places(again.conversion.result!).get('Pay') as { when?: unknown; groups?: unknown };
    expect([at.when, at.groups]).toEqual([r.when, r.groups]);
  });
  test('a mapping that fills a field of another case has no warning if nothing forbids it', async () => {
    for (const p of [presence[0], presence[2]]) {
      const doc = documentOf((await rules(p.schema)).definitions), o = (doc.definitions.find(d => d.name === 'Pay')!.type as { object: ObjectType }).object, id = (n: string) => o.elements.find(e => e.name === n)!.id;
      const text = (n: string, literal: string) => ({ id: `op_${n}`, transform: { literal, target: [id(n)] } }), type = { document: doc.id, definition: doc.definitions.find(d => d.name === 'Pay')!.id };
      const bmdl = { bmdlVersion: '0.1', id: 'bmdl_x', version: '1', mappings: [{ id: 'map_x', name: 'X', schemas: [{ document: doc.id, version: '1' }], inputs: [{ name: 'in', type }], output: type, operations: [text('kind', 'card'), text('number', '1'), text('iban', 'x')] }] };
      const project = openProject([{ path: 'x.udm.json', text: JSON.stringify(doc) }, { path: 'x.bmdl.json', text: JSON.stringify(bmdl) }]), found = checkUnit(project, project.units[0]).filter(f => f.message.includes('iban'));
      expect(found.map(f => [f.severity, /must not be there|allows this field/.exec(f.message)?.[0]])).toEqual([p === presence[0] ? ['info', 'allows this field'] : ['warning', 'must not be there']]);
    }
  });
});

describe('export', () => {
  test('JSON Schema and OpenAPI say it with alternatives, and reading them gives the same', async () => {
    for (const s of [PAY, { ...obj({ kind: { enum: ['card', 'iban'] }, number: T }, ['kind']), if: { properties: { kind: tag('card') } }, then: { required: ['number'] } }, { ...obj({ kind: T, number: T }, []), if: { properties: { kind: tag('card') }, required: ['kind'] }, then: { required: ['number'] } }, { ...obj({ a: T, b: T, c: T }), anyOf: [{ required: ['a'] }, { required: ['b', 'c'] }] }]) for (const format of ['json-schema', 'openapi'] as const) {
      const r = await rules(s), out = write(r.definitions, format), back = await importSchema({ files: [{ path: 'o', bytes: bytes(out.result!) }], main: 'o', used: [] });
      expect([...out.notes, ...back.conversion.notes].filter(n => n.significant), format).toEqual([]);
      const { when, groups } = places(back.conversion.result!).get('Pay') as { when?: unknown; groups?: unknown };
      expect([when, groups], format).toEqual([r.when, r.groups]);
    }
  });
  test('XSD cannot say it, and the report does', async () => {
    const one = write((await rules(PAY)).definitions, 'xsd'), many = write((await rules({ ...obj({ a: T, b: T }), anyOf: [{ required: ['a'] }, { required: ['b'] }] })).definitions, 'xsd');
    expect([one, many].map(x => [Boolean(x.result), x.notes.filter(n => n.outcome === 'lost').map(n => `${n.outcome} ${n.code}`)])).toEqual([[true, ['lost case-rule']], [true, ['lost any-of']]]);
  });
});

test('random rules: what is called exact accepts the same messages, and what is not said in UDM is said in the report', async () => {
  const seen = { exact: 0, open: 0, rules: 0 };
  for (let seed = 1; seed <= 400; seed++) {
    const r = new Random(seed * 7919), schema = conditional(r), { conversion: c } = await read(schema);
    if (!c.result) continue;
    const notes = c.notes.filter(n => !['remark', 'copied', 'closed'].includes(n.code)).map(n => n.code), out = JSON.parse(write(c.result).result!) as { $defs: Record<string, object> };
    if (c.result.some(d => 'object' in d.type && d.type.object.composition?.some(x => x.kind !== 'oneOf'))) seen.rules++;
    const level = !notes.length ? 'exact' : notes.every(n => n === 'open-alternatives') ? 'open' : undefined;
    if (!level) continue;
    seen[level]++;
    const shut = c.notes.some(n => n.code === 'closed');
    for (let i = 0; i < 60; i++) {
      const m = message(r), [a, b] = [accepts(schema, m), accepts({ ...out, $ref: '#/$defs/R' }, m)], what = JSON.stringify([seed, level, m, schema]);
      if (level === 'exact' && a) expect(b, what).toBe(true);
      if (!a && !shut) expect(b, what).toBe(false);
    }
  }
  expect(seen.exact).toBeGreaterThan(120); expect(seen.open).toBeGreaterThan(0); expect(seen.rules).toBeGreaterThan(200);
});

const payOf = (u: Udm) => (u.named('Pay').type as { object: ObjectType }).object, idOf = (u: Udm, n: string) => payOf(u).elements.find(e => e.name === n)!.id;
describe('into the original', () => {
  const IFS = { ...obj({ kind: { enum: ['card', 'iban'] }, number: T, note: T }, ['kind']), if: { properties: { kind: tag('card') } }, then: { required: ['number'] } }, ANY = { ...obj({ a: T, b: T, c: T }), anyOf: [{ required: ['a'] }, { required: ['b'] }] };
  const text = (s: object) => JSON.stringify({ $schema: S, title: 'Pay', 'x-own': [1], ...s }, null, 2) + '\n';
  const run = async (s: object, change: (u: Udm) => void) => { const it = (await imported([{ path: 'o.json', bytes: bytes(text(s)) }]))!, { answer } = await update(it, change); return { out: answer.files && textOf(answer.files[0].bytes), why: answer.rows.flatMap(r => r.reasons.map(x => x.text)).join(), states: answer.rows.map(r => r.state) }; };
  const cases = (u: Udm) => whenOf(payOf(u))[0].cases;
  test.each<[string, object, (u: Udm) => void, (s: { properties: Record<string, object>; oneOf: ReturnType<typeof obj>[]; then: { required: string[] }; anyOf: { required: string[] }[] }) => void]>([
    ['nothing', PAY, () => {}, () => {}],
    ['a field of one case is required', PAY, u => { cases(u)[1].required!.push(idOf(u, 'bic')); }, s => { s.oneOf[1].required.push('bic'); }],
    ['a field of one case is optional', PAY, u => { delete cases(u)[1].required; }, s => { s.oneOf[1].required = ['kind']; }],
    ['a new field of one case', PAY, u => { u.add('Pay', 'cvc', { builtin: 'string' }); const c = cases(u)[0], id = idOf(u, 'cvc'); c.elements!.push(id); c.required!.push(id); }, s => { (s.oneOf[0].properties as Record<string, object>).cvc = T; s.oneOf[0].required.push('cvc'); }],
    ['a field of a case goes', PAY, u => u.drop('Pay/bic'), s => { delete (s.oneOf[1].properties as Record<string, object>).bic; }],
    ['the field that decides has another name', PAY, u => { u.field('Pay/kind').name = 'type'; }, s => { for (const o of s.oneOf) { const { kind, ...rest } = o.properties as Record<string, object>; o.properties = { type: kind, ...rest }; o.required[0] = 'type'; } }],
    ['one more is required by "then"', IFS, u => { cases(u)[0].required!.push(idOf(u, 'note')); }, s => { s.then.required.push('note'); }],
    ['a field of "at least one of" has another name', ANY, u => { u.field('Pay/a').name = 'z'; }, s => { const { a, ...rest } = s.properties; s.properties = { z: a, ...rest }; s.anyOf[0].required = ['z']; }],
    ['one of two goes, so the other is always required', ANY, u => { u.drop('Pay/a'); u.field('Pay/b').required = true; }, s => { delete s.properties.a; s.anyOf.shift(); }],
  ])('%s', async (_, s, change, want) => {
    const copy = JSON.parse(text(s)); want(copy);
    const r = await run(s, change);
    expect([r.why, r.out && JSON.stringify(JSON.parse(r.out))]).toEqual(['', JSON.stringify(copy)]);
    if (JSON.stringify(copy) === JSON.stringify(JSON.parse(text(s)))) expect(r.out).toBe(text(s));
  });
  test.each<[string, object, (u: Udm) => void, RegExp]>([
    ['a field in one more case', PAY, u => { cases(u)[0].elements!.push(idOf(u, 'bic')); }, /for which value cannot be changed/],
    ['other values', PAY, u => { cases(u)[0].values = ['visa']; }, /for which value cannot be changed/],
    ['no rule', PAY, u => { delete payOf(u).composition; }, /for which value cannot be changed/],
    ['a new rule', { ...obj({ kind: T, number: T }, ['kind']) }, u => { payOf(u).composition = [{ kind: 'when', by: idOf(u, 'kind'), cases: [{ values: ['card'], required: [idOf(u, 'number')] }] }]; }, /for which value cannot be changed/],
    ['the field that decides goes', PAY, u => u.drop('Pay/kind'), /never fits two of them/],
    ['a new field in two cases', PAY, u => { u.add('Pay', 'cvc', { builtin: 'string' }); for (const c of cases(u)) c.elements!.push(idOf(u, 'cvc')); }, /in several cases/],
    ['another "at least one of"', ANY, u => { (payOf(u).composition![0] as { options: string[][] }).options.push([idOf(u, 'c')]); }, /cannot be changed in the original yet/],
  ])('refused with a reason, and nothing is written: %s', async (_, s, change, why) => {
    const r = await run(s, change);
    expect(r.out).toBeUndefined(); expect(r.why).toMatch(why);
  });
});

test('a new field of one case: whether the original forbids it for the other values has to be what UDM says', async () => {
  const shut = { additionalProperties: false }, add = (only: boolean) => (u: Udm) => { u.add('Pay', 'cvc', { builtin: 'string' }); whenOf(payOf(u))[0].cases[0].elements = [...whenOf(payOf(u))[0].cases[0].elements ?? [], idOf(u, 'cvc')]; if (only) (whenOf(payOf(u))[0].only ??= []).push(idOf(u, 'cvc')); };
  for (const only of [true, false]) for (const [s, open] of [[PAY, true], [{ oneOf: [{ ...card, ...shut }, { ...iban, ...shut }] }, false], [{ ...obj({ kind: { enum: ['card', 'iban'] }, number: T }, ['kind']), if: { properties: { kind: tag('card') } }, then: { required: ['number'] } }, true]] as const) {
    const it = (await imported([{ path: 'o.json', bytes: bytes(JSON.stringify({ $schema: S, title: 'Pay', ...s })) }]))!, { answer } = await update(it, add(only));
    expect(Boolean(answer.files), JSON.stringify([only, open])).toBe(only !== open);
    if (only === open) expect(answer.rows.flatMap(r => r.reasons.map(x => x.text)).join()).toMatch(only ? /does not forbid a new field for the other values/ : /allows only its own fields for the other values/);
  }
});

describe('between two versions', () => {
  const of = async (s: object) => (await rules(s)).definitions;
  test('the same rule with other IDs is no difference, whatever the order', async () => {
    const a = await of(PAY), b = await of({ oneOf: [iban, card] });
    // Only the list of values has another order.
    expect(compareVersions(a, b).different.map(d => d.text)).toEqual(['enum was ["card","iban"], is ["iban","card"]']);
  });
  test('another rule is one, in words, and its IDs are the old ones', async () => {
    const a = await of(PAY), b = await of({ oneOf: [card, { ...iban, required: ['kind', 'iban', 'bic'] }] }), c = compareVersions(a, b), old = new Set(a.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => e.id) : []));
    expect(c.different.map(d => d.text).join()).toBe('the rule for kind = iban was bic is described, iban is described and required, is bic is described and required, iban is described and required');
    for (const d of c.definitions) if ('object' in d.type) for (const w of whenOf(d.type.object)) for (const x of [w.by, ...w.cases.flatMap(k => k.elements ?? [])]) expect(old.has(x)).toBe(true);
  });
});

describe('in the Schema Editor', () => {
  const el = (id: string, required: boolean, type: object = { builtin: 'string' }) => ({ id: `el_${id}`, name: id, role: 'property', required, nullable: false, type });
  const TEXT = JSON.stringify({ udmVersion: '0.1', id: 'udm_p', version: '1', definitions: [{ id: 'def_p', name: 'Pay', type: { object: { elements: [el('kind', true, { ref: { definition: 'def_k' } }), el('number', true), el('iban', false), el('way', false), el('list', false, { array: { items: { builtin: 'string' } } })] } } }, { id: 'def_k', type: { builtin: 'string' }, constraints: [{ kind: 'enum', value: ['card', 'iban'] }] }] }, null, 2) + '\n';
  const project = openProject([{ path: 'p.udm.json', text: TEXT }]);
  const make = (...steps: ((e: SchemaEditor) => Change)[]) => { let p = project, text = TEXT; for (const s of steps) { const c = s(new SchemaEditor(p, 'p.udm.json')); if ('refused' in c) throw new Error(c.refused); text = c.edit.text; p = withText(p, 'p.udm.json', text); } return { text, project: p, doc: JSON.parse(text) as UdmDocument, object: ((JSON.parse(text) as UdmDocument).definitions[0].type as { object: ObjectType }).object }; };
  const only = (v: string, field: string) => (e: SchemaEditor) => e.setCases(`el_${field}`, 'el_kind', ['card', 'iban'], ['card', 'iban'].map(x => ({ there: x === v ? 'required' : 'no' })), 'optional', true);
  test('a rule is made, a field that was always required is not any more, and without the rule the format is the old one', () => {
    const r = make(only('card', 'number'), only('iban', 'iban'));
    expect(r.object.composition).toEqual([{ kind: 'when', by: 'el_kind', only: ['el_number', 'el_iban'], cases: [{ values: ['card'], elements: ['el_number'], required: ['el_number'] }, { values: ['iban'], elements: ['el_iban'], required: ['el_iban'] }] }]);
    expect([r.doc.udmVersion, r.object.elements[1].required]).toEqual(['0.2', false]);
    expect(checkSchema(r.project, 'p.udm.json')).toEqual([]);
    expect(rulesFor(r.object, 'el_number')).toEqual(['only there if kind is card, and then required']);
    expect(['number', 'kind', 'way'].map(n => ruleMark(r.object, `el_${n}`))).toEqual(['only card *', 'decides', undefined]);
    // Without the limit, the field belongs to its case, and nothing forbids it elsewhere.
    const open = make(e => e.setCases('el_iban', 'el_kind', ['card', 'iban'], [{ there: 'no' }, { there: 'required' }], 'optional'));
    expect([open.object.composition, rulesFor(open.object, 'el_iban'), ruleMark(open.object, 'el_iban')]).toEqual([[{ kind: 'when', by: 'el_kind', cases: [{ values: ['iban'], elements: ['el_iban'], required: ['el_iban'] }] }], ['described if kind is iban, and then required; for other values, it can be there but is not described'], 'for iban *']);
    const none = make(only('iban', 'iban'), e => e.dropCases('el_iban', 'el_kind'));
    expect(none.text).toBe(TEXT);
  });
  test('only simple fields can decide, and not in a circle', () => {
    const r = make(only('card', 'way')), e = new SchemaEditor(r.project, 'p.udm.json');
    expect(e.deciders('el_kind').map(x => x.name)).toEqual(['number', 'iban']);
    expect(e.deciders('el_iban').map(x => x.name)).toEqual(['kind', 'number', 'way']);
    expect(e.decider('el_kind')).toEqual({ builtin: 'string', values: ['card', 'iban'] });
    expect(e.setCases('el_way', 'el_iban', ['x'], [{ there: 'required' }], 'no')).toEqual({ refused: 'Another rule already says when way is there' });
  });
  test('at least one of, and what is left when a field goes', () => {
    const r = make(e => e.setAtLeast('def_p', 0, [['el_iban'], ['el_way']])), e = new SchemaEditor(r.project, 'p.udm.json');
    expect(r.object.composition).toEqual([{ kind: 'anyOf', required: true, options: [['el_iban'], ['el_way']] }]);
    expect(e.setAtLeast('def_p', 0, [['el_iban']])).toHaveProperty('refused');
    const gone = make(() => e.setAtLeast('def_p', 0, []));
    expect(gone.text).toBe(TEXT);
    const removal = e.removal(e.model.item(e.model.own('el_way')!)!) as { edit: { text: string } }, left = (JSON.parse(removal.edit.text) as UdmDocument).definitions[0].type as { object: ObjectType };
    expect([left.object.composition, left.object.elements.find(x => x.id === 'el_iban')!.required]).toEqual([undefined, true]);
  });
  test('one field in a rule: what is written is what is read, and the others stay', () => {
    const base = { kind: 'when' as const, by: 'k', only: ['x'], cases: [{ values: ['a', 'b'], elements: ['x'], required: ['x'] }, { values: ['c'], elements: ['x', 'y'] }] }, there = ['no', 'optional', 'required'] as const;
    for (const other of ['no', 'optional'] as const) for (const a of there) for (const b of there) for (const as of [undefined, 'o1']) for (const limited of [true, false]) {
      const each = [{ there: a, ...a !== 'no' && as && { as } }, { there: b }], r = withField(base, 'z', ['a', 'c'], each, other, limited), named = other === 'no' || a === 'no' || b === 'no';
      expect(inCases(r, 'x', ['a', 'b', 'c'])).toEqual(inCases(base, 'x', ['a', 'b', 'c']));
      if (a !== 'no' || b !== 'no') expect(inCases(r, 'z', ['a', 'c'])).toEqual({ each, other: named ? 'no' : 'optional', only: named && limited });
    }
  });
});
