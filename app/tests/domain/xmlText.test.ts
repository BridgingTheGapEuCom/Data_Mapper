import { describe, expect, test } from 'vitest';
import { sameBytes } from '../../src/domain/convert/bytes';
import { parseXml, type Node, type Spans } from '../../src/domain/convert/xml';
import { XmlText } from '../../src/domain/convert/xmlText';
import { XSD } from '../../src/domain/convert/xsdTypes';
import { bytes } from './xsdFiles';
import { Random } from './random';

const text = (b: Uint8Array, encoding = 'utf-8') => new TextDecoder(encoding, { ignoreBOM: true }).decode(b);
const wide = (s: string, little: boolean) => { const v = new DataView(new ArrayBuffer(s.length * 2 + 2)); [...'\uFEFF' + s].join('').split('').forEach((c, i) => v.setUint16(i * 2, c.charCodeAt(0), little)); return new Uint8Array(v.buffer); };
/** One byte for each sign: only for ISO 8859-1. */
const latin = (s: string) => Uint8Array.from([...s].map(c => c.charCodeAt(0)));

/** Checks the places with the text itself, and not with the reader: tags, names and values have to be exactly there. */
function placed(x: XmlText) {
  const visit = (n: Node) => {
    const s = x.at(n.pointer)!, open = x.slice(s.open), name = x.slice(s.name);
    expect(open.startsWith(`<${name}`) && open.endsWith('>'), open).toBe(true); expect(name.split(':').at(-1)).toBe(n.local);
    if (s.close) expect(x.slice(s.close).replace(/\s/g, '')).toBe(`</${name}>`); else expect(open.endsWith('/>')).toBe(true);
    for (const a of s.attrs) { expect(x.text[a.value.from - 1]).toMatch(/["']/); expect(x.text[a.value.to]).toBe(x.text[a.value.from - 1]); expect(x.slice(a).startsWith(a.name)).toBe(true); if (!/^xmlns/.test(a.name) && !/[&\s]/.test(x.slice(a.value))) expect(x.slice(a.value)).toBe(n.attrs[a.key]); }
    n.nodes.forEach(visit);
  };
  visit(x.root);
  // All parts, one after the other, are the whole file.
  const parts = [...x.spans.elements.values()].flatMap(s => [s.open, ...s.close ? [s.close] : []]).concat(x.spans.pieces.filter(p => p.to > p.from)).sort((a, b) => a.from - b.from || a.to - b.to);
  let at = 0;
  for (const p of parts) { expect(x.text.slice(at, p.from).trim()).toBe(''); expect(p.from).toBeGreaterThanOrEqual(at); at = p.to; }
  expect(x.text.slice(at).trim()).toBe('');
}

const FULL = `<?xml version="1.0"?>\r\n<!DOCTYPE schema>\r\n<!-- <element name="not-this"/> -->\r\n<x:schema\r\n  xmlns:x='${XSD}'   xmlns:o="urn:o"\ttargetNamespace = "urn:o">\r\n  <?tool <element name="nor-this"/>?>\r\n  <x:element name='a > "b"' type="o:T" ></x:element>\r\n  <x:annotation><x:documentation><![CDATA[<x:element name="cdata"/>]]> &amp; &#233; <b>é</b></x:documentation></x:annotation >\r\n  <x:element\r\n    name="second"\r\n    type="o:T"/>\r\n</x:schema>\r\n<!-- end -->\r\n`;

describe('places in an XML file', () => {
  test('comments, CDATA, instructions, prefixes, quotes and new lines', () => {
    const x = new XmlText(bytes(FULL));
    placed(x);
    expect(x.spans.pieces.filter(p => p.kind !== 'text').map(p => [p.kind, x.slice(p).slice(0, 12), p.inside])).toEqual([['declaration', '<?xml versio', undefined], ['doctype', '<!DOCTYPE sc', undefined], ['comment', '<!-- <elemen', undefined], ['instruction', '<?tool <elem', ''], ['cdata', '<![CDATA[<x:', '/nodes/1/nodes/0'], ['comment', '<!-- end -->', undefined]]);
    expect([...x.spans.elements].map(([p, s]) => [p, x.slice(s.name), x.line(s.from)])).toEqual([['', 'x:schema', 4], ['/nodes/0', 'x:element', 7], ['/nodes/1', 'x:annotation', 8], ['/nodes/1/nodes/0', 'x:documentation', 8], ['/nodes/1/nodes/0/nodes/0', 'b', 8], ['/nodes/2', 'x:element', 9]]);
    expect(x.slice(x.attribute('/nodes/2', 'name')!.value)).toBe('second'); expect(x.slice(x.local(x.attribute('/nodes/0', 'type')!.value))).toBe('T'); expect(x.slice(x.content('/nodes/0')!)).toBe(''); expect(x.content('/nodes/2')).toBeUndefined();
  });
  test('with places, the file is read exactly as without', () => { const spans: Spans = { elements: new Map(), pieces: [] }; expect(JSON.stringify(parseXml(FULL, spans))).toBe(JSON.stringify(parseXml(FULL))); });
  test('they do not depend on what else is in the file, or on when it is read', () => {
    const a = new XmlText(bytes(FULL)), b = new XmlText(bytes(FULL)); expect(a.spans).toEqual(b.spans);
    // The same place after a change before it: moved by exactly the difference.
    const c = new XmlText(a.write([a.value('/nodes/0', 'name', 'longer than it was')])), d = c.text.length - a.text.length;
    expect(c.at('/nodes/2')!.from).toBe(a.at('/nodes/2')!.from + d); expect(c.slice(c.at('/nodes/2')!)).toBe(a.slice(a.at('/nodes/2')!));
  });
  test('random files', () => {
    for (let i = 0; i < 300; i++) {
      const r = new Random(i), some = (l: string[]) => r.one(l), eol = some(['\n', '\r\n', '\r']);
      const node = (depth: number): string => { const n = some(['a', 'p:b', 'é', 'c-1']), q = some(['"', "'"]), at = Array.from({ length: r.below(3) }, (_, k) => `${some([' ', eol, '\t'])}k${k}${some(['', ' '])}=${some(['', eol])}${q}${some(['v', 'a:b', '&lt;', 'ü 😀', '', '>', '&#x41;'])}${q}`).join(''); return depth > 4 || r.below(4) === 0 ? `<${n}${at}${some(['', ' '])}/>` : `<${n}${at}>${Array.from({ length: r.below(4) }, () => some(['text', eol, '<!-- <a> -->', '<![CDATA[</a>]]>', '<?i <a?>', '&amp;', '😀', node(depth + 1)])).join('')}</${n}${some(['', ' '])}>`; };
      const s = `<r xmlns:p="urn:p">${node(0)}${node(0)}</r>${eol}`, x = new XmlText(bytes(s)); placed(x); expect(sameBytes(x.write([]), bytes(s))).toBe(true);
    }
  });
});

describe('encodings', () => {
  const file = (encoding: string) => `<?xml version="1.0" encoding="${encoding}"?>\r\n<!-- é -->\r\n<s n="é" m='x'>é<![CDATA[é]]></s>\r\n`;
  /** With the encoder of the test, so that nothing is compared with the application itself. */
  const all: [string, string, (s: string) => Uint8Array, mark: number][] = [
    ['UTF-8', 'utf-8', bytes, 0], ['UTF-8 with a mark at the start', 'utf-8', bytes, 3], ['UTF-16, little end first', 'utf-16le', s => wide(s, true).subarray(2), 2], ['UTF-16, big end first', 'utf-16be', s => wide(s, false).subarray(2), 2],
    ['ISO 8859-1', 'iso-8859-1', latin, 0], ['windows-1252', 'windows-1252', latin, 0], ['US-ASCII', 'us-ascii', bytes, 0],
  ];
  test.each(all)('%s: what is not changed keeps its bytes, and what is changed has the right characters', (_, encoding, enc, mark) => {
    const plain = file(encoding.startsWith('utf-16') ? 'UTF-16' : encoding.toUpperCase()), t = encoding === 'us-ascii' ? plain.replaceAll('é', 'e') : plain, b = new Uint8Array([...mark === 3 ? [0xEF, 0xBB, 0xBF] : mark ? encoding === 'utf-16le' ? [0xFF, 0xFE] : [0xFE, 0xFF] : [], ...enc(t)]);
    const x = new XmlText(b); expect(sameBytes(x.write([]), b)).toBe(true); placed(x);
    const value = 'ż € 😀 é & < "', made = x.write([x.value('', 'n', value)]), again = new XmlText(made);
    expect(again.root.attrs.n).toBe(value); expect(again.root.attrs.m).toBe('x'); expect(again.root.text).toBe(x.root.text);
    // The bytes before and after the value are the same ones.
    const from = t.indexOf(' n="') + 4, head = mark + enc(t.slice(0, from)).length, tail = enc(t.slice(from + 1)).length;
    expect(sameBytes(made.subarray(0, head), b.subarray(0, head))).toBe(true); expect(sameBytes(made.subarray(made.length - tail), b.subarray(b.length - tail))).toBe(true);
    // The encoding is still the one that the file says, and is read by others.
    expect(text(made, encoding)).toContain(encoding.startsWith('utf') ? 'n="ż € 😀 é &amp; &lt; &quot;"' : encoding === 'windows-1252' ? 'n="&#x17C; € &#x1F600; é &amp;' : encoding === 'us-ascii' ? 'n="&#x17C; &#x20AC; &#x1F600; &#xE9; &amp;' : 'n="&#x17C; &#x20AC; &#x1F600; é &amp;');
  });
  test('"&#x…;" only in a text or a value, never in a name', () => {
    const x = new XmlText(latin(`<?xml version="1.0" encoding="ISO-8859-1"?><s ref="t:été other" xpath="t:été/@id"/>`));
    expect(x.asText('ż<é>')).toBe('&#x17C;&lt;é&gt;'); expect(x.asValue('ż')).toBe('&#x17C;');
    const word = x.local(x.word('', 'ref')!); expect(x.slice(word)).toBe('été'); expect(() => x.name(word, 'żółw')).toThrow('"ż" cannot be written here, because the file is in ISO-8859-1');
    expect(text(x.write([x.name(word, 'àé')]), 'iso-8859-1')).toContain('ref="t:àé other"');
    for (const bad of ['a b', '1a', '&#x17C;', 'a&b', 'a"', '', '<a', '-x']) expect(() => x.name(word, bad), bad).toThrow('is not a valid name');
  });
  test('ISO 8859-1 and windows-1252 are not the same: what programs read in different ways is not written', () => {
    const x = new XmlText(latin(`<?xml version="1.0" encoding="ISO-8859-1"?><s a=""/>`)); expect(x.asValue('€')).toBe('&#x20AC;'); expect(() => x.encoding.encode('€')).toThrow('ISO-8859-1');
  });
  test('several bytes for one sign: only ASCII is written, and the rest is copied', () => {
    // "日本" in Shift JIS.
    const b = new Uint8Array([...latin('<?xml version="1.0" encoding="Shift_JIS"?><s a="'), 0x93, 0xFA, 0x96, 0x7B, ...latin('" b="x"/>')]), x = new XmlText(b); expect(x.root.attrs.a).toBe('日本');
    const made = x.write([x.value('', 'b', '日y')]); expect(new XmlText(made).root.attrs).toMatchObject({ a: '日本', b: '日y' }); expect(sameBytes(made.subarray(0, b.length - 4), b.subarray(0, b.length - 4))).toBe(true); expect(text(made, 'shift_jis')).toContain('b="&#x65E5;y"');
  });
  test('what XML does not allow at all is refused', () => { const x = new XmlText(bytes('<s a=""/>')); for (const s of ['\u0000', '\u000B', '\uFFFE', '\uD83D']) expect(() => x.asValue(s)).toThrow('XML does not allow'); });
  test('spaces in a value stay what they are', () => { const x = new XmlText(bytes("<s a='1'/>")), v = 'a\tb\nc\rd "\' e'; expect(new XmlText(x.write([x.value('', 'a', v)])).root.attrs.a).toBe(v); });
  test('a value with "&…;" has no places inside, so its words cannot be changed one by one', () => { const x = new XmlText(bytes('<s a="t:b&#x63; d" b="  x  y "/>')); expect(x.root.attrs.a).toBe('t:bc d'); expect(x.word('', 'a')).toBeUndefined(); expect(x.slice(x.word('', 'b', 1)!)).toBe('y'); });
  test('changes that overlap are not written', () => { const x = new XmlText(bytes('<s a="abc"/>')), v = x.attribute('', 'a')!.value; expect(() => x.write([x.value('', 'a', 'x'), { from: v.from + 1, to: v.from + 2, text: 'y' }])).toThrow('overlap'); });
});
