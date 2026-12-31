import { Blocked } from './report';
import type { Edit } from './textEdits';
import type { Node, Range } from './xml';
import { XmlText } from './xmlText';

// Several changes of one XML file, collected by the elements that they belong to. They are written as small edits of the
// text. Then the new file is read, and compared with the old one element by element: only what was collected is different.

/** A new element. Its namespace and its prefix are the ones of the element around it. */
export interface Fresh { local: string; attrs?: Record<string, string>; text?: string; nodes?: Fresh[] }
interface Work { /** Nothing: the attribute goes. */ attrs: Map<string, string | undefined>; words: { key: string; at: Range; name: string }[]; local?: string; text?: string; fresh: { at: number; node: Fresh }[]; gone?: true }

/** The changes of several files. A file is only read when something in it is looked at. */
export class XmlEdits {
  private readonly all = new Map<string, XmlEdit>();
  constructor(private readonly bytes: (file: string) => Uint8Array) {}
  of(file: string): XmlEdit { let e = this.all.get(file); if (!e) this.all.set(file, e = new XmlEdit(new XmlText(this.bytes(file)))); return e; }
  node({ file, pointer }: { file: string; pointer: string }): Node | undefined { return this.of(file).node(pointer); }
  /** The files with a change. */
  get changed(): [file: string, edit: XmlEdit][] { return [...this.all].filter(([, e]) => e.size); }
}

const parentOf = (pointer: string) => pointer.slice(0, pointer.lastIndexOf('/nodes/')), indexOf = (pointer: string) => Number(pointer.slice(pointer.lastIndexOf('/') + 1));

export class XmlEdit {
  private readonly all = new Map<string, Work>();
  private readonly nodes = new Map<string, Node>();
  constructor(readonly text: XmlText) { const go = (n: Node) => { this.nodes.set(n.pointer, n); n.nodes.forEach(go); }; go(text.root); }
  node(pointer: string): Node | undefined { return this.nodes.get(pointer); }
  private at(pointer: string): Work { let w = this.all.get(pointer); if (!w) { if (!this.nodes.has(pointer)) throw new Error(`There is no element ${pointer}`); this.all.set(pointer, w = { attrs: new Map(), words: [], fresh: [] }); } return w; }
  get size() { return this.all.size; }

  // ---- what changes ----

  /** Another value, or a new attribute. */
  set(pointer: string, key: string, value: string) { this.at(pointer).attrs.set(key, value); }
  drop(pointer: string, key: string) { this.at(pointer).attrs.set(key, undefined); }
  /** A name in a value, such as a step of a path. "at" is its place in the value as it is read. Nothing happens twice. */
  word(pointer: string, key: string, at: Range, name: string) {
    const { words } = this.at(pointer);
    if (!this.text.part(pointer, key, at)) throw new Blocked('written', 'This value is written with "&…;", so its parts have no certain place');
    if (!words.some(w => w.key === key && w.at.from === at.from)) words.push({ key, at, name });
  }
  /** Another element with the same content. */
  rename(pointer: string, local: string) { this.at(pointer).local = local; }
  /** The text of an element without elements in it. Spaces around the old one stay. */
  content(pointer: string, text: string) { this.at(pointer).text = text; }
  /** Before the element that has this number now, or at the end. */
  add(pointer: string, at: number, node: Fresh) { this.at(pointer).fresh.push({ at, node }); }
  remove(pointer: string) { this.at(pointer).gone = true; }

  // ---- how it is written ----

  /** The spaces before an element, if it starts its line. */
  private indent(pointer: string): string | undefined { const s = this.text.at(pointer)!, m = /(?:^|[\n\r])([ \t]*)$/.exec(this.text.text.slice(Math.max(0, s.from - 400), s.from)); return m?.[1]; }
  /** The spaces that one more level has here. */
  private step(pointer: string): string {
    for (let p = pointer; p; p = parentOf(p)) { const [a, b] = [this.indent(parentOf(p)), this.indent(p)]; if (a !== undefined && b !== undefined && b.length > a.length && b.startsWith(a)) return b.slice(a.length); }
    return '  ';
  }
  private get eol() { return this.text.text.includes('\r\n') ? '\r\n' : '\n'; }
  private written(n: Fresh, prefix: string, indent: string | undefined, step: string): string {
    const name = `${prefix}${n.local}`, start = `<${name}${Object.entries(n.attrs ?? {}).map(([k, v]) => ` ${k}="${this.text.asValue(v)}"`).join('')}`;
    if (n.text !== undefined) return `${start}>${this.text.asText(n.text)}</${name}>`;
    if (!n.nodes?.length) return `${start}/>`;
    const inner = indent === undefined ? undefined : indent + step, nl = (i: string | undefined) => i === undefined ? '' : this.eol + i;
    return `${start}>${n.nodes.map(c => nl(inner) + this.written(c, prefix, inner, step)).join('')}${nl(indent)}</${name}>`;
  }
  /** The text of a new content, with the spaces around the old one. */
  private inner(old: string, text: string): { from: number; to: number; text: string; read: string } {
    const from = /^\s*/.exec(old)![0].length, to = from === old.length ? from : old.trimEnd().length, start = old.slice(0, from), more = /[\n\r]([ \t]*)$/.exec(start)?.[1] ?? '';
    if (from === old.length) return { from: 0, to: old.length, text: this.text.asText(text), read: text };
    const lines = text.split('\n').map((l, i) => i && l ? more + l : l).join('\n');
    return { from, to, text: this.text.asText(lines), read: `${start.replace(/\r\n?/g, '\n')}${lines}${old.slice(to).replace(/\r\n?/g, '\n')}` };
  }

  edits(): Edit[] {
    const out: Edit[] = [], { text } = this, gone = [...this.all].filter(([, w]) => w.gone).map(([p]) => `${p}/`);
    for (const [pointer, w] of this.all) {
      const s = text.at(pointer)!, n = this.nodes.get(pointer)!;
      if (gone.some(p => pointer.startsWith(p))) continue;
      if (w.gone) { out.push(this.without(pointer)); continue; }
      const last = s.attrs.at(-1), end = last?.to ?? s.name.to;
      for (const [key, value] of w.attrs) {
        const a = text.attribute(pointer, key);
        if (a && value !== undefined) out.push(text.value(pointer, key, value));
        else if (a) out.push({ from: a.from - /\s*$/.exec(text.text.slice(0, a.from))![0].length, to: a.to, text: '' });
        else if (value !== undefined) { const before = last && s.attrs.length > 1 ? /[\r\n]+[ \t]*$/.exec(text.text.slice(s.attrs.at(-2)!.to, last.from)) : undefined; out.push({ from: end, to: end, text: `${before?.[0] ?? ' '}${key}="${text.asValue(value)}"` }); }
      }
      for (const { key, at, name } of w.words) out.push(text.name(text.part(pointer, key, at)!, name));
      if (w.local !== undefined) { out.push(text.name(text.local(s.name), w.local)); if (s.close) { const from = s.close.from + 2; out.push(text.name(text.local({ from, to: from + s.name.to - s.name.from }), w.local)); } }
      const prefix = text.slice(s.name).includes(':') ? `${text.slice(s.name).split(':')[0]}:` : '', own = this.indent(pointer), name = `${prefix}${w.local ?? n.local}`;
      if (!s.close) {
        // "<a/>" is opened. What it has stays where it is.
        const kids = w.fresh.toSorted((a, b) => a.at - b.at).map(f => f.node);
        if (!kids.length && w.text === undefined) continue;
        const step = this.step(pointer), inner = own === undefined ? undefined : own + step, nl = (i: string | undefined) => i === undefined ? '' : this.eol + i;
        out.push({ from: end, to: s.open.to, text: w.text !== undefined ? `>${text.asText(w.text)}</${name}>` : `>${kids.map(k => nl(inner) + this.written(k, prefix, inner, step)).join('')}${nl(own)}</${name}>` });
        continue;
      }
      if (w.text !== undefined) { const c = text.content(pointer)!, x = this.inner(text.slice(c), w.text); out.push({ from: c.from + x.from, to: c.from + x.to, text: x.text }); }
      for (const at of new Set(w.fresh.map(f => f.at))) {
        const before = at ? n.nodes[at - 1] : undefined, beside = before ?? n.nodes[0], blank = !text.slice(text.content(pointer)!), step = beside ? this.step(beside.pointer) : this.step(pointer), indent = beside ? this.indent(beside.pointer) : own === undefined ? undefined : own + step, place = before ? this.behind(text.at(before.pointer)!.to) : s.open.to;
        out.push({ from: place, to: place, text: w.fresh.filter(f => f.at === at).map(f => (indent === undefined ? '' : this.eol + indent) + this.written(f.node, prefix, indent, step)).join('') + (blank && own !== undefined ? this.eol + own : '') });
      }
    }
    return out;
  }
  /** After an element, and after a comment in the same line: this is about the element before it. */
  private behind(at: number): number { return at + /^(?:[ \t]*<!--(?:(?!-->)[^\r\n])*-->)*/.exec(this.text.text.slice(at, at + 2000))![0].length; }
  /** An element with the line that it is alone in. */
  private without(pointer: string): Edit {
    const s = this.text.at(pointer)!, { text } = this.text, before = /(\r\n|\n|\r)[ \t]*$/.exec(text.slice(0, s.from)), alone = before && /^[ \t]*(\r|\n)/.test(text.slice(s.to));
    return { from: alone ? before.index : s.from, to: s.to, text: '' };
  }

  // ---- what has to come out ----

  /** Where an element is afterwards. Nothing if it is gone. */
  moved(pointer: string): string | undefined {
    if (!pointer) return '';
    const up = parentOf(pointer), i = indexOf(pointer), around = this.moved(up), w = this.all.get(up);
    if (around === undefined || this.all.get(pointer)?.gone) return undefined;
    let n = i + (w?.fresh.filter(f => f.at <= i).length ?? 0);
    for (let k = 0; k < i; k++) if (this.all.get(`${up}/nodes/${k}`)?.gone) n--;
    return `${around}/nodes/${n}`;
  }
  /** Where a new element is afterwards, or something inside of it. */
  placed(node: Fresh): string | undefined {
    const inside = (f: Fresh, at: string): string | undefined => { if (f === node) return at; for (const [i, c] of (f.nodes ?? []).entries()) { const p = inside(c, `${at}/nodes/${i}`); if (p !== undefined) return p; } return undefined; };
    for (const [pointer, w] of this.all) for (const [k, { at, node: f }] of w.fresh.entries()) {
      if (inside(f, '') === undefined) continue;
      const up = this.moved(pointer), old = this.nodes.get(pointer)!.nodes.filter((c, i) => i < at && !this.all.get(c.pointer)?.gone).length, before = w.fresh.filter((x, i) => x.at < at || (x.at === at && i < k)).length;
      return up === undefined ? undefined : inside(f, `${up}/nodes/${old + before}`);
    }
    return undefined;
  }
  /** The first place that is not what was collected, or nothing. "root" is the new file, read by itself. */
  different(root: Node): string | undefined {
    const fresh = (f: Fresh, n: Node | undefined, uri: string): boolean => n !== undefined && n.uri === uri && n.local === f.local && same(Object.entries(f.attrs ?? {}), Object.entries(n.attrs)) && n.nodes.length === (f.nodes?.length ?? 0) && (f.nodes ?? []).every((c, i) => fresh(c, n.nodes[i], uri)) && (f.nodes?.length ? true : n.text === (f.text ?? ''));
    const same = (a: [string, string][], b: [string, string][]) => { const m = new Map(b); return a.length === b.length && a.every(([k, v]) => m.get(k) === v); };
    const go = (a: Node, b: Node): string | undefined => {
      const w = this.all.get(a.pointer), attrs = new Map(Object.entries(a.attrs));
      for (const [k, v] of w?.attrs ?? []) if (v === undefined) attrs.delete(k); else attrs.set(k, v);
      for (const { key, at, name } of (w?.words ?? []).toSorted((x, y) => y.at.from - x.at.from)) { const v = attrs.get(key) ?? ''; attrs.set(key, v.slice(0, at.from) + name + v.slice(at.to)); }
      if (a.uri !== b.uri || (w?.local ?? a.local) !== b.local || !same([...attrs], Object.entries(b.attrs)) || !same(Object.entries(a.scope), Object.entries(b.scope))) return a.pointer;
      const kids: (Node | Fresh)[] = a.nodes.flatMap((c, i) => [...w?.fresh.filter(f => f.at === i).map(f => f.node) ?? [], ...this.all.get(c.pointer)?.gone ? [] : [c]]).concat(w?.fresh.filter(f => f.at >= a.nodes.length).map(f => f.node) as Node[] ?? []);
      if (kids.length !== b.nodes.length) return a.pointer;
      if (!kids.length && !a.nodes.length && b.text !== this.read(a, w)) return a.pointer;
      for (const [i, k] of kids.entries()) { const bad = 'pointer' in k ? go(k, b.nodes[i]) : fresh(k, b.nodes[i], a.uri) ? undefined : a.pointer; if (bad !== undefined) return bad; }
      return undefined;
    };
    return go(this.text.root, root);
  }
  private read(n: Node, w: Work | undefined): string {
    if (w?.text === undefined) return n.text;
    const c = this.text.content(n.pointer);
    return c ? this.inner(this.text.slice(c), w.text).read : w.text;
  }
}
