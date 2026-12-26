import { choicesOf } from '../../src/domain/formats';
import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { toXsd, validXsd } from '../../src/domain/convert/patternXsd';
import { significant, type Conversion } from '../../src/domain/convert/report';
import { parseXml, type Node } from '../../src/domain/convert/xml';
import { namespaceOf } from '../../src/domain/convert/xsd';
import type { Definition, Element, Type, UdmDocument } from '../../src/domain/formats';
import { openProject } from '../../src/domain/project';
import { exampleFiles, root } from './examples';
import { Random } from './random';
import { fits, hasXmllint, randomXmlUdm, randomXsd, xmllint } from './xsdRandom';

const read = (text: string) => importSchema({ files: [{ path: 'x.xsd', bytes: new TextEncoder().encode(text) }], main: 'x.xsd', used: [] });
const write = (definitions: Definition[], more: Partial<UdmDocument> = {}, start?: string, namespace?: string) => exportSchema({ format: 'xsd', doc: { id: 'udm_x', version: '1', definitions, ...more }, start, namespace });
const codes = (c: Conversion<unknown>) => c.notes.map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();
/** Always there if there are fields, so the tests do not repeat them. */
const said = (c: Conversion<unknown>) => codes(c).filter(x => !/ (order|closed)$/.test(x));
const el = (name: string, type: Type = { builtin: 'string' }, more: Partial<Element> = {}): Element => ({ id: `f_${more.role ?? ''}${name}`, name, role: 'element', required: true, nullable: false, type, ...more });
const thing = (...elements: Element[]): Definition => ({ id: 'd', name: 'T', type: { object: { elements } } });
const to = (definition: string): Type => ({ ref: { definition } });
/** What is in the object, in one line. */
const inside = (c: Conversion<string>) => c.result && /<xs:complexType[^>]*>\n([^]*?)\n {4}<\/xs:complexType>/.exec(c.result)?.[1].replace(/\s*\n\s*/g, '').trim();
const valid = (c: Conversion<string>) => { if (hasXmllint && c.result) expect(xmllint(['<a/>'], c.result), c.result).toBeDefined(); return c; };

/** Each field by its way from the start, with what its value has to be in the end. */
function outline(definitions: Definition[], start: Definition) {
  const by = new Map(definitions.map(d => [d.id, d])), out: Record<string, unknown> = {};
  const visit = (at: string, t: Type, open: string[]): unknown => {
    const limits: Record<string, unknown> = {};
    let x = t;
    while ('ref' in x) {
      const d = by.get(x.ref.definition)!;
      if (open.includes(d.id)) return 'again';
      open = [...open, d.id];
      for (const { kind, value: v } of d.constraints ?? []) { const now = limits[kind] as number; limits[kind] = now === undefined ? v : /min/i.test(kind) ? Math.max(now, v as number) : /max|Digits/.test(kind) ? Math.min(now, v as number) : now; }
      x = d.type;
    }
    if ('array' in x) return { list: visit(at, x.array.items, open), min: x.array.minItems ?? 0, max: x.array.maxItems };
    if ('union' in x) return { [x.union.kind]: x.union.options.map(o => [o.name, visit(at, o.type, open)]) };
    if (!('object' in x)) {
      const number = (k: string, round: (n: number) => number) => { if (k in limits && (x as { builtin: string }).builtin === 'integer') limits[k] = round(limits[k] as number); };
      number('minimum', Math.ceil); number('maximum', Math.floor);
      // Of two limits for the same end, the stricter one counts.
      for (const [a, b, low] of [['minimum', 'exclusiveMinimum', true], ['maximum', 'exclusiveMaximum', false]] as const) if (a in limits && b in limits) { const [v, w] = [limits[a] as number, limits[b] as number]; delete limits[(low ? w >= v : w <= v) ? a : b]; }
      // Limits say nothing more where the values are listed.
      if (limits.enum) return { is: x.builtin, enum: (limits.enum as number[]).filter(v => ((x as { builtin: string }).builtin !== 'integer' || Number.isInteger(v)) && !(v < (limits.minimum as number)) && !(v > (limits.maximum as number)) && !(v <= (limits.exclusiveMinimum as number)) && !(v >= (limits.exclusiveMaximum as number)) && !((String(v).split('.')[1] ?? '').length > (limits.fractionDigits as number)) && !(String(v).replace(/^-?0*|\./g, '').length > (limits.totalDigits as number)) && !(String(v).length < (limits.minLength as number)) && !(String(v).length > (limits.maxLength as number)) && new RegExp(`^(?:${(limits.pattern ?? '[^]*') as string})$`).test(String(v))) };
      return { is: x.builtin, ...Object.fromEntries(Object.entries(limits).filter(([k, v]) => k !== 'minLength' || v)), ...typeof limits.pattern === 'string' && { pattern: toXsd(limits.pattern, undefined)?.text } };
    }
    const { elements } = x.object, composition = choicesOf(x.object), name = (id: string) => elements.find(e => e.id === id)!.name, alone = new Set(composition.flatMap(c => c.options.filter(o => o.length === 1).flat()));
    for (const e of elements) {
      const there = e.required || alone.has(e.id) || e.role === 'text', value = visit(`${at}/${e.name}`, e.type, open) as { min?: number };
      // In XML, a list that is not there and an empty one are the same.
      if (!there && value.min === 1) value.min = 0;
      out[`${at}/${e.role}:${e.role === 'text' ? '' : e.name}`] = [there, e.nullable, e.description, e.default, value];
    }
    return { fields: elements.map(e => e.role === 'text' ? '' : e.name).sort(), rules: composition.map(c => [c.required, c.options.map(o => o.map(name))]) };
  };
  out[''] = visit('', to(start.id), []);
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
}

describe('every line of the table', () => {
  test.each<[string, Element[], string, string[]]>([
    ['the types', ['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary', 'any'].map(b => el(b, { builtin: b })), ['string', 'integer', 'decimal', 'double', 'boolean', 'date', 'time', 'dateTime', 'base64Binary', 'anyType'].map((t, i) => `<xs:element name="${['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary', 'any'][i]}" type="xs:${t}"/>`).join(''), []],
    ['optional, null, and a description', [el('a', undefined, { required: false, nullable: true, description: 'a < b' })], '<xs:element name="a" type="xs:string" minOccurs="0" nillable="true"><xs:annotation><xs:documentation>a &lt; b</xs:documentation></xs:annotation></xs:element>', []],
    ['a field that is not for XML', [el('a', undefined, { role: 'property' })], '<xs:element name="a" type="xs:string"/>', ['approximated! role-property']],
    ['a role that is not known', [el('a', undefined, { role: 'header' })], '<xs:element name="a" type="xs:string"/>', ['lost! role']],
    ['attributes', [el('a', undefined, { role: 'attribute' }), el('b', { builtin: 'integer' }, { role: 'attribute', required: false, default: 5 }), el('c', { builtin: 'any' }, { role: 'attribute', required: false })], '<xs:attribute name="a" type="xs:string" use="required"/><xs:attribute name="b" type="xs:integer" default="5"/><xs:attribute name="c" type="xs:anySimpleType"/>', []],
    ['an attribute with null and a default that never counts', [el('a', undefined, { role: 'attribute', nullable: true, default: 'x' })], '<xs:attribute name="a" type="xs:string" use="required"/>', ['lost default', 'lost! null']],
    ['a text with attributes', [el('v', { builtin: 'decimal' }, { role: 'text' }), el('c', undefined, { role: 'attribute' })], '<xs:simpleContent><xs:extension base="xs:decimal"><xs:attribute name="c" type="xs:string" use="required"/></xs:extension></xs:simpleContent>', []],
    ['a text that can be missing', [el('v', { builtin: 'decimal' }, { role: 'text', required: false })], '<xs:simpleContent><xs:extension base="xs:decimal"/></xs:simpleContent>', ['approximated! text-required']],
    ['a text beside elements', [el('v', undefined, { role: 'text' }), el('a')], '<xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence>', ['approximated! mixed']],
    ['the same name twice, in another role', [el('a'), el('a', undefined, { role: 'attribute' })], '<xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence><xs:attribute name="a" type="xs:string" use="required"/>', []],
    ['defaults of elements', [el('a', undefined, { default: 'x' }), el('b', { builtin: 'integer' }, { default: 5 }), el('c', { builtin: 'integer' }, { default: 'x' }), el('d', { builtin: 'any' }, { default: 1 })], '<xs:element name="a" type="xs:string" default="x"/><xs:element name="b" type="xs:integer" default="5"/><xs:element name="c" type="xs:integer"/><xs:element name="d" type="xs:anyType"/>', ['approximated empty-default', 'approximated! empty-default', 'lost default', 'lost default']],
    ['marks', [el('a', undefined, { sensitive: true }), el('b', undefined, { sensitive: false })], '<xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string"/>', ['lost not-sensitive', 'lost! sensitive']],
    ['a list', [el('a', { array: { items: { builtin: 'string' }, minItems: 1 } }), el('b', { array: { items: { builtin: 'string' }, minItems: 2, maxItems: 5 } }), el('c', { array: { items: { builtin: 'string' } } }, { required: false })], '<xs:element name="a" type="xs:string" maxOccurs="unbounded"/><xs:element name="b" type="xs:string" minOccurs="2" maxOccurs="5"/><xs:element name="c" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>', []],
    ['a list that can be left out, but not be empty', [el('a', { array: { items: { builtin: 'string' }, minItems: 2 } }, { required: false })], '<xs:sequence minOccurs="0"><xs:element name="a" type="xs:string" minOccurs="2" maxOccurs="unbounded"/></xs:sequence>', []],
    ['a list of one', [el('a', { array: { items: { builtin: 'string' }, minItems: 1, maxItems: 1 } })], '<xs:element name="a" type="xs:string"/>', ['approximated short-list']],
    ['an empty list, and null', [el('a', { array: { items: { builtin: 'string' } } }, { nullable: true, default: [] })], '<xs:element name="a" type="xs:string" minOccurs="0" maxOccurs="unbounded"/>', ['approximated! empty-list', 'lost default', 'lost! null']],
  ])('%s', (_, fields, text, notes) => {
    const c = valid(write([thing(...fields)])), got = inside(c)!;
    expect([!text.startsWith('<xs:sequence>') ? got.replace(/^<xs:sequence>|<\/xs:sequence>$/g, '') : got, said(c)]).toEqual([text, notes]);
  });
  test.each<[string, Definition[], string]>([
    ['the same name twice', [thing(el('a'), { ...el('a'), id: 'x' })], 'same-name'], ['two texts', [thing(el('a', undefined, { role: 'text' }), el('b', undefined, { role: 'text' }))], 'same-name'],
    ['a name with a space', [thing(el('order id'))], 'name'], ['a list in a list', [thing(el('a', { array: { items: { array: { items: { builtin: 'string' } } } } }))], 'list-in-list'],
    ['an attribute that is a list', [thing(el('a', { array: { items: { builtin: 'string' } } }, { role: 'attribute' }))], 'no-value'], ['an attribute that is an object', [thing(el('a', to('x'), { role: 'attribute' })), { ...thing(), id: 'x', name: 'X' }], 'no-value'],
    ['a type that is not there', [thing(el('a', to('gone')))], 'missing-definition'], ['a type that is not known', [thing(el('a', { builtin: 'money' }))], 'unknown-type'],
    ['a type that is itself', [{ id: 'd', name: 'T', type: to('d') }], 'circle'], ['an object without a name in itself', [thing(el('a', to('x'))), { id: 'x', type: { object: { elements: [el('b', to('x'))] } } }], 'circle'],
    ['two definitions with one name', [thing(), { ...thing(), id: 'e' }], 'same-name'],
  ])('%s is refused', (_, definitions, code) => { const c = write(definitions); expect([c.result, codes(c).filter(x => x.startsWith('blocking'))]).toEqual([undefined, expect.arrayContaining([`blocking ${code}`])]); });
  test('one of several', () => {
    const with_ = (options: string[][], required: boolean, ...fields: Element[]) => { const c = valid(write([{ id: 'd', name: 'T', type: { object: { elements: fields, composition: [{ kind: 'oneOf', required, options }] } } }])); return [inside(c)!.replace(/^<xs:sequence>|<\/xs:sequence>$/g, ''), said(c)]; };
    const e = (n: string, more = '') => `<xs:element name="${n}" type="xs:string"${more}/>`, no = { required: false };
    expect(with_([['f_a'], ['f_b', 'f_c']], true, el('a', undefined, no), el('x'), el('b'), el('c', undefined, no))).toEqual([`<xs:choice>${e('a')}<xs:sequence>${e('b')}${e('c', ' minOccurs="0"')}</xs:sequence></xs:choice>${e('x')}`, []]);
    expect(with_([['f_a'], ['f_b']], false, el('a'), el('b'))).toEqual([`<xs:choice minOccurs="0">${e('a')}${e('b')}</xs:choice>`, []]);
    expect(with_([['f_a'], ['f_b', 'f_c']], true, el('a'), el('b', undefined, no), el('c', undefined, no))[1]).toEqual(['approximated! empty-option']);
    expect(with_([['f_a'], ['f_attributeb']], true, el('a'), el('b', undefined, { role: 'attribute' }))).toEqual([`${e('a', ' minOccurs="0"')}</xs:sequence><xs:attribute name="b" type="xs:string"/>`, ['lost! choice-role']]);
    expect(with_([['f_a'], ['gone']], true, el('a'))).toEqual([e('a', ' minOccurs="0"'), ['lost! composition']]);
  });
  test.each<[string, string, NonNullable<Definition['constraints']>, string, string[]]>([
    ['a text', 'string', [{ kind: 'minLength', value: 1 }, { kind: 'maxLength', value: 5 }, { kind: 'pattern', value: '[A-Z]+' }], 'minLength=1 maxLength=5 pattern=[A-Z]+', []],
    ['values', 'string', [{ kind: 'enum', value: ['a', 'b"<', 5] }], 'enumeration=a enumeration=b&quot;&lt;', ['approximated values']],
    ['numbers', 'decimal', [{ kind: 'minimum', value: 1e-7 }, { kind: 'maximum', value: 1.5e21 }], 'minInclusive=0.0000001 maxInclusive=1500000000000000000000', []],
    ['whole numbers', 'integer', [{ kind: 'minimum', value: 0.5 }, { kind: 'maximum', value: -0 }], 'minInclusive=1', ['approximated rounded', 'lost! contradiction']],
    ['yes or no', 'boolean', [{ kind: 'enum', value: [true] }], 'pattern=true|1', []], ['a date', 'date', [{ kind: 'enum', value: ['2026-02-28', '2026-02-30'] }], 'enumeration=2026-02-28', ['approximated values']],
    ['the length of a date', 'date', [{ kind: 'maxLength', value: 10 }], '', ['lost! length']], ['a limit that does not fit', 'string', [{ kind: 'minimum', value: 1 }, { kind: 'enum', value: [] }, { kind: 'step', value: 1 }], '', ['lost! bad-limit', 'lost! bad-limit', 'lost! unknown-limit']],
    ['digits and exclusive limits', 'decimal', [{ kind: 'exclusiveMinimum', value: 0 }, { kind: 'exclusiveMaximum', value: 99.5 }, { kind: 'fractionDigits', value: 2 }, { kind: 'totalDigits', value: 4 }], 'minExclusive=0 maxExclusive=99.5 fractionDigits=2 totalDigits=4', []],
    ['two limits for one end', 'decimal', [{ kind: 'minimum', value: 1 }, { kind: 'exclusiveMinimum', value: 1 }, { kind: 'exclusiveMaximum', value: 9 }, { kind: 'maximum', value: 5 }], 'minExclusive=1 maxInclusive=5', ['lost looser-limit', 'lost looser-limit']],
    ['more than, for whole numbers', 'integer', [{ kind: 'exclusiveMinimum', value: 0.5 }], 'minExclusive=0', ['approximated rounded']], ['a format', 'string', [{ kind: 'format', value: 'uuid' }], '', ['lost format']],
    ['one that is there twice', 'string', [{ kind: 'maxLength', value: 1 }, { kind: 'maxLength', value: 2 }], 'maxLength=1', ['lost! second-limit']],
  ])('limits: %s', (_, builtin, constraints, facets, notes) => {
    const c = valid(write([{ id: 'v', name: 'V', type: { builtin }, constraints }]));
    expect([[...c.result!.matchAll(/<xs:(\w+) value="([^"]*)"/g)].map(m => `${m[1]}=${m[2]}`).join(' '), said(c)]).toEqual([facets, ['approximated no-element', ...notes]]);
  });
  test('limits on limits are never looser than XSD allows', () => {
    const c = valid(write([thing(el('a', to('b'))), { id: 'b', type: to('v'), constraints: [{ kind: 'maximum', value: 9 }, { kind: 'minimum', value: 2 }] }, { id: 'v', name: 'V', type: { builtin: 'integer' }, constraints: [{ kind: 'maximum', value: 5 }] }]));
    expect(inside(c)).toContain('<xs:restriction base="V"><xs:minInclusive value="2"/></xs:restriction>');
  });
});

describe('the file', () => {
  const one = [thing(el('a', to('n')), el('self', to('d'), { required: false })), { id: 'n', name: 'order type', type: { object: { elements: [el('x')] } } }];
  test('elements are what a message can start with; the others are types', () => {
    const c = valid(write(one));
    expect([...c.result!.matchAll(/^ {2}<xs:(\w+) name="([^"]*)"/gm)].map(m => `${m[1]} ${m[2]}`)).toEqual(['element T', 'complexType T', 'complexType order_type']);
    expect(said(c)).toEqual(['approximated renamed']);
    expect([...valid(write(one, {}, 'n')).result!.matchAll(/^ {2}<xs:(\w+) name="([^"]*)"/gm)].map(m => `${m[1]} ${m[2]}`)).toEqual(['element order_type']);
    // As an element, the name is in the messages.
    expect(said(write(one, {}, 'n'))).toEqual(['approximated! renamed']);
  });
  test('definitions that XSD has no type for', () => {
    const list: Definition = { id: 'l', name: 'L', type: { array: { items: to('n') } } }, c = valid(write([thing(el('a', to('l'), { required: false }), el('b', to('any'))), list, one[1], { id: 'any', name: 'Any', type: { builtin: 'any' } }]));
    expect(said(c)).toEqual(['approximated in-place', 'approximated in-place', 'approximated renamed']);
    expect(said(valid(write([list, one[1]])))).toEqual(['approximated no-element', 'approximated renamed', 'lost! list-alone']);
    expect(codes(write([list, one[1]], {}, 'l'))).toEqual(['blocking list-alone']);
    expect(said(valid(write([{ id: 'a', name: 'A', type: to('d') }, thing(el('x')), { id: 'b', name: 'B', type: to('t') }, { id: 't', name: 'Text', type: { object: { elements: [el('v', to('v'), { role: 'text' })] } } }, { id: 'v', type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: 3 }] }, { id: 'gone', type: { builtin: 'string' } }])))).toEqual(['approximated added-type', 'lost not-used']);
  });
  test('definitions that only use each other are types', () => { expect(said(valid(write([thing(el('a', to('b'))), { id: 'b', name: 'B', type: { object: { elements: [el('b', to('d'))] } } }])))).toEqual(['approximated no-element']); });
  test('the namespace is for all elements', () => {
    const c = valid(write(one, {}, undefined, ' urn:a&b '));
    expect(c.result).toContain('xmlns:tns="urn:a&amp;b" targetNamespace="urn:a&amp;b" elementFormDefault="qualified"'); expect(c.result).toContain('type="tns:order_type"');
    expect(namespaceOf(c.result!)).toBe('urn:a&b');
    if (hasXmllint) expect(xmllint(['<T xmlns="urn:a&amp;b"><a><x/></a></T>', '<T><a><x/></a></T>'], c.result)).toEqual([true, false]);
    for (const n of ['a b', 'http://www.w3.org/2001/XMLSchema', '\u0001']) expect(codes(write(one, {}, undefined, n)), n).toEqual(['blocking namespace']);
  });
  test('it says that it is generated, whatever the schema is called', () => {
    const c = valid(write([thing()], { name: 'a -->--- <b> \u0001' }));
    expect(c.result!.split('\n')[1]).toBe('<!-- Generated from "a - ->- - - <b> " 1. Not the original contract. -->');
    expect(() => parseXml(c.result!)).not.toThrow();
  });
  test('what nobody has thought of is reported', () => { expect(said(write([thing({ ...el('a'), nonsense: 1 } as Element)]))).toEqual(['lost! not-understood']); });
  test('objects that are too deep are refused', () => {
    const all: Definition[] = Array.from({ length: 250 }, (_, i) => ({ id: `d${i}`, ...i === 0 && { name: 'T' }, type: i === 249 ? { builtin: 'string' } : { object: { elements: [el('a', to(`d${i + 1}`))] } } }));
    expect(codes(write(all))).toContain('blocking too-deep');
  });
});

describe('patterns', () => {
  test.each([['[A-Z]{3}', '[A-Z]{3}'], ['^[A-Z]+$', '[A-Z]+'], ['\\d+', '[0-9]+'], ['[\\d-]+?', '[0-9\\-]+'], ['(?:a|b)c', '(a|b)c'], ['a.b', 'a[^\\n\\r\u2028\u2029]b'], ['\\$\\^\\/', '$\\^/'], ['[\\s\\S]*x', '[\\s\\S]*x'], ['\\u0041\\x42\\u{43}', 'ABC'], ['\\p{Lu}', '\\p{Lu}'], ['\\W', '[^A-Za-z0-9_]'], ['[[\\]^]', '[\\[\\]\\^]']])('%s from JSON becomes %s', (p, want) => { expect(toXsd(p, 'json')).toEqual({ text: want, differs: false }); });
  test.each(['a(?=b)', '\\bx', '(a)\\1', 'x|^a', '[\\D]', '(?<n>a)', '\\p{Script=Greek}', '[]', '(', '\\f'])('%s is not certain', p => { expect(toXsd(p, 'json')).toBeUndefined(); });
  test('one from XSD stays as it is', () => {
    for (const p of ['\\i\\c*', '[a-z-[aeiou]]', '\\p{IsGreek}\\d', 'a^$', '[A-Z]{2}|[0-9]{2,}']) expect(toXsd(p, 'xsd')).toEqual({ text: p, differs: false });
    expect([toXsd('US\\$', 'xsd')?.text, toXsd('(?:a)', 'xsd'), toXsd('a{3,2}', 'xsd'), toXsd('[z-a]', 'xsd')]).toEqual(['US$', undefined, undefined, undefined]);
  });
  test('of an own schema, signs with two meanings are named', () => { expect([toXsd('[A-Z]{2}', undefined), toXsd('^\\d+$', undefined), toXsd('\\i\\c*', undefined)]).toEqual([{ text: '[A-Z]{2}', differs: false }, { text: '\\d+', differs: true }, { text: '\\i\\c*', differs: false }]); });
  // xmllint makes mistakes when signs beside each other have characters in common: it says that "-" does not fit
  // "[^a]*[^b]". So it only judges what single signs mean. For the rest, the result is
  // read as JavaScript again: written this way, it means the same in both.
  test('random ones mean the same', () => {
    const r = new Random(3), atoms = ['a', 'B', '7', '-', '\\d', '\\D', '\\w', '\\W', '\\s', '\\S', '.', '[a-c]', '[^a-c]', '[\\d_-]', '[^\\w ]', '\\.', '\\+', '\\u00e9', '[\\]\\\\^]'], some = (all: string[]) => r.chance(0.4) ? r.one(all) : '';
    const make = (d: number): string => Array.from({ length: 1 + r.below(3) }, () => (d < 2 && r.chance(0.3) ? `(?:${make(d + 1)}|${make(d + 1)})` : r.one(atoms)) + some(['*', '+', '?', '*?', '+?', '{2}', '{1,3}', '{2,}?'])).join('');
    const texts = ['', 'a', 'B', 'aB', '7', '77', '-', '_', 'a7-', '.', '+', 'é', 'é7', '٣', ' ', 'a b', 'abc', '\\', ']', '^', 'zz', 'a.b', '\u00a0', '7 7', 'c-c-c'], attr = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;'), whole = (p: string) => new RegExp(`^(?:${p})$`, 'u');
    for (let i = 0; i < 1000; i++) { const p = make(0), x = toXsd(p, 'json'); expect(x, p).toBeDefined(); for (const t of texts) expect(whole(x!.text).test(t), `${p} ${x!.text} ${JSON.stringify(t)}`).toBe(whole(p).test(t)); }
    if (!hasXmllint) return;
    const all = atoms.flatMap(a => ['', '*', '+', '?', '*?', '{2}'].map(t => a + t)), xsd = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">${all.map((p, i) => `<xs:element name="p${i}"><xs:simpleType><xs:restriction base="xs:string"><xs:pattern value="${attr(toXsd(p, 'json')!.text)}"/></xs:restriction></xs:simpleType></xs:element>`).join('')}</xs:schema>`;
    const theirs = xmllint(all.flatMap((_, i) => texts.map(t => `<p${i}>${attr(t)}</p${i}>`)), xsd)!;
    expect(theirs).toBeDefined();
    all.forEach((p, i) => texts.forEach((t, k) => expect(theirs[i * texts.length + k], `${p} ${JSON.stringify(t)}`).toBe(whole(p).test(t))));
  });
  test('the rules of XSD', () => { expect(['a', '', 'a|', '(a|b)*', '[a-z]', '[-a]', '[a-]', '\\-', 'x{2}', 'x{0,}'].filter(p => !validXsd(p))).toEqual([]); expect(['*', 'a**', '(', ')', '[', '[]', '{', 'a{', ']', '\\q', '\\$', '(?:a)', '\\p{X}', '\u0001'].filter(validXsd)).toEqual([]); });
});

describe('round trips', () => {
  const root_ = (all: Definition[]) => all.find(d => d.name === 'Root')!;
  // One test for each, because xmllint is started for each: together, they can take long when the computer is busy.
  const all = openProject(exampleFiles()).schemas.flatMap(({ doc }) => doc.definitions.filter(d => d.name && 'object' in d.type).map(d => [`${doc.id} ${d.name}`, doc, d] as const));
  test('there are enough example schemas', () => expect(all.length).toBeGreaterThan(20));
  test.each(all)('%s can be exported, is valid, and is the same when it is read again', async (_, doc, d) => {
    const before = JSON.stringify(doc), out = exportSchema({ format: 'xsd', doc, start: d.id });
    expect(JSON.stringify(doc)).toBe(before);
    expect(out.result, `${doc.id} ${d.name} ${JSON.stringify(out.notes.filter(n => n.outcome === 'blocking'))}`).toBeDefined();
    valid(out);
    const { result } = (await read(out.result!)).conversion, a = outline(doc.definitions, d), b = outline(result!, result!.find(x => x.name === d.name)!);
    // Fields that are not for XML become elements, and that is said for each one.
    const keys = (o: Record<string, unknown>) => Object.keys(o).map(k => k.replace('/property:', '/element:')).sort();
    expect(keys(b), `${doc.id} ${d.name}`).toEqual(keys(a));
    if (!significant(out).some(n => !['order', 'closed', 'role-property', 'sensitive'].includes(n.code)) && !out.notes.some(n => n.code === 'default')) for (const [k, v] of Object.entries(a)) expect(b[k.replace('/property:', '/element:')], `${doc.id} ${d.name} ${k}`).toEqual(v);
  });
  test.skipIf(!hasXmllint)('the example messages fit the files that are made from the hand-made schemas, and from the originals', async () => {
    for (const [file, udm, start] of [['source', 'order-batch', 'GlobalOrderBatch'], ['target', 'dispatch-manifest', 'LogisticsDispatchManifest']]) {
      const original = fs.readFileSync(`${root}/complex_example/${file}.xsd`, 'utf8'), message = fs.readFileSync(`${root}/complex_example/${file}.xml`, 'utf8'), hand = JSON.parse(fs.readFileSync(`${root}/complex_example/${udm}.udm.json`, 'utf8')) as UdmDocument;
      for (const definitions of [hand.definitions, (await read(original)).conversion.result!]) {
        const out = write(definitions, { source: { format: 'xsd', main: 'x' } }, definitions.find(d => d.name === start)!.id, namespaceOf(original));
        expect(xmllint([message, message.replace(/<(\w+)>[^<]*<\/\1>/, '<other/>')], out.result), file).toEqual([true, false]);
      }
    }
  });
  const from = Number(process.env.XSD_FROM ?? 0), count = Number(process.env.XSD_COUNT ?? 200), other = (c: Conversion<unknown>) => significant(c).some(n => !['order', 'closed'].includes(n.code));
  test.skipIf(!hasXmllint)('random XSD to UDM and back: xmllint judges messages in the same way, unless a note says otherwise', async () => {
    let exact = 0;
    for (let i = from; i < from + count; i++) {
      const { text, message } = randomXsd(new Random(i)), messages = Array.from({ length: 25 }, message), before = xmllint(messages.map(m => m.text), text), a = before && await read(text);
      if (!before || !a?.conversion.result) continue;
      const out = write(a.conversion.result, { source: { format: 'xsd', main: 'x' } }, root_(a.conversion.result).id), where = `${i} ${text}\n${out.result}\n${codes(a.conversion).join()}\n${codes(out).join()}`, after = xmllint(messages.map(m => m.text), out.result!);
      expect(after, where).toBeDefined();
      if (other(a.conversion) || other(out)) continue;
      exact++;
      messages.forEach((m, k) => { if (m.ordered || after![k]) expect(after![k], `${where}\n${m.text}`).toBe(before[k]); });
    }
    if (!process.env.XSD_COUNT) expect(exact).toBeGreaterThan(40);
  }, 60_000);
  test.skipIf(!hasXmllint)('random UDM to XSD: the file is valid, accepts what the schema accepts, and is the same when it is read again', async () => {
    let exact = 0, good = 0;
    for (let i = from; i < from + count; i++) {
      const { definitions, message } = randomXmlUdm(new Random(i)), out = write(definitions, {}, definitions[0].id), messages = Array.from({ length: 25 }, message), where = `${i} ${JSON.stringify(definitions)}\n${out.result}\n${codes(out).join()}`, after = xmllint(messages, out.result!);
      expect(after, where).toBeDefined();
      if (other(out)) continue;
      exact++;
      messages.forEach((m, k) => { if (after![k]) good++; expect(after![k], `${where}\n${m}`).toBe(fits(definitions, definitions[0].id, parseXml(m).value as Node)); });
      // What an import cannot read back is in its own report.
      const { conversion } = await read(out.result!), { result } = conversion, a = outline(definitions, definitions[0]), b = outline(result!, root_(result!));
      expect(Object.keys(b).sort(), where).toEqual(Object.keys(a).sort());
      if (!other(conversion) && !out.notes.some(n => ['default', 'description', 'short-list'].includes(n.code))) for (const k of Object.keys(a)) expect(b[k], `${where}\n${k}`).toEqual(a[k]);
    }
    if (!process.env.XSD_COUNT) { expect(exact).toBeGreaterThan(20); expect(good).toBeGreaterThan(150); }
  }, 60_000);
});
