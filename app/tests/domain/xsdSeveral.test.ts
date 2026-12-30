import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Step } from '../../src/domain/convert/decide';
import { updateOriginal, type UpdateAnswer } from '../../src/domain/convert/update';
import { XsdPlanner } from '../../src/domain/convert/xsdUpdate';
import { hasJava, hasLint, judged } from './judges';
import { Random } from './random';
import { randomShared } from './xsdRandom';
import { agreed, imported, textOf, update, type Imported, type Udm } from './updating';
import { bytes, el, reasons, seq, type, with_, xs, xt, type Files } from './xsdFiles';

// An XSD in several files. Each change goes into the file that says it, all other files stay byte for byte, and what
// another file has to do with it (a name, a key, another namespace) is followed or refused with its reason.

const load = async (files: Files, more?: Parameters<typeof imported>[1]): Promise<Imported> => { const i = await imported(Object.entries(files).map(([path, x]) => ({ path, bytes: bytes(x) })), more); if (!i) throw new Error('It cannot be imported'); return i; };
/** The files that are different, and the test that all others are what they were. */
function written(i: Imported, a: UpdateAnswer): Record<string, string> {
  expect(reasons(a)).toBe(''); expect(a.files!.map(f => f.path)).toEqual(i.files.map(f => f.path));
  return Object.fromEntries(a.files!.flatMap((f, k) => { const same = Buffer.compare(f.bytes, i.files[k].bytes) === 0; expect([f.path, Boolean(f.hunks)]).toEqual([f.path, !same]); expect(Boolean(f.places?.length)).toBe(!same); return same ? [] : [[f.path, textOf(f.bytes)]]; }));
}
const complex = (n: string, content: string) => `<xs:complexType name="${n}">${content}</xs:complexType>`, simple = (n: string, own = '<xs:maxLength value="4"/>') => type('xs:string', own).replace('<xs:simpleType>', `<xs:simpleType name="${n}">`), root = (n: string, content: string, more = '') => `<xs:element name="${n}"><xs:complexType>${content}</xs:complexType>${more}</xs:element>`;
const include = (...f: string[]) => f.map(x => `<xs:include schemaLocation="${x}"/>`).join(''), from = (uri: string, f: string) => `<xs:import namespace="${uri}" schemaLocation="${f}"/>`;
/** With the namespace "urn:o" and the prefix "o:". */
const xo = (inner: string, attrs = '') => xs(inner, `xmlns:o="urn:o" targetNamespace="urn:o" elementFormDefault="qualified" ${attrs}`);
const valid = (i: Imported, a: UpdateAnswer) => { for (const v of judged([i.files, a.files!].map(l => ({ files: Object.fromEntries(l.map(f => [f.path, f.bytes])) })))) for (const j of [v.java, v.xmllint]) if (j) expect([j.schema, j.why]).toEqual([true, '']); };
afterEach(() => { vi.restoreAllMocks(); });

// "a.xsd" includes "b.xsd", which includes "a.xsd" again, and both use types of another namespace in a folder.
const SHOP: Files = {
  'a.xsd': xt(`${include('b.xsd')}${from('urn:o', 'common/o.xsd')}\n${root('r', seq(el('line', 'Line', 'maxOccurs="9"'), el('code', 'o:Code'), el('own', 'Own')), '<xs:key name="k"><xs:selector xpath="t:line"/><xs:field xpath="t:nr"/></xs:key>')}\n<xs:element name="note" type="xs:string"/>`, 'xmlns:o="urn:o"'),
  'b.xsd': xt(`${include('a.xsd')}${from('urn:o', 'common/o.xsd')}\n${complex('Line', seq(el('nr'), el('price', 'xs:decimal'), '<xs:element ref="note" minOccurs="0"/>', el('c', 'x:Code')))}\n${simple('Own')}`, 'xmlns:x="urn:o"').replaceAll('\n', '\r\n'),
  'common/o.xsd': xo(`${include('p.xsd')}\n${simple('Code')}\n${complex('Part', seq(el('p', 'o:Code')))}`),
  'common/p.xsd': xo(`\n${simple('Deep')}`),
};

describe('each change goes into the file that says it', () => {
  test('a field that is described in an included file', async () => {
    const i = await load(SHOP), { answer: a } = await update(i, u => { u.field('Line/price').required = false; u.field('Line/price').description = 'In euro'; });
    expect(written(i, a)).toEqual({ 'b.xsd': with_(SHOP['b.xsd'] as string, [['<xs:element name="price" type="xs:decimal"/>', '<xs:element name="price" type="xs:decimal" minOccurs="0"><xs:annotation><xs:documentation>In euro</xs:documentation></xs:annotation></xs:element>']]) });
    expect(a.files!.find(f => f.places)!.places!.map(p => [p.name, p.how])).toEqual([['price', 'change']]); valid(i, a);
  });
  test('changes in several files at once', async () => {
    const i = await load(SHOP), { answer: a, asked } = await agreed(i, u => { u.field('r/own').required = false; u.field('Line/price').name = 'cost'; u.limit('Code', 'maxLength', 5); }, true), out = written(i, a);
    expect(Object.keys(out)).toEqual(['a.xsd', 'b.xsd', 'common/o.xsd']); expect(out['common/o.xsd']).toBe(with_(SHOP['common/o.xsd'] as string, [['value="4"', 'value="5"']])); expect(asked.map(r => r.at)).toEqual(['Code']); valid(i, a);
  });
  test('a name in the path of a key that is in another file', async () => {
    const i = await load(SHOP), { answer: a } = await agreed(i, u => { u.field('Line/nr').name = 'number'; }, true);
    expect(written(i, a)).toEqual({ 'a.xsd': with_(SHOP['a.xsd'] as string, [['xpath="t:nr"', 'xpath="t:number"']]), 'b.xsd': with_(SHOP['b.xsd'] as string, [['name="nr"', 'name="number"']]) }); valid(i, a);
  });
  test('a new name for a type of another namespace: each file has its own prefix for it, and the question names all files', async () => {
    const i = await load(SHOP), change = (u: Udm) => { u.named('Code').name = 'Kode'; }, { answer: first } = await update(i, change), [row] = first.rows, option = row.options!.find(o => o.impact)!;
    expect(row.state).toBe('confirm'); expect(option.files).toEqual(['a.xsd', 'b.xsd', 'common/o.xsd']); expect(option.notes.join('\n')).toContain('The new name is written into its 3 references too, also in a.xsd, b.xsd');
    expect([...new Set(option.impact!.xsd![0].uses.map(u => u.file))].sort()).toEqual(['a.xsd', 'b.xsd', 'common/o.xsd']); expect(option.impact!.xsd![0].counts).toBeUndefined();
    const { answer: a } = await agreed(i, change, true), out = written(i, a);
    expect(out).toEqual({ 'a.xsd': with_(SHOP['a.xsd'] as string, [['"o:Code"', '"o:Kode"']]), 'b.xsd': with_(SHOP['b.xsd'] as string, [['"x:Code"', '"x:Kode"']]), 'common/o.xsd': with_(SHOP['common/o.xsd'] as string, [['name="Code"', 'name="Kode"'], ['"o:Code"', '"o:Kode"']]) }); valid(i, a);
  });
  test('without a change, all files come back as they are', async () => { const i = await load(SHOP), a = await updateOriginal(i); expect(written(i, a)).toEqual({}); });
  test('each file keeps its own encoding', async () => {
    const latin = (s: string) => new Uint8Array([...`<?xml version="1.0" encoding="ISO-8859-1"?>${s}`].map(c => c.charCodeAt(0))), files: Files = { 'a.xsd': `\uFEFF${xt(`${include('b.xsd')}${root('r', seq(el('a', 'B'), el('é')))}`)}`, 'b.xsd': latin(xt(`<!-- Größe -->${complex('B', `${seq(el('x'), '<xs:element name="l"><xs:complexType><xs:sequence><xs:element name="k" type="xs:string"/></xs:sequence></xs:complexType><xs:unique name="u"><xs:selector xpath="."/><xs:field xpath="t:k"/></xs:unique></xs:element>')}`)}`)) };
    const i = await load(files), { answer: a } = await update(i, u => { u.field('B/x').description = 'Größe in €'; u.field('r/é').required = false; });
    expect(reasons(a)).toBe(''); expect(new TextDecoder('latin1').decode(a.files![1].bytes)).toContain('Größe in &#x20AC;</xs:documentation>'); expect([...a.files![0].bytes.slice(0, 3)]).toEqual([0xEF, 0xBB, 0xBF]);
    // A path cannot have this letter in this file. The reason is only at the change that does not fit.
    const { answer: b } = await agreed(i, u => { u.field('B/l').type = u.field('B/l').type; u.behind(u.field('B/l').type); (u.behind(u.field('B/l').type).type as { object: { elements: { name: string }[] } }).object.elements[0].name = 'Ω'; u.field('r/é').required = false; }, true); expect(b.files).toBeUndefined(); expect(b.rows.map(x => x.state)).toEqual(['updated', 'conflict']); expect(reasons(b)).toContain('ISO-8859-1');
  });
});

describe('names over several files', () => {
  test('a name that is there already, in a file that the changed one does not know', async () => {
    const files: Files = { 'a.xsd': xt(`${include('b.xsd', 'c.xsd')}${root('r', seq(el('b', 'B'), el('c', 'C')))}`), 'b.xsd': xt(complex('B', seq(el('x')))), 'c.xsd': xt(complex('C', seq(el('y')))) };
    expect(reasons((await agreed(await load(files), u => { u.named('B').name = 'C'; }, true)).answer)).toContain('There is another "C" in the original already');
  });
  test('the same name in another namespace is something else, also for what was chosen in the import', async () => {
    const files: Files = { 'a.xsd': xt(`${from('urn:o', 'o.xsd')}${root('r', seq(el('t', 'T'), el('o', 'o:T')))}${complex('T', seq(el('x')))}`, 'xmlns:o="urn:o"'), 'o.xsd': xo(complex('T', seq(el('y')))) }, i = await load(files, { chosen: ['element r', 'type T'] });
    const other = i.doc.definitions.find(d => 'object' in d.type && d.type.object.elements.some(e => e.name === 'y'))!, { answer: a } = await agreed(i, u => { u.all.find(d => d.id === other.id)!.type = other.type; u.named('T').name = 'Mine'; }, true);
    expect(written(i, a)).toEqual({ 'a.xsd': (files['a.xsd'] as string).replaceAll('"T"', '"Mine"') }); valid(i, a); expect((await update(await load(files), u => { u.named('T').name = 'Mine'; })).answer.rows[0].state).toBe('confirm');
    // The second one got its name in UDM from the import, so the original has no such name that could change.
    expect(reasons((await agreed(i, u => { u.all.find(d => d.id === other.id)!.name = 'Other'; }, true)).answer)).toContain('This name is made by the import');
  });
  test('a type is only used in a file that leads to its file', async () => {
    const b = (more: string, attrs = '') => xt(`${more}${complex('B', seq(el('x')))}`, attrs), of = (b: string, attrs = 'xmlns:o="urn:o"'): Files => ({ 'a.xsd': xt(`${include('b.xsd', 'c.xsd')}${from('urn:o', 'o.xsd')}${root('r', seq(el('b', 'B'), el('c', 'C'), el('o', 'o:O')))}`, attrs), 'b.xsd': b, 'c.xsd': xt(simple('C')), 'o.xsd': xo(simple('O')) });
    const to = async (files: Files, name: string) => { const i = await load(files), r = await update(i, u => { u.field('B/x').type = u.ref(name); }); if (r.answer.files) valid(i, r.answer); return r.answer.files ? textOf(r.answer.files[i.files.findIndex(f => f.path === 'b.xsd')].bytes).match(/name="x" type="([^"]*)"/)![1] : reasons(r.answer); };
    expect(await to(of(b('')), 'C')).toBe('"C" is in c.xsd, and b.xsd neither includes nor imports that file. A new reference to another file is not written'); expect(await to(of(b(include('c.xsd'))), 'C')).toBe('t:C');
    expect(await to(of(b('', 'xmlns:q="urn:o"')), 'O')).toContain('b.xsd neither includes nor imports that file'); expect(await to(of(b(from('urn:o', 'o.xsd'), 'xmlns:q="urn:o"')), 'O')).toBe('q:O'); expect(await to(of(b(from('urn:o', 'o.xsd'))), 'O')).toContain('The file has no prefix for the namespace of "O" here');
    // It uses something of that file already.
    expect(await to(of(xt(`${complex('B', seq(el('x'), el('z', 'C')))}`)), 'C')).toBe('t:C');
  });
});

describe('one use only, over several files', () => {
  const of = (ref: string, o: string): Files => ({ 'a.xsd': xt(`${include('b.xsd')}${from('urn:o', 'o.xsd')}${root('r', seq(`<xs:element ref="${ref}"/>`, el('b', 'B')))}`, 'xmlns:o="urn:o"'), 'b.xsd': xt(`${include('a.xsd')}${from('urn:o', 'o.xsd')}${simple('S')}<xs:element name="g" type="S"/>${complex('B', seq(`<xs:element ref="${ref}"/>`))}`, 'xmlns:o="urn:o"').replace(' elementFormDefault="qualified"', ''), 'o.xsd': o });
  const o = xo('<xs:element name="g" type="xs:string"/>'), options = async (files: Files, field: string) => { const i = await load(files), { answer: a, udm } = await update(i, u => u.limit(field, 'maxLength', 3)); return { i, a, udm, row: a.rows[0] }; };
  test('the namespace of the new part follows the file that it is in', async () => {
    const { resolved } = await import('../../src/domain/convert/decide');
    for (const [field, file, form] of [['r/g', 'a.xsd', ''], ['B/g', 'b.xsd', ' form="qualified"']] as const) {
      const { i, udm, row } = await options(of('g', o), field), n = resolved(udm.doc, i.companion, row.id, row.options!.find(x => x.choice === 'only-here') as Step)!, a = await updateOriginal({ ...i, ...n });
      expect(Object.keys(written(i, a))).toEqual([file]); expect(written(i, a)[file]).toContain(`<xs:element name="g"${form}>${type('t:S', '<xs:maxLength value="3"/>')}</xs:element>`); valid(i, a);
    }
  });
  test('a part of another namespace cannot be copied, and it says why', async () => {
    const i = await load(of('o:g', o)), { answer: a } = await update(i, u => { u.field('r/g').nullable = true; }), [row] = a.rows;
    expect(row.options!.map(x => x.choice)).toEqual(['for-all', 'undo']); expect(row.options![0].files).toEqual(['o.xsd']); expect(row.options![0].impact!.xsd![0].single).toContain('"g" has the namespace "urn:o", and in the file of this use, a part of its own could not have it');
  });
  test('limits that would make a new part of the schema are refused, as in one file of which only some parts were imported', async () => {
    expect(reasons((await options(of('o:g', o), 'r/g')).a)).toContain('reading the original again gives something else');
    const i = await load({ 'a.xsd': xt(`${root('r', seq('<xs:element ref="g"/>', el('b', 'B')))}${complex('B', seq('<xs:element ref="g"/>'))}<xs:element name="g" type="xs:string"/>`) }, { chosen: ['element r'] });
    expect(reasons((await update(i, u => u.limit('r/g', 'maxLength', 3))).answer)).toContain('reading the original again gives something else');
  });
});

describe('a file without a namespace takes the one of the file that includes it', () => {
  const C = xs(`${simple('S')}${complex('C', seq(el('x', 'S'), el('y')))}`, 'elementFormDefault="qualified"');
  const ONE: Files = { 'a.xsd': xt(`${include('c.xsd')}${root('r', seq(el('c', 'C')))}`), 'c.xsd': C }, TWO: Files = { 'a.xsd': xt(`${include('c.xsd')}${from('urn:o', 'o.xsd')}${root('r', seq(el('c', 'C'), el('s', 'S'), '<xs:element ref="o:e"/>'))}`, 'xmlns:o="urn:o"'), 'o.xsd': xo(`${include('c.xsd')}<xs:element name="e" type="o:C"/>`), 'c.xsd': C };
  test('for one namespace, it is changed like any other file', async () => {
    const i = await load(ONE), { answer: a } = await update(i, u => { u.field('C/y').type = u.ref('S'); }); expect(written(i, a)).toEqual({ 'c.xsd': with_(C, [['name="y" type="xs:string"', 'name="y" type="S"']]) }); valid(i, a);
  });
  test('for two namespaces, it is asked, both are named, and both get it', async () => {
    const i = await load(TWO), change = (u: Udm) => { for (const d of u.all) if ('object' in d.type) for (const e of d.type.object.elements) if (e.name === 'y') { e.name = 'z'; return; } }, { answer: first } = await update(i, change), [row] = first.rows;
    expect(row.state).toBe('confirm'); expect(row.reasons[0].text).toContain('Its file has no namespace, and counts for 2 of them'); const option = row.options!.find(o => o.impact)!;
    expect(option.impact!.xsd![0].counts).toEqual(['urn:t', 'urn:o']); expect(option.follow).toHaveLength(1); expect(option.files).toEqual(['c.xsd']);
    const { answer: a } = await agreed(i, change, true); expect(written(i, a)).toEqual({ 'c.xsd': with_(C, [['name="y"', 'name="z"']]) }); valid(i, a);
  });
  test('a new name for its type is written into every file, for both namespaces', async () => {
    // UDM has a type for each of them, and both cannot get the same name.
    expect(reasons((await agreed(await load(TWO), u => { u.named('C').name = 'K'; }, true)).answer)).toContain('the schema has a part of its own for each of them');
    const i = await load({ ...TWO, 'a.xsd': (TWO['a.xsd'] as string).replace('<xs:element ref="o:e"/>', '') }), { answer: a } = await agreed(i, u => { u.named('C').name = 'K'; }, true);
    const out = written(i, a); expect(out['c.xsd']).toContain('<xs:complexType name="K">'); expect(out['a.xsd']).toContain('name="c" type="K"'); expect(out['o.xsd']).toContain('name="e" type="o:K"'); valid(i, a);
  });
  test('also if only one of both was imported', async () => {
    const files: Files = { ...TWO, 'a.xsd': (TWO['a.xsd'] as string).replace('<xs:element ref="o:e"/>', '') }, i = await load(files), { answer: a } = await update(i, u => { u.field('C/y').required = false; });
    expect(a.rows[0].state).toBe('confirm'); expect(a.rows[0].options!.find(o => o.impact)!.impact!.xsd![0].counts).toEqual(['urn:t', 'urn:o']);
  });
  test('a key for one of the two namespaces only', async () => {
    const i = await load({ ...TWO, 'a.xsd': (TWO['a.xsd'] as string).replace('<xs:element ref="o:e"/>', ''), 'o.xsd': xo(`${include('c.xsd')}${root('e', seq(el('i', 'o:C', 'maxOccurs="9"')), '<xs:key name="k"><xs:selector xpath="o:i"/><xs:field xpath="o:y"/></xs:key>')}`) });
    const { answer: a } = await agreed(i, u => { u.field('C/y').name = 'z'; }, true), out = written(i, a); expect(Object.keys(out)).toEqual(['c.xsd', 'o.xsd']); expect(out['o.xsd']).toContain('<xs:field xpath="o:z"/>'); valid(i, a);
    expect(reasons((await agreed(i, u => { u.field('C/y').required = false; }, true)).answer)).toMatch(/key, line 1 of o\.xsd/);
  });
  test('a type that is there for one of the two namespaces only', async () => {
    const files = { ...TWO, 'a.xsd': (TWO['a.xsd'] as string).replace('<xs:element ref="o:e"/>', '').replace(include('c.xsd'), include('c.xsd', 'd.xsd')), 'd.xsd': xs(simple('D')), 'c.xsd': C.replace('<xs:simpleType', `${include('d.xsd')}<xs:simpleType`) };
    // "c.xsd" includes it for both. Without that, only "a.xsd" has it.
    const to = async (files: Files) => { const i = await load(files); return { i, a: (await agreed(i, u => { u.field('C/y').type = u.ref('D'); }, true)).answer }; }, { i, a } = await to(files);
    expect(written(i, a)['c.xsd']).toContain('name="y" type="D"'); valid(i, a);
    const mine = { ...files, 'a.xsd': files['a.xsd'].replace(include('c.xsd', 'd.xsd'), include('c.xsd')).replace('</xs:schema>', `${simple('D')}</xs:schema>`), 'c.xsd': C.replace('<xs:simpleType', `${include('a2.xsd')}<xs:simpleType`), 'a2.xsd': xs('') }; expect(reasons((await to(mine)).a)).toContain('A new reference to another file is not written');
    expect(reasons((await to({ ...mine, 'c.xsd': C.replace('name="S"/>', 'name="S"/>').replace('type="S"', 'type="D"') , 'o.xsd': (TWO['o.xsd'] as string) })).a)).not.toBe('');
  });
  test('a reference that leads to another part in each of them, and a use in such a file', async () => {
    const g = '<xs:element name="g" type="S"/>', c = xs(`${simple('S')}${complex('C', seq('<xs:element ref="g"/>'))}`, 'elementFormDefault="qualified"'), at = (a: string, o: string, c: string): Files => ({ 'a.xsd': xt(`${include('c.xsd')}${from('urn:o', 'o.xsd')}${a}${root('r', seq(el('c', 'C'), el('d', 'C')))}`, 'xmlns:o="urn:o"'), 'o.xsd': xo(`${include('c.xsd')}${o}<xs:element name="e" type="o:C"/>`), 'c.xsd': c });
    expect(reasons((await update(await load(at(g, '<xs:element name="g" type="o:S"/>', c)), u => { u.field('C/g').nullable = true; })).answer)).toContain('the reference leads to another part in each of them');
    const { answer: a } = await update(await load(at('', '', c.replace('</xs:schema>', `${g}</xs:schema>`))), u => { u.field('C/g').nullable = true; });
    expect(a.rows[0].options!.map(o => o.choice)).toEqual(['for-all', 'undo']); expect(a.rows[0].options![0].impact!.xsd![0].single).toContain('the file of this use counts for several namespaces');
  });
  test('a name that means something else in each of them', async () => {
    const c = xs(complex('C', seq(el('x', 'S'), el('y'))), 'elementFormDefault="qualified"'), i = await load({ 'a.xsd': xt(`${include('c.xsd')}${from('urn:o', 'o.xsd')}${simple('S')}${root('r', seq(el('c', 'C'), '<xs:element ref="o:e"/>'))}`, 'xmlns:o="urn:o"'), 'o.xsd': xo(`${include('c.xsd')}${simple('S', '<xs:maxLength value="9"/>')}<xs:element name="e" type="o:C"/>`), 'c.xsd': c });
    const { answer: a } = await agreed(i, u => { for (const d of u.all) if ('object' in d.type) for (const e of d.type.object.elements) if (e.name === 'x') { e.type = { builtin: 'string' }; return; } }, true);
    expect(reasons(a)).toContain('This file counts for several namespaces, and the type is another one in each of them');
  });
});

describe('what is not certain, and what nobody planned', () => {
  test('a missing file stops everything but descriptions, in all files', async () => {
    const i = await load({ ...SHOP, 'common/o.xsd': (SHOP['common/o.xsd'] as string).replace('"p.xsd"', '"gone.xsd"') });
    expect(reasons((await update(i, u => { u.field('Line/price').required = false; })).answer)).toContain('gone.xsd" is not among the chosen files'); expect(Object.keys(written(i, (await update(i, u => { u.field('Line/price').description = 'x'; })).answer))).toEqual(['b.xsd']);
  });
  test('one refused change stops all files, and the others are not blamed', async () => {
    const { answer: a } = await update(await load(SHOP), u => { u.field('r/own').required = false; u.field('Line/price').deprecated = true; }); expect(a.files).toBeUndefined(); expect(a.rows.map(r => [r.at, r.state])).toEqual([['r / own', 'updated'], ['Line / price', 'unsupported']]);
  });
  test('a type that no other one can be made from', async () => {
    const files: Files = { 'a.xsd': xt(`${include('b.xsd')}${root('r', seq(el('x', 'S'), el('y', 'S')))}`), 'b.xsd': xt(simple('S').replace('name="S"', 'name="S" final="restriction"')) };
    expect(reasons((await update(await load(files), u => u.limit('r/x', 'maxLength', 2))).answer)).toContain('The type "S" does not allow other types to be made from it ("final")');
    expect(reasons((await update(await load({ ...files, 'b.xsd': xt(simple('S'), 'finalDefault="#all"') }), u => u.limit('r/x', 'maxLength', 2))).answer)).toContain('("final")');
  });
  test('with a fault on purpose: a file that no change has named is not given out', async () => {
    const run = XsdPlanner.prototype.run, i = await load(SHOP);
    vi.spyOn(XsdPlanner.prototype, 'run').mockImplementation(function (this: XsdPlanner) { const plan = run.call(this); (this as unknown as { g: { edits: { of: (f: string) => { set: (...x: string[]) => void } } } }).g.edits.of('common/p.xsd').set('/nodes/0', 'id', 'x'); return plan; });
    const { answer: a } = await update(i, u => { u.field('Line/price').required = false; }); expect(a.files).toBeUndefined(); expect(a.problem).toContain('common/p.xsd would change, and no change says so');
  });
  test('two schemas from the same files: another place is fine, the same place in two ways is not', async () => {
    const mine = await load(SHOP), theirs = await load(SHOP, { chosen: ['type Line'] }), change = (i: Imported, f: (u: Udm) => void) => update(i, f).then(r => ({ ...i, doc: { ...r.udm.doc, id: 'udm_other', name: 'Other' } }));
    const doc = (await update(mine, u => { u.field('Line/price').required = false; })).udm.doc, ask = async (f: (u: Udm) => void) => updateOriginal({ ...mine, doc, others: [{ path: 'other.udm.json', name: 'Other', ...await change(theirs, f) }] });
    const a = await ask(u => { u.field('Line/c').required = false; }); expect(a.files).toBeDefined(); expect(a.others!.map(o => [o.files.length, o.changes, o.conflicts.length])).toEqual([[4, 1, 0]]);
    const b = await ask(u => { u.field('Line/price').name = 'cost'; }); expect(b.files).toBeUndefined(); expect(b.others![0].conflicts.map(c => c.file)).toEqual(['b.xsd']);
  });
});

test.skipIf(!hasLint || !hasJava)('messages, before and after: over an import, a key in another file, and a file that counts for two namespaces', async () => {
  const look = async (files: Files, change: (u: Udm) => void, messages: [string, before: boolean, after: boolean][]) => {
    const i = await load(files), { answer: a } = await agreed(i, change, true); written(i, a); const texts = messages.map(m => m[0]), sets = [i.files, a.files!].map(l => ({ files: Object.fromEntries(l.map(f => [f.path, f.bytes])), messages: texts }));
    judged(sets).forEach((v, k) => { for (const j of [v.java!, v.xmllint!]) { expect(j.why).toBe(''); expect(j.messages).toEqual(messages.map(m => m[k + 1])); } });
  };
  const line = (n: string, v: string, c = 'ABCD') => `<line><${n}>${v}</${n}><price>1.5</price><c>${c}</c></line>`, r = (...l: string[]) => `<r xmlns="urn:t">${l.join('')}<code>AB</code><own>x</own></r>`;
  await look(SHOP, u => { u.field('Line/nr').name = 'number'; }, [[r(line('nr', '1'), line('nr', '2')), true, false], [r(line('number', '1'), line('number', '2')), false, true], [r(line('nr', '1'), line('nr', '1')), false, false], [r(line('number', '1'), line('number', '1')), false, false]]);
  await look(SHOP, u => u.limit('Code', 'maxLength', 3), [[r(line('nr', '1', 'ABC')), true, true], [r(line('nr', '1', 'ABCD')), true, false], [r(line('nr', '1', 'ABCDE')), false, false]]);
  const C = xs(complex('C', seq(el('x'), el('y'))), 'elementFormDefault="qualified"'), two: Files = { 'a.xsd': xt(`${include('c.xsd')}${from('urn:o', 'o.xsd')}${root('r', seq(el('c', 'C'), '<xs:element ref="o:e"/>'))}`, 'xmlns:o="urn:o"'), 'o.xsd': xo(`${include('c.xsd')}<xs:element name="e" type="o:C"/>`), 'c.xsd': C }, m = (a: string, b: string) => `<r xmlns="urn:t"><c><x>1</x><${a}>2</${a}></c><e xmlns="urn:o"><x>1</x><${b}>2</${b}></e></r>`;
  await look(two, u => { u.field('C/y').name = 'z'; }, [[m('y', 'y'), true, false], [m('z', 'z'), false, true], [m('z', 'y'), false, false], [m('y', 'z'), false, false]]);
});

test.skipIf(!hasLint || !hasJava)('random schemas in one file and in three: the same is written, the same is asked, and the same is refused', async () => {
  const COUNT = Number(process.env.XSD_COUNT ?? 60), FROM = Number(process.env.XSD_FROM ?? 0), seen = { written: 0, refused: 0, asked: 0, files: 0, other: 0 }, results: Record<string, Uint8Array>[] = [], parts = (t: string) => t.split('\n').filter(l => l && !/^<(xs:schema|\/xs:schema|xs:include)/.test(l)).map(l => l.replace(/<\/xs:schema>$/, '')).sort();
  for (let n = FROM; n < FROM + COUNT; n++) {
    const x = new Random(n + 700), [head, ...lines] = randomShared(x).text.replace(/<\/xs:schema>$/, '\n</xs:schema>').split('\n').filter(Boolean), end = lines.pop()!, main = lines.pop()!, own: string[][] = [[], [], []];
    for (const l of lines) x.one(own).push(l);
    // Each file includes the other two, so the files go in a circle.
    const names = ['a.xsd', 'in/b.xsd', 'in/c.xsd'], paths = [['in/b.xsd', 'in/c.xsd'], ['../a.xsd', 'c.xsd'], ['../a.xsd', 'b.xsd']], files = Object.fromEntries(names.map((f, k) => [f, [head, ...paths[k].map(p => `<xs:include schemaLocation="${p}"/>`), ...own[k], ...k ? [] : [main], end].join('\n')]));
    // Without a choice, only the main file gives its elements, so both get the same choice.
    const chosen = [...lines, main].flatMap(l => { const [, kind, name] = /^<xs:(element|complexType|simpleType) name="([^"]*)"/.exec(l) ?? []; return name ? [`${kind === 'element' ? 'element' : 'type'} ${name}`] : []; });
    const [a, b] = [await imported([{ path: 'a.xsd', bytes: bytes([head, ...lines, main, end].join('\n')) }], { chosen }), await imported(names.map(f => ({ path: f, bytes: bytes(files[f]) })), { chosen })];
    expect(Boolean(b)).toBe(Boolean(a)); if (!a || !b) continue;
    // If a field is there twice, and its two references are in different files, the import takes them as two descriptions and does not keep the name of the type. Then UDM is not the same before any change.
    const [one, three] = [a, b].map(i => JSON.stringify(i.doc.definitions.toSorted((x, y) => x.id < y.id ? -1 : 1))); if (one !== three) { seen.other++; continue; }
    // What the import finds first can have another ID, so a field is found by its names.
    const fields = a.doc.definitions.flatMap(d => d.name && 'object' in d.type ? d.type.object.elements.map(e => `${d.name}/${e.name}`) : []);
    for (let k = 0; k < 4; k++) {
      const at = x.one(fields), name = x.one(['Code', 'Short0', 'Kind', 'Money']), change = x.one<(u: Udm) => void>([u => { u.field(at).name += 'X'; }, u => { u.field(at).required = !u.field(at).required; }, u => { u.field(at).description = 'New'; }, u => { u.named(name).name = 'Other'; }, u => u.limit(name, name === 'Money' ? 'fractionDigits' : 'maxLength', 1), u => { u.field(at).type = u.ref('Code'); }]);
      let p, q; try { [p, q] = [await agreed(a, change, true), await agreed(b, change, true)]; } catch (e) { if (/^No /.test((e as Error).message)) continue; throw e; }
      const where = `${n} ${at} ${name}\n${change}\n${JSON.stringify(files, null, 1)}`;
      const list = (rows: { at: string; text: string; state: string }[]) => rows.map(r => `${r.at}: ${r.text}, ${r.state}`).sort();
      expect(list(q.asked), where).toEqual(list(p.asked)); expect(list(q.answer.rows), where).toEqual(list(p.answer.rows));
      seen.asked += p.asked.length ? 1 : 0; if (!p.answer.files) { seen.refused++; continue; }
      if (!p.answer.rows.length) continue;
      seen.written++; expect(q.answer.files!.flatMap(f => parts(textOf(f.bytes))).sort(), where).toEqual(parts(textOf(p.answer.files[0].bytes)));
      if (q.answer.files!.filter(f => f.hunks).length > 1) seen.files++;
      if (seen.written % 4 === 0) results.push(Object.fromEntries(q.answer.files!.map(f => [f.path, f.bytes])), Object.fromEntries(b.files.map(f => [f.path, f.bytes])));
    }
  }
  const v = judged(results.map(files => ({ files }))); for (let k = 0; k < v.length; k += 2) for (const who of ['java', 'xmllint'] as const) if (v[k + 1][who]?.schema) expect([v[k][who]!.schema, v[k][who]!.why]).toEqual([true, '']);
  if (!process.env.XSD_FROM) { expect(seen.written).toBeGreaterThan(COUNT); expect(seen.files).toBeGreaterThan(3); expect(seen.asked).toBeGreaterThan(20); expect(seen.other).toBeLessThan(COUNT / 3); } else console.log(JSON.stringify(seen));
}, process.env.XSD_COUNT ? 300_000 : 60_000);
