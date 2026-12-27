import { decode, encodingOf } from './bytes';
import { Blocked } from './report';
import { applied, ordered, type Edit } from './textEdits';
import { parseXml, type AttributeSpan, type Node, type Range, type Span, type Spans } from './xml';

// The text of an XML file with the place of everything in it, and small changes of it. A file keeps its encoding: bytes
// that nobody wanted to change are copied, and never written again from the text. What the encoding does not have becomes
// "&#x…;", but only in a text or a value. In a name or in the marks of XML itself, this would mean something else.

// eslint-disable-next-line no-control-regex
const IMPOSSIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
/** Encodings with one byte for each sign. In these, it is certain which byte stands for a sign. */
const SINGLE = /^(iso-?8859-?\d+|latin\d|l\d|windows-\d+|cp\d+|x-cp\d+|koi8-?r|koi8-?u|macintosh|ibm866)$/;

/** Writes text in the encoding of a file. */
export class Encoding {
  private readonly bytesOf?: Map<string, number>;
  private readonly wide: boolean; private readonly utf8: boolean;
  constructor(/** As the file says it. */ readonly name: string) {
    this.wide = name.startsWith('utf-16'); this.utf8 = /^utf-?8$/.test(name);
    if (this.wide || this.utf8 || !SINGLE.test(name)) return;
    // A browser reads ISO 8859-1 as windows-1252, and others do not. So what is not the same in both is never written.
    const strict = /^(iso|latin|l\d)/.test(name), decoder = new TextDecoder(name);
    this.bytesOf = new Map();
    for (let b = 0; b < 256; b++) { const s = decoder.decode(new Uint8Array([b])); if (s !== '\uFFFD' && !(strict && b >= 0x80 && b < 0xA0)) this.bytesOf.set(s, b); }
  }
  /** If it can be written as it is. In encodings with several bytes, only ASCII is certain. */
  has(sign: string): boolean { return this.wide || this.utf8 || (this.bytesOf ? this.bytesOf.has(sign) : sign.length === 1 && sign.charCodeAt(0) < 0x80 && this.name !== 'iso-2022-jp'); }
  encode(text: string): Uint8Array {
    for (const s of text) if (!this.has(s)) throw new Blocked('encoding', `"${s}" cannot be written here, because the file is in ${this.name.toUpperCase()}`);
    if (this.utf8) return new TextEncoder().encode(text);
    if (!this.wide) return Uint8Array.from([...text].map(s => this.bytesOf?.get(s) ?? s.charCodeAt(0)));
    const out = new Uint8Array(text.length * 2), view = new DataView(out.buffer);
    for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), this.name === 'utf-16le');
    return out;
  }
}

export class XmlText {
  /** As it is in the file, without the mark at its start. */ readonly text: string;
  readonly root: Node;
  readonly spans: Spans = { elements: new Map(), pieces: [] };
  readonly encoding: Encoding;
  private readonly eol: string;
  constructor(readonly bytes: Uint8Array) {
    this.text = decode(bytes); this.encoding = new Encoding(encodingOf(bytes));
    this.root = parseXml(this.text, this.spans).value as Node;
    this.eol = this.text.includes('\r\n') ? '\r\n' : '\n';
  }

  // ---- places ----

  at(pointer: string): Span | undefined { return this.spans.elements.get(pointer); }
  attribute(pointer: string, key: string): AttributeSpan | undefined { return this.at(pointer)?.attrs.find(a => a.key === key); }
  /** One word of a value that is a list of names, or all of it without the spaces around it. Nothing if the value is written with "&…;", because then its letters have no places. */
  word(pointer: string, key: string, index = 0): Range | undefined {
    const v = this.attribute(pointer, key)?.value, raw = v && this.text.slice(v.from, v.to);
    if (!v || raw!.includes('&')) return undefined;
    const m = [...raw!.matchAll(/[^\s]+/g)][index];
    return m && { from: v.from + m.index, to: v.from + m.index + m[0].length };
  }
  /** A part of a value, such as a step of a path. The places are the ones in the value as it is read. */
  part(pointer: string, key: string, { from, to }: Range): Range | undefined {
    const v = this.attribute(pointer, key)?.value;
    return v && !/[&\r]/.test(this.slice(v)) ? { from: v.from + from, to: v.from + to } : undefined;
  }
  /** Only the name, without its prefix. The prefix stays as somebody has written it. */
  local({ from, to }: Range): Range { const i = this.text.slice(from, to).lastIndexOf(':'); return { from: i < 0 ? from : from + i + 1, to }; }
  /** What is between the two tags. */
  content(pointer: string): Range | undefined { const s = this.at(pointer); return s?.close && { from: s.open.to, to: s.close.from }; }
  slice(r: Range) { return this.text.slice(r.from, r.to); }
  line(offset: number) { return this.text.slice(0, offset).split(/\r\n?|\n/).length; }

  // ---- how something is written ----

  private escaped(value: string, signs: Record<string, string>): string {
    if (IMPOSSIBLE.test(value)) throw new Blocked('encoding', 'This text has a character that XML does not allow');
    let out = '';
    for (const s of value) out += Object.hasOwn(signs, s) ? signs[s] : this.encoding.has(s) ? s : `&#x${s.codePointAt(0)!.toString(16).toUpperCase()};`;
    return out;
  }
  /** A value between quotes. Tabs and new lines would become spaces. */
  asValue(value: string, quote = '"') { return this.escaped(value, { '&': '&amp;', '<': '&lt;', '\t': '&#9;', '\n': '&#10;', '\r': '&#13;', [quote]: quote === '"' ? '&quot;' : '&apos;' }); }
  asText(value: string) { return this.escaped(value, { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\r': '&#13;', '\n': this.eol }); }

  // ---- changes, all of them by their places in the original ----

  /** Another value for an attribute that is there. Its quotes stay. */
  value(pointer: string, key: string, value: string): Edit {
    const v = this.attribute(pointer, key)?.value;
    if (!v) throw new Error(`There is no "${key}" at ${pointer}`);
    return { ...v, text: this.asValue(value, this.text[v.to]) };
  }
  /** Another word in a value, such as a name in a path or a list. It is never written with "&#x…;". */
  name(at: Range, name: string): Edit { this.encoding.encode(name); if (!/^[\p{L}_:][\p{L}\p{M}\p{N}._:\u00B7-]*$/u.test(name)) throw new Blocked('not-a-name', `"${name}" is not a valid name`); return { ...at, text: name }; }
  /** The file with the changes. Everything else is copied byte for byte. */
  write(edits: Edit[]): Uint8Array {
    const all = ordered(edits);
    if (!all) throw new Error('Two changes overlap');
    const out: Uint8Array[] = [], offsets = this.offsets(all.flatMap(e => [e.from, e.to]));
    let last = 0;
    all.forEach((e, i) => { out.push(this.bytes.subarray(last, offsets[i * 2]), this.encoding.encode(e.text)); last = offsets[i * 2 + 1]; });
    out.push(this.bytes.subarray(last));
    const made = new Uint8Array(out.reduce((n, b) => n + b.length, 0));
    out.reduce((n, b) => { made.set(b, n); return n + b.length; }, 0);
    if (decode(made) !== applied(this.text, all)) throw new Blocked('encoding', `This file is in ${this.encoding.name.toUpperCase()}, and it is not certain that a change would be written correctly`);
    return made;
  }
  /** Characters to bytes. They have to be in order. */
  private offsets(places: number[]): number[] {
    const { bytes, text, encoding: { name } } = this, wide = name.startsWith('utf-16'), start = wide ? 2 : bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF ? 3 : 0;
    if (wide) return places.map(p => start + p * 2);
    if (/^utf-?8$/.test(name)) {
      let at = 0, byte = start;
      return places.map(p => { for (; at < p; at++) { const c = text.charCodeAt(at); byte += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xD800 && c < 0xDC00 ? 4 : c >= 0xDC00 && c < 0xE000 ? 0 : 3; } return byte; });
    }
    if (bytes.length === text.length) return places;
    // Several bytes for some signs: they are counted by reading them one after the other.
    const decoder = new TextDecoder(name), ends: number[] = [0];
    for (let b = 0; b < bytes.length; b++) for (const n = decoder.decode(bytes.subarray(b, b + 1), { stream: true }).length + ends.length; ends.length < n;) ends.push(b + 1);
    return places.map(p => ends[p]);
  }
}
