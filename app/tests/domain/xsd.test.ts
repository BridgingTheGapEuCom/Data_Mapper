import { choicesOf } from '../../src/domain/formats';
import fs from 'node:fs';
import { describe, expect, test } from 'vitest';
import { importSchema, type ImportAnswer, type ImportRequest } from '../../src/domain/convert/convert';
import { significant } from '../../src/domain/convert/report';
import { compareVersions } from '../../src/domain/convert/versions';
import { parseXml, type Node } from '../../src/domain/convert/xml';
import { XSD } from '../../src/domain/convert/xsdTypes';
import { importedSchema } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { Definition, Type, UdmDocument } from '../../src/domain/formats';
import { checkSchema } from '../../src/domain/schema';
import { exampleFiles, root } from './examples';
import { openProject } from '../../src/domain/project';
import { Random } from './random';
import { fits, hasXmllint, randomXsd, xmllint } from './xsdRandom';

const bytes = (s: string) => new TextEncoder().encode(s);
const read = (files: string | Record<string, string>, more: Partial<ImportRequest> = {}) => { const all = typeof files === 'string' ? { 's.xsd': files } : files; return importSchema({ files: Object.entries(all).map(([path, s]) => ({ path, bytes: bytes(s) })), main: Object.keys(all)[0], used: [], ...more }); };
const xs = (inner: string, attrs = '') => `<xs:schema xmlns:xs="${XSD}" ${attrs}>${inner}</xs:schema>`;
const codes = (a: ImportAnswer) => a.conversion.notes.map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();
/** All definitions with a name, in words: @ is an attribute, # a text, * required, ? can be null, | a choice. */
function shapes(all: Definition[] = [], named = true): Record<string, string> {
  const by = new Map(all.map(d => [d.id, d])), limits = (d: Definition) => d.constraints?.map(c => ` ${c.kind}=${JSON.stringify(c.value)}`).join('') ?? '';
  const inner = (t: Type): string => {
    if ('ref' in t) { const d = by.get(t.ref.definition)!; return d.name && named ? d.name : inner(d.type) + limits(d); }
    if ('array' in t) return `[${inner(t.array.items)}${t.array.nullableItems ? '?' : ''}]${t.array.minItems ?? 0}-${t.array.maxItems ?? ''}`;
    if ('union' in t) return `<${t.union.kind} ${t.union.options.map(o => `${o.name}: ${inner(o.type)}`).join(', ')}>`;
    if (!('object' in t)) return t.builtin;
    const { elements } = t.object, composition = choicesOf(t.object), name = (id: string) => elements.find(e => e.id === id)!.name;
    return `{${elements.map(e => `${e.role === 'attribute' ? '@' : e.role === 'text' ? '#' : ''}${e.name}${e.required ? '*' : ''}${e.nullable ? '?' : ''}${e.default !== undefined ? `=${JSON.stringify(e.default)}` : ''}: ${inner(e.type)}`).join(', ')}}${composition.map(c => ` ${c.required ? 'one' : 'none or one'} of ${c.options.map(o => o.map(name).join('+')).join(' | ')}`).join('')}`;
  };
  return Object.fromEntries(all.filter(d => d.name).map(d => [d.name, inner(d.type) + limits(d)]));
}

describe('XML', () => {
  const tree = (s: string) => parseXml(s).value as Node;
  test('elements, attributes, texts and namespaces', () => {
    const n = tree('\uFEFF<?xml version="1.0"?>\r\n<!DOCTYPE a [<!ELEMENT a ANY> <!-- ]> --> <!ENTITY b "x>">]>\r\n<a xmlns="urn:a" xmlns:p="urn:p" p:x=\'1 &amp; "2"\' x="a\tb"><!-- no --><p:b>1 &lt; 2 &#65;&#x42;</p:b><![CDATA[<c>]]><d xmlns=""/></a>');
    expect([n.uri, { ...n.attrs }, n.text, n.nodes.map(c => [c.uri, c.local, c.text, c.line, c.pointer])]).toEqual(['urn:a', { '{urn:p}x': '1 & "2"', x: 'a b' }, '1 < 2 AB<c>', [['urn:p', 'b', '1 < 2 AB', 3, '/nodes/0'], ['', 'd', '', 3, '/nodes/1']]]);
  });
  test.each(['', '<a>', '<a></b>', '<a/><b/>', '<a b="1" b="2"/>', '<a b=1/>', '<a b="<"/>', '<a>&x;</a>', '<a>&</a>', '<a>&#0;</a>', '<p:a/>', '<a/>x', 'x<a/>', '<a><!-- -- --></a>', '<a><![CDATA[</a>', '<1/>', '<a b="1"c="2"/>', '<a>]]></a>', '<a xmlns:p="u" xmlns:q="u" p:b="" q:b=""/>', '<!DOCTYPE a [<!ENTITY b "bbb">]><a>&b;</a>', '<a>\u0001</a>', '<a/ >', '</a>'])('%s is refused', s => { expect(() => tree(s)).toThrow(/not valid XML/); });
  test('a very deep file is refused', () => { expect(() => tree('<a>'.repeat(1001))).toThrow(/nested/); });
  test.skipIf(!hasXmllint)('damaged files are judged as xmllint does', () => {
    const good = fs.readFileSync(`${root}/complex_example/target.xml`, 'utf8').slice(0, 1500).replace(/<[^<]*$/, ''), signs = [...'<>/="\'& a:-!?[]', '&amp;', '<!--', '-->', '<a>', '</a>'], files: string[] = [], r = new Random(5);
    const small = ['<a x="1"><b>t</b><!-- c --><c/></a>', '<p:a xmlns:p="u"><p:b y=\'2\'/>&lt;</p:a>', good];
    for (let i = 0; i < 1500; i++) { let s = r.one(small); for (let k = r.below(2); k >= 0; k--) { const at = r.below(s.length); s = s.slice(0, at) + (r.chance(0.6) ? r.one(signs) : '') + s.slice(at + r.below(2)); } files.push(s); }
    const theirs = xmllint(files)!, wrong = files.filter((s, i) => {
      // xmllint also looks at the form of an address, which does not matter here.
      if (/xmlns:?\w*=["'](?!u["'])/.test(s)) return false;
       let ok = true; try { tree(s); } catch { ok = false; } return ok !== theirs[i]; });
    expect(wrong).toEqual([]);
    expect(theirs.filter(Boolean).length).toBeGreaterThan(200);
  });
});

describe('a schema in several files', () => {
  const at = (p: string) => ({ path: p, bytes: new Uint8Array(fs.readFileSync(new URL(`../samples/orders-xsd/${p}`, import.meta.url))) }), files = [at('orders.xsd'), at('lines.xsd'), at('common/types.xsd')];
  test('is looked at as one', async () => {
    const a = await importSchema({ files, main: 'orders.xsd', used: [] });
    expect([a.format, a.choices, a.originals.map(o => o.path), a.unused]).toEqual([{ id: 'xsd', label: 'XSD' }, [{ key: 'element Order', label: 'Order' }, { key: 'type Order', label: 'Order (type)' }, { key: 'type Line', label: 'Line' }, { key: 'type Sku', label: 'Sku' }], ['orders.xsd', 'common/types.xsd', 'lines.xsd'], []]);
    expect(shapes(a.conversion.result)).toEqual({
      Order: 'Order type',
      'Order type': '{@createdBy*: string, @priority=0: int, Number*: string, Date*: date, Customer*: Party, Note?: string, Line*: [Line]1-, Card*: string, Iban*: Iban, Bic: string, Replaces: Order type} none or one of Card | Iban+Bic',
      Line: '{Sku*: Sku, Quantity*: positiveInteger, Price*: {@currency*: string, #value*: decimal}}', Sku: 'string pattern="[A-Z]{3}\\\\d+" maxLength=12',
      Party: '{Id*: string, BirthDate: date, VatNumber: string}', Iban: 'string minLength=22 maxLength=22', int: 'integer minimum=-2147483648 maximum=2147483647', positiveInteger: 'integer minimum=1',
    });
    expect(codes(a)).toEqual(['approximated renamed', 'approximated! abstract', 'lost copied', 'lost copied', 'lost copied', 'lost copied', 'lost! namespaces', 'lost! order', 'lost! order', 'lost! order']);
    const order = a.conversion.result!.find(d => d.name === 'Order type')!.type;
    expect('object' in order && order.object.elements.find(e => e.name === 'Customer')!.description).toBe('Who pays');
    expect(a.conversion.notes.find(n => n.code === 'abstract')).toMatchObject({ external: { file: 'common/types.xsd', line: 8 } });
  });
  test('a file that is missing is named, and blocks only what needs it', async () => {
    const a = await importSchema({ files: [files[0], files[1]], main: 'orders.xsd', used: [] });
    expect(a.needs.map(n => [n.reference, n.found])).toEqual([['common/types.xsd', false], ['lines.xsd', true]]);
    expect(a.conversion.notes.filter(n => n.outcome === 'blocking').map(n => n.text)).toEqual(['The type "Document" of "http://shop.example.test/common" is not in the files. "common/types.xsd" is not among the chosen files. Add it.']);
    const b = await importSchema({ files: [files[0], files[1]], main: 'orders.xsd', used: [], chosen: ['type Line'] });
    expect(Object.keys(shapes(b.conversion.result))).toEqual(['Line', 'Sku', 'positiveInteger']);
  });
  test('the imported file can be used in the project without errors', async () => {
    const a = await importSchema({ files, main: 'orders.xsd', used: [] }), project = openProject(exampleFiles()), c = importedSchema(project, { name: 'Orders', file: 'bmdl-draft/orders.udm.json', format: 'xsd', definitions: a.conversion.result!, links: { links: a.links, definitions: a.conversion.result!, import: { chosen: [] } }, originals: a.originals.map(o => ({ path: o.path, bytes: files.find(f => f.path === o.file)!.bytes })) });
    if ('refused' in c) throw new Error(c.refused);
    const next = withFiles(project, new Map([...c.edit.also!, c.edit].map(f => [f.path, f.text])));
    expect(checkSchema(next, c.edit.path).filter(f => f.severity !== 'info')).toEqual([]);
  });
  test('an address on the internet is never opened: the file with the namespace is used', async () => {
    const main = xs('<xs:import namespace="http://a.test/x#" schemaLocation="http://a.test/x.xsd"/><xs:import namespace="http://www.w3.org/XML/1998/namespace" schemaLocation="http://www.w3.org/2001/xml.xsd"/><xs:element name="R"><xs:complexType><xs:sequence><xs:element ref="x:E"/></xs:sequence><xs:attribute ref="xml:lang"/></xs:complexType></xs:element>', 'xmlns:x="http://a.test/x#"'), other = xs('<xs:element name="E" type="xs:date"/>', 'targetNamespace="http://a.test/x#"');
    const a = await read({ 'main.xsd': main, 'any-name.xsd': other });
    expect([shapes(a.conversion.result), a.needs]).toEqual([{ R: '{@xml:lang: string, E*: date}' }, [{ reference: 'http://a.test/x', from: 'main.xsd', found: true }]]);
    expect(codes(await read({ 'main.xsd': main }))).toContain('blocking missing-definition');
  });
  test('files that lead back to each other are read once', async () => {
    const a = await read({ 'a.xsd': xs('<xs:include schemaLocation="b.xsd"/><xs:complexType name="A"><xs:sequence><xs:element name="b" type="B" minOccurs="0"/></xs:sequence></xs:complexType>'), 'b.xsd': xs('<xs:include schemaLocation="a.xsd"/><xs:complexType name="B"><xs:sequence><xs:element name="a" type="A"/></xs:sequence></xs:complexType>') });
    expect(shapes(a.conversion.result)).toEqual({ A: '{b: B}', B: '{a*: A}' });
  });
  test.each<[string, string | Record<string, string>, string]>([
    ['no XSD', '<definitions xmlns="http://schemas.xmlsoap.org/wsdl/"/>', 'not an XSD'], ['redefine', { 'a.xsd': xs('<xs:redefine schemaLocation="b.xsd"/><xs:element name="A"/>'), 'b.xsd': xs('') }, 'redefine'],
    ['another namespace', { 'a.xsd': xs('<xs:import namespace="urn:x" schemaLocation="b.xsd"/><xs:element name="A"/>'), 'b.xsd': xs('', 'targetNamespace="urn:y"') }, 'urn:y'],
    ['JSON in between', { 'a.xsd': xs('<xs:include schemaLocation="b.xsd"/><xs:element name="A" type="B"/>'), 'b.xsd': '{}' }, 'not XML'],
    ['nothing in it', xs(''), 'nothing in this file'], ['an address on one computer', { 'a.xsd': xs('<xs:include schemaLocation="file:///etc/passwd"/><xs:element name="A" type="B"/>') }, 'address on one computer'],
    ['a type twice', xs('<xs:element name="A" type="B"/><xs:simpleType name="B"/><xs:simpleType name="B"/>'), '2 descriptions'],
  ])('refused: %s', async (_, files, text) => { const a = await read(files); expect([a.conversion.result, a.conversion.notes.filter(n => n.outcome === 'blocking').map(n => n.text).join()]).toEqual([undefined, expect.stringContaining(text)]); });
});

describe('simple values', () => {
  const simple = async (inner: string, more = '') => { const a = await read(xs(`<xs:simpleType name="T">${inner}</xs:simpleType>${more}`)); return [shapes(a.conversion.result).T, codes(a)]; };
  const restrict = (base: string, facets: string) => `<xs:restriction base="${base}">${facets.replace(/(\w+)=(\S+)/g, '<xs:$1 value="$2"/>')}</xs:restriction>`;
  test.each<[string, string, string, string[]]>([
    ['lengths', restrict('xs:string', 'minLength=1 maxLength=5'), 'string minLength=1 maxLength=5', []], ['one length', restrict('xs:string', 'length=3'), 'string minLength=3 maxLength=3', []],
    ['a pattern stays as it is', restrict('xs:string', 'pattern=\\i\\c*'), 'string pattern="\\\\i\\\\c*"', []], ['several patterns are alternatives', restrict('xs:string', 'pattern=a+ pattern=b'), 'string pattern="a+|b"', []],
    ['values', restrict('xs:string', 'enumeration=a enumeration=b enumeration=a'), 'string enum=["a","b"]', []], ['numbers', restrict('xs:integer', 'enumeration=01 enumeration=2'), 'integer enum=[1,2]', []],
    ['limits', restrict('xs:decimal', 'minInclusive=0.5 maxInclusive=9'), 'decimal minimum=0.5 maximum=9', []], ['more than, for whole numbers', restrict('xs:integer', 'minExclusive=0 maxExclusive=10'), 'integer minimum=1 maximum=9', []],
    ['more than, for others', restrict('xs:decimal', 'minExclusive=0'), 'decimal exclusiveMinimum=0', []], ['stricter than the built-in type', restrict('xs:positiveInteger', 'maxInclusive=5'), 'integer minimum=1 maximum=5', []],
    ['digits', restrict('xs:decimal', 'totalDigits=5 fractionDigits=2'), 'decimal totalDigits=5 fractionDigits=2', []], ['spaces', restrict('xs:string', 'whiteSpace=collapse'), 'string', ['lost no-whiteSpace']],
    ['limits of dates', restrict('xs:date', 'minInclusive=2026-01-01'), 'date', ['lost! no-minInclusive']], ['a pattern of a number', restrict('xs:decimal', 'pattern=1.*'), 'decimal', ['lost! no-pattern']],
    ['long numbers', restrict('xs:integer', 'maxInclusive=12345678901234567890'), 'integer maximum=12345678901234567000', ['approximated! number']], ['form of a text', restrict('xs:anyURI', 'maxLength=9'), 'string maxLength=9', ['approximated! built-in']],
    ['a list in a text', '<xs:list itemType="xs:int"/>', 'string', ['approximated! list-in-text']], ['hexadecimal', restrict('xs:hexBinary', 'length=2'), 'binary', ['approximated! built-in', 'lost! no-length']],
    ['lists of values', `<xs:union><xs:simpleType>${restrict('xs:string', 'enumeration=a')}</xs:simpleType><xs:simpleType>${restrict('xs:string', 'enumeration=b')}</xs:simpleType></xs:union>`, 'string enum=["a","b"]', []],
    ['numbers of two kinds', '<xs:union memberTypes="xs:int xs:decimal"/>', 'decimal', ['approximated union']], ['a number or a date', '<xs:union memberTypes="xs:int xs:date"/>', '<anyOf integer: int, date: date>', []],
    ['values that are not valid', restrict('xs:integer', 'enumeration=x enumeration=1'), 'integer enum=[1]', ['lost! no-enumeration']], ['tokens', restrict('xs:token', 'maxLength=3'), 'string maxLength=3', ['approximated built-in']],
    ['an assertion', restrict('xs:integer', '').replace('></', '><xs:assertion test="$value mod 2 = 0"/></'), 'integer', ['lost! no-assertion']],
  ])('%s', async (_, inner, shape, notes) => { expect(await simple(inner)).toEqual([shape, notes]); });
  test('a type from another one has the rules of both', async () => {
    expect(await simple(restrict('B', 'maxLength=5'), `<xs:simpleType name="B">${restrict('xs:string', 'minLength=2 maxLength=9')}</xs:simpleType>`)).toEqual(['string minLength=2 maxLength=5', []]);
    expect(await simple(restrict('B', 'pattern=a.'), `<xs:simpleType name="B">${restrict('xs:string', 'pattern=.b')}</xs:simpleType>`)).toEqual(['B', ['lost! no-pattern']]);
    expect(await simple(restrict('B', ''), `<xs:simpleType name="B">${restrict('xs:string', 'pattern=.b')}</xs:simpleType>`)).toEqual(['B', []]);
    expect((await simple(restrict('B', ''), `<xs:simpleType name="B">${restrict('T', '')}</xs:simpleType>`))[1]).toContain('blocking circle');
    expect((await simple(restrict('xs:integer', 'minInclusive=5 maxInclusive=2')))[1]).toEqual(['blocking contradiction']);
    expect((await simple(restrict('xs:nothing', '')))[1]).toEqual(['blocking missing-definition']);
  });
  test('the limits of a long number are the nearest ones', async () => {
    const a = await read(xs('<xs:element name="E" type="xs:long"/>'));
    expect([shapes(a.conversion.result), codes(a)]).toEqual([{ E: 'long', long: 'integer minimum=-9223372036854776000 maximum=9223372036854776000' }, ['approximated! number']]);
  });
});

describe('what an element contains', () => {
  const el = (n: string, more = '') => `<xs:element name="${n}" type="xs:string" ${more}/>`, seq = (inner: string, more = '') => `<xs:sequence ${more}>${inner}</xs:sequence>`, choice = (inner: string, more = '') => `<xs:choice ${more}>${inner}</xs:choice>`;
  const type = async (inner: string, more = '', attrs = '') => { const a = await read(xs(`<xs:complexType name="T" ${attrs}>${inner}</xs:complexType>${more}`)); return [shapes(a.conversion.result).T?.replaceAll(': string', ''), codes(a).filter(c => c !== 'lost! order' && c !== 'lost copied')]; };
  const any = 'minOccurs="0" maxOccurs="unbounded"', opt = 'minOccurs="0"', many = 'maxOccurs="unbounded"';
  test.each<[string, string, string, string[]]>([
    ['how often', seq(el('a') + el('b', opt) + el('c', many) + el('d', any) + el('e', 'minOccurs="2" maxOccurs="3"') + el('f', 'minOccurs="0" maxOccurs="0"')), '{a*, b, c*: [string]1-, d: [string]0-, e*: [string]2-3}'.replaceAll('[string]', '[string]'), []],
    ['without an order', '<xs:all><xs:element name="a" type="xs:string"/><xs:element name="b" type="xs:string" minOccurs="0"/></xs:all>', '{a*, b}', []],
    ['a choice', choice(el('a') + el('b')), '{a*, b*} one of a | b', []], ['an optional choice', choice(el('a') + el('b'), opt), '{a*, b*} none or one of a | b', []], ['a choice where one can be missing', choice(el('a', opt) + el('b')), '{a, b*} none or one of a | b', []],
    ['a choice of groups', choice(seq(el('a') + el('b', opt)) + el('c')), '{a*, b, c*} one of a+b | c', []], ['a choice in a choice', choice(el('a') + choice(el('b') + el('c'))), '{a*, b*, c*} one of a | b | c', []],
    ['a choice in a group of a choice', choice(el('a') + seq(el('x') + choice(el('b') + el('c')))), '{a*, x*, b, c} one of a | x+b+c', ['approximated! choice-inside']],
    ['two choices', seq(choice(el('a') + el('b')) + el('x') + choice(el('c') + el('d'))), '{a*, b*, x*, c*, d*} one of a | b one of c | d', []],
    ['a choice that repeats', choice(el('a') + el('b'), many), '{a: [string]0-, b: [string]0-}', ['approximated! repeats']], ['a group that repeats', seq(el('a') + el('b', opt), many), '{a*: [string]1-, b: [string]0-}', ['approximated! repeats']],
    ['one element that repeats with its group', seq(el('a'), any), '{a: [string]0-}', []], ['pairs', seq(el('a', 'minOccurs="2" maxOccurs="2"'), 'minOccurs="1" maxOccurs="3"'), '{a*: [string]2-6}', ['approximated! steps']],
    ['together or not at all', seq(seq(el('a') + el('b'), opt)), '{a, b}', ['approximated! together']], ['a group where all can be missing', seq(seq(el('a', opt) + el('b', opt), opt)), '{a, b}', []],
    ['what all alternatives have', choice(seq(el('n') + el('a')) + seq(el('n') + el('b'))), '{n*, a*, b*} one of a | b', []], ['what some have', choice(seq(el('n') + el('a')) + seq(el('n', opt) + el('b')) + el('c')), '{n, a, b, c}', ['approximated! choice']],
    ['several times', seq(el('a') + el('b') + el('a')), '{a*: [string]2-2, b*}', ['approximated several-times']], ['in a choice, and outside', seq(choice(el('a') + el('b')) + el('a')), '{a*: [string]1-2, b}', ['approximated several-times', 'approximated! choice-and-field']],
    ['different types', choice(seq(el('a') + '<xs:element name="v" type="xs:int"/>') + seq(el('b') + '<xs:element name="v" type="xs:date"/>')), '{a, v*: <types integer: int, date: date>, b}', ['approximated! choice']],
    ['anything', seq(el('a') + '<xs:any/>'), '{a*}', ['lost! any']], ['any attribute', '<xs:anyAttribute/>', '{}', ['lost! any-attribute']], ['no type', seq('<xs:element name="a"/>'), '{a*: any}', []], ['nothing', '', '{}', []],
    ['null', seq(el('a', 'nillable="true"') + el('b', `nillable="true" ${many}`)), '{a*?, b*: [string?]1-}', []],
    ['defaults', `${seq('<xs:element name="a" type="xs:int" default="5"/>')}<xs:attribute name="b" type="xs:boolean" default="1"/><xs:attribute name="c" type="xs:int" default="x"/>`, '{@b=true: boolean, @c: int, a*=5: int}', ['approximated! empty-default', 'lost default']],
    ['one value', '<xs:attribute name="v" type="xs:decimal" fixed="2.0"/><xs:attribute name="w" type="xs:string" fixed="x" use="required"/>', '{@v: decimal enum=[2], @w* enum=["x"]}', ['approximated! fixed']],
    ['a text with attributes', '<xs:simpleContent><xs:extension base="xs:decimal"><xs:attribute name="c" type="xs:string"/></xs:extension></xs:simpleContent>', '{@c, #value*: decimal}', []],
  ])('%s', async (_, inner, shape, notes) => { expect(await type(inner)).toEqual([shape, notes]); });
  test('text between elements', async () => { expect(await type(seq(el('a')), '', 'mixed="true"')).toEqual(['{a*, #text}', ['approximated! mixed']]); });
  test('groups and types that it is made from', async () => {
    const base = `<xs:complexType name="B">${seq(el('a'))}<xs:attribute name="x" type="xs:string"/><xs:attribute name="y" type="xs:string"/></xs:complexType>`, from = (kind: string, inner: string, content = 'complexContent') => `<xs:${content}><xs:${kind} base="B">${inner}</xs:${kind}></xs:${content}>`;
    expect(await type(from('extension', `${seq(el('b'))}<xs:attribute name="z" type="xs:string"/>`), base)).toEqual(['{@x, @y, @z, a*, b*}', ['lost! derived']]);
    expect(await type(from('restriction', `${seq(el('a'))}<xs:attribute name="x" type="xs:string" use="required"/><xs:attribute name="y" use="prohibited"/>`), base)).toEqual(['{@x*, a*}', ['lost! derived']]);
    expect(await type(seq(`<xs:group ref="G" ${opt}/>${el('b')}`) + '<xs:attributeGroup ref="H"/>', `<xs:group name="G">${choice(el('g') + el('h'))}</xs:group><xs:attributeGroup name="H"><xs:attribute name="x" type="xs:string"/></xs:attributeGroup>`)).toEqual(['{@x, g*, h*, b*} none or one of g | h', []]);
    expect((await type(from('extension', ''), `<xs:complexType name="B">${from('extension', '').replaceAll('"B"', '"T"')}</xs:complexType>`))[1]).toContain('blocking circle');
    expect((await type(seq('<xs:group ref="G"/>'), '<xs:group name="G"><xs:sequence><xs:group ref="G"/></xs:sequence></xs:group>'))[1]).toEqual(['blocking circle']);
    const money = '<xs:complexType name="B"><xs:simpleContent><xs:extension base="xs:decimal"><xs:attribute name="c" type="xs:string"/></xs:extension></xs:simpleContent></xs:complexType>';
    expect(await type(from('restriction', '<xs:maxInclusive value="9"/>', 'simpleContent'), money)).toEqual(['{@c, #value*: decimal maximum=9}', ['lost! derived']]);
  });
  test('a group that contains itself through the types in it', async () => {
    const inside = (n: string) => `<xs:element name="${n}"><xs:complexType><xs:sequence><xs:group ref="X" minOccurs="0" maxOccurs="2"/></xs:sequence><xs:attribute name="k" type="xs:string"/></xs:complexType></xs:element>`;
    const a = await read(xs(`<xs:element name="E"><xs:complexType><xs:group ref="X"/></xs:complexType></xs:element><xs:element name="F"><xs:complexType><xs:sequence><xs:group ref="X"/>${el('z')}</xs:sequence></xs:complexType></xs:element><xs:group name="X">${choice(inside('and') + inside('or') + el('v'))}</xs:group>`));
    expect(codes(a).filter(c => c.startsWith('blocking'))).toEqual([]);
    // Each type is one definition, however it is reached.
    expect(Object.keys(shapes(a.conversion.result)).sort()).toEqual(['E', 'F', 'and', 'or']);
    expect(shapes(a.conversion.result).E).toContain('and*: and, or*: or, v*');
    expect(a.conversion.notes.filter(n => n.code === 'recursive').map(n => n.significant)).toEqual([false, false]);
    const ids = new Set(a.conversion.result!.map(d => d.id));
    expect([...JSON.stringify(a.conversion.result).matchAll(/"definition":"([^"]*)"/g)].every(m => ids.has(m[1]))).toBe(true);
  });
  test('elements that take the place of another one', async () => {
    const all = '<xs:element name="H" abstract="true" type="xs:string"/><xs:element name="A" substitutionGroup="H"/><xs:element name="B" type="xs:string" substitutionGroup="A"/>';
    expect(await type(seq('<xs:element ref="H"/>'), all)).toEqual(['{A*, B*} one of A | B', ['approximated! substitution']]);
    expect(await type(seq(`<xs:element ref="H" ${any}/>`), all)).toEqual(['{A: [string]0-, B: [string]0-}', ['approximated! repeats', 'approximated! substitution']]);
    expect((await type(seq('<xs:element ref="H"/>'), '<xs:element name="H" abstract="true"/>'))[1]).toEqual(['blocking abstract']);
  });
  test('an alternative can be chosen where the import would have to refuse', async () => {
    const s = xs(`<xs:complexType name="T">${choice(seq(el('a') + el('v')) + seq(el('b') + '<xs:element name="v"><xs:complexType><xs:attribute name="x"/></xs:complexType></xs:element>'))}</xs:complexType>`), a = await read(s), [note] = a.conversion.notes.filter(n => n.outcome === 'blocking');
    expect([note.code, note.alternatives!.options]).toEqual(['several-kinds', ['a, v', 'b, v']]);
    const b = await read(s, { picked: { [note.alternatives!.key]: 0 } });
    expect([shapes(b.conversion.result).T, codes(b).filter(c => c !== 'lost! order')]).toEqual(['{a*: string, v*: string}', ['approximated! one-alternative']]);
  });
  test('the same name in two namespaces', async () => {
    const a = await read({ 'a.xsd': xs('<xs:import namespace="urn:b" schemaLocation="b.xsd"/><xs:complexType name="T"><xs:sequence><xs:element name="v" type="xs:string"/><xs:element ref="b:v"/></xs:sequence></xs:complexType>', 'xmlns:b="urn:b"'), 'b.xsd': xs('<xs:element name="v" type="xs:int"/>', 'targetNamespace="urn:b"') });
    expect([shapes(a.conversion.result).T, codes(a).includes('approximated! same-field')]).toEqual(['{v*: string, v*: int}', true]);
  });
  test('what nobody has thought of is reported', async () => {
    expect((await type(`<xs:attribute name="a" nonsense="1" type="xs:string"/>${''}`))[1]).toEqual(['lost! not-understood']);
    expect((await type('<xs:nonsense/>'))[1]).toEqual(['lost! not-understood']);
    expect(await type('<xs:assert test="@a"/>')).toEqual(['{}', ['lost! not-understood']]);
  });
  test('many alternatives inside each other take no time', async () => {
    let inner = el('x'); for (let i = 0; i < 60; i++) inner = choice(seq(el(`a${i}`) + inner) + el(`b${i}`));
    const from = performance.now(); await type(inner); expect(performance.now() - from).toBeLessThan(2000);
  });
});

describe('the hand-made schemas', () => {
  test.each([['source', 'order-batch'], ['target', 'dispatch-manifest']])('%s.xsd gives the same as %s', async (file, udm) => {
    const a = await read(fs.readFileSync(`${root}/complex_example/${file}.xsd`, 'utf8')), hand = JSON.parse(fs.readFileSync(`${root}/complex_example/${udm}.udm.json`, 'utf8')) as UdmDocument;
    // Known differences: the hand-made one does not keep the only value that an attribute can have, and it was made before UDM knew digits.
    const clean = (s: Record<string, string>) => JSON.parse(JSON.stringify(s).replace('schemaVersion: string enum=[\\"2.4\\"]', 'schemaVersion: string').replaceAll('positiveInteger', 'PositiveInteger').replace(/ (totalDigits|fractionDigits)=\d+/g, '')) as Record<string, string>;
    const [ours, theirs] = [shapes(a.conversion.result), shapes(hand.definitions)].map(clean);
    expect(ours).toEqual(theirs);
  });
  test('the example messages fit', async () => {
    for (const [file, start] of [['source', 'GlobalOrderBatch'], ['target', 'LogisticsDispatchManifest']]) { const { result } = (await read(fs.readFileSync(`${root}/complex_example/${file}.xsd`, 'utf8'))).conversion; expect(fits(result!, result!.find(d => d.name === start)!.id, parseXml(fs.readFileSync(`${root}/complex_example/${file}.xml`, 'utf8')).value as Node), file).toBe(true); }
  });
  test('the same file again keeps every ID', async () => {
    const s = fs.readFileSync(`${root}/complex_example/source.xsd`, 'utf8'), [a, b] = [await read(s), await read(s.replace('<xs:element name="City"', '<xs:element name="District" type="xs:string" minOccurs="0"/><xs:element name="City"'))], c = compareVersions(a.conversion.result!, b.conversion.result!);
    expect([c.gone, c.unclear, c.added.map(x => x.at)]).toEqual([[], [], ['AddressType / District']]);
  });
});

test.skipIf(!hasXmllint)('random schemas: the result accepts what xmllint accepts, and only a note explains a difference', async () => {
  // xmllint has a flaw: it can lose count of a group that repeats, if something in it repeats too and can be empty (number 2554).
  let exact = 0, valid = 0, invalid = 0;
  const COUNT = Number(process.env.XSD_COUNT ?? 250), FROM = Number(process.env.XSD_FROM ?? 0);
  for (let i = FROM; i < FROM + COUNT; i++) {
    const { text, message } = randomXsd(new Random(i)), said = Array.from({ length: 25 }, message), messages = said.map(m => m.text), theirs = xmllint(messages, text);
    if (!theirs) continue;
    const a = await read(text), where = `${i} ${text}`;
    if (!a.conversion.result) { expect(codes(a).filter(c => c.startsWith('blocking')).every(c => c === 'blocking several-kinds'), `${where} ${JSON.stringify(a.conversion.notes)}`).toBe(true); continue; }
    expect(codes(a).filter(c => c.endsWith('not-understood')), where).toEqual([]);
    const start = a.conversion.result.find(d => d.name === 'Root')!.id, ours = messages.map(m => fits(a.conversion.result!, start, parseXml(m).value as Node)), same = !significant(a.conversion).some(n => n.code !== 'order');
    if (same) exact++;
    messages.forEach((m, k) => { if (theirs[k]) valid++; else invalid++; if (theirs[k] || (same && said[k].ordered)) expect(ours[k], `${where}\n${m}\n${codes(a).join()}`).toBe(theirs[k]); });
  }
  if (!process.env.XSD_COUNT) { expect(exact).toBeGreaterThan(60); expect(Math.min(valid, invalid)).toBeGreaterThan(800); }
}, 60_000);
