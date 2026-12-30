import { describe, expect, test } from 'vitest';
import { resolved, undone, type Step } from '../../src/domain/convert/decide';
import { updateOriginal, type Impact } from '../../src/domain/convert/update';
import { parseXml, type Node } from '../../src/domain/convert/xml';
import type { Element, UdmDocument } from '../../src/domain/formats';
import { hasJava, hasLint, judged, type Case } from './judges';
import { Random } from './random';
import { fits, randomShared } from './xsdRandom';
import { bytes, imported, textOf, update, agreed, Udm } from './updating';
import { el, inType, m, r, reasons, run, seq, type, with_, xt } from './xsdFiles';

// Parts of an XSD that several places use. A change of one of them is asked first, with everything that it affects. After
// that, exactly these places are written, UDM gets the same, and both validators see the same messages as before.

type Message = [text: string, before: boolean, after: boolean];
interface Shared { of: string; change: (u: Udm) => void; /** What somebody agrees to: "shared", "name", "key". */ asked: string[]; to: [string, string][]; /** What else is different in UDM then. */ follow?: string[]; uses?: string[]; rules?: string[]; roots?: string[]; messages: Message[]; chosen?: string[] }
const simple = (n: string, base: string, own: string) => type(base, own).replace('<xs:simpleType>', `<xs:simpleType name="${n}">`), complex = (n: string, content: string) => `<xs:complexType name="${n}">${content}</xs:complexType>`;
const from = (n: string, base: string, content: string) => complex(n, `<xs:complexContent><xs:extension base="${base}">${content}</xs:extension></xs:complexContent>`), attr = (n: string, t = 'xs:string', o = '') => `<xs:attribute name="${n}" type="${t}"${o && ` ${o}`}/>`;
const CODE = simple('Code', 'xs:string', '<xs:maxLength value="4"/>'), T = complex('T', seq(el('x'))), G = `<xs:group name="G">${seq(el('x'))}</xs:group>`, AG = `<xs:attributeGroup name="AG">${attr('v')}</xs:attributeGroup>`;
const TWO = r(seq(el('a', 'Code'), el('b', 'Code')), CODE), TYPED = r(seq(el('a', 'T'), el('b', 'T')), T), refer = (o = '') => `<xs:element ref="g"${o && ` ${o}`}/>`;
const REF = r(seq(refer(), `<xs:element name="s"><xs:complexType>${seq(refer('minOccurs="0"'))}</xs:complexType></xs:element>`), el('g'));
const TREE = r(seq(el('n', 'Node')), complex('Node', `${seq(el('sub', 'Node', 'minOccurs="0" maxOccurs="9"'))}${attr('v')}`));
const KEYS = (field = 't:id', content = seq(el('id', 'Id')), more = '') => r(seq(`<xs:element name="i" maxOccurs="9"><xs:complexType>${content}</xs:complexType></xs:element>`, `<xs:element name="u" minOccurs="0" maxOccurs="9"><xs:complexType>${attr('to', 'Id')}</xs:complexType></xs:element>`), simple('Id', 'xs:string', '<xs:maxLength value="3"/>') + more, `<xs:key name="k"><xs:selector xpath="t:i"/><xs:field xpath="${field}"/></xs:key><xs:keyref name="f" refer="t:k"><xs:selector xpath="t:u"/><xs:field xpath="@to"/></xs:keyref>`);

const SHARED: Record<string, Shared> = {
  'a limit of a simple type': { of: TWO, change: u => u.limit('Code', 'maxLength', 2), asked: ['shared'], to: [['value="4"', 'value="2"']], uses: ['element "a" in element "r" has this type', 'element "b" in element "r" has this type'], roots: ['r'], messages: [[m('<a>123</a><b/>'), true, false], [m('<a/><b>123</b>'), true, false], [m('<a>12</a><b>1</b>'), true, true]] },
  'the values of a simple type': { of: r(`${attr('v', 'Kind')}${attr('w', 'Kind')}`, simple('Kind', 'xs:string', '<xs:enumeration value="A"/><xs:enumeration value="B"/>')), change: u => u.limit('Kind', 'enum', ['A', 'C']), asked: ['shared'], to: [['value="B"', 'value="C"']], messages: [[m('', ' v="B"'), true, false], [m('', ' v="A" w="C"'), false, true]] },
  'the type below a simple type': { of: r(seq(el('a', 'Nr'), el('b', 'Nr')), simple('Nr', 'xs:decimal', '<xs:minInclusive value="1"/>')), change: u => { u.named('Nr').type = { builtin: 'integer' }; }, asked: ['shared'], to: [['"xs:decimal"', '"xs:integer"']], messages: [[m('<a>1.5</a><b>1</b>'), true, false], [m('<a>1</a><b>2</b>'), true, true], [m('<a>0</a><b>2</b>'), false, false]] },
  'the name of a simple type': { of: TWO, change: u => { u.named('Code').name = 'Kode'; }, asked: ['shared'], to: [['name="Code"', 'name="Kode"'], ['name="a" type="Code"', 'name="a" type="Kode"'], ['name="b" type="Code"', 'name="b" type="Kode"']], messages: [[m('<a>12345</a><b/>'), false, false], [m('<a>1234</a><b/>'), true, true]] },
  'the name of a type that is used once': { of: r(seq(el('a', 'Code')), CODE), change: u => { u.named('Code').name = 'Kode'; }, asked: ['name'], to: [['name="Code"', 'name="Kode"'], ['type="Code"', 'type="Kode"']], messages: [[m('<a>12345</a>'), false, false], [m('<a>1234</a>'), true, true]] },
  'a limit that a derived type has too': { of: r(seq(el('a', 'Code'), el('b', 'Long')), CODE + simple('Long', 'Code', '<xs:minLength value="1"/>')), change: u => u.limit('Code', 'maxLength', 3), asked: ['shared'], to: [['maxLength value="4"', 'maxLength value="3"']], messages: [[m('<a/><b>1234</b>'), true, false], [m('<a>1234</a><b>1</b>'), true, false], [m('<a>123</a><b>123</b>'), true, true]] },
  'the name of a field of a type': { of: TYPED, change: u => { u.field('T/x').name = 'y'; }, asked: ['shared'], to: [['name="x"', 'name="y"']], messages: [[m('<a><x/></a><b><x/></b>'), true, false], [m('<a><y/></a><b><y/></b>'), false, true]] },
  'how often a field of a type is there': { of: TYPED, change: u => { u.field('T/x').required = false; }, asked: ['shared'], to: [['name="x" type="xs:string"', 'name="x" type="xs:string" minOccurs="0"']], messages: [[m('<a/><b><x/></b>'), false, true], [m('<a><x/></a><b/>'), false, true]] },
  'a list of a shared type that can be left out': { of: r(seq(el('a', 'T'), el('b', 'T')), complex('T', seq(el('x', 'xs:string', 'maxOccurs="9"')))), change: u => { u.field('T/x').required = false; }, asked: ['shared'], to: [['maxOccurs="9"', 'maxOccurs="9" minOccurs="0"']], messages: [[m('<a/><b><x/></b>'), false, true], [m('<a><x/><x/></a><b/>'), false, true]] },
  'the name of a complex type': { of: TYPED, change: u => { u.named('T').name = 'Thing'; }, asked: ['shared'], to: [['name="T"', 'name="Thing"'], ['name="a" type="T"', 'name="a" type="Thing"'], ['name="b" type="T"', 'name="b" type="Thing"']], messages: [[m('<a><x/></a><b><x/></b>'), true, true], [m('<a xsi:type="T"><x/></a><b><x/></b>'), true, false], [m('<a xsi:type="Thing"><x/></a><b><x/></b>'), false, true]] },
  'a field of a base type': { of: xt(`<xs:element name="r" type="E"/>${complex('B', seq(el('x')))}${from('E', 'B', seq(el('y')))}`), change: u => { u.field('B/x').name = 'z'; }, asked: ['shared'], to: [['name="x"', 'name="z"']], follow: ['E / x'], messages: [[m('<x/><y/>'), true, false], [m('<z/><y/>'), false, true]] },
  'a field in the middle of a chain of types': { of: xt(`<xs:element name="r" type="E"/>${complex('B', seq(el('x')))}${from('D', 'B', seq(el('y')))}${from('E', 'D', attr('v'))}`), change: u => { u.field('D/y').nullable = true; }, asked: ['shared'], to: [['name="y" type="xs:string"', 'name="y" type="xs:string" nillable="true"']], follow: ['E / y'], messages: [[m('<x/><y xsi:nil="true"/>'), false, true], [m('<x xsi:nil="true"/><y/>'), false, false]] },
  'an attribute in a group': { of: r(`${seq(`<xs:element name="s"><xs:complexType><xs:attributeGroup ref="AG"/></xs:complexType></xs:element>`)}<xs:attributeGroup ref="AG"/>`, AG), change: u => { u.field('r/v').required = true; }, asked: ['shared'], to: [['type="xs:string"/>', 'type="xs:string" use="required"/>']], follow: ['r / s / v'], uses: ['the type of element "r" has the group', 'the type of element "s" in element "r" has the group'], messages: [[m('<s v="1"/>'), true, false], [m('<s/>', ' v="1"'), true, false], [m('<s v="1"/>', ' v="1"'), true, true]] },
  'a field in a group': { of: r(seq('<xs:group ref="G"/>', `<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>`), G), change: u => { u.field('r/x').name = 'y'; }, asked: ['shared'], to: [['name="x"', 'name="y"']], follow: ['r / s / x'], messages: [[m('<x/><s><x/></s>'), true, false], [m('<y/><s><y/></s>'), false, true], [m('<y/><s><x/></s>'), false, false]] },
  'a group in a group': { of: r(seq('<xs:group ref="H"/>', `<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>`), `${G}<xs:group name="H">${seq('<xs:group ref="G"/>', el('h'))}</xs:group>`), change: u => u.limit('r/x', 'maxLength', 2), asked: ['shared'], to: [['name="x" type="xs:string"/>', `name="x">${type('xs:string', '<xs:maxLength value="2"/>')}</xs:element>`]], follow: ['r / s / x'], messages: [[m('<x>123</x><h/><s><x/></s>'), true, false], [m('<x/><h/><s><x>123</x></s>'), true, false], [m('<x>12</x><h/><s><x/></s>'), true, true]] },
  'the name of a global element': { of: REF, change: u => { u.field('r/g').name = 'h'; }, asked: ['shared'], to: [['<xs:element ref="g"/><xs:element name="s"', '<xs:element ref="h"/><xs:element name="s"'], ['ref="g" minOccurs="0"', 'ref="h" minOccurs="0"'], ['name="g"', 'name="h"']], follow: ['g', 'r / s / g'], roots: ['r', 'g'], messages: [[m('<g/><s><g/></s>'), true, false], [m('<h/><s/>'), false, true], ['<g xmlns="urn:t"/>', true, false], ['<h xmlns="urn:t"/>', false, true]] },
  'a limit of a global element': { of: REF, change: u => u.limit('r/g', 'maxLength', 2), asked: ['shared'], to: [['name="g" type="xs:string"/>', `name="g">${type('xs:string', '<xs:maxLength value="2"/>')}</xs:element>`]], messages: [[m('<g>123</g><s/>'), true, false], [m('<g/><s><g>123</g></s>'), true, false], ['<g xmlns="urn:t">123</g>', true, false], [m('<g>12</g><s/>'), true, true]] },
  'the name of a global attribute': { of: r('<xs:attribute ref="t:g"/>', attr('g')), change: u => { u.field('r/g').name = 'h'; }, asked: ['name'], to: [['ref="t:g"', 'ref="t:h"'], ['name="g"', 'name="h"']], messages: [[m('', ' xmlns:t="urn:t" t:g="1"'), true, false], [m('', ' xmlns:t="urn:t" t:h="1"'), false, true]] },
  'the name of what messages start with': { of: r(seq(el('a'))), change: u => { u.named('r').name = 'root'; }, asked: ['name'], to: [['name="r"', 'name="root"']], roots: ['r'], messages: [[m('<a/>'), true, false], ['<root xmlns="urn:t"><a/></root>', false, true]] },
  'a field of a type that contains itself': { of: TREE, change: u => { u.field('Node/v').name = 'w'; }, asked: ['shared'], to: [['name="v"', 'name="w"']], messages: [[m('<n v="1"><sub v="2"/></n>'), true, false], [m('<n w="1"><sub><sub w="2"/></sub></n>'), false, true]] },
  'the name of a type that contains itself': { of: TREE, change: u => { u.named('Node').name = 'Tree'; }, asked: ['shared'], to: [['name="n" type="Node"', 'name="n" type="Tree"'], ['name="Node"', 'name="Tree"'], ['name="sub" type="Node"', 'name="sub" type="Tree"']], messages: [[m('<n><sub><sub/></sub></n>'), true, true]] },
  'a type that somebody uses who was not imported': { of: xt(`<xs:element name="r" type="T"/><xs:element name="s" type="T"/>${T}`), chosen: ['element r'], change: u => { u.field('T/x').name = 'y'; }, asked: ['shared'], to: [['name="x"', 'name="y"']], roots: ['r', 's (not imported)'], messages: [[m('<x/>'), true, false], ['<s xmlns="urn:t"><x/></s>', true, false], ['<s xmlns="urn:t"><y/></s>', false, true]] },
  'a type in the field of a key and of its references': { of: KEYS(), change: u => u.limit('Id', 'maxLength', 2), asked: ['shared'], to: [['value="3"', 'value="2"']], rules: ['k: It compares this value', 'f: It compares this value'], messages: [[m('<i><id>123</id></i>'), true, false], [m('<i><id>1</id></i><u to="1"/>'), true, true], [m('<i><id>1</id></i><i><id>1</id></i>'), false, false], [m('<i><id>1</id></i><u to="2"/>'), false, false]] },
  'the field of a key, in a shared type': { of: KEYS('t:id', seq(el('id', 'Id'))).replace('<xs:complexType><xs:sequence><xs:element name="id" type="Id"/></xs:sequence></xs:complexType>', '').replace('name="i" maxOccurs="9"></xs:element>', 'name="i" type="I" maxOccurs="9"/><xs:element name="z" type="I" minOccurs="0"/>').replace('</xs:schema>', `${complex('I', seq(el('id', 'Id')))}</xs:schema>`), change: u => { u.field('I/id').name = 'nr'; }, asked: ['shared'], to: [['name="id"', 'name="nr"'], ['xpath="t:id"', 'xpath="t:nr"']], rules: ['k: Its path gets the new name, and finds the same as before'], messages: [[m('<i><id>1</id></i>'), true, false], [m('<i><nr>1</nr></i><u to="1"/>'), false, true], [m('<i><nr>1</nr></i><i><nr>1</nr></i>'), false, false], [m('<i><nr>1</nr></i><u to="2"/>'), false, false]] },
};
const all = Object.entries(SHARED), done = await Promise.all(all.map(async ([, s]) => { const i = (await imported([{ path: 'a.xsd', bytes: bytes(s.of) }], s.chosen ? { chosen: s.chosen } : {}))!; return { i, ...await agreed(i, s.change, true) }; }));
const impactOf = (n: number, k = 0): Impact => done[n].asked[k].options!.find(o => o.impact)!.impact!;

describe('one change for all uses', () => {
  test.each(all.map(([name, s], n) => [name, s, n] as const))('%s', (_, s, n) => {
    const { answer, asked, now, i } = done[n], text = answer.files && textOf(answer.files[0].bytes);
    expect(reasons(answer)).toBe('');
    expect(text).toBe(with_(s.of, s.to));
    expect(asked.map(a => a.options!.find(o => o.impact)!.rule)).toEqual(s.asked);
    const { xsd } = impactOf(n), option = asked[0].options!.find(o => o.impact)!;
    expect(xsd!.length).toBeGreaterThan(0);
    if (s.uses) expect(xsd![0].uses.map(u => `${u.name} ${u.how}`).sort()).toEqual(s.uses.sort());
    if (s.roots) expect(xsd![0].roots.map(x => x.name + (x.shown ? '' : ' (not imported)')).sort()).toEqual(s.roots.sort());
    expect(xsd!.flatMap(x => x.rules.map(y => `${y.name}: ${y.text}`)).sort()).toEqual((s.rules ?? []).sort());
    if (s.follow) expect([...new Set(option.follow.map(f => f.at))].sort()).toEqual(s.follow.sort());
    // Nobody lost an ID, and what was not said is as it was.
    const ids = (d: UdmDocument) => d.definitions.flatMap(x => [x.id, ...'object' in x.type ? x.type.object.elements.map(e => e.id) : []]);
    expect(ids(now.doc)).toEqual(expect.arrayContaining(ids(i.doc)));
  });
  test('the original comes back byte for byte when all of the change is taken back', async () => {
    for (const [n, [name]] of all.entries()) {
      const { now, i } = done[n], id = done[n].asked[0].id, more = done[n].asked[0].options!.find(o => o.impact)!.follow.map(f => f.id);
      const back = undone(now.doc, now.companion, new Set([id, ...more])); expect(back, name).toBeDefined();
      const a = await updateOriginal({ ...now, doc: back! }); expect(reasons(a), name).toBe(''); expect(textOf(a.files![0].bytes), name).toBe(textOf(i.files[0].bytes));
    }
  });
  const said = judged(all.flatMap(([, s], n): Case[] => { const messages = s.messages.map(x => x[0]); return [{ files: { 'a.xsd': s.of }, messages }, { files: { 'a.xsd': done[n].answer.files?.[0].bytes ?? bytes('') }, messages }]; }));
  const wanted = all.flatMap(([name, s]) => [[name, true, s.messages.map(x => x[1])], [name, true, s.messages.map(x => x[2])]]), got = (who: 'java' | 'xmllint') => said.map((x, k) => [all[k >> 1][0], x[who]!.schema, x[who]!.messages]);
  test.skipIf(!hasLint)('xmllint: every file is valid, and the messages fit as they should', () => expect(got('xmllint')).toEqual(wanted));
  test.skipIf(!hasJava)('Java: every file is valid, and the messages fit as they should', () => expect(got('java')).toEqual(wanted));
});

describe('what is said before somebody agrees', () => {
  test('nothing is written, and the question names the places', async () => {
    const a = await run(TWO, u => u.limit('Code', 'maxLength', 2)), [row] = a.rows;
    expect(a.files).toBeUndefined(); expect(row.state).toBe('confirm'); expect(row.reasons[0].text).toContain('"Code" is used in 2 places'); expect(row.options!.map(o => o.choice)).toEqual(['for-all', 'undo']);
    expect(row.options![0].impact!.xsd![0].single).toContain('give that field limits of its own in the schema'); expect(row.options![0].impact!.xsd![0].part).toEqual({ name: 'type "Code"', file: 'a.xsd', line: 1 });
  });
  test('uses that were not imported are said as such, and never count as nobody', async () => {
    const n = all.findIndex(([name]) => name.startsWith('a type that somebody')), i = impactOf(n);
    expect(i.usages.map(u => [u.name, u.why, u.line])).toEqual([['element "s"', 'apart', 1]]); expect(i.xsd![0].uses.map(u => [u.name, u.shown])).toEqual([['element "r"', true], ['element "s"', false]]);
  });
  test('what a new name means for messages and other files', () => {
    const named = (name: string) => impactOf(all.findIndex(([n]) => n === name)).xsd![0].named;
    expect(named('the name of a global element')).toEqual(['Messages that start with "g" do not fit any more', 'Files that were not chosen and use the old name do not work any more']);
    expect(named('the name of a simple type')[0]).toBe('Messages that name the type "Code" with "xsi:type" do not fit any more'); expect(named('a limit of a simple type')).toEqual([]);
  });
  test('types that are made from it are listed, with every step between', () => {
    const [x] = impactOf(all.findIndex(([n]) => n === 'a field in the middle of a chain of types')).xsd!; expect(x.derived.map(d => d.name)).toEqual(['type "E"']); expect(x.roots.map(q => q.name)).toEqual(['r']);
    const [y] = impactOf(all.findIndex(([n]) => n === 'a limit that a derived type has too')).xsd!; expect(y.derived.map(d => d.name)).toEqual(['type "Long"']); expect(y.uses.find(u => u.name.startsWith('element "b"'))?.over).toBe('type "Long"');
  });
  test('a type for messages that name it with "xsi:type" only is no certain use', async () => {
    const of = xt(`<xs:element name="r" type="B"/><xs:element name="s" type="E"/>${complex('B', seq(el('x')))}${from('E', 'B', seq(el('y')))}`), a = await run(of, u => { u.field('E/y').name = 'z'; });
    expect(reasons(a)).toBe(''); const b = await run(of.replace('<xs:element name="s" type="E"/>', '<xs:element name="s"><xs:complexType><xs:sequence><xs:element name="p" type="E"/><xs:element name="q" type="E"/></xs:sequence></xs:complexType></xs:element>'), u => { u.field('E/y').name = 'z'; });
    const [x] = b.rows[0].options![0].impact!.xsd!; expect(x.roots.map(q => q.name)).toEqual(['s']); expect(x.perhaps.map(q => q.name)).toEqual(['r']);
  });
  test('a key: only one of both sides gets the new limit, and this is said', async () => {
    const a = await run(KEYS('t:id', seq(el('id'))), u => u.limit('Id', 'maxLength', 2)); expect(a.files).toBeUndefined(); expect(a.rows[0].options![0].rule).toBe('key');
    expect(a.rows[0].options![0].impact!.xsd!.flatMap(x => x.rules.map(y => y.text)).join(' ')).toContain('Values that only one of both allows can never be the same');
  });
  test('entries of a key can be left out: what refers to them then finds nothing', async () => {
    const of = KEYS(), i = (await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, a = await agreed(i, u => { u.field('r/i').required = false; });
    expect(a.asked[0].options![0].impact!.xsd![0].rules.map(x => `${x.name}: ${x.text}`)).toEqual(['k: It looks for its entries here. If they are left out, a value that refers to one of them finds nothing']);
    const [s] = judged([{ files: { 'a.xsd': a.answer.files![0].bytes }, messages: [m(''), m('<u to="1"/>'), m('<i><id>1</id></i><u to="1"/>')] }]); for (const x of [s.java, s.xmllint]) if (x) expect(x.messages).toEqual([true, false, true]);
  });
  test('"unique": an entry without the value is not compared any more. This is asked, and both validators show it', async () => {
    const of = r(seq(`<xs:element name="i" maxOccurs="9"><xs:complexType>${seq(el('id'))}</xs:complexType></xs:element>`), '', '<xs:unique name="q"><xs:selector xpath="t:i"/><xs:field xpath="t:id"/></xs:unique>'), a = await agreed((await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, u => { u.field('r/i/id').required = false; });
    expect(a.asked[0].options![0].impact!.xsd![0].rules.map(x => x.text)).toEqual(['It does not look at entries without this value. So they are not compared any more']);
    const [s] = judged([{ files: { 'a.xsd': a.answer.files![0].bytes }, messages: [m('<i/><i/>'), m('<i><id>1</id></i><i><id>1</id></i>')] }]); for (const x of [s.java, s.xmllint]) if (x) expect(x.messages).toEqual([true, false]);
  });
});

describe('what nobody can agree to', () => {
  const E = (content: string) => complex('E', `<xs:complexContent><xs:restriction base="B">${content}</xs:restriction></xs:complexContent>`);
  test.each<[string, string, (u: Udm) => void, string, { chosen?: string[] }?]>([
    ['a type that another one restricts', xt(`<xs:element name="r" type="E"/>${complex('B', seq(el('x', 'xs:string', 'minOccurs="0"')))}${E(seq(el('x')))}`), u => { u.field('B/x').name = 'y'; }, 'is restricted by type "E"'],
    ['the same, and the other one was not imported', xt(`<xs:element name="r" type="B"/><xs:element name="s" type="E"/>${complex('B', seq(el('x', 'xs:string', 'minOccurs="0"')))}${E(seq(el('x')))}`), u => { u.field('B/x').name = 'y'; }, 'is restricted by type "E"', { chosen: ['element r'] }],
    ['a base type below a restricted one', xt(`<xs:element name="r" type="E"/>${complex('A', seq(el('a')))}${from('B', 'A', seq(el('x', 'xs:string', 'minOccurs="0"')))}${E(seq(el('a'), el('x')))}`), u => { u.field('A/a').name = 'b'; }, 'estrict'],
    ['a group in a restricted type', xt(`<xs:element name="r" type="E"/><xs:group name="G">${seq(el('x', 'xs:string', 'minOccurs="0"'))}</xs:group>${complex('B', '<xs:group ref="G"/>')}${E(seq(el('x')))}`), u => { u.field('B/x').name = 'y'; }, 'estrict'],
    ['an element that others can take the place of', r(seq(refer()), `${el('g')}<xs:element name="h" type="xs:string" substitutionGroup="g"/>`), u => { u.field('r/g').name = 'k'; }, 'take the place'],
    ['the global part of such an element', r(seq(el('a')), `${el('g')}<xs:element name="h" type="xs:string" substitutionGroup="g"/>`), u => u.limit('g', 'maxLength', 2), 'belongs to elements that can take the place of each other'],
    ['a type of such an element', r(seq(refer()), `${complex('T', seq(el('x')))}<xs:element name="g" type="T"/><xs:element name="h" type="T" substitutionGroup="g"/>`), u => { u.field('T/x').name = 'y'; }, 'take the place'],
    ['a type in a list of values', r(seq(el('a', 'Code'), '<xs:element name="l"><xs:simpleType><xs:list itemType="Kind"/></xs:simpleType></xs:element>'), `${CODE}${simple('Kind', 'xs:string', '<xs:enumeration value="A"/>')}`), u => u.limit('r/l', 'pattern', 'A'), 'list in one text'],
    ['the key field of a shared type as a list', KEYS('t:id', seq(el('id', 'Id'))), u => { const e = u.field('r/i/id'); e.type = u.define({ type: { array: { items: e.type, minItems: 1 } } }); }, 'needs one value here, and not a list'],
    ['the field of a key can be missing', KEYS(), u => { u.field('r/i/id').required = false; }, 'Messages without this would still be refused by the rule "k"'],
    ['the global field of a key can be missing', KEYS('t:g', seq(refer()), el('g', 'Id')), u => { u.field('r/i/g').required = false; }, 'Messages without this would still be refused by the rule "k"'],
    ['the global field of a key as a list', KEYS('t:g', seq(refer()), el('g', 'Id')), u => { const e = u.field('r/i/g'); e.type = u.define({ type: { array: { items: e.type, minItems: 1 } } }); }, 'needs one value here, and not a list'],
    ['the same in a group', KEYS('t:x', '<xs:group ref="G"/>', G), u => { u.field('r/i/x').required = false; }, 'Messages without this would still be refused by the rule "k"'],
    ['another type for a value that keys compare', KEYS(), u => { u.named('Id').type = { builtin: 'integer' }; u.limit('Id', 'maxLength', undefined); }, 'compares this value'],
    ['null for the field of a key', KEYS('t:g', seq(refer()), el('g', 'Id')), u => { u.field('r/i/g').nullable = true; }, 'Its value counts for the rule "k"'],
    ['a name that a derived type has already', xt(`<xs:element name="r" type="E"/>${complex('B', seq(el('x')))}${from('E', 'B', seq(el('y')))}`), u => { u.field('B/x').name = 'y'; }, 'already'],
    ['a name that a group brings to its user', r(seq('<xs:group ref="G"/>', el('y')), G), u => { u.field('r/x').name = 'y'; }, 'already'],
    ['a name that another global element has', r(seq(refer()), el('g') + el('h')), u => { u.field('r/g').name = 'h'; }, 'already'],
    ['a type that would be made from itself', r(seq(el('a', 'Code'), el('b', 'Long')), CODE + simple('Long', 'Code', '<xs:minLength value="1"/>')), u => { u.named('Code').type = u.ref('Long'); }, 'Code'],
    ['a type that would be made from a list of values', r(seq(el('a', 'Code'), el('b', 'Code'), el('l', 'Many')), `${CODE}<xs:simpleType name="Many"><xs:list itemType="xs:string"/></xs:simpleType>`), u => { u.named('Code').type = u.ref('Many'); }, 'This place has a type of its own'],
    ['a note for a program that names the type', r(seq(el('a', 'T'), el('b', 'T')), `${T}<xs:annotation><xs:appinfo>T</xs:appinfo></xs:annotation>`), u => { u.named('T').name = 'U'; }, 'is a note for a program'],
    ['a new limit that a derived type does not allow', r(seq(el('a', 'Code'), el('b', 'Long')), CODE + simple('Long', 'Code', '<xs:minLength value="3"/>')), u => u.limit('Code', 'maxLength', 2), ''],
    ['a default that only another use has', r(seq(el('a', 'Code'), el('b', 'Code', 'default="1234"')), CODE), u => u.limit('Code', 'maxLength', 2), 'default'],
    ['a length for a type where it has no effect', r(seq(el('a', 'Q'), el('b', 'Q')), simple('Q', 'xs:QName', '<xs:pattern value="[a-z]+"/>')), u => u.limit('Q', 'maxLength', 2), 'A length has no effect'],
  ])('%s', async (_, of, change, reason, more) => {
    const { answer } = await agreed((await imported([{ path: 'a.xsd', bytes: bytes(of) }], more))!, change, true), a = answer;
    expect(a.files).toBeUndefined(); expect(reasons(a)).toContain(reason); expect(reasons(a).length).toBeGreaterThan(10); expect(a.rows.some(x => x.state !== 'updated' && !x.options?.some(o => o.impact))).toBe(true);
  });
  test('a missing file: what it could do is not known, so a shared part cannot change either', async () => {
    const a = await run(TWO.replace('<xs:element name="r">', '<xs:import namespace="urn:other" schemaLocation="there.xsd"/><xs:element name="r">'), u => u.limit('Code', 'maxLength', 2)); expect(a.files).toBeUndefined(); expect(reasons(a)).toContain('A part of the schema is missing ("urn:other")');
  });
});

describe('a change for one use only', () => {
  const only = async (of: string, change: (u: Udm) => void) => { const i = (await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, { answer: a, udm } = await update(i, change), row = a.rows[0], option = row.options?.find(o => o.choice === 'only-here'); if (!option) return { a, i, row }; const n = resolved(udm.doc, i.companion, row.id, option as Step)!; return { a, i, row, option, n, b: await updateOriginal({ ...i, ...n }) }; };
  const cases: [string, string, (u: Udm) => void, [string, string][], Message[]][] = [
    ['another name', REF, u => { u.field('r/g').name = 'h'; }, [['<xs:element ref="g"/><xs:element name="s"', '<xs:element name="h" type="xs:string"/><xs:element name="s"']], [[m('<g/><s><g/></s>'), true, false], [m('<h/><s><g/></s>'), false, true], [m('<h/><s><h/></s>'), false, false], ['<g xmlns="urn:t"/>', true, true], ['<h xmlns="urn:t"/>', false, false]]],
    ['a limit', REF, u => u.limit('r/g', 'maxLength', 2), [['<xs:element ref="g"/><xs:element name="s"', `<xs:element name="g">${type('xs:string', '<xs:maxLength value="2"/>')}</xs:element><xs:element name="s"`]], [[m('<g>123</g><s/>'), true, false], [m('<g/><s><g>123</g></s>'), true, true], ['<g xmlns="urn:t">123</g>', true, true]]],
  ];
  test('the reference becomes a part of its own, with the same namespace, and all other uses stay byte for byte', async () => {
    const out = await Promise.all(cases.map(([, of, change]) => only(of, change)));
    out.forEach(({ b, i, n, option }, k) => { expect(reasons(b!), cases[k][0]).toBe(''); expect(textOf(b!.files![0].bytes)).toBe(with_(cases[k][1], cases[k][3])); expect(option!.follow).toEqual([]); expect(option!.notes.join(' ')).toContain('does not refer to the global element "g" any more');
      // Mappings lead to IDs. None is new, and none is gone.
      const ids = (d: UdmDocument) => d.definitions.flatMap(x => 'object' in x.type ? x.type.object.elements.map(e => e.id) : []).sort(); expect(ids(n!.doc)).toEqual(ids(i.doc)); });
    const said = judged(cases.flatMap(([, of, , , ms], k) => { const messages = ms.map(x => x[0]); return [{ files: { 'a.xsd': of }, messages }, { files: { 'a.xsd': out[k].b!.files![0].bytes }, messages }]; }));
    for (const who of ['java', 'xmllint'] as const) if (said[0][who]) expect(said.map(s => [s[who]!.schema, s[who]!.messages])).toEqual(cases.flatMap(c => [[true, c[4].map(x => x[1])], [true, c[4].map(x => x[2])]]));
  });
  test('an element of a file without a namespace for its fields keeps its namespace', async () => {
    const of = REF.replace('elementFormDefault="qualified"', ''), { b } = await only(of, u => u.limit('r/g', 'maxLength', 2)); expect(textOf(b!.files![0].bytes)).toContain('<xs:element name="g" form="qualified">');
    const q = (x: string) => `<t:r xmlns:t="urn:t"><t:g>${x}</t:g><s/></t:r>`, said = judged([{ files: { 'a.xsd': of }, messages: [q('1'), q('123')] }, { files: { 'a.xsd': b!.files![0].bytes }, messages: [q('1'), q('123')] }]);
    for (const who of ['java', 'xmllint'] as const) if (said[0][who]) expect(said.map(s => s[who]!.messages)).toEqual([[true, true], [true, false]]);
  });
  test('a limit for one field with a shared simple type is written there, without a question. The type and its other uses stay', async () => {
    const a = await run(TWO, u => u.limit('r/a', 'maxLength', 2)); expect(reasons(a)).toBe(''); expect(textOf(a.files![0].bytes)).toBe(TWO.replace('name="a" type="Code"/>', `name="a">${type('Code', '<xs:maxLength value="2"/>')}</xs:element>`));
  });
  test.each<[string, string, (u: Udm) => void, string]>([
    ['a field of a shared type', TYPED, u => { u.field('T/x').name = 'y'; }, 'new part with new IDs. Mappings that use it there would still lead to the old one'],
    ['a field of a group', r(seq('<xs:group ref="G"/>', `<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>`), G), u => { u.field('r/x').name = 'y'; }, 'new part with new IDs'],
    ['a global element with fields', r(seq(refer()), `${T}<xs:element name="g" type="T"/>`), u => { u.field('r/g').name = 'h'; }, 'new part with new IDs'],
    ['a global element that a key looks for', KEYS('t:g', seq(refer()), el('g', 'Id')), u => { u.field('r/i/g').name = 'h'; }, 'looks for "g" in all of its places'],
    ['a global element with a type without a name', r(seq(refer(), `<xs:element name="s"><xs:complexType>${seq(refer())}</xs:complexType></xs:element>`), inType('g', 'xs:string', '<xs:maxLength value="4"/>')), u => { u.field('r/g').name = 'h'; }, 'has no name that another place could use'],
  ])('is not offered, and the consequences are said: %s', async (_, of, change, why) => { const { row, option } = await only(of, change); expect(option).toBeUndefined(); expect(row.options!.find(o => o.impact)!.impact!.xsd![0].single).toContain(why); });
});

describe('a decision', () => {
  const start = async () => { const i = (await imported([{ path: 'a.xsd', bytes: bytes(TWO) }]))!; return { i, ...await agreed(i, u => u.limit('Code', 'maxLength', 2), true) }; };
  test('counts only for the change that it was made for', async () => {
    const { now } = await start(), u = new Udm(now.doc); u.limit('Code', 'maxLength', 1); const a = await updateOriginal({ ...now, doc: u.doc }); expect(a.files).toBeUndefined(); expect(a.rows[0].state).toBe('confirm');
  });
  test('says which place it is about, and another original does not get it', async () => {
    const { now } = await start(); expect(now.companion.decisions).toMatchObject([{ choice: 'for-all', rule: 'shared', about: '0#/nodes/1' }]);
    const a = await updateOriginal({ ...now, companion: { ...now.companion, decisions: now.companion.decisions.map(d => ({ ...d as object, about: '0#/nodes/0' })) as typeof now.companion.decisions } }); expect(a.files).toBeUndefined();
  });
  test('two shared parts are asked one after the other, and both are written', async () => {
    const of = r(seq(el('a', 'Code'), el('b', 'Code'), el('c', 'T'), el('d', 'T')), CODE + T), { answer, asked } = await agreed((await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, u => { u.limit('Code', 'maxLength', 2); u.field('T/x').name = 'y'; }, true);
    expect(asked).toHaveLength(2); expect(textOf(answer.files![0].bytes)).toBe(with_(of, [['value="4"', 'value="2"'], ['name="x"', 'name="y"']]));
  });
  test('one field with two places of the original behind it: both are one answer, with everything that follows', async () => {
    const of = r(seq('<xs:group ref="G"/>', `<xs:element name="s"><xs:complexType>${seq('<xs:group ref="G"/>', refer('minOccurs="0"').replaceAll('"g"', '"k"'))}</xs:complexType></xs:element>`), `<xs:group name="G">${seq(refer())}</xs:group>${el('g')}${el('k')}`), { answer, asked, now } = await agreed((await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, u => { u.field('r/g').name = 'h'; u.field('r/g'.replace('g', 'h')).required = false; }, true);
    expect(reasons(answer)).toBe(''); expect(asked).toHaveLength(1); expect(textOf(answer.files![0].bytes)).toBe(with_(of, [['<xs:element ref="g"/>', '<xs:element ref="h" minOccurs="0"/>'], ['name="g"', 'name="h"']]));
    const u = new Udm(now.doc); expect([u.field('r/s/h').required, u.named('h').name]).toEqual([false, 'h']); expect(asked[0].options![0].impact!.xsd!.map(x => x.part.name).sort()).toEqual(['element "g"', 'group "G"']);
  });
  test('two different wishes for one place of the original are a conflict', async () => {
    const of = r(seq('<xs:group ref="G"/>', `<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>`), G), { answer } = await agreed((await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, u => { u.field('r/x').name = 'y'; u.field('r/s/x').name = 'z'; }, true);
    expect(answer.files).toBeUndefined(); expect(reasons(answer)).toContain('Another change of this schema stands against what this one brings with it'); expect(answer.rows.some(x => x.options?.some(o => o.impact))).toBe(false);
  });
});

test('random changes of shared parts in random schemas: UDM and both validators say the same about each message, before and after', async () => {
  const COUNT = Number(process.env.XSD_COUNT ?? 150), FROM = Number(process.env.XSD_FROM ?? 0), kinds: Record<string, [written: number, asked: number, refused: number]> = {}, cases: Case[] = [], wanted: { where: string; before: boolean[]; after: boolean[] }[] = [];
  let left = 0;
  for (let n = FROM; n < FROM + COUNT; n++) {
    const x = new Random(n + 9000), { text, message } = randomShared(x), i = await imported([{ path: 'a.xsd', bytes: bytes(text) }]);
    // Some names meet by chance, and then it is no valid XSD.
    if (!i) { left++; continue; }
    const start = i.doc.definitions.find(d => d.name === 'Root')!.id, said = Array.from({ length: 10 }, message), sees = (doc: UdmDocument, t: string) => fits(doc.definitions, start, parseXml(t).value as Node), fields = (d: UdmDocument) => d.definitions.flatMap(y => 'object' in y.type ? y.type.object.elements : []);
    for (let k = 0; k < 4; k++) {
      const id = x.one(fields(i.doc)).id, KINDS: Record<string, (e: Element, u: Udm) => void> = {
        name: e => { e.name += 'X'; }, 'how often': e => { e.required = !e.required; }, type: e => { e.type = { builtin: x.one(['date', 'integer', 'string']) }; }, length: (e, u) => u.limit2(e, 'maxLength', 1 + x.below(3)),
        'a type': (_, u) => { const [name, kind, value] = x.one<[string, string, unknown]>([['Code', 'maxLength', 2], ['Short0', 'minLength', 3], ['Kind', 'enum', ['X']], ['Money', 'fractionDigits', 1], ['Small', 'maximum', 9]]); u.limit(name, kind, value); }, 'the name of a type': (_, u) => { u.named(x.one(u.all.filter(d => d.name && d.name !== 'Root')).name!).name = 'Other'; },
      }, kind = x.one(Object.keys(KINDS)), where = `${n} ${kind} ${id}\n${text}`;
      let r; try { r = await agreed(i, u => KINDS[kind](fields(u.doc).find(e => e.id === id)!, u), true); } catch (e) { if (/^No /.test((e as Error).message)) continue; throw e; }
      const { answer: a, asked, now } = r; kinds[kind] ??= [0, 0, 0];
      expect(a.problem, where).toBeUndefined();
      if (!a.files) { kinds[kind][2]++; expect(reasons(a), where).not.toBe(''); expect(a.rows.some(y => y.options?.some(o => o.impact)), `${where}\nasked and then nothing: ${reasons(a)}`).toBe(false); continue; }
      if (!a.rows.length) continue;
      kinds[kind][0]++; if (asked.length) kinds[kind][1]++;
      // The same messages with every new name.
      const were = new Map([...i.doc.definitions.map(d => [d.id, d.name] as const), ...fields(i.doc).map(e => [e.id, e.name] as const)]), names = new Map([...now.doc.definitions.map(d => [were.get(d.id), d.name]), ...fields(now.doc).map(e => [were.get(e.id), e.name])].filter((y): y is [string, string] => y[0] !== undefined && y[1] !== undefined && y[0] !== y[1]));
      const messages = [...said, ...names.size ? said.map(t => [...names].reduce((s, [from, to]) => s.replace(new RegExp(`(</?| )${from}(?=[ >=])`, 'g'), `$1${to}`), t)) : []];
      cases.push({ files: { 'a.xsd': text }, messages }, { files: { 'a.xsd': a.files[0].bytes }, messages }); wanted.push({ where: `${where}\n${a.files[0].hunks!.map(h => h.now.join('\n')).join('\n')}`, before: messages.map(t => sees(i.doc, t)), after: messages.map(t => sees(now.doc, t)) });
    }
  }
  const verdicts = judged(cases); let compared = 0, changes = 0;
  wanted.forEach((w, i) => { for (const who of ['xmllint', 'java'] as const) {
    const a = verdicts[i * 2][who], b = verdicts[i * 2 + 1][who];
    if (!a || !b || !a.schema) continue;
    expect([b.schema, b.why], `${who} ${w.where}`).toEqual([true, '']);
    if (w.before.some((y, k) => y !== a.messages[k])) continue;
    w.after.forEach((y, k) => { compared++; if (y !== w.before[k]) changes++; expect(b.messages[k], `${who} ${w.where}\n${cases[i * 2 + 1].messages![k]}`).toBe(y); });
  } });
  if (process.env.XSD_COUNT) { console.log(kinds, { left, compared, changes, cases: wanted.length }); return; }
  for (const [k, [ok, asked]] of Object.entries(kinds)) { expect(ok, k).toBeGreaterThan(5); expect(asked, k).toBeGreaterThan(3); }
  if (hasJava || hasLint) { expect(compared).toBeGreaterThan(1000); expect(changes).toBeGreaterThan(100); }
}, 120_000);
