import { parseTree, type Node } from 'jsonc-parser';
import { isObject, steps } from './read';

// Small changes in the text of a JSON file. Everything that is not changed is copied as it is. The changes are planned
// first and written once, so every pointer means a place in the original, whatever else is changed.

/** Two changes want something different at one place. */
export class Clash extends Error { constructor(readonly pointer: string, /** If it is something else than that. */ readonly why?: string) { super(why ?? `Two different changes at ${pointer || 'the start of the file'}`); } }
/** Something new: a value, or text that is taken from the file with what it says. */
export type Content = { value: unknown; raw?: string };
/** One entry of an object or a list, in the new order. "node" is there for one of the original. */
interface Entry { node?: Node; key?: string; name?: string; next?: Content }
interface Box { node: Node; entries: Entry[]; moved: boolean }
export interface Written { text: string; /** What the text has to say, from the plan and not from the text. */ value: unknown; /** Missing if it was made in several steps. */ edits?: { from: number; to: number; text: string }[] }

const end = (n: Node) => n.offset + n.length;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Edit = { from: number; to: number; text: string };
/** Both ways of writing a file are changed with the same functions. */
export type Text = Pick<JsonText, 'replace' | 'rename' | 'remove' | 'insert' | 'write'>;
export class JsonText {
  private readonly root: Node;
  private readonly boxes = new Map<Node, Box>();
  private whole?: Content;
  /** The text of a file is written in one way everywhere, so new parts are written like the others. */
  private readonly style: { eol: string; step: string; lines: boolean; colon: string; comma: string; pad: string; objects: boolean; lists: boolean };
  constructor(readonly text: string, private readonly value: unknown) {
    this.root = parseTree(text)!;
    const lines = /[\r\n]/.test(text.trim());
    this.style = {
      eol: text.includes('\r\n') ? '\r\n' : '\n', step: /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ', lines, colon: /"\s*:([ \t]*)/.exec(text)?.[1] ?? ' ',
      comma: lines || /,[ \t]/.test(text) ? ' ' : '', pad: /\{[ \t]+"/.test(text) || (lines && !/\{"/.test(text)) ? ' ' : '', objects: !lines || /\{[ \t]*"/.test(text), lists: !lines || /\[[ \t]*["\d]/.test(text) || !/\[\s*\S/.test(text.replace(/\[\s*\]/g, '')),
    };
  }

  /** The part of an object or a list, through the original names. */
  private child(n: Node | undefined, name: string): Node | undefined {
    return n?.type === 'object' ? n.children!.find(p => p.children![0].value === name)?.children![1] : n?.type === 'array' && /^\d+$/.test(name) ? n.children![Number(name)] : undefined;
  }
  private at(pointer: string): Node { const n = steps(pointer).reduce<Node | undefined>((x, s) => this.child(x, s), this.root); if (!n) throw new Error(`There is nothing at ${pointer}`); return n; }
  private box(node: Node): Box {
    let b = this.boxes.get(node);
    if (!b) this.boxes.set(node, b = { node, moved: false, entries: (node.children ?? []).map(c => node.type === 'object' ? { node: c, key: c.children![0].value as string } : { node: c }) });
    return b;
  }
  private entry(pointer: string): { box: Box; entry: Entry } {
    const way = steps(pointer), name = way.pop()!, box = this.box(this.at(pointer.slice(0, pointer.lastIndexOf('/')))), entry = box.entries.find(e => e.node && (box.node.type === 'object' ? e.key === name : e.node === box.node.children![Number(name)]));
    if (!entry) throw new Clash(pointer);
    return { box, entry };
  }

  replace(pointer: string, value: unknown) {
    if (!pointer) { this.whole = { value }; return; }
    const { entry } = this.entry(pointer);
    if (entry.next && !same(entry.next.value, value)) throw new Clash(pointer);
    entry.next = { value };
  }
  rename(pointer: string, name: string) {
    const { entry } = this.entry(pointer);
    if (entry.name !== undefined && entry.name !== name) throw new Clash(pointer);
    entry.name = name;
  }
  remove(pointer: string) { const { box, entry } = this.entry(pointer); box.entries.splice(box.entries.indexOf(entry), 1); box.moved = true; }
  /** Adds a property, or an entry of a list. "after" is an original name or place, or a name that was added; without it, it becomes the last one. */
  insert(pointer: string, content: Content, key?: string, after?: string | number | null) {
    const box = this.box(this.at(pointer)), there = key === undefined ? undefined : box.entries.find(e => !e.node && e.key === key);
    if (there) { if (!same(there.next!.value, content.value)) throw new Clash(pointer); return; }
    const i = after === null ? -1 : after === undefined ? box.entries.length - 1 : box.entries.findIndex(e => typeof after === 'number' ? e.node === box.node.children![after] : e.key === after);
    box.entries.splice((i < 0 && after !== null ? box.entries.length - 1 : i) + 1, 0, { key, next: content });
    box.moved = true;
  }

  // ---- writing ----

  private flat(v: unknown): string {
    const { colon, comma, pad } = this.style;
    if (Array.isArray(v)) return `[${v.map(x => this.flat(x)).join(`,${comma}`)}]`;
    if (!isObject(v)) return JSON.stringify(v);
    const all = Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}:${colon}${this.flat(x)}`);
    return all.length ? `{${pad}${all.join(`,${comma}`)}${pad}}` : '{}';
  }
  /** Written like the rest of the file: in one line where it does that, and where it fits. */
  private print(v: unknown, indent: string): string {
    const list = Array.isArray(v), all: [string, unknown][] = list || isObject(v) ? Object.entries(v as object) : [], { lines, eol, step, colon } = this.style, inline = this.flat(v);
    if (!all.length || !lines || ((list ? this.style.lists && v.every(x => typeof x !== 'object' || x === null || this.style.objects) : this.style.objects) && indent.length + inline.length < 100)) return inline;
    return `${list ? '[' : '{'}${eol}${all.map(([k, x]) => `${indent}${step}${list ? '' : `${JSON.stringify(k)}:${colon}`}${this.print(x, indent + step)}`).join(`,${eol}`)}${eol}${indent}${list ? ']' : '}'}`;
  }
  private indentAt(offset: number) { return /^[ \t]*/.exec(this.text.slice(this.text.lastIndexOf('\n', offset - 1) + 1))![0]; }
  private put(c: Content, indent: string) { return c.raw ?? this.print(c.value, indent); }

  write(): Written {
    if (this.whole) { const text = this.print(this.whole.value, ''); return { text: this.text.slice(0, this.root.offset) + text + this.text.slice(end(this.root)), value: this.whole.value, edits: [{ from: this.root.offset, to: end(this.root), text }] }; }
    const edits: Edit[] = [], used = new Set<Box>();
    // A change inside of something that is removed or replaced would be lost without a word.
    const lost = (n: Node): boolean => this.boxes.has(n) || (n.children ?? []).some(lost);
    const go = (n: Node, value: unknown): unknown => {
      const box = this.boxes.get(n), object = n.type === 'object';
      if (!n.children || !this.inside(n)) return value;
      if (!box) return object ? Object.fromEntries(n.children.map(p => { const k = p.children![0].value as string; return [k, go(p.children![1], (value as Record<string, unknown>)[k])]; })) : n.children.map((c, i) => go(c, (value as unknown[])[i]));
      used.add(box);
      const kept = new Set(box.entries.map(e => e.node));
      for (const c of n.children) if (!kept.has(c) && lost(c)) throw new Clash('something that is removed');
      const made = box.entries.map((e): [string, unknown] => {
        if (!e.node) return [e.key ?? '', e.next!.value];
        const inner = object ? e.node.children![1] : e.node, was = object ? (value as Record<string, unknown>)[e.key!] : (value as unknown[])[n.children!.indexOf(e.node)];
        if (e.name !== undefined) { const k = e.node.children![0]; edits.push({ from: k.offset, to: end(k), text: JSON.stringify(e.name) }); }
        if (e.next) { if (lost(inner)) throw new Clash('something that is replaced'); edits.push({ from: inner.offset, to: end(inner), text: this.put(e.next, this.indentAt(e.node.offset)) }); return [e.name ?? e.key ?? '', e.next.value]; }
        return [e.name ?? e.key ?? '', go(inner, was)];
      });
      if (box.moved) edits.push(...this.gaps(box));
      if (object && new Set(made.map(([k]) => k)).size < made.length) throw new Clash('two properties with one name');
      return object ? Object.fromEntries(made) : made.map(([, v]) => v);
    };
    const value = go(this.root, this.value);
    if (used.size !== this.boxes.size) throw new Clash('something that is removed');
    edits.sort((a, b) => a.from - b.from || a.to - b.to);
    if (edits.some((e, i) => i && e.from < edits[i - 1].to)) throw new Clash('two places that overlap');
    let text = '', last = 0;
    for (const e of edits) { text += this.text.slice(last, e.from) + e.text; last = e.to; }
    return { text: text + this.text.slice(last), value, edits };
  }
  private touched?: Set<Node>;
  /** There is a change in it. */
  private inside(n: Node): boolean {
    if (!this.touched) { this.touched = new Set(); for (const b of this.boxes.keys()) for (let x: Node | undefined = b; x && !this.touched.has(x); x = x.parent) this.touched.add(x); }
    return this.touched.has(n);
  }
  /** Only the space between two entries that stay is written again, and only where something was added or removed. */
  private gaps({ node, entries }: Box): Edit[] {
    const all = node.children ?? [], first = all[0], { eol, step, comma, pad, lines, colon } = this.style, own = this.indentAt(node.offset);
    const lead = first ? this.text.slice(node.offset + 1, first.offset) : '', broken = first ? lead.includes('\n') : lines && !entries.every(e => this.flat(e.next!.value).length < 60 && (node.type === 'array' ? this.style.lists : this.style.objects));
    const between = first ? broken ? lead : all[1] ? this.text.slice(end(first), all[1].offset).replace(',', '') : comma : broken ? `${eol}${own}${step}` : comma, indent = broken ? between.slice(between.lastIndexOf('\n') + 1) : own;
    const write = (e: Entry) => `${node.type === 'object' ? `${JSON.stringify(e.key)}:${colon}` : ''}${this.put(e.next!, indent)}`;
    const stay = entries.filter(e => e.node), out: Edit[] = [], news = (from: number, to: number) => entries.slice(from, to).map(write);
    if (!stay.length) {
      const made = news(0, entries.length), space = node.type === 'object' ? pad : '';
      return [{ from: node.offset + 1, to: end(node) - 1, text: !made.length ? '' : broken ? `${between}${made.join(`,${between}`)}${first ? this.text.slice(end(all.at(-1)!), end(node) - 1) : `${eol}${own}`}` : `${space}${made.join(`,${between}`)}${space}` }];
    }
    let i = entries.indexOf(stay[0]);
    if (i || stay[0].node !== first) out.push({ from: first!.offset, to: stay[0].node!.offset, text: news(0, i).map(t => `${t},${between}`).join('') });
    stay.forEach((e, n) => {
      const next = stay[n + 1], at = entries.indexOf(e), to = next ? entries.indexOf(next) : entries.length, made = news(at + 1, to).map(t => `,${between}${t}`).join(''), here = all.indexOf(e.node!);
      if (next ? made || all.indexOf(next.node!) !== here + 1 : made || here !== all.length - 1) out.push(next ? { from: end(e.node!), to: next.node!.offset, text: `${made},${between}` } : { from: end(e.node!), to: end(all.at(-1)!), text: made });
      i = to;
    });
    return out;
  }
}

/** The lines that are different, for a person to look at. */
export interface Hunk { line: number; old: string[]; now: string[] }
export function hunks(text: string, { text: next, edits }: Pick<Written, 'text' | 'edits'>): Hunk[] {
  if (!edits) return compared(text, next);
  const out: Hunk[] = [], starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineOf = (offset: number) => { let a = 0, b = starts.length - 1; while (a < b) { const m = Math.ceil((a + b) / 2); if (starts[m] <= offset) a = m; else b = m - 1; } return a; };
  const groups: { from: number; to: number; grown: number; before: number }[] = [];
  let shift = 0;
  for (const e of edits) {
    const from = lineOf(e.from), to = lineOf(e.to), grown = e.text.length - (e.to - e.from), g = groups.at(-1);
    if (g && from <= g.to) { g.to = Math.max(g.to, to); g.grown += grown; } else groups.push({ from, to, grown, before: shift });
    shift += grown;
  }
  for (const g of groups) {
    const a = starts[g.from], b = g.to + 1 < starts.length ? starts[g.to + 1] - 1 : text.length, split = (t: string) => t.replaceAll('\r', '').split('\n');
    let [old, now] = [split(text.slice(a, b)), split(next.slice(a + g.before, b + g.before + g.grown))], line = g.from + 1;
    while (old.length && now.length && old[0] === now[0]) { old = old.slice(1); now = now.slice(1); line++; }
    while (old.length && now.length && old.at(-1) === now.at(-1)) { old = old.slice(0, -1); now = now.slice(0, -1); }
    out.push({ line, old, now });
  }
  return out;
}
/** The same by looking for the lines that both texts have. */
function compared(a: string, b: string): Hunk[] {
  const [x, y] = [a, b].map(t => t.replaceAll('\r', '').split('\n'));
  let from = 0, end = 0;
  while (from < x.length && from < y.length && x[from] === y[from]) from++;
  while (end < x.length - from && end < y.length - from && x.at(-1 - end) === y.at(-1 - end)) end++;
  const old = x.slice(from, x.length - end), now = y.slice(from, y.length - end), out: Hunk[] = [];
  if (!old.length && !now.length) return [];
  if (old.length * now.length > 4e6) return [{ line: from + 1, old, now }];
  const n = Array.from({ length: old.length + 1 }, () => new Uint32Array(now.length + 1));
  for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) n[i][j] = old[i] === now[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  let open: Hunk | undefined;
  for (let i = 0, j = 0; i < old.length || j < now.length;) {
    if (i < old.length && j < now.length && old[i] === now[j]) { open = undefined; i++; j++; continue; }
    if (!open) out.push(open = { line: from + i + 1, old: [], now: [] });
    if (i < old.length && (j >= now.length || n[i + 1][j] >= n[i][j + 1])) open.old.push(old[i++]); else open.now.push(now[j++]);
  }
  return out;
}
