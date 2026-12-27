import { describe, expect, test } from 'vitest';
import { compareNumbers, fits, newProblems, problems } from '../../src/domain/convert/xsdRules';
import { graph, xt } from './xsdFiles';
import { hasJava, hasLint, judged } from './judges';

const el = (n: string, t = 'xs:string', o = '') => `<xs:element name="${n}" type="${t}" ${o}/>`, body = (c: string) => xt(`<xs:element name="r"><xs:complexType>${c}</xs:complexType></xs:element>`), seq = (...e: string[]) => body(`<xs:sequence>${e.join('')}</xs:sequence>`);
const simple = (base: string, own: string) => xt(`<xs:simpleType name="S"><xs:restriction base="xs:string">${base}</xs:restriction></xs:simpleType><xs:simpleType name="T"><xs:restriction base="S">${own}</xs:restriction></xs:simpleType>`);
const restricts = (base: string, own: string) => xt(`<xs:complexType name="B"><xs:sequence>${base}${el('b', 'xs:string', 'minOccurs="0"')}</xs:sequence></xs:complexType><xs:complexType name="R"><xs:complexContent><xs:restriction base="B"><xs:sequence>${own}</xs:sequence></xs:restriction></xs:complexContent></xs:complexType>`);
const extend = (base: string, own: string) => xt(`<xs:complexType name="B">${base}</xs:complexType><xs:complexType name="E"><xs:complexContent><xs:extension base="B">${own}</xs:extension></xs:complexContent></xs:complexType>`);
const keyed = (what: string, id: string) => xt(`<xs:element name="r"><xs:complexType><xs:sequence><xs:element name="i" maxOccurs="9"><xs:complexType><xs:sequence>${id}</xs:sequence></xs:complexType></xs:element></xs:sequence></xs:complexType><xs:${what} name="u"><xs:selector xpath="t:i"/><xs:field xpath="t:id"/></xs:${what}></xs:element>`);
const any = '<xs:any namespace="##any" processContents="lax" minOccurs="0"/>', opt = 'minOccurs="0"';

/** What the application finds, then what xmllint and Java say about the same file. Where they do not agree, it is written here so that everybody sees it. */
const CASES: [string, string, string | undefined, lint: boolean, java: boolean][] = [
  ['an optional element beside "any"', seq(el('a', 'xs:string', opt), any), 'ambiguous', false, false],
  ['a required element beside "any"', seq(el('a'), any), undefined, true, true],
  ['the same name twice, the first one optional', seq(el('a', 'xs:string', opt), el('a')), 'ambiguous', false, false],
  ['the same name twice, both required', seq(el('a'), el('b', 'xs:string', opt), el('a')), undefined, true, true],
  ['the same name in both ways of a choice', body(`<xs:choice>${el('a')}${el('a')}</xs:choice>`), 'ambiguous', true, false],
  ['an element that repeats, and the same name after it', seq(el('a', 'xs:string', 'maxOccurs="3"'), el('a')), 'ambiguous', false, false],
  ['exactly two times, and the same name after it', seq(el('a', 'xs:string', 'minOccurs="2" maxOccurs="2"'), el('a')), undefined, false, true], // A mistake of xmllint.
  ['a substitute for the element beside it', xt(`${el('h')}<xs:element name="s" type="xs:string" substitutionGroup="h"/><xs:complexType name="T"><xs:sequence><xs:element ref="h" minOccurs="0"/><xs:element ref="s"/></xs:sequence></xs:complexType>`), 'ambiguous', false, false],
  ['an extension that starts as its base ends', extend(`<xs:sequence>${el('a', 'xs:string', opt)}</xs:sequence>`, `<xs:sequence>${el('a')}</xs:sequence>`), 'ambiguous', false, false],
  ['the same name with two types', seq(el('a'), el('b'), el('a', 'xs:integer')), 'two-types', true, false],
  ['a default that does not fit', seq(el('a', 'xs:integer', 'default="x"')), 'default', false, false],
  ['required, with a default', body('<xs:attribute name="a" type="xs:string" use="required" default="x"/>'), 'default', false, false],
  ['"xs:all" with an element two times', body(`<xs:all>${el('a', 'xs:string', 'maxOccurs="2"')}</xs:all>`), 'all', false, false],
  ['longer than the base allows', simple('<xs:maxLength value="5"/>', '<xs:maxLength value="9"/>'), 'looser', false, false],
  ['shorter than the base allows', simple('<xs:minLength value="5"/>', '<xs:minLength value="2"/>'), 'looser', false, false],
  ['a value that the base does not have', simple('<xs:enumeration value="a"/>', '<xs:enumeration value="b"/>'), 'value', false, false],
  ['a value that the own pattern does not allow', simple('', '<xs:pattern value="[0-9]"/><xs:enumeration value="b"/>'), 'value', true, true],
  ['a number that is outside of the base', xt('<xs:simpleType name="N"><xs:restriction base="xs:byte"><xs:maxInclusive value="200"/></xs:restriction></xs:simpleType>'), 'value', false, false],
  ['a substitute with another type', xt(`${el('h')}<xs:element name="s" type="xs:integer" substitutionGroup="h"/>`), 'substitute', false, false],
  ['an attribute that the base has too', extend('<xs:attribute name="a" type="xs:string"/>', '<xs:attribute name="a" type="xs:string"/>'), 'attribute-twice', false, false],
  ['a restriction that is right', restricts(el('a', 'xs:string', opt), el('a')), undefined, true, true],
  ['a restriction, and its base has another name', restricts(el('x', 'xs:string', opt), el('a', 'xs:string', opt)), 'restriction', true, false],
  ['a restriction, and its base requires the field', restricts(el('a'), el('a', 'xs:string', opt)), 'restriction', true, false],
  ['a restriction, and its base has another type', restricts(el('a', 'xs:integer'), el('a')), 'restriction', true, false],
  ['a restriction to a type that is made from it', restricts(el('a', 'xs:decimal'), el('a', 'xs:integer')), undefined, true, true],
  ['a key with an optional field', keyed('key', el('id', 'xs:string', opt)), 'key-field', true, true],
  ['a key with a field that can be null', keyed('key', el('id', 'xs:string', 'nillable="true"')), 'key-field', true, true],
  ['"unique" with an optional field', keyed('unique', el('id', 'xs:string', opt)), undefined, true, true],
  ['a key with a field that is no value', keyed('key', '<xs:element name="id"><xs:complexType><xs:sequence/></xs:complexType></xs:element>'), 'key-field', true, true],
  ['two types with one name', xt('<xs:simpleType name="T"><xs:restriction base="xs:string"/></xs:simpleType><xs:complexType name="T"/>'), 'name-twice', false, false],
  ['a type made of itself', xt('<xs:complexType name="A"><xs:complexContent><xs:extension base="B"/></xs:complexContent></xs:complexType><xs:complexType name="B"><xs:complexContent><xs:extension base="A"/></xs:complexContent></xs:complexType>'), 'circle', false, false],
  ['an attribute with a type for elements', xt('<xs:complexType name="C"/><xs:complexType name="T"><xs:attribute name="a" type="C"/></xs:complexType>'), 'wrong-kind', false, false],
];
test.each(CASES)('%s', async (_, xsd, rule) => { expect([...new Set(problems(await graph(xsd)).map(p => p.rule))]).toEqual(rule ? [rule] : []); });
describe('the same files, judged by others', () => {
  const said = hasJava || hasLint ? judged(CASES.map(c => ({ files: { 'a.xsd': c[1] } }))) : [];
  test.skipIf(!hasLint)('xmllint', () => expect(CASES.map((c, i) => [c[0], said[i].xmllint!.schema])).toEqual(CASES.map(c => [c[0], c[3]])));
  test.skipIf(!hasJava)('Java', () => expect(CASES.map((c, i) => [c[0], said[i].java!.schema])).toEqual(CASES.map(c => [c[0], c[4]])));
  // Neither of them is enough, and neither are both.
  test('some mistakes are seen by nobody else', () => expect(CASES.filter(c => c[2] && c[3] && c[4]).length).toBeGreaterThan(2));
});

test('a mistake that was there before does not count', async () => {
  const bad = seq(el('a', 'xs:integer', 'default="x"'), el('b')), before = await graph(bad);
  expect(newProblems(before, await graph(bad.replace('name="b"', 'name="c"')))).toEqual([]);
  expect(newProblems(before, await graph(bad.replace('name="b" type="xs:string"', 'name="b" type="xs:string" default="1" fixed="1"'))).map(p => p.pointer)).toEqual(['/nodes/0/nodes/0/nodes/0/nodes/1']);
});
test('a type that is too large to check is said, and not passed over', async () => {
  const deep = (n: number): string => n ? `<xs:sequence minOccurs="0" maxOccurs="9">${deep(n - 1)}${deep(n - 1)}</xs:sequence>` : el('a');
  expect(problems(await graph(body(deep(9)))).map(p => p.rule)).toContain('too-large');
});
test('days and times: only what exists, and nothing is said where programs do not agree', async () => {
  const g = await graph(xt(`<xs:element name="e" type="xs:string"/>`)), t = (b: string, ...v: string[]) => v.map(x => fits(g, x, { builtIn: b })), all = (n: number, x: boolean | undefined) => Array.from({ length: n }, () => x);
  expect(t('date', '2024-02-29', '2000-02-29', ' 2026-12-31Z ', '2026-01-01+14:00')).toEqual(all(4, true)); expect(t('date', '2023-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-01+14:30', '2026-01-01T00:00:00', '10:00:00')).toEqual(all(8, false));
  expect(t('date', '0000-01-01', '-0044-03-15', '12026-01-01')).toEqual(all(3, undefined)); expect(t('time', '24:00:00', '10:00:60')).toEqual(all(2, undefined));
  expect(t('time', '23:59:59.999', '00:00:00Z')).toEqual(all(2, true)); expect(t('time', '25:00:00', '10:60:00', '10:00', 'T10:00:00')).toEqual(all(4, false));
  expect(t('dateTime', '2026-01-31T10:00:00-05:00')).toEqual([true]); expect(t('dateTime', '2026-01-31', '2026-01-31 10:00:00', '2026-02-31T10:00:00')).toEqual(all(3, false));
});
test('values, compared without losing a digit', async () => {
  expect([compareNumbers('9007199254740993', '9007199254740992'), compareNumbers('0.10', '.1'), compareNumbers('-1', '-0.5'), compareNumbers('+5', '5.'), compareNumbers('x', '1'), compareNumbers('.', '1')]).toEqual([1, 0, -1, 0, undefined, undefined]);
  const g = await graph(xt(`<xs:element name="e" type="xs:string"/>`)), t = (v: string, b: string) => fits(g, v, { builtIn: b });
  expect([t('1', 'byte'), t('200', 'byte'), t('1.5', 'integer'), t('true', 'boolean'), t('yes', 'boolean'), t('2020-01-01', 'date'), t('today', 'date'), t('a b', 'NMTOKEN'), t('1a', 'NCName'), t('INF', 'double')]).toEqual([true, false, false, true, false, true, false, false, false, true]);
});
test.skipIf(!hasJava)('Java stops at some of its own errors: this counts for one message, and not for the ones after it', () => {
  const of = seq(el('a', 'xs:string', opt), el('b', 'xs:string', 'minOccurs="0" maxOccurs="2"'), el('c'), `<xs:choice minOccurs="0" maxOccurs="2">${el('d', 'xs:string', 'minOccurs="0" maxOccurs="unbounded"')}</xs:choice>`, el('e', 'xs:string', 'maxOccurs="unbounded"')), m = (names: string) => `<r xmlns="urn:t">${[...names].map(x => `<${x}/>`).join('')}</r>`;
  expect(judged([{ files: { 'a.xsd': of }, messages: ['bbbcde', 'ce', 'cc', 'bbce'].map(m) }])[0].java!.messages).toEqual([false, true, false, true]);
});
