import { afterEach, describe, expect, test, vi } from 'vitest';
import { sameBytes } from '../../src/domain/convert/together';
import type { UpdateAnswer } from '../../src/domain/convert/update';
import { hasJava, hasLint, judged, type Case } from './judges';
import { bytes, imported, textOf, update, type Udm } from './updating';
import { XmlEdit, type Fresh } from '../../src/domain/convert/xmlEdit';
import { changed, xs, xt } from './xsdFiles';
import { Random } from './random';
import { fits, randomXsd } from './xsdRandom';
import { parseXml, type Node } from '../../src/domain/convert/xml';
import { updateOriginal } from '../../src/domain/convert/update';
import type { Element } from '../../src/domain/formats';

// Changes in UDM that are written into the original of an XSD. For each one: what is different in the text, and which
// messages fit before and after, as xmllint and Java see it. Both are asked, because each of them misses mistakes.

type Change = (u: Udm) => void;
/** A message, and if it fits before and after. */
type Message = [text: string, before: boolean, after: boolean];
const m = (inner: string, attrs = '') => `<r xmlns="urn:t" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"${attrs}>${inner}</r>`;
const el = (n: string, t = 'xs:string', o = '') => `<xs:element name="${n}" type="${t}"${o && ` ${o}`}/>`, seq = (...e: string[]) => `<xs:sequence>${e.join('')}</xs:sequence>`, type = (base: string, own: string) => `<xs:simpleType><xs:restriction base="${base}">${own}</xs:restriction></xs:simpleType>`;
const r = (content: string, more = '', keys = '') => xt(`<xs:element name="r"><xs:complexType>${content}</xs:complexType>${keys}</xs:element>${more}`), inType = (n: string, base: string, own: string, o = '') => `<xs:element name="${n}"${o && ` ${o}`}>${type(base, own)}</xs:element>`;
const SHORT = `<xs:simpleType name="Short"><xs:restriction base="xs:string"><xs:maxLength value="4"/></xs:restriction></xs:simpleType>`;
const list = (u: Udm, path: string, more: { minItems?: number; maxItems?: number; nullableItems?: boolean }) => { const e = u.field(path); e.type = u.define({ type: { array: { items: e.type, ...more } } }); };

const WRITTEN: Record<string, { of: string; change: Change; /** What stands there instead. */ to: [string, string][]; messages: Message[] }> = {
  'a new description': { of: r(seq(el('a'))), change: u => { u.field('r/a').description = 'Fish & "chips"\nä'; }, to: [['type="xs:string"/>', 'type="xs:string"><xs:annotation><xs:documentation>Fish &amp; "chips"\nä</xs:documentation></xs:annotation></xs:element>']], messages: [[m('<a>x</a>'), true, true], [m(''), false, false]] },
  'another description': { of: r(seq('<xs:element name="a" type="xs:string"><xs:annotation><xs:appinfo>x</xs:appinfo><xs:documentation xml:lang="en">\n   Old\n   words\n </xs:documentation></xs:annotation></xs:element>')), change: u => { u.field('r/a').description = 'New\nwords'; }, to: [['Old\n', 'New\n']], messages: [[m('<a>x</a>'), true, true]] },
  'no description': { of: r(seq('<xs:element name="a" type="xs:string"><xs:annotation><xs:documentation>Old</xs:documentation></xs:annotation></xs:element>')), change: u => { delete u.field('r/a').description; }, to: [['<xs:annotation><xs:documentation>Old</xs:documentation></xs:annotation>', '']], messages: [[m('<a>x</a>'), true, true]] },
  'the description of a type': { of: r(seq(el('a', 'Short')), SHORT), change: u => { u.named('Short').description = 'Few letters'; }, to: [['name="Short">', 'name="Short"><xs:annotation><xs:documentation>Few letters</xs:documentation></xs:annotation>']], messages: [[m('<a>12345</a>'), false, false]] },
  'an optional element': { of: r(seq(el('a'), el('b'))), change: u => { u.field('r/a').required = false; }, to: [['name="a" type="xs:string"', 'name="a" type="xs:string" minOccurs="0"']], messages: [[m('<b/>'), false, true], [m('<a/><b/>'), true, true], [m('<a/><a/><b/>'), false, false]] },
  'a required element': { of: r(seq(el('a', 'xs:string', 'minOccurs="0"'))), change: u => { u.field('r/a').required = true; }, to: [['minOccurs="0"', 'minOccurs="1"']], messages: [[m(''), true, false], [m('<a/>'), true, true]] },
  'a list instead of one value': { of: r(seq(el('a'))), change: u => list(u, 'r/a', { minItems: 1, maxItems: 3 }), to: [['type="xs:string"', 'type="xs:string" maxOccurs="3"']], messages: [[m('<a/>'), true, true], [m('<a/><a/><a/>'), false, true], [m('<a/><a/><a/><a/>'), false, false]] },
  'other numbers of entries': { of: r(seq(el('a', 'xs:string', 'minOccurs="1" maxOccurs="unbounded"'))), change: u => { u.limit('r/a', 'minItems', 2); u.limit('r/a', 'maxItems', 3); }, to: [['minOccurs="1" maxOccurs="unbounded"', 'minOccurs="2" maxOccurs="3"']], messages: [[m('<a/>'), true, false], [m('<a/><a/>'), true, true], [m('<a/><a/><a/><a/>'), true, false]] },
  'a required attribute': { of: r('<xs:attribute name="v" type="xs:string"/>'), change: u => { u.field('r/v').required = true; }, to: [['type="xs:string"/>', 'type="xs:string" use="required"/>']], messages: [[m(''), true, false], [m('', ' v="1"'), true, true]] },
  'an optional attribute': { of: r('<xs:attribute name="v" type="xs:string" use="required"/>'), change: u => { u.field('r/v').required = false; }, to: [['"required"', '"optional"']], messages: [[m(''), false, true]] },
  'null': { of: r(seq(el('a', 'xs:int'))), change: u => { u.field('r/a').nullable = true; }, to: [['type="xs:int"', 'type="xs:int" nillable="true"']], messages: [[m('<a xsi:nil="true"/>'), false, true], [m('<a/>'), false, false]] },
  'no null any more': { of: r(seq(el('a', 'xs:int', "nillable='1'"))), change: u => { u.field('r/a').nullable = false; }, to: [["'1'", "'false'"]], messages: [[m('<a xsi:nil="true"/>'), true, false]] },
  'null for each entry': { of: r(seq(el('a', 'xs:int', 'maxOccurs="9"'))), change: u => u.limit('r/a', 'nullableItems', true), to: [['maxOccurs="9"', 'maxOccurs="9" nillable="true"']], messages: [[m('<a>1</a><a xsi:nil="true"/>'), false, true]] },
  'another type': { of: r(seq(el('a', 'xs:string'))), change: u => { u.field('r/a').type = { builtin: 'date' }; }, to: [['"xs:string"', '"xs:date"']], messages: [[m('<a>x</a>'), true, false], [m('<a>2026-02-28</a>'), true, true], [m('<a>2026-02-30</a>'), true, false]] },
  'a type with a name': { of: r(seq(el('a'), el('b', 't:Short')), SHORT), change: u => { u.field('r/a').type = u.ref('Short'); }, to: [['name="a" type="xs:string"', 'name="a" type="t:Short"']], messages: [[m('<a>12345</a><b/>'), true, false], [m('<a>1234</a><b/>'), true, true]] },
  'another type inside of the element': { of: r(seq(inType('a', 'xs:decimal', '<xs:minInclusive value="2"/>'))), change: u => u.limit3('r/a', { builtin: 'integer' }), to: [['"xs:decimal"', '"xs:integer"']], messages: [[m('<a>2.5</a>'), true, false], [m('<a>2</a>'), true, true], [m('<a>1</a>'), false, false]] },
  'a new limit': { of: r(seq(el('a', 'xs:token'))), change: u => u.limit('r/a', 'maxLength', 3), to: [['name="a" type="xs:token"/>', `name="a">${type('xs:token', '<xs:maxLength value="3"/>')}</xs:element>`]], messages: [[m('<a>1234</a>'), true, false], [m('<a> 123 </a>'), true, true]] },
  'a new limit for a type with a name': { of: r(seq(el('a', 'Short')), SHORT), change: u => u.limit('r/a', 'minLength', 2), to: [['name="a" type="Short"/>', `name="a">${type('Short', '<xs:minLength value="2"/>')}</xs:element>`]], messages: [[m('<a>1</a>'), true, false], [m('<a>12</a>'), true, true], [m('<a>12345</a>'), false, false]] },
  'a new limit for a type of XSD that has some': { of: r(seq(el('a', 'xs:byte'))), change: u => u.limit('r/a', 'minimum', 0), to: [['name="a" type="xs:byte"/>', `name="a">${type('xs:byte', '<xs:minInclusive value="0"/>')}</xs:element>`]], messages: [[m('<a>-1</a>'), true, false], [m('<a>0</a>'), true, true], [m('<a>128</a>'), false, false]] },
  'a limit for an attribute': { of: r('<xs:attribute name="v" type="xs:integer" use="required"/>'), change: u => u.limit('r/v', 'maximum', 9), to: [['type="xs:integer" use="required"/>', `use="required">${type('xs:integer', '<xs:maxInclusive value="9"/>')}</xs:attribute>`]], messages: [[m('', ' v="10"'), true, false], [m('', ' v="9"'), true, true]] },
  'a limit as the file says it': { of: r(seq(inType('a', 'xs:integer', '<xs:minExclusive value="0"/><xs:maxExclusive value="11"/>'))), change: u => { u.limit('r/a', 'maximum', 5); u.limit('r/a', 'minimum', 3); }, to: [['minExclusive value="0"', 'minExclusive value="2"'], ['value="11"', 'value="6"']], messages: [[m('<a>6</a>'), true, false], [m('<a>5</a>'), true, true], [m('<a>2</a>'), true, false], [m('<a>3</a>'), true, true]] },
  'a limit that is in no value itself': { of: r(seq(inType('a', 'xs:decimal', '<xs:maxInclusive value="5"><xs:annotation/></xs:maxInclusive>'))), change: u => { u.limit('r/a', 'maximum', undefined); u.limit('r/a', 'exclusiveMaximum', 5); }, to: [['<xs:maxInclusive', '<xs:maxExclusive'], ['</xs:maxInclusive', '</xs:maxExclusive']], messages: [[m('<a>5</a>'), true, false], [m('<a>4.99</a>'), true, true]] },
  'the digits': { of: r(seq(inType('a', 'xs:decimal', '<xs:totalDigits value="5"/>'))), change: u => { u.limit('r/a', 'totalDigits', 4); u.limit('r/a', 'fractionDigits', 1); }, to: [['value="5"/>', 'value="4"/><xs:fractionDigits value="1"/>']], messages: [[m('<a>1.25</a>'), true, false], [m('<a>123.5</a>'), true, true], [m('<a>12345</a>'), true, false]] },
  'one length becomes two': { of: r(seq(inType('a', 'xs:string', '<xs:length value="3"/>'))), change: u => u.limit('r/a', 'maxLength', 5), to: [['<xs:length value="3"/>', '<xs:minLength value="3"/><xs:maxLength value="5"/>']], messages: [[m('<a>1234</a>'), false, true], [m('<a>12</a>'), false, false], [m('<a>123456</a>'), false, false]] },
  'a limit less': { of: r(seq(inType('a', 'xs:string', '<xs:minLength value="2"/><xs:maxLength value="3"/>'))), change: u => u.limit('r/a', 'minLength', undefined), to: [['<xs:minLength value="2"/>', '']], messages: [[m('<a>1</a>'), false, true], [m('<a>1234</a>'), false, false]] },
  'another pattern': { of: r(seq(inType('a', 'xs:string', '<xs:pattern value="[A-Z]{2}"/>'))), change: u => u.limit('r/a', 'pattern', '[A-Z]{3}\\d'), to: [['[A-Z]{2}', '[A-Z]{3}\\d']], messages: [[m('<a>AB</a>'), true, false], [m('<a>ABC1</a>'), false, true]] },
  'other allowed values': { of: r(seq(inType('a', 'xs:string', '<xs:enumeration value="A"/><xs:enumeration value="B"><xs:annotation><xs:documentation>Bee</xs:documentation></xs:annotation></xs:enumeration><xs:enumeration value="C"/>'))), change: u => u.limit('r/a', 'enum', ['x<y', 'B', 'D']), to: [['<xs:enumeration value="A"/>', '<xs:enumeration value="x&lt;y"/>'], ['<xs:enumeration value="C"/>', '<xs:enumeration value="D"/>']], messages: [[m('<a>A</a>'), true, false], [m('<a>B</a>'), true, true], [m('<a>x&lt;y</a>'), false, true], [m('<a>D</a>'), false, true]] },
  'a list of allowed values': { of: r(seq(el('a', 'xs:integer', 'default="2"'))), change: u => u.limit('r/a', 'enum', [1, 2]), to: [['type="xs:integer" default="2"/>', `default="2">${type('xs:integer', '<xs:enumeration value="1"/><xs:enumeration value="2"/>')}</xs:element>`]], messages: [[m('<a>3</a>'), true, false], [m('<a>01</a>'), true, true], [m('<a/>'), true, true]] },
  'a default': { of: r(seq(el('a', 'xs:date'))), change: u => { u.field('r/a').default = '2026-01-31'; }, to: [['type="xs:date"', 'type="xs:date" default="2026-01-31"']], messages: [[m('<a/>'), false, true], [m(''), false, false]] },
  'another default': { of: r('<xs:attribute name="v" type="xs:int" default="1"/>'), change: u => { u.field('r/v').default = 7; }, to: [['"1"', '"7"']], messages: [[m(''), true, true]] },
  'no default': { of: r(seq(el('a', 'xs:int', 'default="1"'))), change: u => { delete u.field('r/a').default; }, to: [[' default="1"', '']], messages: [[m('<a/>'), true, false], [m('<a>1</a>'), true, true]] },
  'another fixed value': { of: r(seq(el('a', 'xs:int', 'fixed="1"'))), change: u => u.limit('r/a', 'enum', [2]), to: [['fixed="1"', 'fixed="2"']], messages: [[m('<a>1</a>'), true, false], [m('<a>2</a>'), false, true]] },
  'another name for an element': { of: r(seq(el('a'), el('b'))), change: u => { u.field('r/a').name = 'größe'; }, to: [['name="a"', 'name="größe"']], messages: [[m('<a/><b/>'), true, false], [m('<größe/><b/>'), false, true]] },
  'another name for an attribute': { of: r('<xs:attribute name="v" type="xs:int"/>'), change: u => { u.field('r/v').name = 'w'; }, to: [['name="v"', 'name="w"']], messages: [[m('', ' v="1"'), true, false], [m('', ' w="1"'), false, true], [m('', ' w="x"'), false, false]] },
  'two names that change places': { of: r(seq(el('a', 'xs:int'), el('b', 'xs:date'))), change: u => { const [a, b] = [u.field('r/a'), u.field('r/b')]; a.name = 'b'; b.name = 'a'; }, to: [['name="a"', 'name="b"'], ['name="b" type="xs:date"', 'name="a" type="xs:date"']], messages: [[m('<b>1</b><a>2026-01-01</a>'), false, true], [m('<a>1</a><b>2026-01-01</b>'), true, false]] },
  'a name in a choice': { of: r(`<xs:choice maxOccurs="9">${el('a')}${el('b')}</xs:choice>`), change: u => { u.field('r/a').name = 'c'; }, to: [['name="a"', 'name="c"']], messages: [[m('<c/><b/>'), false, true]] },
  'another name where any attribute is taken': { of: r('<xs:attribute name="v" type="xs:int"/><xs:anyAttribute processContents="lax"/>'), change: u => { u.field('r/v').name = 'w'; }, to: [['name="v"', 'name="w"']], messages: [[m('', ' v="1"'), true, true], [m('', ' v="x"'), false, true], [m('', ' w="x"'), true, false]] },
  'another name where any element is taken': { of: r(`<xs:sequence>${el('a', 'xs:int')}<xs:any processContents="lax" minOccurs="0"/></xs:sequence>`), change: u => { u.field('r/a').name = 'b'; }, to: [['name="a"', 'name="b"']], messages: [[m('<a>1</a>'), true, false], [m('<b>1</b><a>x</a>'), false, true]] },
  'everything at once': { of: r(seq(el('a', 'xs:string', 'minOccurs="0"'))), change: u => { const e = u.field('r/a'); Object.assign(e, { name: 'k', required: true, nullable: true, description: 'K' }); u.limit('r/k', 'maxLength', 2); }, to: [['name="a" type="xs:string" minOccurs="0"/>', `name="k" minOccurs="1" nillable="true"><xs:annotation><xs:documentation>K</xs:documentation></xs:annotation>${type('xs:string', '<xs:maxLength value="2"/>')}</xs:element>`]], messages: [[m('<k>12</k>'), false, true], [m('<k>123</k>'), false, false], [m('<k xsi:nil="1"/>'), false, true], [m(''), true, false]] },
};
/** Not letter by letter in one step: later pairs can have what an earlier one has written. */
const with_ = (text: string, to: [string, string][]) => { const at = to.map(([a, b]) => { if (text.split(a).length !== 2) throw new Error(`"${a}" is there ${text.split(a).length - 1} times`); return { i: text.indexOf(a), a, b }; }).sort((x, y) => y.i - x.i); return at.reduce((s, { i, a, b }) => s.slice(0, i) + b + s.slice(i + a.length), text); };
const run = async (text: string | Uint8Array, change: Change, more?: Parameters<typeof imported>[1]) => { const i = await imported([{ path: 'a.xsd', bytes: typeof text === 'string' ? bytes(text) : text }], more); if (!i) throw new Error('It cannot be imported'); return (await update(i, change)).answer; };
const reasons = (a: UpdateAnswer) => [a.problem, ...a.rows.flatMap(x => x.reasons.map(y => y.text))].filter(x => x !== undefined).join('\n');

// Some tests below ask both, and go on with one of them if the other is not there. Then this is seen here.
test.skipIf(!hasLint)('xmllint is there, and judges every edit of this file', () => expect(judged([{ files: { 'a.xsd': r(seq(el('a'))) } }])[0].xmllint).toEqual({ schema: true, why: '', messages: [] }));
test.skipIf(!hasJava)('Java is there, and judges every edit of this file', () => expect(judged([{ files: { 'a.xsd': r(seq(el('a'))) } }])[0].java).toEqual({ schema: true, why: '', messages: [] }));

describe('what is written', async () => {
  const all = Object.entries(WRITTEN), after = await Promise.all(all.map(([, w]) => run(w.of, w.change)));
  test.each(all.map(([name, w], i) => [name, w, i] as const))('%s', (_, w, i) => {
    expect(reasons(after[i])).toBe('');
    expect(textOf(after[i].files![0].bytes)).toBe(with_(w.of, w.to));
    expect(after[i].files![0].hunks!.length).toBeGreaterThan(0); expect(after[i].files![0].places!.flatMap(p => p.ids)).toEqual(expect.arrayContaining(after[i].rows.map(x => x.id)));
  });
  const made = after.map(a => a.files?.[0].bytes ?? bytes('')), said = judged(all.flatMap(([, w], i): Case[] => { const messages = w.messages.map(x => x[0]); return [{ files: { 'a.xsd': w.of }, messages }, { files: { 'a.xsd': made[i] }, messages }]; }));
  const wanted = all.flatMap(([name, w]) => [[name, true, w.messages.map(x => x[1])], [name, true, w.messages.map(x => x[2])]]), got = (who: 'java' | 'xmllint') => said.map((s, i) => [all[i >> 1][0], s[who]!.schema, s[who]!.messages]);
  test.skipIf(!hasLint)('xmllint: every file is valid, and the messages fit as they should', () => expect(got('xmllint')).toEqual(wanted));
  test.skipIf(!hasJava)('Java: every file is valid, and the messages fit as they should', () => expect(got('java')).toEqual(wanted));
});

const ITEMS = (content: string, more = '', key = '<xs:key name="k"><xs:selector xpath="t:i"/><xs:field xpath="t:id"/></xs:key>') => r(seq(`<xs:element name="i" maxOccurs="9"><xs:complexType>${content}</xs:complexType></xs:element>`, `<xs:element name="u" minOccurs="0" maxOccurs="9"><xs:complexType><xs:attribute name="to" type="xs:string"/></xs:complexType></xs:element>`), more, key);
const REFER = '<xs:key name="k"><xs:selector xpath=".//t:i"/><xs:field xpath="t:id"/></xs:key><xs:keyref name="f" refer="t:k"><xs:selector xpath="t:u"/><xs:field xpath="@to"/></xs:keyref><xs:unique name="q"><xs:selector xpath="t:i"/><xs:field xpath="t:id"/><xs:field xpath="@v"/></xs:unique>';
const REFUSED: Record<string, [of: string, change: Change, reason: string]> = {
  'a type with a name': [r(seq(el('a', 'Short')), SHORT), u => u.limit('Short', 'maxLength', 3), 'This type has a name, so it can be used in several places'],
  'the name of a type': [r(seq(el('a', 'Short')), SHORT), u => { u.named('Short').name = 'Long'; }, 'Changing it is a later step'],
  'a field in a type that is used twice': [r(seq(el('a', 'T'), el('b', 'T')), `<xs:complexType name="T">${seq(el('x'))}</xs:complexType>`), u => { u.field('T/x').name = 'y'; }, 'It is in "T", which is used in 2 places'],
  'a field in a base type': [xt(`<xs:element name="r" type="E"/><xs:complexType name="B">${seq(el('x'))}</xs:complexType><xs:complexType name="E"><xs:complexContent><xs:extension base="B">${seq(el('y'))}</xs:extension></xs:complexContent></xs:complexType>`), u => { u.field('B/x').name = 'z'; }, 'fields come from this place of the original'],
  'a field in a group': [r('<xs:group ref="G"/>', `<xs:group name="G">${seq(el('x'))}</xs:group>`), u => { u.field('r/x').name = 'y'; }, 'It is in the group "G", which others can use'],
  'an attribute in a group': [r('<xs:attributeGroup ref="G"/>', '<xs:attributeGroup name="G"><xs:attribute name="x"/></xs:attributeGroup>'), u => { u.field('r/x').name = 'y'; }, 'It is in the group "G"'],
  'a restriction': [xt(`<xs:element name="r" type="E"/><xs:complexType name="B">${seq(el('x', 'xs:string', 'minOccurs="0"'))}</xs:complexType><xs:complexType name="E"><xs:complexContent><xs:restriction base="B">${seq(el('x'))}</xs:restriction></xs:complexContent></xs:complexType>`), u => { u.field('E/x').required = false; }, 'It is in a type that restricts another one'],
  'how often, in a choice': [r(`<xs:choice>${el('a')}${el('b')}</xs:choice>`), u => list(u, 'r/a', { minItems: 1 }), 'It is one of several alternatives'],
  'how often, in a group that can be left out': [r(`<xs:sequence>${el('z')}<xs:sequence minOccurs="0">${el('a')}${el('b')}</xs:sequence></xs:sequence>`), u => { u.field('r/a').required = true; }, 'It is in a group of elements that can be left out or repeated'],
  'a list in "xs:all"': [r(`<xs:all>${el('a')}</xs:all>`), u => list(u, 'r/a', { minItems: 1 }), 'It is in "xs:all"'],
  'a list for an attribute': [r('<xs:attribute name="v" type="xs:string"/>'), u => list(u, 'r/v', {}), 'An attribute can be there only once'],
  'null for an attribute': [r('<xs:attribute name="v" type="xs:string"/>'), u => { u.field('r/v').nullable = true; }, 'An attribute cannot be null'],
  'an optional element before "xs:any"': [r(`<xs:sequence>${el('a')}<xs:any minOccurs="0" processContents="lax"/></xs:sequence>`), u => { u.field('r/a').required = false; }, 'It is not clear whether an element belongs to'],
  'a name that is there already': [r(seq(el('a'), el('b'))), u => { u.field('r/a').name = 'b'; }, 'There is another "b" here already'],
  'a name that XML does not have': [r(seq(el('a'))), u => { u.field('r/a').name = 'net weight'; }, '"net weight" is not a name that every XML program takes'],
  'a name that only newer programs know': [r(seq(el('a'))), u => { u.field('r/a').name = 'm\u00B2'; }, 'is not a name that every XML program takes'],
  'the name of a global element that is used': [r(seq('<xs:element ref="g"/>'), el('g')), u => { u.field('r/g').name = 'h'; }, 'The name belongs to the global part that is used here'],
  'an element that is there twice': [r(seq(el('a'), el('b'), el('a'))), u => { u.behindList('r/a'); }, ''],
  'a required attribute with a default': [r('<xs:attribute name="v" type="xs:int" default="1"/>'), u => { u.field('r/v').required = true; }, 'An attribute with a default cannot be required'],
  'null and always the same value': [r(seq(el('a', 'xs:int', 'fixed="1"'))), u => { u.field('r/a').nullable = true; }, 'It always has the same value, so it cannot be null'],
  'another type for a fixed value': [r(seq(el('a', 'xs:int', 'fixed="1"'))), u => { u.field('r/a').type = { builtin: 'string' }; }, 'Only this value can be changed'],
  'a list in one text': [r(seq(el('a', 'xs:NMTOKENS'))), u => u.limit('r/a', 'maxLength', 3), 'The type here is a list in one text'],
  'a list in one text, inside of the element': [r(seq('<xs:element name="a"><xs:simpleType><xs:restriction><xs:simpleType><xs:list itemType="xs:token"/></xs:simpleType><xs:minLength value="1"/></xs:restriction></xs:simpleType></xs:element>')), u => u.limit('r/a', 'pattern', 'A'), 'The type here is a list in one text'],
  'a second pattern, for a type with a name': [r(seq(el('a', 'P')), '<xs:simpleType name="P"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]*"/></xs:restriction></xs:simpleType>'), u => u.limit('r/a', 'pattern', '[A-Z]{2}'), 'The type that is used here has a pattern too'],
  'a second pattern, inside of the element': [r(seq(inType('a', 'P', '<xs:maxLength value="4"/>')), '<xs:simpleType name="P"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]*"/></xs:restriction></xs:simpleType>'), u => u.limit('r/a', 'pattern', '[A-Z]{2}'), 'The type that this one is made from has a pattern too'],
  'one of several types': [r(seq(el('a', 'U')), '<xs:simpleType name="U"><xs:union memberTypes="xs:int xs:date"/></xs:simpleType>'), u => u.limit('r/a', 'enum', [1]), 'The type here is a list in one text, or one of several types'],
  'an ID': [r(seq(el('a', 'xs:ID'))), u => { u.field('r/a').type = { builtin: 'integer' }; }, 'The original has "ID" here'],
  'looser than the type': [r(seq(el('a', 'Short')), SHORT), u => u.limit('r/a', 'maxLength', 9), 'is more than the type that this is made from allows'],
  'a limit that belongs to the type': [r(seq(inType('a', 'Short', '<xs:minLength value="1"/>')), SHORT), u => u.limit('r/a', 'maxLength', undefined), '"maxLength" comes from the type that this one is made from'],
  'a limit that is "fixed"': [r(seq(inType('a', 'F', '<xs:minLength value="1"/>')), '<xs:simpleType name="F"><xs:restriction base="xs:string"><xs:maxLength value="4" fixed="true"/></xs:restriction></xs:simpleType>'), u => u.limit('r/a', 'maxLength', 3), 'does not allow another limit here ("fixed")'],
  'several patterns': [r(seq(inType('a', 'xs:string', '<xs:pattern value="a"/><xs:pattern value="b"/>'))), u => u.limit('r/a', 'pattern', 'c'), 'The original has several patterns here'],
  'a pattern that is none in XSD': [r(seq(el('a'))), u => u.limit('r/a', 'pattern', '^a(?=b)'), 'This pattern is not possible in XSD'],
  'a limit that UDM could not show': [r(seq(inType('a', 'xs:base64Binary', '<xs:maxLength value="4"/>'))), u => { u.field('r/a').type = { builtin: 'string' }; }, 'The original has "maxLength" here, and UDM could not show it'],
  'the text beside attributes': [r(seq('<xs:element name="a"><xs:complexType><xs:simpleContent><xs:extension base="xs:string"><xs:attribute name="v"/></xs:extension></xs:simpleContent></xs:complexType></xs:element>')), u => { u.field('r/a/value').type = { builtin: 'integer' }; }, 'This is the text of an element that has attributes or other elements too'],
  'an object instead of a value': [r(seq(el('a'))), u => { u.field('r/a').type = u.define({ type: { object: { elements: [] } } }); }, 'A single value cannot become an object'],
  'a condition of XSD 1.1': [r(`${seq(el('a'))}<xs:assert test="a != ''"/>`), u => { u.field('r/a').required = false; }, 'has a condition that is not followed'],
  'a note for a program with the name': [r(seq(el('a')), '<xs:annotation><xs:appinfo>path: r/a</xs:appinfo></xs:annotation>').replace(/(<xs:element name="r">.*<\/xs:element>)(<xs:annotation>.*<\/xs:annotation>)/s, '$2$1'), u => { u.field('r/a').name = 'b'; }, 'is a note for a program'],
  'several languages': [r(seq('<xs:element name="a" type="xs:string"><xs:annotation><xs:documentation xml:lang="en">One</xs:documentation><xs:documentation xml:lang="de">Eins</xs:documentation></xs:annotation></xs:element>')), u => { u.field('r/a').description = 'Two'; }, 'The original has descriptions in several languages'],
  'a description with elements': [r(seq('<xs:element name="a" type="xs:string"><xs:annotation><xs:documentation>One <b>two</b></xs:documentation></xs:annotation></xs:element>')), u => { u.field('r/a').description = 'Two'; }, 'The description in the original contains elements or comments'],
  'the description of a global element, away': [r(seq('<xs:element ref="g"/>'), '<xs:element name="g" type="xs:string"><xs:annotation><xs:documentation>G</xs:documentation></xs:annotation></xs:element>'), u => { delete u.field('r/g').description; }, 'The description belongs to the global element'],
  'the description of a global element that fields show': [r(seq('<xs:element ref="g"/>'), '<xs:element name="g" type="xs:string"><xs:annotation><xs:documentation>G</xs:documentation></xs:annotation></xs:element>'), u => { u.named('g').description = 'H'; }, 'A field has no description in the original, and shows this one: "g"'],
  'a new field': [r(seq(el('a'))), u => u.add('r', 'b', { builtin: 'string' }), 'A new field cannot be written into the original yet'],
  'a field less': [r(seq(el('a'), el('b'))), u => u.drop('r/b'), 'A field cannot be taken out of the original yet'],
  'examples': [r(seq(el('a'))), u => { u.field('r/a').examples = ['x']; }, 'XSD has no place for examples'],
  'deprecated': [r(seq(el('a'))), u => { u.field('r/a').deprecated = true; }, 'XSD cannot say that something is deprecated'],
  'no entry twice': [r(seq(el('a', 'xs:string', 'maxOccurs="9"'))), u => u.limit('r/a', 'uniqueItems', true), 'XSD cannot say here that no entry is there twice'],
  'another order of the values': [r(seq(inType('a', 'xs:string', '<xs:enumeration value="A"/><xs:enumeration value="B"/>'))), u => u.limit('r/a', 'enum', ['B', 'A']), 'The order of the allowed values has no meaning in XSD'],
  // Keys
  'another name in a path with "*"': [ITEMS(seq(el('id')), '', '<xs:key name="k"><xs:selector xpath="*"/><xs:field xpath="t:id"/></xs:key>'), u => { u.field('r/i').name = 'j'; }, 'stands for all names'],
  'another name in one of two paths': [ITEMS(seq(el('id')), '', '<xs:unique name="k"><xs:selector xpath="t:i|t:u"/><xs:field xpath="t:id"/></xs:unique>'), u => { u.field('r/i').name = 'j'; }, 'It is not certain'],
  'another name for one of two elements that a path finds': [r(seq(`<xs:element name="x"><xs:complexType>${seq(el('i'))}</xs:complexType></xs:element>`, `<xs:element name="y"><xs:complexType>${seq(el('i'))}</xs:complexType></xs:element>`), '', '<xs:unique name="k"><xs:selector xpath=".//t:i"/><xs:field xpath="."/></xs:unique>'), u => { u.field('r/x/i').name = 'j'; }, 'leads to several elements with this name'],
  'another name in a path beside "xs:any"': [ITEMS(`<xs:sequence>${el('id')}<xs:any namespace="##other" processContents="lax"/></xs:sequence>`), u => { u.field('r/i/id').name = 'nr'; }, 'elements that the files do not describe'],
  'the field of a key can be missing': [ITEMS(seq(el('id'))), u => { u.field('r/i/id').required = false; }, 'Messages without this would still be refused by the rule "k"'],
  'the field of a key as a list': [ITEMS(seq(el('id'))), u => list(u, 'r/i/id', { minItems: 1 }), 'needs one value here, and not a list'],
  'the field of a key as null': [ITEMS(seq(el('id'))), u => { u.field('r/i/id').nullable = true; }, 'Its value counts for the rule "k"'],
  'another type for the field of a key': [ITEMS(seq(el('id'))), u => { u.field('r/i/id').type = { builtin: 'integer' }; }, 'compares this value with others'],
  // The mistakes that Java found in the trials of E1, and the rules did not
  'a default that is not one of the new values': [r(seq(inType('a', 'xs:string', '<xs:enumeration value="1"/><xs:enumeration value="2"/>', 'default="1"'))), u => u.limit('r/a', 'enum', ['2', '3']), 'The default value "1" does not fit'],
  'a default that does not fit a new type': [r(seq(el('a', 'xs:string', 'default="x"'))), u => { const e = u.field('r/a'); e.type = { builtin: 'binary' }; delete e.default; e.default = 'eA'; }, 'is no value of the type "base64Binary"'],
  'a default for binary content, where it is not certain': [r(seq(el('a', 'xs:base64Binary'))), u => { u.field('r/a').default = 'eHh4'; }, 'may not fit the type and its limits'],
  'a default for a pattern that is not understood here': [r(seq(inType('a', 'xs:token', '<xs:pattern value="\\*|([\\i-[:]][\\c-[:]]*:)?[\\i-[:]][\\c-[:]]*\\*?"/>'))), u => { u.field('r/a').default = '1'; }, 'fit the type and its limits'],
  'a default for an object with text': [r(seq('<xs:element name="a"><xs:complexType mixed="true"><xs:sequence><xs:element name="b" type="xs:string"/></xs:sequence></xs:complexType></xs:element>')), u => { u.field('r/a').default = ''; }, 'Only a single value with a certain type can have a default'],
  'a default for one of several types': [r(`<xs:attribute name="v" type="U"/>`, '<xs:simpleType name="U"><xs:union memberTypes="xs:NCName xs:date"/></xs:simpleType>'), u => { u.field('r/v').default = '1'; }, 'Only a single value with a certain type can have a default'],
  'another type below a type with a name': [r(seq(el('a', 'Short')), SHORT), u => { u.named('Short').type = { builtin: 'integer' }; }, 'This type has a name, so it can be used in several places'],
  'the name of a global attribute': [r('<xs:attribute ref="g"/>', '<xs:attribute name="g" type="xs:string"/>'), u => { u.field('r/g').name = 'h'; }, 'The name belongs to the global part that is used here'],
  'values that are not in the type below': [r(seq(inType('a', 'V', '<xs:enumeration value="A"/>')), '<xs:simpleType name="V"><xs:restriction base="xs:string"><xs:enumeration value="A"/><xs:enumeration value="B"/></xs:restriction></xs:simpleType>'), u => u.limit('r/a', 'enum', ['A', 'C']), 'The value "C" is not allowed by the type that this is made from'],
};
describe('what is refused, and why', () => {
  test.each(Object.entries(REFUSED).filter(([, x]) => x[2]))('%s', async (_, [of, change, reason]) => { const a = await run(of, change); expect(reasons(a)).toContain(reason); expect(a.files).toBeUndefined(); });
  test('a reason names the file and the line', async () => { const a = await run(r(seq(el('a'), '\n<xs:any minOccurs="0"/>')), u => { u.field('r/a').examples = [1]; u.field('r/a').name = 'x y'; }); expect(a.rows[0].reasons.map(x => [x.file, x.line])).toEqual([[undefined, undefined], ['a.xsd', 1]]); });
  test('one change that is refused stops the file, and can be taken back', async () => {
    const a = await run(r(seq(el('a'), el('b'))), u => { u.field('r/a').description = 'A'; u.field('r/b').deprecated = true; });
    expect(a.files).toBeUndefined(); expect(a.rows.map(x => [x.at, x.state, x.options?.map(o => o.choice)])).toEqual([['r / a', 'updated', undefined], ['r / b', 'unsupported', ['undo']]]);
  });
  test('a type that something else uses, which was not imported', async () => {
    const a = await run(xt(`<xs:element name="r" type="T"/><xs:element name="s" type="T"/><xs:complexType name="T">${seq(el('x'))}</xs:complexType>`), u => { u.field('T/x').name = 'y'; }, { chosen: ['element r'] }); expect(reasons(a)).toContain('used in 2 places');
    const b = await run(xt(`<xs:element name="s" type="T"/><xs:complexType name="T">${seq(el('x'))}</xs:complexType>`), u => { u.field('T/x').name = 'y'; }, { chosen: ['type T'] }); expect(reasons(b)).toContain('also used by a part that was not imported (line 1)');
  });
  test('several files are a later step, also for a description', async () => {
    const i = (await imported([{ path: 'a.xsd', bytes: bytes(xt(`<xs:include schemaLocation="b.xsd"/><xs:element name="r"><xs:complexType>${seq(el('a', 'B'))}</xs:complexType></xs:element>`)) }, { path: 'b.xsd', bytes: bytes(xt('<xs:simpleType name="B"><xs:restriction base="xs:string"/></xs:simpleType>')) }]))!;
    const { answer: a } = await update(i, u => { u.field('r/a').description = 'x'; }); expect(a.files).toBeUndefined(); expect(reasons(a)).toContain('Writing into an XSD with several files is a later step');
  });
  test('a file is missing: a description can be written, and nothing else. The one for "xml:" is no problem', async () => {
    const of = (ns: string) => xt(`<xs:import namespace="${ns}" schemaLocation="there.xsd"/><xs:element name="r"><xs:complexType>${seq(el('a'))}</xs:complexType></xs:element>`), gone = of('urn:other');
    expect(reasons(await run(gone, u => { u.field('r/a').description = 'x'; }))).toBe(''); expect(reasons(await run(gone, u => { u.field('r/a').required = false; }))).toContain('A part of the schema is missing ("urn:other")');
    expect(reasons(await run(of('http://www.w3.org/XML/1998/namespace'), u => { u.field('r/a').required = false; }))).toBe('');
  });
});

describe('what is said about messages with the old name', () => {
  const G = '<xs:attributeGroup name="G"><xs:anyAttribute processContents="lax"/></xs:attributeGroup>', B = '<xs:complexType name="B"><xs:anyAttribute processContents="lax"/></xs:complexType>', v = '<xs:attribute name="v" type="xs:int"/>', fromB = `<xs:complexContent><xs:extension base="B">${v}</xs:extension></xs:complexContent>`;
  test.each<[string, string, string, boolean]>([
    ['nothing else is taken', r(v), 'r/v', false], ['any attribute', r(`${v}<xs:anyAttribute/>`), 'r/v', true], ['any attribute of another namespace', r(`${v}<xs:anyAttribute namespace="##other"/>`), 'r/v', false], ['in a group', r(`${v}<xs:attributeGroup ref="G"/>`, G), 'r/v', true], ['in the base type', r(fromB, B), 'r/v', true],
    ['any element, and it is an attribute', r(`<xs:sequence><xs:any processContents="lax"/></xs:sequence>${v}`), 'r/v', false], ['any element', r(`<xs:sequence>${el('v')}<xs:any namespace="##targetNamespace" processContents="lax"/></xs:sequence>`), 'r/v', true], ['any element of another namespace', r(`<xs:sequence>${el('v')}<xs:any namespace="##other" processContents="lax"/></xs:sequence>`), 'r/v', false],
    ['only in the element beside it', r(seq(el('v'), '<xs:element name="z"><xs:complexType><xs:sequence><xs:any/></xs:sequence></xs:complexType></xs:element>')), 'r/v', false],
  ])('%s', async (_, of, path, open) => { const a = await run(of, u => { u.field(path).name = 'w'; }); expect(reasons(a)).toBe(''); expect(a.rows[0].notes.some(n => n.startsWith('Messages with the name "v" can still fit'))).toBe(open); expect(a.rows[0].notes.some(n => n === 'Messages with the name "v" do not fit any more')).toBe(!open); });
  test('a key still counts when the element that it looks at can be missing', async () => { const a = await run(ITEMS(seq(el('id'))), u => { u.field('r/i').required = false; }); expect(reasons(a)).toBe(''); expect(a.rows[0].notes).toContain('Messages without this fit here, but the rule "k" (key, line 1) still counts for them'); });
});
describe('keys', () => {
  const of = ITEMS(`${seq(el('id'))}<xs:attribute name="v" type="xs:string"/>`, '', REFER);
  const wanted: [string, Change, [string, string][], (s: string) => string][] = [
    ['the element that a key looks at', u => { u.field('r/i').name = 'item'; }, [['name="i"', 'name="item"'], ['xpath=".//t:i"', 'xpath=".//t:item"'], ['xpath="t:i"', 'xpath="t:item"']], s => s.replace(/<(\/?)i(?=[ >])/g, '<$1item')],
    ['the field of a key', u => { u.field('r/i/id').name = 'nr'; }, [], s => s.replaceAll('id>', 'nr>')],
    ['an attribute of a "keyref"', u => { u.field('r/u/to').name = 'ref'; }, [['name="to"', 'name="ref"'], ['"@to"', '"@ref"']], s => s.replaceAll(' to=', ' ref=')],
    ['an attribute of "unique"', u => { u.field('r/i/v').name = 'w'; }, [['name="v"', 'name="w"'], ['"@v"', '"@w"']], s => s.replaceAll(' v=', ' w=')],
  ];
  const messages = ['<i v="1"><id>1</id></i><i v="1"><id>2</id></i><u to="2"/>', '<i><id>1</id></i><i><id>1</id></i>', '<i><id>1</id></i><u to="2"/>', '<i v="1"><id>1</id></i><i v="1"><id>1</id></i>', '<i><id>1</id></i><u/>'].map(x => m(x)), fit = [true, false, false, false, true];
  test('a new name is written into every path that leads to it, and each rule still refuses the same messages', async () => {
    const all = await Promise.all(wanted.map(([, c]) => run(of, c)));
    wanted.forEach(([name, , to], i) => { expect(reasons(all[i]), name).toBe(''); if (to.length) expect(textOf(all[i].files![0].bytes), name).toBe(with_(of, to)); });
    expect(textOf(all[1].files![0].bytes)).toBe(of.replace('name="id"', 'name="nr"').replaceAll('xpath="t:id"', 'xpath="t:nr"'));
    expect(all[0].rows[0].notes.join(' ')).toContain('The new name is written into the paths of the rule "k" (key, line 1) and the rule "q" (unique, line 1) too');
    expect(all[0].files![0].places!.map(p => p.how).sort()).toEqual(['name', 'reference', 'reference']);
    const said = judged([{ files: { 'a.xsd': of }, messages }, ...wanted.map(([, , , f], i) => ({ files: { 'a.xsd': all[i].files![0].bytes }, messages: messages.map(f) }))]);
    for (const s of said) for (const x of [s.xmllint, s.java]) if (x) expect([x.schema, x.messages]).toEqual([true, fit]);
  });
  test('limits of a field do not touch its key, and a name with the same letters in another namespace neither', async () => {
    const a = await run(of, u => u.limit('r/i/id', 'maxLength', 5)); expect(reasons(a)).toBe('');
    const b = await run(xt(`<xs:element name="r"><xs:complexType>${seq('<xs:element name="i" type="xs:string" form="unqualified"/>')}</xs:complexType><xs:unique name="q"><xs:selector xpath="i"/><xs:field xpath="."/></xs:unique></xs:element>`), u => { u.field('r/i').name = 'j'; }); expect(reasons(b)).toBe(''); expect(textOf(b.files![0].bytes)).toContain('xpath="j"');
  });
});

describe('the layout of the file stays', () => {
  const LONG = `<?xml version="1.0"?>
<!-- Orders -->
<schema xmlns="http://www.w3.org/2001/XMLSchema"
        xmlns:o="urn:o"
        targetNamespace="urn:o">
\t<element name="r">
\t\t<complexType>
\t\t\t<sequence>
\t\t\t\t<!-- first -->
\t\t\t\t<element
\t\t\t\t\tname='a'
\t\t\t\t\ttype='string' />
\t\t\t\t<element name="b" ><simpleType><restriction base="o:B"><maxLength value="7"/></restriction></simpleType></element> <!-- after -->
\t\t\t\t<element name="c">
\t\t\t\t\t<simpleType>
\t\t\t\t\t\t<restriction base="string">
\t\t\t\t\t\t\t<enumeration value="1"/> <!-- one -->
\t\t\t\t\t\t\t<enumeration value="2"/>
\t\t\t\t\t\t</restriction>
\t\t\t\t\t</simpleType>
\t\t\t\t</element>
\t\t\t\t<element name="d" type="string"></element>
\t\t\t</sequence>
\t\t</complexType>
\t</element>
\t<simpleType name="B"><restriction base="string"/></simpleType>
</schema>
<?end?>
`;
  test('new lines, tabs, comments, quotes and a file without a prefix for XSD', async () => {
    const a = await run(LONG, u => { u.field('r/a').required = false; u.limit('r/a', 'maxLength', 3); u.field('r/a').description = 'A'; u.limit('r/b', 'maxLength', 6); u.limit('r/c', 'enum', ['1', '3']); u.field('r/d').type = u.ref('B'); u.field('r/d').description = 'D'; }), T = '\t\t\t\t';
    expect(reasons(a)).toBe('');
    expect(textOf(a.files![0].bytes)).toBe(changed(LONG,
      [`${T}\ttype='string' />`, `${T}\tminOccurs="0">\n${T}\t<annotation>\n${T}\t\t<documentation>A</documentation>\n${T}\t</annotation>\n${T}\t<simpleType>\n${T}\t\t<restriction base="string">\n${T}\t\t\t<maxLength value="3"/>\n${T}\t\t</restriction>\n${T}\t</simpleType>\n${T}</element>`],
      ['value="7"', 'value="6"'], ['<enumeration value="2"/>', '<enumeration value="3"/>'],
      ['<element name="d" type="string"></element>', `<element name="d" type="o:B">\n${T}\t<annotation>\n${T}\t\t<documentation>D</documentation>\n${T}\t</annotation>\n${T}</element>`]));
    for (const s of judged([{ files: { 'a.xsd': LONG } }, { files: { 'a.xsd': a.files![0].bytes } }])) for (const x of [s.xmllint, s.java]) if (x) expect([x.schema, x.why]).toEqual([true, '']);
  });
  test('no prefix for the namespace of a type', async () => expect(reasons(await run(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:o"><xs:element name="r"><xs:complexType><xs:sequence><xs:element name="a" type="xs:string"/></xs:sequence></xs:complexType></xs:element><xs:simpleType name="B"><xs:restriction base="xs:string"/></xs:simpleType></xs:schema>`, u => { u.field('r/a').type = u.ref('B'); }))).toContain('The file has no prefix for the namespace of "B"'));
  const COUNTRY = `<?xml version="1.0" encoding="@"?>\r\n${xs(`\r\n  <xs:element name="r"><xs:complexType><xs:sequence>\r\n    <xs:element name="straße" type="xs:string"/>\r\n  </xs:sequence></xs:complexType></xs:element>\r\n`)}`;
  const inBytes = (name: string, s: string): Uint8Array => { const text = s.replace('@', name.replace(/ .*/, '')); return name.startsWith('UTF-16') ? new Uint8Array([0xFF, 0xFE, ...Buffer.from(text, 'utf16le')]) : name === 'UTF-8 with a mark' ? new Uint8Array([0xEF, 0xBB, 0xBF, ...Buffer.from(text)]) : name === 'ISO-8859-1' ? new Uint8Array(Buffer.from(text, 'latin1')) : new Uint8Array(Buffer.from(text)); };
  test.each(['UTF-8', 'UTF-8 with a mark', 'UTF-16', 'ISO-8859-1', 'US-ASCII'])('%s, with letters that it has and that it does not have', async name => {
    const ascii = name === 'US-ASCII', one = !name.startsWith('UTF'), file = ascii ? COUNTRY.replace('straße', 'street') : COUNTRY, a = await run(inBytes(name, file), u => { const e = u.all.flatMap(d => 'object' in d.type ? d.type.object.elements : [])[0]; e.description = 'é ą\n€'; e.default = 'ł'; });
    expect(reasons(a)).toBe('');
    const [e, l, eu, p] = one ? [ascii ? '&#xE9;' : 'é', '&#x142;', '&#x20AC;', '&#x105;'] : ['é', 'ł', '€', 'ą'];
    expect([...a.files![0].bytes]).toEqual([...inBytes(name, file.replace('type="xs:string"/>', `type="xs:string" default="${l}">\r\n      <xs:annotation>\r\n        <xs:documentation>${e} ${p}\r\n${eu}</xs:documentation>\r\n      </xs:annotation>\r\n    </xs:element>`))]);
    for (const s of judged([{ files: { 'a.xsd': a.files![0].bytes }, messages: ['<r><street/></r>'] }])) for (const x of [s.xmllint, s.java]) if (x) expect([x.schema, x.why, x.messages]).toEqual([true, '', [ascii]]);
    const b = await run(inBytes(name, file), u => { u.all.flatMap(d => 'object' in d.type ? d.type.object.elements : [])[0].name = 'łódź'; });
    // The name is a value of the schema, so "&#x…;" is the letter itself for every program that reads it.
    expect([...b.files![0].bytes]).toEqual([...inBytes(name, file.replace(/straße|street/, one ? ascii ? '&#x142;&#xF3;d&#x17A;' : '&#x142;ód&#x17A;' : 'łódź'))]);
    for (const s of judged([{ files: { 'a.xsd': b.files![0].bytes }, messages: ['<r><łódź/></r>', '<r><lodz/></r>'] }])) for (const x of [s.xmllint, s.java]) if (x) expect([x.schema, x.why, x.messages]).toEqual([true, '', [true, false]]);
    // A path of a key is another thing: there, a letter that the file does not have is refused.
    if (one) { const c = await run(inBytes(name, `<?xml version="1.0" encoding="@"?>${xs('<xs:element name="r"><xs:complexType><xs:sequence><xs:element name="i" type="xs:string" maxOccurs="9"/></xs:sequence></xs:complexType><xs:unique name="q"><xs:selector xpath="i"/><xs:field xpath="."/></xs:unique></xs:element>')}`), u => { u.field('r/i').name = 'łódź'; }); expect(c.files).toBeUndefined(); expect(reasons(c)).toContain(`cannot be written here, because the file is in ${name}`); }
  });
});

describe('a file that was not valid before', () => {
  const WRONG = r(seq(el('a', 'xs:integer', 'default="x"'), el('b')), '<xs:simpleType name="S"><xs:restriction base="xs:string"><xs:minLength value="5"/><xs:maxLength value="2"/></xs:restriction></xs:simpleType>');
  test('its own mistakes stay, and a new one is found', async () => {
    const a = await run(WRONG, u => { u.field('r/b').required = false; }, { chosen: ['element r'] }); expect(reasons(a)).toBe('');
    const b = await run(WRONG, u => { u.field('r/b').name = 'a'; }, { chosen: ['element r'] }); expect(reasons(b)).toContain('There is another "a" here already');
    const said = judged([{ files: { 'a.xsd': WRONG } }, { files: { 'a.xsd': a.files![0].bytes } }]);
    for (const who of ['xmllint', 'java'] as const) if (said[0][who]) { expect(said[0][who]!.schema).toBe(false); expect(said[1][who]!.why.replace(/^\S*?a\.xsd\S*/, '')).toBe(said[0][who]!.why.replace(/^\S*?a\.xsd\S*/, '')); }
  });
  test('a value that was wrong is not hidden by a change beside it', async () => expect(reasons(await run(WRONG, u => u.limit('r/a', 'minimum', 1), { chosen: ['element r'] }))).toContain('The default value "x" of the original does not fit'));
});

test('the schema, its IDs and the files of the import are not touched by an export', async () => {
  const b = bytes(r(seq(el('a')))), i = (await imported([{ path: 'a.xsd', bytes: b }]))!, was = structuredClone(i.doc), { answer, udm } = await update(i, u => { u.field('r/a').name = 'b'; }), now = structuredClone(udm.doc);
  expect(answer.files).toHaveLength(1); expect(i.doc).toEqual(was); expect(udm.doc).toEqual(now); expect(udm.field('r/b').id).toBe(was.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : [])[0].id); expect(sameBytes(b, i.files[0].bytes)).toBe(true); expect(textOf(b)).toContain('name="a"');
});

describe('two schemas from one XSD', () => {
  const of = r(`${seq('\n<xs:element name="a" type="xs:string"/>', '\n<xs:element name="b" type="xs:string"/>')}<xs:attribute name="v" type="xs:string"/>`);
  const both = async (mine: Change, theirs: Change) => { const i = (await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, a = await update(i, mine), b = await update(i, theirs); return { alone: a.answer, answer: await updateOriginal({ ...i, doc: a.udm.doc, others: [{ path: 'schemas/second.udm.json', name: 'Second', ...i, doc: { ...b.udm.doc, id: 'udm_second' } }] }) }; };
  test('other places, also when lines move: each export has only its own changes', async () => {
    const { alone, answer } = await both(u => { u.field('r/a').description = 'One\ntwo\nthree'; }, u => { u.field('r/b').required = false; u.field('r/v').required = true; }); expect(alone.files).toHaveLength(1);
    expect([answer.files, answer.others![0].changes, answer.others![0].conflicts]).toEqual([alone.files, 2, []]);
  });
  test('two descriptions with different numbers of lines: what comes after them has moved, and is not changed', async () => {
    const { alone, answer } = await both(u => { u.field('r/a').description = 'One\ntwo\nthree'; }, u => { u.field('r/b').description = 'One'; }); expect(alone.files).toHaveLength(1);
    expect([answer.files, answer.others![0].conflicts]).toEqual([alone.files, []]);
  });
  test('the same attribute in two ways is a conflict at its line, and the same change is none', async () => {
    const { answer } = await both(u => { u.field('r/b').name = 'c'; }, u => { u.field('r/b').name = 'd'; });
    expect(answer.files).toBeUndefined(); expect(answer.others![0].conflicts).toEqual([{ file: 'a.xsd', line: 3, text: '"Second" changes the same part of this file in another way' }]);
    const same = await both(u => { u.field('r/b').name = 'c'; }, u => { u.field('r/b').name = 'c'; }); expect([same.answer.files, same.answer.others![0].conflicts]).toEqual([same.alone.files, []]);
  });
  test('a change of the other one that cannot be written yet stops only what is at the same place', async () => {
    const at = async (p: string) => (await both(u => { u.field('r/a').name = 'c'; }, u => { u.field(p).deprecated = true; })).answer; const far = await at('r/b'); expect(far.others![0].conflicts).toEqual([]); expect(far.files).toHaveLength(1); const near = await at('r/a'); expect(near.files).toBeUndefined(); expect(near.others![0].conflicts[0].text).toContain('cannot be written yet');
  });
});

test('random changes in random schemas: UDM and both validators say the same about each message, before and after', async () => {
  const COUNT = Number(process.env.XSD_COUNT ?? 220), FROM = Number(process.env.XSD_FROM ?? 0), kinds: Record<string, [number, number]> = {}, cases: Case[] = [], wanted: { where: string; before: boolean[]; after: boolean[]; ordered: boolean[] }[] = [];
  for (let n = FROM; n < FROM + COUNT; n++) {
    const x = new Random(n + 5000), { text, message } = randomXsd(x), i = await imported([{ path: 'a.xsd', bytes: bytes(text) }]);
    if (!i) continue;
    const said = Array.from({ length: 12 }, message), start = i.doc.definitions.find(d => d.name === 'Root')!.id, sees = (doc: typeof i.doc, m: string) => fits(doc.definitions, start, parseXml(m).value as Node), ids = i.doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements.map(e => e.id) : []);
    for (let k = 0; k < 3 && ids.length; k++) {
      const id = x.one(ids), KINDS: Record<string, (e: Element, u: Udm) => void> = {
        name: e => { e.name += 'X'; }, 'how often': e => { e.required = !e.required; }, description: e => { e.description = 'Text'; },
        type: (e, u) => { e.type = x.one([{ builtin: 'date' }, { builtin: 'integer' }, { builtin: 'string' }, u.ref('Code'), u.ref('Small')]); },
        length: (e, u) => u.limit2(e, 'maxLength', 1 + x.below(3)), values: (e, u) => u.limit2(e, 'enum', x.one([['x'], ['AB', 'ab'], [1, 7]])), largest: (e, u) => u.limit2(e, 'maximum', x.below(9)),
        list: (e, u) => { e.type = u.define({ type: { array: { items: e.type, ...e.required && { minItems: 1 }, ...x.chance(0.5) && { maxItems: 2 } } } }); },
      }, kind = x.one(Object.keys(KINDS)), { answer: a, udm } = await update(i, u => KINDS[kind](u.all.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.id === id)!, u)), where = `${n} ${kind} ${id}\n${text}`;
      expect(a.problem, where).toBeUndefined(); kinds[kind] ??= [0, 0];
      if (!a.files) { kinds[kind][1]++; expect(reasons(a), where).not.toBe(''); continue; }
      // The field had this already.
      if (!a.rows.length) { expect(a.files[0].bytes, where).toEqual(i.files[0].bytes); continue; }
      kinds[kind][0]++;
      // Messages that have a field under its new name are needed too.
      const old = i.doc.definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.id === id)!, all = said.flatMap(m => kind === 'name' ? [m, { ...m, text: old.role === 'attribute' ? m.text.replaceAll(` ${old.name}=`, ` ${old.name}X=`) : m.text.replace(new RegExp(`(</?)${old.name}(?=[ >])`, 'g'), `$1${old.name}X`) }] : [m]), messages = all.map(m => m.text);
      cases.push({ files: { 'a.xsd': text }, messages }, { files: { 'a.xsd': a.files[0].bytes }, messages }); wanted.push({ where: `${where}\n${a.files[0].hunks!.map(h => h.now.join('\n')).join('\n')}`, before: messages.map(m => sees(i.doc, m)), after: messages.map(m => sees(udm.doc, m)), ordered: all.map(m => m.ordered) });
    }
  }
  if (!process.env.XSD_COUNT) for (const [k, [ok]] of Object.entries(kinds)) expect(ok, k).toBeGreaterThan(5);
  const verdicts = judged(cases); let compared = 0, changes = 0;
  wanted.forEach((w, i) => { for (const who of ['xmllint', 'java'] as const) {
    const a = verdicts[i * 2][who], b = verdicts[i * 2 + 1][who];
    if (!a || !b || !a.schema) continue;
    expect([b.schema, b.why], `${who} ${w.where}`).toEqual([true, '']);
    // Where UDM is not the same as the XSD already before, such as for the order of fields, there is nothing to compare.
    if (w.before.some((x, k) => w.ordered[k] && x !== a.messages[k])) continue;
    w.after.forEach((x, k) => { if (!w.ordered[k] || (!w.before[k] && !a.messages[k] && x && !b.messages[k] && /minOccurs|maxOccurs/.test(w.where) && w.where.includes('xs:choice'))) return; compared++; if (x !== w.before[k]) changes++; expect(b.messages[k], `${who} ${w.where}\n${cases[i * 2 + 1].messages![k]}`).toBe(x); });
  } });
  if ((hasJava || hasLint) && !process.env.XSD_COUNT) { expect(compared).toBeGreaterThan(1000); expect(changes).toBeGreaterThan(100); }
  if (process.env.XSD_COUNT) console.log(kinds, compared, changes);
}, 120_000);

// The last check: the new file is imported again, and compared with the UDM of the architect. Here the edit itself is
// wrong on purpose. The plan and the file agree with each other, the file is a valid XSD, and every name in it is found.
// So none of the checks before can see it.
describe('the last check finds a file that is valid and says something else', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const of = r(`${seq(inType('a', 'xs:string', '<xs:maxLength value="9"/>'), el('b', 'xs:string'), el('c', 'xs:string', 'maxOccurs="9"'), inType('d', 'xs:string', '<xs:enumeration value="A"/><xs:enumeration value="B"/>'))}<xs:attribute name="v" type="xs:string"/>`);
  const { set, add } = XmlEdit.prototype;
  /** Each value of this attribute is written as another one. */
  const instead = (key: string, value: string) => () => { vi.spyOn(XmlEdit.prototype, 'set').mockImplementation(function (this: XmlEdit, p, k, v) { set.call(this, p, k, k === key ? value : v); }); };
  const FAULTS: Record<string, { change: Change; fault: () => void; bad: [string, string]; at: string; found: string; checks?: true }> = {
    'a limit': { change: u => u.limit('r/a', 'maxLength', 5), fault: instead('value', '6'), bad: ['value="9"', 'value="6"'], at: 'r / a', found: 'maxLength' },
    'how often': { change: u => u.limit('r/c', 'maxItems', 5), fault: instead('maxOccurs', '7'), bad: ['maxOccurs="9"', 'maxOccurs="7"'], at: 'r / c', found: 'maximum entries was 7, is 5' },
    'required': { change: u => { u.field('r/v').required = true; }, fault: instead('use', 'optional'), bad: ['name="v" type="xs:string"', 'name="v" type="xs:string" use="optional"'], at: 'r / v', found: 'required' },
    'an allowed value': { change: u => u.limit('r/d', 'enum', ['A', 'B', 'C']), fault: () => { vi.spyOn(XmlEdit.prototype, 'add').mockImplementation(function (this: XmlEdit, p, i, n: Fresh) { add.call(this, p, i, { ...n, attrs: { value: 'c' } }); }); }, bad: ['value="B"/>', 'value="B"/><xs:enumeration value="c"/>'], at: 'r / d', found: 'enum was .*"c".*, is .*"C"' },
    'a type': { change: u => { u.field('r/b').type = { builtin: 'date' }; }, fault: instead('type', 'xs:dateTime'), bad: ['name="b" type="xs:string"', 'name="b" type="xs:dateTime"'], at: 'r / b', found: '', checks: true },
  };
  test.each(Object.entries(FAULTS))('%s', async (_, { change, fault, bad, at, found, checks }) => {
    const b = bytes(of), i = (await imported([{ path: 'a.xsd', bytes: b }, ]))!, before = structuredClone({ doc: i.doc, companion: i.companion }), both: Change = u => { change(u); u.field('r/v').description = 'Not wrong'; };
    fault();
    const { answer, udm } = await update(i, both), now = structuredClone(udm.doc);
    expect(answer.files).toBeUndefined(); expect(answer.planned).toBeUndefined();
    // Another type than the chosen one is found even earlier.
    if (checks) expect(answer.problem).toContain('it is not what it should be');
    else {
      const [wrong] = answer.rows.filter(x => x.at === at); expect(wrong.state).toBe('unsupported');
      expect(wrong.reasons[0].text).toContain(`With this change, reading the original again gives something else: ${at}`); expect(wrong.reasons[0].text).toMatch(new RegExp(found)); expect(wrong.options?.map(o => o.choice)).toEqual(['undo']);
      // The other change keeps its place in the report. It is not blamed.
      if (at !== 'r / v') expect(answer.rows.filter(x => x.at === 'r / v').map(x => [x.state, x.reasons])).toEqual([['updated', []]]);
    }
    // Nothing that was given in is different, and nothing is remembered: without the fault, the same request works.
    expect(sameBytes(b, bytes(of)) && sameBytes(i.files[0].bytes, bytes(of))).toBe(true); expect({ doc: i.doc, companion: i.companion }).toEqual(before); expect(udm.doc).toEqual(now);
    vi.restoreAllMocks();
    const good = await updateOriginal({ ...i, doc: udm.doc }); expect(reasons(good)).toBe(''); expect(good.files).toHaveLength(1);
    // The wrong file really is a valid XSD, so no validator could have said it.
    for (const s of judged([{ files: { 'a.xsd': with_(of, [bad]) } }])) for (const x of [s.xmllint, s.java]) if (x) expect([x.schema, x.why]).toEqual([true, '']);
  });
  test('another schema from the same file is still compared with, and is not changed', async () => {
    const i = (await imported([{ path: 'a.xsd', bytes: bytes(of) }]))!, second = await update(i, u => { u.field('r/b').name = 'z'; }), other = { path: 'schemas/second.udm.json', name: 'Second', ...i, doc: { ...second.udm.doc, id: 'udm_second' } }, was = structuredClone(other), first = await update(i, FAULTS['a limit'].change);
    FAULTS['a limit'].fault();
    const a = await updateOriginal({ ...i, doc: first.udm.doc, others: [other] }); expect(a.files).toBeUndefined(); expect(a.others![0]).toMatchObject({ changes: 1, conflicts: [] }); expect(other).toEqual(was);
    vi.restoreAllMocks(); expect((await updateOriginal({ ...i, doc: first.udm.doc, others: [other] })).files).toHaveLength(1);
  });
});
