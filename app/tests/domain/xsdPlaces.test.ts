import { describe, expect, test } from 'vitest';
import { exportSchema, importSchema } from '../../src/domain/convert/convert';
import { sameBytes } from '../../src/domain/convert/bytes';
import { sha256 } from '../../src/domain/convert/sha256';
import { companionOf } from '../../src/domain/convert/companion';
import { updateOriginal } from '../../src/domain/convert/update';
import { newProblems } from '../../src/domain/convert/xsdRules';
import { pathOf } from '../../src/domain/convert/xsdPaths';
import { referencesChanged, rulesChanged, type XsdPlaces } from '../../src/domain/convert/xsdPlaces';
import { XSD } from '../../src/domain/convert/xsdTypes';
import { hasJava, hasLint, judged } from './judges';
import { bytes, changed, graph, nameOf, one, said, XmlText, xs, xt, type Files } from './xsdFiles';

const kinds = (g: XsdPlaces) => g.unclear.map(u => u.kind).sort(), names = (l: Parameters<typeof nameOf>[0][]) => l.map(nameOf).sort();
/** The uses that lead to something, with the file and the line that they are in. */
const users = (g: XsdPlaces, files: Files, ...at: Parameters<typeof one> extends [unknown, ...infer R] ? R : never) => g.affected(one(g, ...at)).uses.map(u => `${u.file}:${new XmlText(bytes(files[u.file])).line(new XmlText(bytes(files[u.file])).at(u.pointer)!.from)} ${u.how} ${u.written}`).sort();

describe('what a name means', () => {
  test('two namespaces with the same names, and prefixes that mean something else in each file', async () => {
    const files = {
      'main.xsd': `<xs:schema xmlns:xs="${XSD}" xmlns:p="urn:a" xmlns:q="urn:b" xmlns="urn:a" targetNamespace="urn:a">\n<xs:import namespace="urn:b" schemaLocation="b.xsd"/>\n<xs:complexType name="T"/>\n<xs:element name="x" type="p:T"/>\n<xs:element name="y" type="q:T"/>\n<xs:element name="z" type="T"/>\n<xs:element name="w" type="q:T" xmlns:q="urn:a"/>\n</xs:schema>`,
      'b.xsd': `<schema xmlns="${XSD}" xmlns:p="urn:b" targetNamespace="urn:b">\n<complexType name="T"/>\n<element name="x" type="p:T"/>\n<element name="s" type="string"/>\n</schema>`,
    }, g = await graph(files);
    expect(g.uses.map(said)).toEqual(['type p:T → complexType {urn:a}T in main.xsd', 'type q:T → complexType {urn:b}T in b.xsd', 'type T → complexType {urn:a}T in main.xsd', 'type q:T → complexType {urn:a}T in main.xsd', 'type p:T → complexType {urn:b}T in b.xsd', 'type string → built-in']);
    expect(users(g, files, 'complexType', 'T', 'main.xsd')).toEqual(['main.xsd:4 type p:T', 'main.xsd:6 type T', 'main.xsd:7 type q:T']); expect(users(g, files, 'complexType', 'T', 'b.xsd')).toEqual(['b.xsd:3 type p:T', 'main.xsd:5 type q:T']);
    // Only the part after the prefix would be changed.
    const x = new XmlText(bytes(files['main.xsd'])), u = one(g, 'complexType', 'T', 'b.xsd'), use = g.usesOf(u).find(e => e.file === 'main.xsd')!; expect(new TextDecoder().decode(x.write([x.name(x.local(x.word(use.pointer, use.attribute, use.index)!), 'New')]))).toBe(files['main.xsd'].replace('name="y" type="q:T"', 'name="y" type="q:New"'));
  });
  test('one name for each kind of thing: an element, a type, a group and an attribute are not the same', async () => {
    const g = await graph(xt('<xs:element name="N" type="N"/><xs:complexType name="N"><xs:sequence><xs:group ref="N"/><xs:element ref="N" minOccurs="0"/></xs:sequence><xs:attributeGroup ref="N"/><xs:attribute ref="t:N"/></xs:complexType><xs:group name="N"><xs:sequence><xs:element name="N2" type="xs:string"/></xs:sequence></xs:group><xs:attributeGroup name="N"/><xs:attribute name="N" type="xs:string"/>'));
    expect(g.uses.filter(u => u.state === 'known').map(said)).toEqual(['type N → complexType {urn:t}N in a.xsd', 'ref N → group {urn:t}N in a.xsd', 'ref N → element {urn:t}N in a.xsd', 'ref N → attributeGroup {urn:t}N in a.xsd', 'ref t:N → attribute {urn:t}N in a.xsd']);
  });
  test('local elements with the same name are two things', async () => {
    const g = await graph(xt('<xs:complexType name="A"><xs:sequence><xs:element name="id" type="xs:string"/></xs:sequence></xs:complexType><xs:complexType name="B"><xs:sequence><xs:element name="id" type="xs:string"/></xs:sequence></xs:complexType>'));
    const [a, b] = [one(g, 'element', 'id', 'A'), one(g, 'element', 'id', 'B')]; expect(a.id).not.toBe(b.id); expect(g.affected(a).twins).toEqual([]);
  });
  test('the form of local names: with a namespace or without', async () => {
    const f = (attrs: string, own: string) => graph(xs(`<xs:complexType name="T"><xs:sequence><xs:element name="e" type="xs:string" ${own}/></xs:sequence><xs:attribute name="a" type="xs:string"/></xs:complexType>`, `targetNamespace="urn:t" ${attrs}`));
    for (const [attrs, own, uri] of [['', '', ''], ['elementFormDefault="qualified"', '', 'urn:t'], ['', 'form="qualified"', 'urn:t'], ['elementFormDefault="qualified"', 'form="unqualified"', '']]) { const g = await f(attrs, own); expect(one(g, 'element', 'e').name!.uri).toBe(uri); expect(one(g, 'attribute', 'a').name!.uri).toBe(''); }
  });
  test('lists of names, and each word of them', async () => {
    const s = xt('<xs:simpleType name="A"><xs:restriction base="xs:string"/></xs:simpleType><xs:simpleType name="B"><xs:restriction base="A"/></xs:simpleType><xs:simpleType name="U"><xs:union memberTypes="  A\n t:B   xs:int "/></xs:simpleType><xs:simpleType name="L"><xs:list itemType="U"/></xs:simpleType>'), g = await graph(s), x = new XmlText(bytes(s));
    const m = g.uses.filter(u => u.how === 'member'); expect(m.map(u => [said(u), x.slice(x.word(u.pointer, u.attribute, u.index)!)])).toEqual([['member A → simpleType {urn:t}A in a.xsd', 'A'], ['member t:B → simpleType {urn:t}B in a.xsd', 't:B'], ['member xs:int → built-in', 'xs:int']]);
  });
  test('what is not found, is there twice, or has no namespace', async () => {
    const g = await graph({ 'a.xsd': xt('<xs:include schemaLocation="b.xsd"/><xs:element name="m" type="Missing"/><xs:element name="p" type="nobody:T"/><xs:element name="d" type="Twice"/><xs:element name="i" type="xs:notThere"/><xs:complexType name="Twice"/>'), 'b.xsd': xt('<xs:complexType name="Twice"/>') });
    expect(g.uses.map(u => [u.written, u.state])).toEqual([['Missing', 'missing'], ['nobody:T', 'invalid'], ['Twice', 'ambiguous'], ['xs:notThere', 'missing']]);
    expect(kinds(g).filter(k => k === 'reference')).toHaveLength(4);
    // Each of them says something, so that nothing is left out in silence.
    for (const u of g.uses) expect(g.unclear.some(x => x.file === u.file && x.pointer === u.pointer && x.text), u.written).toBe(true);
  });
  test('two groups or two keys with one name: it is not certain which one is meant', async () => {
    const group = '<xs:group name="G"><xs:sequence/></xs:group>', key = '<xs:key name="k"><xs:selector xpath="."/><xs:field xpath="@a"/></xs:key>', g = await graph(xt(`${group}${group}<xs:complexType name="T"><xs:group ref="G"/></xs:complexType><xs:element name="e"><xs:complexType><xs:attribute name="a" type="xs:string"/></xs:complexType>${key}${key}<xs:keyref name="r" refer="k"><xs:selector xpath="."/><xs:field xpath="@a"/></xs:keyref></xs:element>`));
    expect(g.uses.filter(u => u.how === 'ref' || u.how === 'refers').map(u => [u.written, u.state, u.to])).toEqual([['G', 'ambiguous', undefined], ['k', 'ambiguous', undefined]]);
  });
  test('a namespace that a file does not import', async () => { const g = await graph({ 'a.xsd': xs('<xs:include schemaLocation="b.xsd"/><xs:import namespace="urn:c" schemaLocation="c.xsd"/>', 'targetNamespace="urn:t"'), 'b.xsd': xs('<xs:element name="e" type="c:T"/>', 'targetNamespace="urn:t" xmlns:c="urn:c"'), 'c.xsd': xs('<xs:complexType name="T"/>', 'targetNamespace="urn:c"') }); expect(g.uses.map(said)).toEqual(['type c:T → complexType {urn:c}T in c.xsd, not imported']); });
});

describe('several files', () => {
  test('includes that go in a circle, and imports in both ways', async () => {
    const files = { 'a.xsd': xt('<xs:include schemaLocation="d/b.xsd"/><xs:import namespace="urn:o" schemaLocation="o.xsd"/>\n<xs:element name="e" type="B"/>', 'xmlns:o="urn:o"'), 'd/b.xsd': xt('<xs:include schemaLocation="../a.xsd"/>\n<xs:complexType name="B"><xs:sequence>\n<xs:element ref="e" minOccurs="0"/></xs:sequence></xs:complexType>'), 'o.xsd': xs('<xs:import namespace="urn:t" schemaLocation="a.xsd"/>\n<xs:complexType name="O"><xs:sequence>\n<xs:element ref="t:e"/></xs:sequence></xs:complexType>', 'targetNamespace="urn:o" xmlns:t="urn:t"') }, g = await graph(files);
    expect(users(g, files, 'element', 'e')).toEqual(['d/b.xsd:3 ref e', 'o.xsd:3 ref t:e']); expect(kinds(g)).toEqual([]);
  });
  test('a file without a namespace, included by two others, counts for each of them', async () => {
    const files = { 'a.xsd': xt('<xs:include schemaLocation="c.xsd"/><xs:import namespace="urn:o" schemaLocation="o.xsd"/><xs:element name="a" type="C"/>'), 'o.xsd': xs('<xs:include schemaLocation="c.xsd"/><xs:element name="o" type="C"/>', 'targetNamespace="urn:o" xmlns="urn:o"'), 'c.xsd': xs('<xs:complexType name="C"><xs:sequence><xs:element name="n" type="D"/></xs:sequence></xs:complexType><xs:simpleType name="D"><xs:restriction base="xs:string"/></xs:simpleType>') }, g = await graph(files);
    const c = g.declarations.filter(d => d.what === 'complexType'); expect(c.map(nameOf).sort()).toEqual(['complexType {urn:o}C', 'complexType {urn:t}C']); expect(new Set(c.map(d => d.pointer)).size).toBe(1);
    // It is one place in one file, so a change of it is a change for both.
    expect(g.at({ file: 'c.xsd', pointer: c[0].pointer }).map(nameOf).sort()).toEqual(['complexType {urn:o}C', 'complexType {urn:t}C']); expect(g.uses.filter(u => u.written === 'D').map(said).sort()).toEqual(['type D → simpleType {urn:o}D in c.xsd', 'type D → simpleType {urn:t}D in c.xsd']);
  });
  test('a file that is not there is said, with the names that only it can explain', async () => {
    const g = await graph(xt('<xs:include schemaLocation="gone.xsd"/><xs:import namespace="urn:o" schemaLocation="https://example.test/o.xsd"/><xs:element name="e" type="Gone"/><xs:element name="f" type="o:X"/>', 'xmlns:o="urn:o"'));
    expect(kinds(g)).toEqual(['missing-file', 'missing-file', 'reference', 'reference']); expect(g.affected(one(g, 'element', 'e')).unclear.map(u => u.kind)).toContain('missing-file');
  });
  test('"xs:redefine" and other parts of XSD that are not followed', async () => {
    const g = await graph({ 'a.xsd': xt('<xs:redefine schemaLocation="b.xsd"><xs:complexType name="T"><xs:complexContent><xs:extension base="T"/></xs:complexContent></xs:complexType></xs:redefine>'), 'b.xsd': xt('<xs:complexType name="T"/>') }); expect(kinds(g)).toContain('unsupported');
    expect(kinds(await graph(xt('<xs:complexType name="T"><xs:sequence/><xs:assert test="a = b"/></xs:complexType>')))).toContain('condition');
    // Another program can use names in "appinfo". They are only words, so it is a doubt for those names, and for no others.
    const h = await graph(xt('<xs:complexType name="T"><xs:annotation><xs:appinfo><key xmlns="">Price</key></xs:appinfo></xs:annotation><xs:sequence><xs:element name="Price" type="xs:string"/><xs:element name="Other" type="xs:string"/></xs:sequence></xs:complexType>'));
    expect(h.affected(one(h, 'element', 'Price')).unclear.map(u => u.kind)).toEqual(['addition']); expect(h.affected(one(h, 'element', 'Other')).unclear).toEqual([]);
  });
});

describe('types, groups and substitutes', () => {
  const T = xt('<xs:complexType name="Base"><xs:sequence><xs:element name="a" type="S" minOccurs="0"/></xs:sequence></xs:complexType><xs:complexType name="More"><xs:complexContent><xs:extension base="Base"><xs:sequence><xs:group ref="G"/></xs:sequence></xs:extension></xs:complexContent></xs:complexType><xs:complexType name="Less"><xs:complexContent><xs:restriction base="Base"><xs:sequence><xs:element name="a" type="S"/></xs:sequence></xs:restriction></xs:complexContent></xs:complexType><xs:group name="G"><xs:choice><xs:element name="g" type="S"/><xs:element ref="head"/></xs:choice></xs:group><xs:simpleType name="S"><xs:restriction base="xs:string"/></xs:simpleType><xs:element name="head" type="S"/><xs:element name="sub" type="S" substitutionGroup="head"/><xs:element name="start" type="More"/><xs:element name="other" type="Base"/>');
  test('what a change of a shared part reaches', async () => {
    const g = await graph(T), base = g.affected(one(g, 'element', 'a', 'Base'));
    expect(names(base.restated)).toEqual(['element {urn:t}a']); expect(base.restated[0].in!.name!.local).toBe('Less'); expect(names(base.roots)).toEqual(['element {urn:t}other', 'element {urn:t}start']);
    expect(names(g.derived(one(g, 'complexType', 'Base')))).toEqual(['complexType {urn:t}Less', 'complexType {urn:t}More']);
    const s = g.affected(one(g, 'simpleType', 'S')); expect(s.uses.map(u => nameOf(u.from)).sort()).toEqual(['element {urn:t}a', 'element {urn:t}a', 'element {urn:t}g', 'element {urn:t}head', 'element {urn:t}sub']);
    // A type that is made from another one can take its place in a message, with "xsi:type".
    const g1 = g.affected(one(g, 'element', 'g')); expect([names(g1.roots), names(g1.perhaps)]).toEqual([['element {urn:t}start'], ['element {urn:t}other']]);
  });
  test('a substitute can be where its head is', async () => { const g = await graph(T), sub = one(g, 'element', 'sub'); expect(names(g.members(one(g, 'element', 'head')))).toEqual(['element {urn:t}sub']); expect(names(g.affected(sub).roots)).toEqual(['element {urn:t}start', 'element {urn:t}sub']); });
  test('things that contain themselves have an end', async () => {
    const g = await graph(xt('<xs:complexType name="Node"><xs:sequence><xs:element name="next" type="Node" minOccurs="0"/><xs:group ref="G" minOccurs="0"/></xs:sequence></xs:complexType><xs:group name="G"><xs:sequence><xs:element name="in"><xs:complexType><xs:group ref="G" minOccurs="0"/></xs:complexType></xs:element></xs:sequence></xs:group><xs:element name="r" type="Node"/>'));
    expect(names(g.affected(one(g, 'element', 'next')).roots)).toEqual(['element {urn:t}r']); expect(kinds(g)).toEqual([]);
    // These circles are not allowed. They are said, and nothing waits forever.
    const bad = await graph(xt('<xs:group name="A"><xs:sequence><xs:group ref="B"/></xs:sequence></xs:group><xs:group name="B"><xs:sequence><xs:group ref="A"/></xs:sequence></xs:group><xs:complexType name="X"><xs:complexContent><xs:extension base="Y"/></xs:complexContent></xs:complexType><xs:complexType name="Y"><xs:complexContent><xs:extension base="X"/></xs:complexContent></xs:complexType><xs:element name="h" substitutionGroup="k"/><xs:element name="k" substitutionGroup="h"/><xs:simpleType name="S"><xs:restriction base="S"/></xs:simpleType>'));
    expect(kinds(bad)).toContain('circle'); for (const d of bad.declarations) { bad.affected(d); bad.typeOf(d); bad.limitsOf(d); }
  });
  test('"xs:any" can allow it', async () => { const g = await graph(xt('<xs:element name="e" type="xs:string"/><xs:complexType name="T"><xs:sequence><xs:any namespace="##targetNamespace"/><xs:any namespace="##other"/><xs:any/></xs:sequence></xs:complexType>')); expect(g.affected(one(g, 'element', 'e')).wildcards.map(w => w.pointer)).toEqual(['/nodes/1/nodes/0/nodes/0', '/nodes/1/nodes/0/nodes/2']); });
});

// The case for which this was made: another name for a field, and the rule about it is silent from then on.
const ORDERS = xt('<xs:element name="orders"><xs:complexType><xs:sequence>\n<xs:element name="customer" type="Customer" maxOccurs="unbounded"/>\n<xs:element name="order" type="Order" maxOccurs="unbounded"/>\n</xs:sequence></xs:complexType>\n<xs:key name="customerKey"><xs:selector xpath="t:customer"/><xs:field xpath="@id"/></xs:key>\n<xs:unique name="orderNo"><xs:selector xpath=".//t:order"/><xs:field xpath="t:number"/></xs:unique>\n<xs:keyref name="toCustomer" refer="t:customerKey"><xs:selector xpath="t:order | t:nothing"/><xs:field xpath="t:customerId"/></xs:keyref>\n</xs:element>\n<xs:complexType name="Customer"><xs:attribute name="id" type="xs:string"/></xs:complexType>\n<xs:complexType name="Order"><xs:sequence>\n<xs:element name="number" type="xs:string"/>\n<xs:element name="customerId" type="xs:string"/>\n</xs:sequence></xs:complexType>');
const twice = (n: string) => `<orders xmlns="urn:t"><customer id="1"/>${`<order><${n}>7</${n}><customerId>1</customerId></order>`.repeat(2)}</orders>`;

describe('the rules of keys', () => {
  test('what each step means', async () => {
    const g = await graph(ORDERS), n = g.affected(one(g, 'element', 'number')); expect(n.steps.map(s => [s.rule.rule.name!.local, s.path.text, s.step.name?.local, s.step.meaning])).toEqual([['orderNo', 't:number', 'number', { uri: 'urn:t', local: 'number' }]]);
    expect(g.affected(one(g, 'element', 'order')).steps.map(s => s.rule.rule.name!.local)).toEqual(['orderNo', 'toCustomer']); expect(g.affected(one(g, 'attribute', 'id')).steps.map(s => s.path.text)).toEqual(['@id']);
    expect(g.uses.filter(u => u.how === 'refers').map(said)).toEqual(['refers t:customerKey → key {urn:t}customerKey in a.xsd']);
  });
  const LOST = changed(ORDERS, ['name="number"', 'name="orderNumber"']);
  test('another name for the element, and the rule is lost', async () => {
    const before = await graph(ORDERS), lost = rulesChanged(before, await graph(LOST)); expect(lost.map(l => [l.was.rule.name!.local, l.path?.text])).toEqual([['orderNo', 't:number']]);
    // Together with the path, it means the same as before. Nothing is said then.
    const place = one(before, 'element', 'number'), x = new XmlText(bytes(ORDERS)), step = before.affected(place).steps[0], made = x.write([x.value(place.pointer, 'name', 'orderNumber'), x.name(x.local(x.part(step.path.pointer, 'xpath', step.step)!), 'orderNumber')]);
    expect(new TextDecoder().decode(made)).toBe(changed(ORDERS, ['name="number"', 'name="orderNumber"'], ['xpath="t:number"', 'xpath="t:orderNumber"'])); expect(rulesChanged(before, await graph({ 'a.xsd': made }))).toEqual([]);
  });
  test.skipIf(!hasLint && !hasJava)('both validators accept the schema that has lost its rule, and then messages that it does not want', () => {
    const [a, b] = judged([{ files: { 'a.xsd': ORDERS }, messages: [twice('number')] }, { files: { 'a.xsd': LOST }, messages: [twice('orderNumber')] }]);
    for (const [was, now] of [[a.xmllint, b.xmllint], [a.java, b.java]]) if (was && now) { expect(was).toMatchObject({ schema: true, messages: [false] }); expect(now).toMatchObject({ schema: true, messages: [true] }); }
  });
  test('every other way to lose a rule', async () => {
    const before = await graph(ORDERS);
    for (const [what, ...c] of [['the attribute', ['name="id"', 'name="nr"']], ['a namespace', ['elementFormDefault="qualified"', '']], ['the prefix', ['xmlns:t="urn:t"', 'xmlns:t="urn:x"']], ['the type', ['name="order" type="Order"', 'name="order" type="Customer"']], ['the rule itself', ['<xs:unique name="orderNo"><xs:selector xpath=".//t:order"/><xs:field xpath="t:number"/></xs:unique>', '']], ['a key with another name', ['<xs:key name="customerKey"', '<xs:key name="other"']]] as [string, ...[string, string][]][]) { const after = await graph(changed(ORDERS, ...c)); expect(rulesChanged(before, after).length + referencesChanged(before, after).length, what).toBeGreaterThan(0); }
    expect(rulesChanged(before, await graph(ORDERS.replaceAll('\n', '\n\n')))).toEqual([]);
  });
  test('two elements for one step: another name for one of them would lose half of the rule', async () => {
    const g = await graph(xt('<xs:element name="r"><xs:complexType><xs:sequence><xs:element name="a"><xs:complexType><xs:attribute name="k" type="xs:string"/></xs:complexType></xs:element><xs:element name="b"><xs:complexType><xs:attribute name="k" type="xs:string"/></xs:complexType></xs:element></xs:sequence></xs:complexType><xs:unique name="u"><xs:selector xpath="*"/><xs:field xpath="@k"/></xs:unique></xs:element>'));
    const [k] = g.declarations.filter(d => d.what === 'attribute'); expect(names(g.affected(k).steps[0].others)).toEqual(['attribute {}k']);
  });
  test('what cannot be said for certain', async () => {
    const f = async (inner: string, path: string, field = '@k') => { const g = await graph(xt(`<xs:element name="r"><xs:complexType><xs:sequence>${inner}</xs:sequence></xs:complexType><xs:unique name="u"><xs:selector xpath="${path}"/><xs:field xpath="${field}"/></xs:unique></xs:element>`)); return { g, c: g.constraints[0] }; }, e = '<xs:element name="e"><xs:complexType><xs:attribute name="k" type="xs:string"/></xs:complexType></xs:element>';
    expect((await f(e, 't:e')).c.unclear).toEqual([]);
    for (const [inner, path, field] of [[e, 't:e[1]'], [e, '/t:r'], [e, '../t:e'], [e, 't:e', 'string(@k)'], [e, 'nobody:e'], [e, 'e'], [e, 't:gone'], ['<xs:element ref="t:gone"/>', 't:gone']]) { const { g, c } = await f(inner, path, field); expect(c.unclear.length, `${path} ${field}`).toBeGreaterThan(0); expect(kinds(g)).toContain('path'); }
    // It can be an element that no file describes.
    const { c } = await f(`${e}<xs:any processContents="skip"/>`, 't:e | t:x'); expect(c.selector.some(p => p.open)).toBe(true);
  });
  test('the paths that XSD allows, and no others', () => {
    for (const p of ['.', 'a', 'a:b/c', './/a', './/a/b | c', '*', 'p:*', 'child::a', './a/.', ' a / b ']) expect(pathOf(p, false), p).toBeDefined();
    for (const p of ['@a', 'a/@p:b', 'attribute::a', './/@*']) { expect(pathOf(p, true), p).toBeDefined(); expect(pathOf(p, false), p).toBeUndefined(); }
    for (const p of ['', '/', '//a', 'a//b', 'a[1]', '..', 'a/..', 'text()', '@a/b', 'a|', 'a b', 'self::a', '$x', 'a and b']) expect(pathOf(p, true), p).toBeUndefined();
  });
});

describe('the encoding of a file, and the names in it', () => {
  test('ISO 8859-1, "&#x…;" in a name, comments and CDATA', async () => {
    const s = `<?xml version="1.0" encoding="ISO-8859-1"?><!-- <xs:element name="été"/> --><xs:schema xmlns:xs="${XSD}"><xs:element name="r"><xs:complexType><xs:sequence><xs:element name="&#233;t&#xE9;" type="T"/></xs:sequence></xs:complexType><xs:unique name="u"><xs:selector xpath="."/><xs:field xpath="été"/></xs:unique></xs:element><xs:simpleType name="T"><xs:annotation><xs:documentation><![CDATA[type="T"]]></xs:documentation></xs:annotation><xs:restriction base="xs:string"/></xs:simpleType></xs:schema>`, b = Uint8Array.from([...s].map(c => c.charCodeAt(0))), g = await graph({ 'a.xsd': b });
    expect(g.affected(one(g, 'element', 'été')).steps.map(x => x.path.text)).toEqual(['été']); expect(g.affected(one(g, 'simpleType', 'T')).uses.map(u => u.pointer)).toEqual(['/nodes/0/nodes/0/nodes/0/nodes/0']);
    if (hasLint) expect(judged([{ files: { 'a.xsd': b }, messages: ['<r><été>1</été></r>'] }])[0].xmllint).toMatchObject({ schema: true, messages: [true] });
  });
});

describe('the import of an XSD', () => {
  const read = (s: string, chosen?: string[]) => importSchema({ files: [{ path: 'a.xsd', bytes: bytes(s) }], main: 'a.xsd', used: [], ...chosen && { chosen } });
  // XMLType.xsd of the Eclipse Modeling Framework has a type like this. The import failed with "Cannot read properties of undefined (reading 'attrs')".
  const mixed = (own: string, base = '<xs:complexType name="Any" mixed="true"><xs:sequence><xs:any minOccurs="0" maxOccurs="unbounded" processContents="lax"/></xs:sequence></xs:complexType>', how = 'restriction') => xt(`${base}<xs:complexType name="Simple"><xs:simpleContent><xs:${how} base="Any">${own}</xs:${how}></xs:simpleContent></xs:complexType><xs:simpleType name="Fine"><xs:restriction base="xs:string"/></xs:simpleType>`);
  test('a type with only a text, made from one with a mixed text that has no type', async () => {
    for (const s of [mixed(''), mixed('', undefined, 'extension'), mixed('', '<xs:complexType name="Any0" mixed="true"/><xs:complexType name="Any"><xs:complexContent><xs:extension base="Any0"/></xs:complexContent></xs:complexType>')]) {
      const a = await read(s), why = a.conversion.notes.filter(n => n.outcome === 'blocking').map(n => n.text); expect(a.conversion.result).toBeUndefined(); expect(why).toContain('"Any" has no text with a type. A type with only a text can be made from it only with a <simpleType> that says what the text is');
      // The rest of the file can still be taken over.
      const fine = a.choices.find(c => c.label.includes('Fine'))!; expect((await read(s, [fine.key])).conversion.result).toHaveLength(1);
    }
    if (hasJava) expect(judged([{ files: { 'a.xsd': mixed('') } }])[0].java!.schema).toBe(false);
  });
  test('with a <simpleType>, it is allowed', async () => {
    const s = mixed('<xs:simpleType><xs:restriction base="xs:integer"/></xs:simpleType>'); if (hasJava) expect(judged([{ files: { 'a.xsd': s } }])[0].java!.schema).toBe(true);
    const a = await read(s), simple = a.choices.find(c => c.label.includes('Simple'))!, b = await read(s, [simple.key]); expect(b.conversion.notes.filter(n => n.outcome === 'blocking')).toEqual([]); expect(JSON.stringify(b.conversion.result)).toContain('"builtin":"integer"');
  });
  test('damaged files: a reason or a result, and never a crash', async () => {
    const x = new XmlText(bytes(ORDERS)), spans = [...x.spans.elements.values()], all: string[] = [];
    for (const s of spans) { all.push(ORDERS.slice(0, s.from) + ORDERS.slice(s.to), ORDERS.slice(0, s.from) + x.slice(s) + ORDERS.slice(s.from)); for (const a of s.attrs) for (const v of ['', ` ${a.name}=""`, ` ${a.name}="q:x"`, ` ${a.name}="Order"`, ` ${a.name}="-1"`]) all.push(ORDERS.slice(0, a.from).trimEnd() + v + ORDERS.slice(a.to)); }
    let graphs = 0; expect(all.length).toBeGreaterThan(150);
    for (const s of all) {
      const a = await read(s).catch((e: Error) => expect.fail(`${e.stack}\n${s}`)); expect(a.conversion.result ?? a.conversion.notes.some(n => n.outcome === 'blocking'), s).toBeTruthy();
      const g = await graph(s).catch((e: Error) => { expect(e.name, `${e.stack}\n${s}`).not.toMatch(/TypeError|RangeError|ReferenceError/); }); if (g) { graphs++; newProblems(g, g); g.declarations.forEach(d => g.affected(d)); }
    }
    expect(graphs).toBeGreaterThan(100);
  });
  test('an original without changes comes back byte for byte, and only a change of the description is written for one', async () => {
    const b = bytes('\uFEFF' + ORDERS.replaceAll('\n', '\r\n')), a = await importSchema({ files: [{ path: 'a.xsd', bytes: b }], main: 'a.xsd', used: [] }), definitions = a.conversion.result!;
    const doc = { udmVersion: '0.2', id: 'udm_x', version: '1', name: 'X', source: { format: 'xsd', main: 'a.xsd', links: 'l' }, definitions } as Parameters<typeof updateOriginal>[0]['doc'], companion = companionOf(doc, [{ path: 'a.xsd', sha256: sha256(b) }], { links: a.links, definitions, import: { chosen: a.choices.map(c => c.key), reading: a.reading } }), files = [{ path: 'a.xsd', bytes: b }];
    const same = await updateOriginal({ doc, companion, files }); expect(same.files?.map(f => [f.path, sameBytes(f.bytes, b)])).toEqual([['a.xsd', true]]);
    const other = structuredClone(doc); other.definitions[0].description = 'Other'; const u = await updateOriginal({ doc: other, companion, files }); expect(u.rows.map(r => [r.state, r.reasons])).toEqual([['updated', []]]); const [h] = u.files![0].hunks!; expect(u.files![0].hunks).toHaveLength(1); expect(h.now.join('\n')).toContain('<xs:documentation>Other</xs:documentation>');
    expect(exportSchema({ format: 'xsd', doc, start: definitions.find(d => d.name === 'orders')?.id }).result).toBeDefined();
  });
});
