import { Blocked, LIMITS } from './report';
import type { Parsed } from './read';

// XML as a tree. A browser can read XML only on the page itself, not in the background, and does not say in which line
// something is. This reader is strict: what is not well-formed is refused. It never opens anything, and what a file
// defines for itself ("<!ENTITY …>") is not used, so a small file cannot become a large one.

export interface Node {
  xml: true;
  /** The namespace, or nothing. */ uri: string; local: string;
  /** Without a namespace by their name, otherwise as "{namespace}name". */ attrs: Record<string, string>;
  nodes: Node[];
  /** All text inside, also in the elements below. */ text: string;
  line: number; pointer: string;
  /** What the prefixes mean here. The empty one is the default. */ scope: Record<string, string>;
}
export const isXml = (x: unknown): x is Node => typeof x === 'object' && x !== null && 'xml' in x && x.xml === true && 'nodes' in x;
/** A part of the text, in characters. */
export interface Range { from: number; to: number }
/** An attribute as it is written. "key" is the one in "attrs"; a declaration of a prefix has "xmlns" or "xmlns:…". "value" is what is between the quotes. */
export interface AttributeSpan extends Range { name: string; key: string; value: Range }
/** Where an element is. Without "close", it ends in itself ("<a/>"). */
export interface Span extends Range { open: Range; name: Range; attrs: AttributeSpan[]; close?: Range }
/** Everything between the tags. "inside" is the pointer of the element around it. */
export interface Piece extends Range { kind: 'declaration' | 'doctype' | 'instruction' | 'comment' | 'cdata' | 'text'; inside?: string }
export interface Spans { elements: Map<string, Span>; pieces: Piece[] }
export const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const KNOWN: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const NAME = '[\\p{L}_][\\p{L}\\p{M}\\p{N}._\\u00B7-]*', QNAME = new RegExp(`^(?:(${NAME}):)?(${NAME})$`, 'u');
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/;

/** "spans" is filled with the place of everything in the source, if it is given. */
export function parseXml(source: string, spans?: Spans): Parsed {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let at = 0, line = 1, end = text.indexOf('\n'), root: Node | undefined;
  const open: { node: Node; tag: string }[] = [], piece = (kind: Piece['kind'], from: number) => spans?.pieces.push({ kind, from, to: at, ...open.length && { inside: open.at(-1)!.node.pointer } });
  /** The line, which only goes forward. "end" is where it ends. */
  const here = () => { while (end >= 0 && end < at) { line++; end = text.indexOf('\n', end + 1); } return line; };
  const fail = (what: string): never => { throw new Blocked('not-readable', `This is not valid XML: ${what}, in line ${here()}`); };
  const until = (close: string, what: string) => { const i = text.indexOf(close, at); if (i < 0) fail(`${what} has no end`); const inside = text.slice(at, i); at = i + close.length; return inside; };
  const plain = (s: string) => !s.includes('&') ? s : s.replace(/&(?:#(\d+);|#x([\da-f]+);|([^\s;&]+);)?/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name !== undefined && Object.hasOwn(KNOWN, name)) return KNOWN[name];
    if (name !== undefined && !name.startsWith('#')) return fail(`"${all}" is a short form that is defined somewhere else, which is not supported`);
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : NaN;
    if (!(code > 0 && code <= 0x10FFFF) || (code >= 0xD800 && code <= 0xDFFF) || CONTROL.test(String.fromCodePoint(code))) fail('"&" does not start a valid character');
    return String.fromCodePoint(code);
  });
  const add = (s: string) => { if (!open.length) { if (s.trim()) fail('there is text outside of the first element'); return; } if (s.trim()) for (const o of open) o.node.text += s; else open.at(-1)!.node.text += s; };
  const split = (name: string) => { const m = QNAME.exec(name); if (!m) return fail(`"${name.slice(0, 40)}" is not a valid name`); return [m[1] ?? '', m[2]] as const; };

  const bad = CONTROL.exec(text);
  if (bad) { at = bad.index; fail('it contains a character that is not allowed'); }
  const ATTR = /\s+([^\s=/<>"']+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y, START = /<([^\s/<>"'=&]+)/y, END = /<\/([^\s<>]+)\s*>/y, CLOSE = /\s*(\/?)>/y;
  const match = (r: RegExp) => { r.lastIndex = at; const m = r.exec(text); if (m) at = r.lastIndex; return m; };
  if (/^<\?xml\s/.test(text)) { at = 5; until('?>', 'the first line'); piece('declaration', 0); }
  while (at < text.length) {
    const from = at, next = text.indexOf('<', at), part = text.slice(at, next < 0 ? undefined : next);
    if (part) { if (part.includes(']]>')) fail('"]]>" is not allowed in a text'); add(plain(part)); at += part.length; piece('text', from); }
    if (next < 0) break;
    const tag = at;
    if (text.startsWith('<!--', at)) { at += 4; if (`${until('-->', 'a comment')}-`.includes('--')) fail('a comment contains "--"'); piece('comment', tag); continue; }
    if (text.startsWith('<![CDATA[', at)) { if (!open.length) fail('there is text outside of the first element'); at += 9; add(until(']]>', 'a text')); piece('cdata', tag); continue; }
    if (text.startsWith('<?', at)) { at += 2; if (/^xml\s/i.test(until('?>', 'an instruction'))) fail('"<?xml" has to be at the start'); piece('instruction', tag); continue; }
    if (text.startsWith('<!DOCTYPE', at)) {
      if (root) fail('"<!DOCTYPE" has to be before the first element');
      // Only its end is looked for. Quotes, comments and the part in brackets can contain ">".
      let inside = false, done = false;
      for (const r = /"[^"]*"|'[^']*'|<!--[^]*?-->|[[\]>]/g; !done;) {
        r.lastIndex = at;
        const m = r.exec(text);
        if (!m) { fail('"<!DOCTYPE" has no end'); break; }
        at = r.lastIndex;
        if (m[0] === '[') inside = true; else if (m[0] === ']') inside = false; else if (m[0] === '>' && !inside) done = true;
      }
      piece('doctype', tag);
      continue;
    }
    const last = match(END);
    if (last) { const o = open.pop(); if (o?.tag !== last[1]) fail(o ? `"</${last[1]}>" is there instead of "</${o.tag}>"` : `"</${last[1]}>" has no start`); const s = spans?.elements.get(o!.node.pointer); if (s) { s.close = { from: tag, to: at }; s.to = at; } continue; }
    const start = match(START);
    if (!start) { fail('"<" does not start an element'); break; }
    if (root && !open.length) fail('there is more than one first element');
    const around = open.at(-1)?.node, raw: [string, string][] = [], number = here(), scope: Record<string, string> = {}, places: Omit<AttributeSpan, 'key'>[] = [];
    for (let a = match(ATTR); a; a = match(ATTR)) { if (raw.some(([k]) => k === a[1])) fail(`"${a[1]}" is there twice`); raw.push([a[1], plain((a[2] ?? a[3]).replace(/[\t\n]/g, ' '))]); if (spans) places.push({ name: a[1], from: a.index + a[0].search(/\S/), to: at, value: { from: at - 1 - (a[2] ?? a[3]).length, to: at - 1 } }); }
    const close = match(CLOSE);
    if (!close) { fail(`"<${start[1]}" is not complete`); break; }
    for (const [k, v] of raw) if (k === 'xmlns') scope[''] = v; else if (k.startsWith('xmlns:')) { if (!v) fail(`"${k}" is empty`); scope[split(k)[1]] = v; }
    const all = Object.keys(scope).length ? { ...around?.scope, ...scope } : around?.scope ?? {};
    const meaning = (prefix: string) => prefix === 'xml' ? XML_NS : Object.hasOwn(all, prefix) ? all[prefix] : prefix ? fail(`the prefix "${prefix}" is not defined`) : '';
    const [prefix, local] = split(start[1]), attrs: Record<string, string> = Object.create(null) as Record<string, string>, keys = new Map<string, string>();
    for (const [k, v] of raw) if (k !== 'xmlns' && !k.startsWith('xmlns:')) { const [p, l] = split(k), key = p ? `{${meaning(p)}}${l}` : l; if (key in attrs) fail(`"${l}" is there twice`); attrs[key] = v; keys.set(k, key); }
    const node: Node = { xml: true, uri: meaning(prefix), local, attrs, nodes: [], text: '', line: number, pointer: around ? `${around.pointer}/nodes/${around.nodes.length}` : '', scope: all };
    if (around) around.nodes.push(node); else root = node;
    spans?.elements.set(node.pointer, { from: tag, to: at, open: { from: tag, to: at }, name: { from: tag + 1, to: tag + 1 + start[1].length }, attrs: places.map(p => ({ ...p, key: keys.get(p.name) ?? p.name })) });
    if (!close[1]) { if (open.length >= LIMITS.nesting) throw new Blocked('too-deep', `This is nested more than ${LIMITS.nesting} levels deep`); open.push({ node, tag: start[1] }); }
  }
  if (open.length) fail(`"<${open.at(-1)!.tag}>" has no end`);
  if (!root) fail('it has no element');
  const start = root!;
  if (spans) inSource(source, spans);
  return { value: start, inexact: new Map(), line: p => { let n: Node | undefined = start; for (const s of p.split('/').filter(s => s && s !== 'nodes')) n = n?.nodes[Number(s)]; return n?.line; } };
}

/** The reader sees one sign for each end of a line, and no mark at the start. Here the places become the ones of the source. */
function inSource(source: string, { elements, pieces }: Spans) {
  const start = source.startsWith('\uFEFF') ? 1 : 0, pairs = Array.from(source.matchAll(/\r\n/g), (m, i) => m.index - start - i);
  if (!start && !pairs.length) return;
  const real = (at: number) => { let a = 0, b = pairs.length; while (a < b) { const m = (a + b) >> 1; if (pairs[m] < at) a = m + 1; else b = m; } return at + a + start; };
  const move = (r: Range) => { r.from = real(r.from); r.to = real(r.to); };
  for (const p of pieces) move(p);
  for (const e of elements.values()) { for (const r of [e, e.open, e.name, ...e.close ? [e.close] : [], ...e.attrs, ...e.attrs.map(a => a.value)]) move(r); }
}
