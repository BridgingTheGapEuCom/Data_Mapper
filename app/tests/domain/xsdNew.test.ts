import { describe, expect, test } from 'vitest';
import type { Row, UpdateAnswer } from '../../src/domain/convert/update';
import type { Element, Type, UdmDocument } from '../../src/domain/formats';
import { hasJava, hasLint, judged } from './judges';
import { parseXml, type Node } from '../../src/domain/convert/xml';
import { shapeOf } from '../../src/domain/convert/jsonReach';
import { Random } from './random';
import { fits, randomShared } from './xsdRandom';
import { agreed, imported, textOf, Udm, update, type Imported } from './updating';
import { bytes, el, m, r, reasons, seq, type, with_, xs, xt, type Files } from './xsdFiles';

// New fields and definitions in an XSD, and fields and definitions that are taken out. A new element has one certain place, because
// the order counts in messages, and nothing that was in the files is lost or means something else.

type Message = [text: string, before: boolean, after: boolean];
const load = async (files: Files, more?: Parameters<typeof imported>[1]): Promise<Imported> => { const i = await imported(Object.entries(files).map(([path, x]) => ({ path, bytes: bytes(x) })), more); if (!i) throw new Error('It cannot be imported'); return i; };
const S: Type = { builtin: 'string' }, add = (u: Udm, at: string, name: string, more: Partial<Element> = {}, after?: string, t: Type = S) => u.add(at, name, t, { role: 'element', ...more }, after);
const complex = (n: string, content: string, o = '') => `<xs:complexType name="${n}"${o}>${content}</xs:complexType>`, simple = (n: string, own = '<xs:maxLength value="4"/>') => type('xs:string', own).replace('<xs:simpleType>', `<xs:simpleType name="${n}">`), attr = (n: string, o = '') => `<xs:attribute name="${n}" type="xs:string"${o}/>`;
const extend = (n: string, base: string, content: string) => complex(n, `<xs:complexContent><xs:extension base="${base}">${content}</xs:extension></xs:complexContent>`), group = (n: string, content: string) => `<xs:group name="${n}">${content}</xs:group>`;
/** Both files are valid, and each message is taken before and after as it is said here. */
function judge(before: Files, after: Files, messages: Message[]) {
  const [a, b] = judged([before, after].map(files => ({ files, messages: messages.map(x => x[0]) })));
  for (const who of ['java', 'xmllint'] as const) { if (!a[who] || !b[who]) continue; expect([who, a[who].why, b[who].why]).toEqual([who, '', '']); expect([who, a[who].messages, b[who].messages]).toEqual([who, messages.map(x => x[1]), messages.map(x => x[2])]); }
}
const out = (a: UpdateAnswer): Files => Object.fromEntries(a.files!.map(f => [f.path, f.bytes]));
const notes = (a: { rows: Row[] }) => a.rows.flatMap(x => x.notes).join('\n');

interface New { of: string; change: (u: Udm) => void; to: [string, string][]; says?: string[]; messages?: Message[] }
const B = el('b'), N = el('n'), O = el('n', 'xs:string', 'minOccurs="0"');
const WRITTEN: Record<string, New> = {
  'between two elements': { of: r(seq(el('a'), B)), change: u => add(u, 'r', 'n', {}, 'a'), to: [[B, O + B]], says: ['It is new in element "r", after "a" and before "b". In messages, it has to be in this place', 'Messages without it still fit', 'it has the namespace "urn:t"', 'It is in line 1 of the new a.xsd'], messages: [[m('<a/><b/>'), true, true], [m('<a/><n/><b/>'), false, true], [m('<a/><b/><n/>'), false, false]] },
  'at the end, required': { of: r(seq(el('a'), B)), change: u => add(u, 'r', 'n', { required: true }), to: [[B, B + N]], says: ['after "b"', 'Messages without it do not fit any more'], messages: [[m('<a/><b/>'), true, false], [m('<a/><b/><n/>'), false, true]] },
  'as the first one': { of: r(seq(el('a'), B)), change: u => { add(u, 'r', 'n', { required: true }); const l = u.object(u.named('r')).elements; l.unshift(l.pop()!); }, to: [[el('a'), N + el('a')]], says: ['before "a"'], messages: [[m('<n/><a/><b/>'), false, true]] },
  'several, in their order': { of: r(seq(el('a'), B)), change: u => { add(u, 'r', 'n', { required: true }, 'a'); add(u, 'r', 'o', { required: true }, 'n'); add(u, 'r', 'p', { required: true }); }, to: [[B, N + el('o') + B + el('p')]], messages: [[m('<a/><n/><o/><b/><p/>'), false, true], [m('<a/><o/><n/><b/><p/>'), false, false]] },
  'on a line of its own, as the lines around it': { of: r('\r\n\t\t<xs:sequence>\r\n\t\t\t<xs:element name="a" type="xs:string"/> <!-- A -->\r\n\t\t\t<xs:element name="b" type="xs:string"/>\r\n\t\t</xs:sequence>\r\n\t'), change: u => add(u, 'r', 'n', { description: 'New & "good"' }, 'a'), to: [['<!-- A -->\r\n', '<!-- A -->\r\n\t\t\t<xs:element name="n" type="xs:string" minOccurs="0">\r\n\t\t\t\t<xs:annotation>\r\n\t\t\t\t\t<xs:documentation>New &amp; "good"</xs:documentation>\r\n\t\t\t\t</xs:annotation>\r\n\t\t\t</xs:element>\r\n']] },
  'with everything that UDM says': { of: r(seq(el('a')), simple('Code')), change: u => { add(u, 'r', 'n', { required: true, nullable: true, default: 5 }, undefined, u.define({ type: { builtin: 'integer' }, constraints: [{ kind: 'minimum', value: 1 }, { kind: 'maximum', value: 9 }] })); add(u, 'r', 'l', { required: true }, undefined, u.define({ type: { array: { items: u.ref('Code'), minItems: 2, maxItems: 3 } } })); }, to: [[el('a'), `${el('a')}<xs:element name="n" nillable="true" default="5">${type('xs:integer', '<xs:minInclusive value="1"/><xs:maxInclusive value="9"/>')}</xs:element>${el('l', 't:Code', 'minOccurs="2" maxOccurs="3"')}`]], messages: [[m('<a/><n>7</n><l/><l/>'), false, true], [m('<a/><n xsi:nil="true"/><l/><l/>'), false, true], [m('<a/><n>10</n><l/><l/>'), false, false], [m('<a/><n>7</n><l/>'), false, false], [m('<a/><n>7</n><l/><l>12345</l>'), false, false]] },
  'with limits on a type of the file': { of: r(seq(el('a')), simple('Code')), change: u => add(u, 'r', 'n', { required: true }, undefined, u.define({ type: u.ref('Code'), constraints: [{ kind: 'maxLength', value: 2 }] })), to: [[el('a'), `${el('a')}<xs:element name="n">${type('t:Code', '<xs:maxLength value="2"/>')}</xs:element>`]], messages: [[m('<a/><n>12</n>'), false, true], [m('<a/><n>123</n>'), false, false]] },
  'an object of the file': { of: r(seq(el('a', 'T')), complex('T', seq(el('x')))), change: u => add(u, 'r', 'n', { required: true }, undefined, u.ref('T')), to: [[el('a', 'T'), el('a', 'T') + el('n', 't:T')]], messages: [[m('<a><x/></a><n><x/></n>'), false, true]] },
  'a global element with the same name': { of: r(seq(el('a')), `<xs:element name="g"><xs:complexType>${seq(el('x'))}</xs:complexType></xs:element>`), change: u => add(u, 'r', 'g', {}, undefined, u.ref('g')), to: [[el('a'), `${el('a')}<xs:element ref="t:g" minOccurs="0"/>`]], messages: [[m('<a/><g><x/></g>'), false, true]] },
  'a new object with fields of its own': { of: r(seq(el('a'))), change: u => add(u, 'r', 'n', { required: true }, undefined, u.define({ type: { object: { elements: [{ id: 'q1', name: 'at', role: 'attribute', required: true, nullable: false, type: S }, { id: 'q2', name: 'x', role: 'element', required: true, nullable: false, type: S }, { id: 'q3', name: 'y', role: 'element', required: false, nullable: false, type: u.define({ type: { object: { elements: [{ id: 'q4', name: 'z', role: 'element', required: true, nullable: false, type: { builtin: 'date' } }] } } }) }] } } })), to: [[el('a'), `${el('a')}<xs:element name="n"><xs:complexType>${seq(el('x'), `<xs:element name="y" minOccurs="0"><xs:complexType>${seq(el('z', 'xs:date'))}</xs:complexType></xs:element>`)}${attr('at', ' use="required"')}</xs:complexType></xs:element>`]], messages: [[m('<a/><n at="1"><x/><y><z>2026-01-01</z></y></n>'), false, true], [m('<a/><n><x/></n>'), false, false]] },
  'an attribute after the others, and before "xs:anyAttribute"': { of: r(`${seq(el('a'))}${attr('v')}<xs:anyAttribute namespace="##other"/>`), change: u => add(u, 'r', 'w', { role: 'attribute', required: true }), to: [[attr('v'), attr('v') + attr('w', ' use="required"')]], says: ['The order of attributes has no meaning'], messages: [[m('<a/>'), true, false], [m('<a/>', ' w="1"'), false, true]] },
  'the first attribute, with a default': { of: r(seq(el('a'))), change: u => add(u, 'r', 'w', { role: 'attribute', default: 'x' }), to: [['</xs:sequence></xs:complexType>', '</xs:sequence><xs:attribute name="w" type="xs:string" default="x"/></xs:complexType>']], messages: [[m('<a/>'), true, true], [m('<a/>', ' w="1"'), false, true]] },
  'an attribute of an element with only a text': { of: r(seq(`<xs:element name="a"><xs:complexType><xs:simpleContent><xs:extension base="xs:string">${attr('v')}</xs:extension></xs:simpleContent></xs:complexType></xs:element>`)), change: u => add(u, 'r/a', 'w', { role: 'attribute' }), to: [[attr('v'), attr('v') + attr('w')]], messages: [[m('<a w="1">x</a>'), false, true]] },
  'in "xs:all"': { of: r(`<xs:all>${el('a')}${B}</xs:all>`), change: u => add(u, 'r', 'n', { required: true }, 'a'), to: [[B, N + B]], says: ['The order has no meaning there'], messages: [[m('<n/><b/><a/>'), false, true]] },
  'after a choice, and not in it': { of: r(seq(el('a'), `<xs:choice>${el('c')}${el('d')}</xs:choice>`)), change: u => add(u, 'r', 'n', { required: true }), to: [['</xs:choice>', `</xs:choice>${N}`]], messages: [[m('<a/><d/><n/>'), false, true]] },
  'before a group that can be left out': { of: r(seq(el('a'), `<xs:sequence minOccurs="0">${B}${el('c')}</xs:sequence>`)), change: u => add(u, 'r', 'n', { required: true }, 'a'), to: [['<xs:sequence minOccurs="0">', `${N}<xs:sequence minOccurs="0">`]], messages: [[m('<a/><n/>'), false, true], [m('<a/><n/><b/><c/>'), false, true]] },
  'in a type without elements': { of: r(attr('v')), change: u => add(u, 'r', 'n', { required: true }), to: [[attr('v'), seq(N) + attr('v')]], messages: [[m(''), true, false], [m('<n/>'), false, true]] },
  'in an extension, after all fields of the base type': { of: r(seq(el('x', 'U'), el('y', 'T')), complex('T', seq(el('a'))) + extend('U', 'T', seq(B))), change: u => add(u, 'U', 'n', { required: true }, 'a'), to: [[B, N + B]], messages: [[m('<x><a/><n/><b/></x><y><a/></y>'), false, true]] },
  'in an extension without elements of its own': { of: r(seq(el('x', 'U'), el('y', 'T')), complex('T', seq(el('a'))) + extend('U', 'T', attr('v'))), change: u => add(u, 'U', 'n', { required: true }, 'a'), to: [[attr('v'), seq(N) + attr('v')]], messages: [[m('<x><a/><n/></x><y><a/></y>'), false, true]] },
  'after a group that others use too': { of: r(seq('<xs:group ref="G"/>', `<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>`), group('G', seq(el('a'), B))), change: u => add(u, 'r', 'n', { required: true }, 'b'), to: [['<xs:sequence><xs:group ref="G"/>', `<xs:sequence><xs:group ref="G"/>${N}`]], messages: [[m('<a/><b/><n/><s><a/><b/></s>'), false, true]] },
  'after a group that others use too, and nothing comes after it': { of: r(seq(`<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>`, '<xs:group ref="G"/>'), group('G', seq(el('a'), B))), change: u => add(u, 'r', 'n', { required: true }), to: [[`</xs:element><xs:group ref="G"/>`, `</xs:element><xs:group ref="G"/>${N}`]], messages: [[m('<s><a/><b/></s><a/><b/><n/>'), false, true]] },
  'a new simple type': { of: r(seq(el('a'))), change: u => add(u, 'r', 'n', { required: true }, undefined, u.define({ name: 'Iban', description: 'A bank account', type: S, constraints: [{ kind: 'maxLength', value: 34 }] })), to: [[el('a'), el('a') + el('n', 't:Iban')], ['</xs:schema>', '<xs:simpleType name="Iban"><xs:annotation><xs:documentation>A bank account</xs:documentation></xs:annotation><xs:restriction base="xs:string"><xs:maxLength value="34"/></xs:restriction></xs:simpleType></xs:schema>']], says: ['It is a new type at the end of a.xsd'], messages: [[m('<a/><n>x</n>'), false, true], [m(`<a/><n>${'x'.repeat(35)}</n>`), false, false]] },
  'new types that use each other': { of: r(seq(el('a'))), change: u => { const code = u.define({ name: 'Code', type: S, constraints: [{ kind: 'enum', value: ['A', 'B'] }] }), part = u.define({ name: 'Part', type: { object: { elements: [{ id: 'q1', name: 'c', role: 'element', required: true, nullable: false, type: code }, { id: 'q2', name: 'more', role: 'element', required: false, nullable: false, type: { ref: { definition: 'def_new_2' } } }] } } }); add(u, 'r', 'n', { required: true }, undefined, part); }, to: [[el('a'), el('a') + el('n', 't:Part')], ['</xs:schema>', `${simple('Code', '<xs:enumeration value="A"/><xs:enumeration value="B"/>')}${complex('Part', seq(el('c', 't:Code'), el('more', 't:Part', 'minOccurs="0"')))}</xs:schema>`]], messages: [[m('<a/><n><c>A</c><more><c>B</c></more></n>'), false, true], [m('<a/><n><c>C</c></n>'), false, false]] },
  'a new type that nothing uses': { of: r(seq(el('a'))), change: u => { u.define({ name: 'Extra', type: { object: { elements: [] } } }); }, to: [['</xs:schema>', '<xs:complexType name="Extra"/></xs:schema>']], messages: [[m('<a/>'), true, true]] },
  'a new type for a field that was there': { of: r(seq(el('a'))), change: u => { u.field('r/a').type = u.define({ name: 'Code', type: S, constraints: [{ kind: 'maxLength', value: 2 }] }); }, to: [[el('a'), el('a', 't:Code')], ['</xs:schema>', `${simple('Code', '<xs:maxLength value="2"/>')}</xs:schema>`]], messages: [[m('<a>123</a>'), true, false], [m('<a>12</a>'), true, true]] },
  'a field less': { of: r(seq(el('a'), B)), change: u => u.drop('r/b'), to: [[B, '']], says: ['Messages with "b" do not fit any more'], messages: [[m('<a/><b/>'), true, false], [m('<a/>'), false, true]] },
  'the last use of a type with a type in it: both stay in the file': { of: r(seq(el('a'), el('b', 'T')), complex('T', seq(el('c', 'Code'))) + simple('Code')), change: u => u.drop('r/b'), to: [[el('b', 'T'), '']], messages: [[m('<a/>'), false, true]] },
  'the only field less': { of: r(seq(B)), change: u => u.drop('r/b'), to: [[B, '']], messages: [[m('<b/>'), true, false], [m(''), false, true]] },
  'an attribute less, and its comment stays': { of: r(`${seq(el('a'))}\n  <!-- V -->\n  ${attr('v')}\n`), change: u => u.drop('r/v'), to: [[`\n  ${attr('v')}`, '']], says: ['The comment above it stays in the file'], messages: [[m('<a/>', ' v="1"'), true, false]] },
  'a field with everything in it': { of: r(seq(el('a'), `<xs:element name="b"><xs:complexType>${seq(el('x', 'T'))}</xs:complexType></xs:element>`), complex('T', seq(el('t')))), change: u => u.drop('r/b'), to: [[`<xs:element name="b"><xs:complexType>${seq(el('x', 'T'))}</xs:complexType></xs:element>`, '']], messages: [[m('<a/>'), false, true]] },
  'one use of a global element': { of: r(seq(el('a'), '<xs:element ref="g"/>'), el('g')), change: u => u.drop('r/g'), to: [['<xs:element ref="g"/>', '']], says: ['The global element "g" stays'], messages: [[m('<a/>'), false, true]] },
  'a field less and another one more, at the same place': { of: r(`\n<xs:sequence>\n  ${el('a')}\n  ${B}\n  ${el('c')}\n</xs:sequence>\n`), change: u => { u.drop('r/b'); add(u, 'r', 'n', { required: true }, 'a'); }, to: [[B, N]], messages: [[m('<a/><n/><c/>'), false, true]] },
};

describe('what is written', () => {
  for (const [name, { of, change, to, says = [], messages = [] }] of Object.entries(WRITTEN)) test(name, async () => {
    const { answer: a } = await update(await load({ 'a.xsd': of }), change);
    expect(reasons(a)).toBe(''); expect(a.rows.every(x => x.state === 'updated')).toBe(true);
    expect(textOf(a.files![0].bytes)).toBe(with_(of, to));
    for (const s of says) expect(notes(a)).toContain(s);
    expect(a.files![0].places!.length).toBeGreaterThan(0);
    judge({ 'a.xsd': of }, out(a), messages);
  });
});

const KEY = '<xs:key name="k"><xs:selector xpath="t:i"/><xs:field xpath="t:id"/></xs:key>', item = (more = '') => `<xs:element name="i" maxOccurs="9"><xs:complexType>${seq(el('id'), more)}</xs:complexType></xs:element>`;
const REFUSED: Record<string, [of: string, change: (u: Udm) => void, why: string]> = {
  'between two alternatives': [r(`<xs:choice>${el('a')}${B}</xs:choice>`), u => add(u, 'r', 'n', {}, 'a'), 'A choice is only for reading'],
  'at the end of a choice': [r(`<xs:choice>${el('a')}${B}</xs:choice>`), u => add(u, 'r', 'n'), 'A choice is only for reading'],
  'in a repeated group': [r(`<xs:sequence maxOccurs="9">${el('a')}${B}</xs:sequence>`), u => add(u, 'r', 'n', {}, 'a'), 'can be left out or repeated'],
  'between the fields of a base type': [r(seq(el('x', 'U'), el('y', 'T')), complex('T', seq(el('a'), B)) + extend('U', 'T', seq(el('c')))), u => add(u, 'U', 'n', {}, 'a'), 'comes from the type "T" that this one extends'],
  'after "xs:all" of a base type': [r(seq(el('x', 'U')), complex('T', `<xs:all>${el('a')}</xs:all>`) + extend('U', 'T', attr('v'))), u => add(u, 'U', 'n'), 'extends one with "xs:all"'],
  'in a type that is restricted': [r(seq(el('x', 'T')), `${complex('T', seq(el('a'), O))}${complex('V', `<xs:complexContent><xs:restriction base="T">${seq(el('a'))}</xs:restriction></xs:complexContent>`)}`), u => add(u, 'T', 'q'), 'Both would have to change together'],
  'in a type that restricts another one': [r(seq(el('x', 'T'), el('y', 'V')), `${complex('T', seq(el('a'), O))}${complex('V', `<xs:complexContent><xs:restriction base="T">${seq(el('a'))}</xs:restriction></xs:complexContent>`)}`), u => add(u, 'V', 'q'), 'can only have what that one has'],
  'an object without a name, and several parts would get it': [r(seq(el('x', 'U'), el('y', 'T')), complex('T', seq(el('a'))) + extend('U', 'T', seq(B))), u => add(u, 'T', 'n', {}, undefined, u.define({ type: { object: { elements: [] } } })), 'Give the object a name first'],
  'a new object with the same field twice': [r(seq(el('a'))), u => add(u, 'r', 'n', {}, undefined, u.define({ type: { object: { elements: ['q1', 'q2'].map(id => ({ id, name: 'x', role: 'element' as const, required: true, nullable: false, type: S })) } } })), '"x" is there twice'],
  'in an abstract type': [r(seq(el('x', 'T')), complex('T', seq(el('a')), ' abstract="true"') + extend('U', 'T', seq(B))), u => add(u, 'T', 'n'), 'is abstract'],
  'next to "xs:any", so that it is not clear': [r(seq(el('a'), '<xs:any minOccurs="0" processContents="lax"/>')), u => add(u, 'r', 'n'), 'It is not clear whether an element belongs to'],
  'only "xs:any" is there': [r(seq('<xs:any processContents="lax"/>')), u => add(u, 'r', 'n'), 'that the schema does not show'],
  'the same name twice': [r(seq(el('a'), B)), u => { const e = u.field('r/b'); add(u, 'r', 'n', {}, 'a'); e.name = 'q'; u.field('r/n').name = 'a'; }, ''],
  'the same element is there twice': [r(seq('<xs:element ref="g"/>', el('a'), '<xs:element ref="g"/>'), el('g')), u => add(u, 'r', 'n'), 'at several ones'],
  'the schema has another order': [r(seq(el('a'), B)), u => { u.object(u.named('r')).elements.reverse(); add(u, 'r', 'n', {}, 'b'); }, 'it is not certain where the new field should be'],
  'the base type has text between its elements': [r(seq(el('x', 'U')), complex('T', seq(el('a')), ' mixed="true"') + extend('U', 'T', '')), u => add(u, 'U', 'n'), 'can have text between its elements'],
  'the base type has text between its elements, and an empty list is there': [r(seq(el('x', 'U')), complex('T', seq(el('a')), ' mixed="true"') + extend('U', 'T', seq())), u => add(u, 'U', 'n'), 'can have text between its elements'],
  'a type with "xs:all" extends an empty one': [r(seq(el('x', 'T'), el('y', 'U')), complex('T', attr('v')) + extend('U', 'T', `<xs:all>${el('a')}</xs:all>`)), u => add(u, 'T', 'n'), 'as long as this one has no elements'],
  'a type with text between its elements extends an empty one': [r(seq(el('x', 'T'), el('y', 'U')), complex('T', attr('v')) + extend('U', 'T', seq(el('a'))).replace('name="U"', 'name="U" mixed="true"')), u => add(u, 'T', 'n'), 'as long as this one has no elements'],
  'an abstract type shows it too': [r(seq(el('x', 'T')), complex('T', seq(el('a')), ' abstract="true"') + extend('U', 'T', seq(B)) + extend('V', 'T', seq(el('c')))), u => add(u, 'U', 'n'), '"T" is abstract. In UDM, it has the fields of all types'],
  'a list as an attribute': [r(seq(el('a'))), u => add(u, 'r', 'v', { role: 'attribute' }, undefined, u.define({ type: { array: { items: S } } })), 'An attribute can be there only once'],
  'a list in "xs:all"': [r(`<xs:all>${el('a')}</xs:all>`), u => add(u, 'r', 'n', {}, undefined, u.define({ type: { array: { items: S } } })), 'each element can be there only once'],
  'a required attribute with a default': [r(seq(el('a'))), u => add(u, 'r', 'v', { role: 'attribute', required: true, default: 'x' }), 'cannot be required'],
  'a default that does not fit': [r(seq(el('a'))), u => add(u, 'r', 'n', { default: 'long' }, undefined, u.define({ type: S, constraints: [{ kind: 'maxLength', value: 2 }] })), 'does not fit'],
  'a field that is not for XML': [r(seq(el('a'))), u => add(u, 'r', 'n', { role: 'property' }), 'an element or an attribute'],
  'a name that XML does not have': [r(seq(el('a'))), u => add(u, 'r', 'my field'), 'is not a name that every XML program takes'],
  'examples': [r(seq(el('a'))), u => add(u, 'r', 'n', { examples: ['x'] }), 'no place for examples'],
  'another field that a path with "*" finds': [r(seq(item()), '', '<xs:key name="k"><xs:selector xpath="*"/><xs:field xpath="t:id"/></xs:key>'), u => add(u, 'r', 'n'), 'stands for all names'],
  'a new type with a name that is taken': [r(seq(el('a')), simple('Code')), u => { u.all.splice(u.all.indexOf(u.named('Code')), 1); add(u, 'r', 'n', {}, undefined, u.define({ name: 'Code', type: { object: { elements: [] } } })); }, ''],
  'a new type of several kinds': [r(seq(el('a'))), u => { u.define({ name: 'X', type: { union: { kind: 'anyOf', options: [] } } } as never); }, 'several kinds'],
  'a field that a key needs': [r(seq(item(B)), '', KEY), u => u.drop('r/i/id'), 'The rule "k" (key, line 1) needs this value'],
  'the entries of a key': [r(seq(el('a'), item()), '', KEY), u => u.drop('r/i'), 'looks for its entries here'],
  'a field with a key in it': [r(seq(el('a'), `<xs:element name="s"><xs:complexType>${seq(item())}</xs:complexType>${KEY}</xs:element>`)), u => u.drop('r/s'), 'is in it, and would be lost'],
  'one alternative less': [r(`<xs:choice>${el('a')}${B}${el('c')}</xs:choice>`), u => u.drop('r/b'), 'A choice is only for reading'],
  'a group that is an alternative would be empty': [r(`<xs:choice><xs:group ref="G"/>${el('c')}</xs:choice>`, group('G', seq(B))), u => u.drop('r/b'), 'alternatives'],
  'without it, two others would not be clear': [r(seq(el('a', 'xs:string', 'minOccurs="0"'), B, '<xs:any minOccurs="0" processContents="lax"/>')), u => u.drop('r/b'), 'It is not clear whether an element belongs to'],
  'a type that is still used': [r(seq(el('a', 'T')), complex('T', seq(el('x')))), u => { u.add('r', 'z', S, { role: 'element' }); u.all.splice(u.all.indexOf(u.named('T')), 1); }, 'still uses it'],
};
describe('what is refused, with its reason', () => {
  for (const [name, [of, change, why]] of Object.entries(REFUSED)) test(name, async () => {
    const { answer: a } = await agreed(await load({ 'a.xsd': of }), change, true);
    expect(a.files).toBeUndefined(); expect(a.problem).toBeUndefined(); expect(reasons(a)).toContain(why); expect(reasons(a)).not.toBe('');
  });
});

interface Asked extends New { asked: string[]; follow: (u: Udm) => unknown; like: unknown }
const TWO = r(seq(el('x', 'T'), el('y', 'T')), complex('T', seq(el('a'), B))), GROUPS = r(seq('<xs:group ref="G"/>', '<xs:element name="s"><xs:complexType><xs:group ref="G"/></xs:complexType></xs:element>'), group('G', seq(el('a'), B))), BASE = r(seq(el('x', 'U'), el('y', 'T')), complex('T', seq(el('a'), B)) + extend('U', 'T', seq(el('c'))));
const names = (at: string) => (u: Udm) => u.object(at.includes('/') ? u.behind(u.field(at).type) : u.named(at)).elements.map(e => `${e.name}${e.required ? '!' : ''}`).join(' ');
const ASKED: Record<string, Asked> = {
  'a new field in a type that is used twice': { of: TWO, change: u => add(u, 'T', 'n', { required: true }, 'a'), to: [[B, N + B]], asked: ['shared'], follow: names('T'), like: 'a! n! b!', messages: [[m('<x><a/><n/><b/></x><y><a/><n/><b/></y>'), false, true]] },
  'a new field between two of a group': { of: GROUPS, change: u => add(u, 'r', 'n', {}, 'a'), to: [[B, O + B]], asked: ['shared'], says: ['Another part of this schema comes from the same place'], follow: names('r/s'), like: 'a! n b!', messages: [[m('<a/><n/><b/><s><a/><n/><b/></s>'), false, true]] },
  'a new field in a base type': { of: BASE, change: u => add(u, 'T', 'n', { required: true, description: 'New' }, undefined, u.define({ type: S, constraints: [{ kind: 'maxLength', value: 2 }] })), to: [[B, `${B}<xs:element name="n"><xs:annotation><xs:documentation>New</xs:documentation></xs:annotation>${type('xs:string', '<xs:maxLength value="2"/>')}</xs:element>`]], asked: ['shared'], says: ['Another part of this schema comes from the same place'], follow: names('U'), like: 'a! b! n! c!', messages: [[m('<x><a/><b/><n/><c/></x><y><a/><b/><n/></y>'), false, true]] },
  'a new field in the middle of a base type': { of: BASE, change: u => add(u, 'T', 'n', { required: true }, 'a'), to: [[B, N + B]], asked: ['shared'], follow: names('U'), like: 'a! n! b! c!', messages: [[m('<x><a/><n/><b/><c/></x><y><a/><n/><b/></y>'), false, true]] },
  'a new field with a new type, in a base type': { of: BASE, change: u => add(u, 'T', 'n', { required: true }, undefined, u.define({ name: 'New', type: { object: { elements: [] } } })), to: [[B, B + el('n', 't:New')], ['</xs:schema>', '<xs:complexType name="New"/></xs:schema>']], asked: ['shared'], follow: u => u.field('U/n').type, like: { ref: { definition: 'def_new_1' } } },
  'a new attribute in a base type': { of: BASE, change: u => add(u, 'T', 'v', { role: 'attribute' }), to: [[`${B}</xs:sequence></xs:complexType>`, `${B}</xs:sequence>${attr('v')}</xs:complexType>`]], asked: ['shared'], follow: names('U'), like: 'v a! b! c!' },
  'a field less in a type that is used twice': { of: TWO, change: u => u.drop('T/b'), to: [[B, '']], asked: ['shared'], follow: names('T'), like: 'a!' },
  'a field less in a group': { of: GROUPS, change: u => u.drop('r/b'), to: [[B, '']], asked: ['shared'], follow: names('r/s'), like: 'a!', messages: [[m('<a/><s><a/></s>'), false, true]] },
  'a field less in a base type': { of: BASE, change: u => u.drop('T/b'), to: [[B, '']], asked: ['shared'], follow: names('U'), like: 'a! c!' },
  'a type less that nothing uses': { of: r(seq(el('a')), simple('Code')), change: u => { u.all.splice(u.all.indexOf(u.named('Code')), 1); }, to: [[simple('Code'), '']], asked: ['name'], follow: u => u.all.map(d => d.name), like: ['r'], messages: [[m('<a/>'), true, true]] },
  'a field and its type less': { of: r(seq(el('a'), el('b', 'T')), complex('T', seq(el('x')))), change: u => { u.drop('r/b'); u.all.splice(u.all.indexOf(u.named('T')), 1); }, to: [[el('b', 'T'), ''], [complex('T', seq(el('x'))), '']], asked: ['name'], follow: u => u.all.map(d => d.name), like: ['r'], messages: [[m('<a/>'), false, true]] },
};
describe('others get it too, so somebody is asked', () => {
  for (const [name, { of, change, to, asked: want, follow, like, says = [], messages = [] }] of Object.entries(ASKED)) test(name, async () => {
    const i = await load({ 'a.xsd': of }), first = (await update(i, change)).answer, { answer: a, asked, now } = await agreed(i, change, true);
    expect(first.files).toBeUndefined(); expect(first.rows.some(x => x.state === 'confirm')).toBe(true);
    for (const s of says) expect(reasons(first)).toContain(s);
    if (name.startsWith('a new')) expect(notes(first)).toContain('It is new in');
    expect(reasons(a)).toBe(''); expect(asked.map(x => x.options!.find(o => o.impact)!.rule)).toEqual(want); expect(asked[0].options![0].impact!.xsd![0].part.name).not.toBe('');
    expect(textOf(a.files![0].bytes)).toBe(with_(of, to)); expect(follow(new Udm(now.doc))).toEqual(like);
    judge({ 'a.xsd': of }, out(a), messages);
  });
});

describe('several files', () => {
  const o = (inner: string) => xs(inner, 'xmlns:o="urn:o" targetNamespace="urn:o" elementFormDefault="qualified"');
  const SHOP: Files = { 'a.xsd': xt(`<xs:include schemaLocation="b.xsd"/><xs:import namespace="urn:o" schemaLocation="o.xsd"/><xs:element name="r"><xs:complexType>${seq(el('l', 'Line'))}<xs:attribute name="c" type="o:Code"/></xs:complexType></xs:element>`, 'xmlns:o="urn:o"'), 'b.xsd': xt(complex('Line', seq(el('nr')))), 'o.xsd': o(simple('Code')) };
  test('a new field goes into the file of its object, and a new type to where all files that use it find it', async () => {
    const i = await load(SHOP), { answer: a } = await update(i, u => { const t = u.define({ name: 'New', type: S, constraints: [{ kind: 'maxLength', value: 3 }] }); add(u, 'Line', 'n', { required: true }, undefined, t); add(u, 'r', 'n', { required: true }, undefined, t); });
    expect(reasons(a)).toBe(''); const made = '<xs:simpleType name="New"><xs:restriction base="xs:string"><xs:maxLength value="3"/></xs:restriction></xs:simpleType></xs:schema>';
    expect(textOf(a.files![0].bytes)).toBe(with_(SHOP['a.xsd'] as string, [[el('l', 'Line'), el('l', 'Line') + el('n', 't:New')]])); expect(textOf(a.files![1].bytes)).toBe(with_(SHOP['b.xsd'] as string, [[el('nr'), el('nr') + el('n', 't:New')], ['</xs:schema>', made]]));
    expect(a.files![2].hunks).toBeUndefined(); judge(SHOP, out(a), [[m('<l><nr/><n>1</n></l><n>1</n>'), false, true]]);
  });
  test('the last use of types in another file is taken out: they stay in their file, and in UDM', async () => {
    const files: Files = { 'a.xsd': xt(`<xs:include schemaLocation="b.xsd"/><xs:element name="r"><xs:complexType>${seq(el('a'), el('l', 'Line'))}</xs:complexType></xs:element>`), 'b.xsd': xt(complex('Line', seq(el('nr', 'Nr'))) + simple('Nr')) }, i = await load(files, { chosen: ['element r'] }), { answer: a, udm } = await update(i, u => u.drop('r/l'));
    expect(reasons(a)).toBe(''); expect(udm.all.map(d => d.name)).toEqual(['r', 'Line', 'Nr']); expect(textOf(a.files![0].bytes)).toBe(with_(files['a.xsd'] as string, [[el('l', 'Line'), '']])); expect(a.files![1].hunks).toBeUndefined();
  });
  test('a type of another namespace with the prefix of the file', async () => {
    const { answer: a } = await update(await load(SHOP), u => add(u, 'r', 'n', {}, undefined, u.ref('Code')));
    expect(textOf(a.files![0].bytes)).toContain('<xs:element name="n" type="o:Code" minOccurs="0"/>'); judge(SHOP, out(a), []);
  });
  test('no new reference to another file is written', async () => {
    const { answer: a } = await update(await load(SHOP), u => add(u, 'Line', 'n', {}, undefined, u.ref('Code')));
    expect(a.files).toBeUndefined(); expect(reasons(a)).toContain('A new reference to another file is not written');
  });
  test('a file is missing: nothing is certain', async () => {
    const files: Files = { 'a.xsd': xt(`<xs:include schemaLocation="gone.xsd"/><xs:element name="r"><xs:complexType>${seq(el('a'), B)}</xs:complexType></xs:element>`) };
    for (const change of [(u: Udm) => add(u, 'r', 'n'), (u: Udm) => u.drop('r/b'), (u: Udm) => { u.define({ name: 'X', type: { object: { elements: [] } } }); }]) { const { answer: a } = await update(await load(files), change); expect(a.files).toBeUndefined(); expect(reasons(a)).toContain('A part of the schema is missing'); }
  });
  test('a use that was not imported gets the field too, and is named', async () => {
    const of = r(seq(el('x', 'T')), `${complex('T', seq(el('a')))}<xs:element name="other" type="T"/>`), i = await load({ 'a.xsd': of }, { chosen: ['element r'] }), { asked, answer: a } = await agreed(i, u => add(u, 'T', 'n'), true);
    expect(asked[0].options![0].impact!.usages.map(u => u.name)).toEqual(['element "other"']); expect(reasons(a)).toBe('');
  });
});

/** A message with something else in each object that has a field: "put" gets the element, its fields, and the texts of what is in it. */
function rewritten(doc: UdmDocument, start: string, n: Node, put: (fields: Element[], kids: { name: string; text: string }[], attrs: Record<string, string>) => void): string {
  const all = new Map(doc.definitions.map(d => [d.id, d])), esc = (t: string) => t.replace(/[&<"]/g, c => `&#${c.charCodeAt(0)};`);
  const go = (n: Node, t: Type): string => {
    let y = shapeOf(all, t); for (let i = 0; i < 20 && (y.form === 'ref' || y.form === 'list'); i++) y = y.form === 'list' ? shapeOf(all, y.items) : shapeOf(all, undefined, all.get(y.ref!));
    const fields = y.object && 'object' in y.object.type ? y.object.type.object.elements : [], kids = n.nodes.map(c => { const f = fields.find(e => e.role === 'element' && e.name === c.local); return { name: c.local, text: f ? go(c, f.type) : `<${c.local}/>` }; }), attrs = { ...n.attrs };
    if (y.object) put(fields, kids, attrs);
    return `<${n.local}${Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}>${kids.map(k => k.text).join('')}${n.nodes.length ? '' : esc(n.text)}</${n.local}>`;
  };
  return go(n, { ref: { definition: start } });
}
const COUNT = Number(process.env.XSD_COUNT ?? 150), FROM = Number(process.env.XSD_FROM ?? 0);
test('random new and removed parts in random schemas: UDM and both validators say the same about each message, also about the order', async () => {
  const done: Record<string, [written: number, asked: number, refused: number]> = {}, why: Record<string, number> = {}, cases: { files: Files; messages: string[] }[] = [], wanted: { where: string; before: boolean[]; after: boolean[]; made: number }[] = [];
  for (let n = FROM; n < FROM + COUNT; n++) {
    const x = new Random(n + 70_000), { text, message } = randomShared(x), i = await imported([{ path: 'a.xsd', bytes: bytes(text) }]);
    if (!i) continue;
    const start = i.doc.definitions.find(d => d.name === 'Root')!.id, said = Array.from({ length: 8 }, message), sees = (doc: UdmDocument, t: string) => fits(doc.definitions, start, parseXml(t).value as Node);
    for (let k = 0; k < 5; k++) {
      const objects = (u: Udm) => u.all.flatMap(d => 'object' in d.type ? [d.type.object] : []), pick = x.below(1e6), kind = x.one(['new element', 'new element', 'new element', 'new attribute', 'less', 'less', 'less', 'new type', 'type less']), at = x.below(1e6), need = x.chance(0.5), which = x.below(3);
      let role = '', gone = '';
      const change = (u: Udm) => {
        const o = objects(u)[pick % objects(u).length], { elements } = o, t = (): Type => which === 0 ? S : which === 1 ? u.ref('Kind') : u.define({ type: S, constraints: [{ kind: 'maxLength', value: 1 }] });
        if (kind === 'less') { const e = elements[at % Math.max(1, elements.length)]; if (!e || e.role === 'text') return; role = e.role; gone = e.name; o.elements = elements.filter(y => y !== e); u.tidy(); return; }
        if (kind === 'type less') { const l = u.all.filter(d => d.name && d.name !== 'Root'), d = l[at % l.length]; u.all.splice(u.all.indexOf(d), 1); u.tidy(); return; }
        role = kind === 'new attribute' ? 'attribute' : 'element';
        const same = elements.map((e, j) => [e, j] as const).filter(([e]) => e.role === role), type = kind === 'new type' ? u.define({ name: 'Fresh', type: { object: { elements: [] } } }) : t(), j = same.length ? same[at % same.length][1] + (at % 7 ? 1 : 0) : role === 'attribute' ? 0 : elements.findLastIndex(e => e.role === 'attribute') + 1;
        elements.splice(j, 0, { id: 'zz_id', name: 'zz', role, required: need, nullable: false, type });
      };
      // A type that something still uses cannot go in UDM either.
      const probe = new Udm(i.doc); change(probe); const text0 = JSON.stringify(probe.all), broken = [...text0.matchAll(/"definition":"([^"]*)"/g)].some(([, d]) => !probe.all.some(y => y.id === d));
      if (broken) continue;
      const where = `${n}/${k} ${kind} ${gone}\n${text}`, { answer: a, asked, now } = await agreed(i, change, true), c = done[kind] ??= [0, 0, 0];
      expect(a.problem, where).toBeUndefined();
      if (!a.files) { c[2]++; const w = reasons(a); expect(w, where).not.toBe(''); if (process.env.XSD_WHY && new RegExp(process.env.XSD_WHY).test(w)) (await import('node:fs')).appendFileSync(process.env.XSD_OUT!, `==== ${where}\n>>>> ${w}\n`); why[w.split('\n')[0].replace(/"[^"]*"|\d+/g, '…')] = (why[w.split('\n')[0].replace(/"[^"]*"|\d+/g, '…')] ?? 0) + 1; expect(a.rows.some(y => y.options?.some(o => o.impact)), `${where}\nasked and then nothing: ${w}`).toBe(false); continue; }
      if (!a.rows.length) continue;
      c[0]++; if (asked.length) c[1]++;
      // The same messages with what is new, at its place and at another one, or without what is gone.
      const value = which === 1 && kind !== 'new type' ? 'X' : kind === 'new type' ? '' : 'x', made: string[] = [], wrong: string[] = [];
      for (const t of said) {
        const v = parseXml(t).value as Node; let bad = false;
        const order = (f: Element[], name: string) => f.findIndex(e => e.role === 'element' && e.name === name);
        if (gone) made.push(rewritten(i.doc, start, v, (f, kids, attrs) => { if (now.doc.definitions.some(d => 'object' in d.type && d.type.object.elements.length === f.length - 1 && f.filter(e => e.name !== gone || e.role !== role).every(e => (d.type as { object: { elements: Element[] } }).object.elements.some(y => y.id === e.id)))) { if (role === 'attribute') delete attrs[gone]; else for (let q = kids.length; q--;) if (kids[q].name === gone) kids.splice(q, 1); } }));
        else if (role === 'attribute') made.push(rewritten(now.doc, start, v, (f, _, attrs) => { if (f.some(e => e.name === 'zz')) attrs.zz = value; }));
        else if (role) {
          made.push(rewritten(now.doc, start, v, (f, kids) => { const o = order(f, 'zz'); if (o < 0) return; const q = kids.findIndex(c => order(f, c.name) > o); kids.splice(q < 0 ? kids.length : q, 0, { name: 'zz', text: `<zz>${value}</zz>` }); }));
          const w = rewritten(now.doc, start, v, (f, kids) => { const o = order(f, 'zz'); if (o < 0) return; const q = kids.findIndex(c => order(f, c.name) > o), good = q < 0 ? kids.length : q, other = kids.length ? (good + 1 + at % kids.length) % (kids.length + 1) : good; if (other !== good) bad = true; kids.splice(other, 0, { name: 'zz', text: `<zz>${value}</zz>` }); });
          if (bad) wrong.push(w);
        }
      }
      const messages = [...said, ...made, ...wrong];
      cases.push({ files: { 'a.xsd': text }, messages }, { files: out(a), messages });
      wanted.push({ where: `${where}\n${a.files[0].hunks!.map(h => `- ${h.old.join('\n')}\n+ ${h.now.join('\n')}`).join('\n')}`, made: made.length, before: messages.map(t => sees(i.doc, t)), after: messages.map((t, q) => q < said.length + made.length && sees(now.doc, t)) });
    }
  }
  const verdicts = judged(cases); let compared = 0, changes = 0, fresh = 0, order = 0;
  wanted.forEach((w, i) => { for (const who of ['xmllint', 'java'] as const) {
    const a = verdicts[i * 2][who], b = verdicts[i * 2 + 1][who];
    if (!a || !b || !a.schema) continue;
    expect([b.schema, b.why], `${who} ${w.where}`).toEqual([true, '']);
    // What UDM cannot say about the schema that was there is no matter of this change.
    if (w.before.slice(0, 8).some((y, k) => y !== a.messages[k])) continue;
    w.after.forEach((y, k) => { compared++; if (y !== a.messages[k]) changes++; if (k >= 8 && y) fresh++; if (k >= 8 + w.made) order++; expect(b.messages[k], `${who} ${w.where}\n${cases[i * 2 + 1].messages[k]}`).toBe(y); });
  } });
  if (process.env.XSD_COUNT) { console.log(done, why, { compared, changes, fresh, order, cases: wanted.length }); return; }
  for (const [k, [ok, asked]] of Object.entries(done)) { expect(ok, k).toBeGreaterThan(5); if (k !== 'new type') expect(asked, k).toBeGreaterThan(3); }
  if (hasJava || hasLint) { expect(compared).toBeGreaterThan(1000); expect(fresh).toBeGreaterThan(100); expect(order).toBeGreaterThan(100); }
}, process.env.XSD_COUNT ? 300_000 : 120_000);
test('the judges are there, or it is said', () => { if (!hasJava || !hasLint) console.warn('Java or xmllint is missing, so fewer things were compared'); });
