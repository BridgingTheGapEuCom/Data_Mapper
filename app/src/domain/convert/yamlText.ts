import { isAlias, isMap, isPair, isScalar, isSeq, LineCounter, parseDocument, stringify, visit, type Document, type Node, type Pair, type YAMLMap, type YAMLSeq } from 'yaml';
import { Clash, type Content, type Written } from './jsonText';
import { isObject, step, steps, valueAt } from './read';

// Small changes in the text of a YAML file, with the same functions as for JSON. Comments, quotes, anchors and the way
// of writing stay. One text can stand for several places here (anchors, aliases, "<<"): it is only changed if all of
// these places are changed in the same way. What would lose a comment or change something else is refused.

type Entry = { from?: string | number; key?: string; name?: string; next?: Content };
interface Box { entries: Entry[]; moved: boolean }
type Edit = { from: number; to: number; text: string; /** Two new parts after the same line: the inner one comes first. */ depth?: number };
type Item = { pair?: Pair<Node, Node | null>; index: number; node: Node | null };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const no = (pointer: string, why: string): never => { throw new Clash(pointer, why); };
const merges = (k: unknown) => isScalar(k) && (typeof k.value === 'symbol' || (k.value === '<<' && k.type === 'PLAIN'));
const COMMENT = /(^|\s)#/;

export class YamlText {
  private readonly doc: Document.Parsed;
  private readonly boxes = new Map<string, Box>();
  private readonly eol: string;
  private readonly single: boolean;
  /** Every place that a value stands for, if the file has aliases. */
  private readonly places = new Map<unknown, string[]>();
  constructor(readonly text: string, private readonly value: unknown) {
    this.doc = parseDocument(text, { lineCounter: new LineCounter(), prettyErrors: false, merge: true, keepSourceTokens: true });
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    this.single = (text.match(/: '/g)?.length ?? 0) > (text.match(/: "/g)?.length ?? 0);
    let aliases = false;
    visit(this.doc, { Alias() { aliases = true; return visit.BREAK; } });
    if (aliases) this.expand(this.doc.contents, '');
  }
  private count = 0;
  private lines?: [number, number][];
  private expand(n: unknown, at: string) {
    if (++this.count > 2e5) no(at, 'The aliases of this YAML file stand for too much');
    const x = this.real(n);
    this.places.set(x, [...this.places.get(x) ?? [], at]);
    if (isSeq(x)) x.items.forEach((e, i) => this.expand(e, `${at}/${i}`));
    if (isMap(x)) for (const [k, p] of this.visible(x)) { this.places.set(p, [...this.places.get(p) ?? [], at + step(k)]); this.expand(p.value, at + step(k)); }
  }
  private real(n: unknown): unknown { return isAlias(n) ? n.resolve(this.doc) : n; }
  private sources(m: YAMLMap): YAMLMap[] { return m.items.filter(p => merges(p.key)).flatMap(p => { const v = this.real(p.value); return (isSeq(v) ? v.items.map(i => this.real(i)) : [v]).filter(isMap); }); }
  /** What a map has, also through "<<". */
  private visible(m: YAMLMap): Map<string, Pair<Node, Node | null>> {
    const out = new Map<string, Pair<Node, Node | null>>();
    for (const p of m.items) if (!merges(p.key)) out.set(isScalar(p.key) ? String(p.key.value) : String(p.key), p as Pair<Node, Node | null>);
    for (const s of this.sources(m)) for (const [k, p] of this.visible(s)) if (!out.has(k)) out.set(k, p);
    return out;
  }
  private at(pointer: string): unknown {
    return steps(pointer).reduce<unknown>((n, s) => { const x = this.real(n); return isSeq(x) ? x.items[Number(s)] : isMap(x) ? this.visible(x).get(s)?.value : undefined; }, this.doc.contents);
  }

  // ---- the plan, with the places of the original ----

  private box(pointer: string): Box {
    let b = this.boxes.get(pointer);
    if (!b) { const v = valueAt(this.value, pointer); this.boxes.set(pointer, b = { moved: false, entries: Array.isArray(v) ? v.map((_, i) => ({ from: i })) : Object.keys(v as object).map(k => ({ from: k, key: k })) }); }
    return b;
  }
  private entry(pointer: string) {
    const name = steps(pointer).at(-1)!, box = this.box(pointer.slice(0, pointer.lastIndexOf('/'))), entry = box.entries.find(e => e.from !== undefined && String(e.from) === name);
    if (!entry) throw new Clash(pointer);
    return { box, entry };
  }
  replace(pointer: string, value: unknown) {
    if (!pointer) no(pointer, 'The whole file would be written again');
    const { entry } = this.entry(pointer);
    if (entry.next && !same(entry.next.value, value)) throw new Clash(pointer);
    entry.next = { value };
  }
  rename(pointer: string, name: string) { const { entry } = this.entry(pointer); if (entry.name !== undefined && entry.name !== name) throw new Clash(pointer); entry.name = name; }
  remove(pointer: string) { const { box, entry } = this.entry(pointer); box.entries.splice(box.entries.indexOf(entry), 1); box.moved = true; }
  insert(pointer: string, content: Content, key?: string, after?: string | number | null) {
    const box = this.box(pointer), there = key === undefined ? undefined : box.entries.find(e => e.from === undefined && e.key === key);
    if (there) { if (!same(there.next!.value, content.value)) throw new Clash(pointer); return; }
    const i = after === null ? -1 : after === undefined ? box.entries.length - 1 : box.entries.findIndex(e => typeof after === 'number' ? e.from === after : e.key === after);
    box.entries.splice((i < 0 && after !== null ? box.entries.length - 1 : i) + 1, 0, { key, next: content });
    box.moved = true;
  }

  // ---- writing ----

  write(): Written {
    const value = this.said(this.value, ''), edits: Edit[] = [], done = new Map<unknown, string>();
    for (const [pointer, box] of this.boxes) {
      const node = this.real(this.at(pointer));
      if (!isMap(node) && !isSeq(node)) return no(pointer, 'This place of the YAML file is not followed yet');
      const own = isMap(node) ? node.items : [], seen = isMap(node) ? this.visible(node) : undefined;
      const items: (Item | undefined)[] = box.entries.map(e => { if (e.from === undefined) return undefined; const pair = seen?.get(e.key!), n = isSeq(node) ? node.items[e.from as number] as Node : pair!.value; return { pair, node: n, index: pair ? own.indexOf(pair) : e.from as number }; });
      const kept = new Set(items.flatMap(i => i ? [i.pair ?? i.index] : [])), removed: Item[] = (isSeq(node) ? node.items.map((n, index): Item => ({ node: n as Node, index })) : [...seen!.values()].map((pair): Item => ({ pair, node: pair.value, index: own.indexOf(pair) }))).filter(i => !kept.has(i.pair ?? i.index));
      // One text for several places: all of them have to want the same.
      const wish = JSON.stringify(box.entries.map(e => [e.from, e.name, e.next?.value]));
      if (done.has(node)) { if (done.get(node) !== wish) this.anchored(node, pointer); continue; }
      if (box.moved) this.together(node, pointer, p => { const b = this.boxes.get(p); return b && JSON.stringify(b.entries.map(e => [e.from, e.name, e.next?.value])) === wish; });
      done.set(node, wish);
      items.forEach((item, i) => {
        const e = box.entries[i], at = pointer + step(e.from ?? '');
        if (!item || (e.name === undefined && !e.next)) return;
        if (item.pair) this.together(item.pair, at, p => { const [x] = [this.boxes.get(p.slice(0, p.lastIndexOf('/')))?.entries.find(z => String(z.from) === steps(p).at(-1))]; return x && x.name === e.name && same(x.next?.value, e.next?.value); });
        if (e.name !== undefined) {
          const k = item.pair!.key as Node & { anchor?: string };
          if (!isScalar(k) || k.anchor || !k.range) return no(at, 'The name at this place of the YAML file is not a simple text');
          if (isMap(node) && this.sources(node).some(s => [String(e.from), e.name!].some(n => this.visible(s).has(n)))) this.anchored(node, at);
          if (!edits.some(x => x.from === k.range![0])) edits.push({ from: k.range[0], to: k.range[1], text: this.word(e.name, this.flows(k.range[0]), k.type) });
        }
        if (e.next) this.replaced(item, e.next.value, at, edits);
      });
      if (box.moved) {
        for (const r of removed) {
          if (r.index < 0) this.anchored(node, pointer);
          if (r.pair && isMap(node) && this.sources(node).some(s => this.visible(s).has(String((r.pair!.key as { value?: unknown }).value)))) this.anchored(node, pointer);
          this.unused(r.pair ?? r.node, pointer);
        }
        if (this.places.size && isMap(node) && [...this.places.keys()].some(m => isMap(m) && this.sources(m).includes(node))) this.anchored(node, pointer);
        edits.push(...node.flow ? this.flow(node, box, items) : this.block(node, box, items, pointer));
      }
    }
    edits.sort((a, b) => a.from - b.from || a.to - b.to || (b.depth ?? 0) - (a.depth ?? 0));
    if (edits.some((e, i) => i && e.from < edits[i - 1].to)) throw new Clash('two places that overlap');
    let text = '', last = 0;
    for (const e of edits) { text += this.text.slice(last, e.from) + e.text; last = e.to; }
    return { text: text + this.text.slice(last), value, edits };
  }
  /** What the file has to say afterwards: the plan carried out on its values, without its text. */
  private said(v: unknown, pointer: string): unknown {
    const box = this.boxes.get(pointer), way = `${pointer}/`;
    if (typeof v !== 'object' || v === null || (!box && ![...this.boxes.keys()].some(k => k.startsWith(way)))) return v;
    const all = (box?.entries ?? (Array.isArray(v) ? v.map((_, i): Entry => ({ from: i })) : Object.keys(v).map((k): Entry => ({ from: k, key: k })))).map((e): [string, unknown] => {
      if (e.next && e.from !== undefined && [...this.boxes.keys()].some(k => k === pointer + step(e.from!) || k.startsWith(`${pointer}${step(e.from!)}/`))) throw new Clash('something that is replaced');
      return [e.name ?? e.key ?? '', e.next ? e.next.value : this.said((v as Record<string | number, unknown>)[e.from!], pointer + step(e.from!))];
    });
    if (box) for (const k of this.boxes.keys()) if (k.startsWith(way) && !box.entries.some(e => e.from !== undefined && (k === pointer + step(e.from) || k.startsWith(`${pointer}${step(e.from)}/`)))) throw new Clash('something that is removed');
    if (!Array.isArray(v) && new Set(all.map(([k]) => k)).size < all.length) throw new Clash('two properties with one name');
    return Array.isArray(v) ? all.map(([, x]) => x) : Object.fromEntries(all);
  }
  private anchored(n: unknown, pointer: string): never {
    let name: string | undefined;
    for (const [x, all] of this.places) if (all.length > 1 && typeof x === 'object' && x && 'anchor' in x && x.anchor && (x === n || all.some(p => pointer === p || pointer.startsWith(`${p}/`)))) name = x.anchor as string;
    return no(pointer, `One text of the YAML file stands for several places here (${name ? `"&${name}"` : 'an anchor'}), and not all of them have this change`);
  }
  private together(n: unknown, pointer: string, wants: (p: string) => unknown) { for (const p of this.places.get(n) ?? []) if (p !== pointer && !wants(p)) this.anchored(n, pointer); }
  /** Something that goes must not be what an alias stands for. */
  private unused(n: unknown, pointer: string) {
    if (!this.places.size) return;
    const inside = new Set<unknown>(), names = new Set<string>();
    const go = (x: unknown) => { inside.add(x); if (isPair(x)) { go(x.key); go(x.value); } else if (isMap(x) || isSeq(x)) x.items.forEach(go); if (typeof x === 'object' && x && 'anchor' in x && x.anchor) names.add(x.anchor as string); };
    go(n);
    visit(this.doc, { Alias: (_, a) => { if (names.has(a.source) && !inside.has(a)) no(pointer, `Another place of the YAML file uses "&${a.source}", which would be gone`); } });
  }

  private word(v: unknown, flow: boolean, like?: string | null): string {
    if (typeof v !== 'string') return v === undefined ? 'null' : JSON.stringify(v);
    if (like === 'QUOTE_DOUBLE') return JSON.stringify(v);
    if (like === 'QUOTE_SINGLE' && /^[\x20-\x7e\u00a0-\ud7ff]*$/.test(v)) return `'${v.replaceAll("'", "''")}'`;
    // Older readers take more texts for dates, numbers or yes and no, so those are in quotes.
    const s = stringify(v, { lineWidth: 0, compat: 'yaml-1.1', singleQuote: this.single }).replace(/\n$/, '');
    return /[\r\n]/.test(s) || (flow && /[,[\]{}]/.test(v) && !/^['"]/.test(s)) ? JSON.stringify(v) : s;
  }
  private line(v: unknown): string { return Array.isArray(v) ? `[${v.map(x => this.line(x)).join(', ')}]` : isObject(v) ? Object.keys(v).length ? `{ ${Object.entries(v).map(([k, x]) => `${this.word(k, true)}: ${this.line(x)}`).join(', ')} }` : '{}' : this.word(v, true); }
  /** What comes after "name:" or "-" in a block. */
  private put(v: unknown, indent: string, entry = false): string {
    if (typeof v !== 'object' || v === null) return ` ${this.word(v, false)}`;
    if (!Object.keys(v).length || (Array.isArray(v) && v.every(x => typeof x !== 'object' || x === null))) return ` ${this.line(v)}`;
    const deeper = `${indent}  `, lines = Array.isArray(v) ? v.map(x => `-${this.put(x, deeper, true)}`) : Object.entries(v).map(([k, x]) => `${this.word(k, false)}:${this.put(x, deeper)}`);
    return entry ? ` ${lines.join(this.eol + deeper)}` : `${this.eol}${deeper}${lines.join(this.eol + deeper)}`;
  }
  /** It is inside of { } or [ ]. */
  private flows(offset: number): boolean {
    // Only the outer ones, in the order of the text.
    if (!this.lines) { const all: [number, number][] = this.lines = []; visit(this.doc, { Collection: (_, n) => { if (!n.flow || !n.range) return undefined; all.push([n.range[0], n.range[1]]); return visit.SKIP; } }); }
    let [low, high] = [0, this.lines.length];
    while (low < high) { const m = (low + high) >> 1; if (this.lines[m][0] < offset) low = m + 1; else high = m; }
    return low > 0 && offset < this.lines[low - 1][1];
  }

  private colon(pair: Pair<Node, Node | null>): number { const c = (pair.srcToken as { sep?: { type: string; offset: number }[] } | undefined)?.sep?.find(t => t.type === 'map-value-ind'); return c ? c.offset + 1 : no('', 'This place of the YAML file has no value'); }
  private start(node: YAMLMap | YAMLSeq, i: Item): number {
    if (i.pair) { const k = i.pair.key as Node & { anchor?: string; tag?: string }; return k.range && !k.anchor && !k.tag ? k.range[0] : no('', 'The name at this place of the YAML file is not a simple text'); }
    if (node.flow) return i.node?.range && !(i.node as { anchor?: string }).anchor ? i.node.range[0] : no('', 'This place of the YAML file is not followed yet');
    const dash = (node.srcToken as { items?: { start: { type: string; offset: number }[] }[] } | undefined)?.items?.[i.index].start.find(t => t.type === 'seq-item-ind');
    return dash ? dash.offset : no('', 'This place of the YAML file is not followed yet');
  }
  /** Where the text of a value ends, without the space and the comments after it. */
  private end(n: Node | null, pair?: Pair<Node, Node | null>): number {
    if (!n || (isScalar(n) && n.value === null && !n.source)) return pair ? this.colon(pair) : no('', 'This place of the YAML file has no value');
    if ((isMap(n) || isSeq(n)) && !n.flow && n.items.length) { const last = n.items.at(-1); return isPair(last) ? this.end(last.value as Node | null, last as Pair<Node, Node | null>) : this.end(last as Node); }
    let e = n.range![1];
    if (isScalar(n) && (n.type === 'BLOCK_LITERAL' || n.type === 'BLOCK_FOLDED')) { if (/^[|>]\d?\+/.test(this.text.slice(n.range![0]))) no('', 'The empty lines at the end of a text of this YAML file belong to it, so nothing can be changed beside it'); while (/[\r\n]/.test(this.text[e - 1])) e--; }
    return e;
  }
  private lineEnd(offset: number) { const n = this.text.indexOf('\n', offset); return n < 0 ? this.text.length : n > 0 && this.text[n - 1] === '\r' ? n - 1 : n; }
  private indentOf(offset: number) { return ' '.repeat(offset - (this.text.lastIndexOf('\n', offset - 1) + 1)); }

  private replaced(item: Item, value: unknown, at: string, edits: Edit[]) {
    const { node: n, pair } = item, shared = this.places.get(this.real(n));
    // An alias can be replaced by a value of its own. What it stood for stays.
    if (n && !isAlias(n)) { if ((shared?.length ?? 0) > 1) this.together(n, at, p => { const x = this.boxes.get(p.slice(0, p.lastIndexOf('/')))?.entries.find(z => String(z.from) === steps(p).at(-1)); return x && same(x.next?.value, value); }); this.unusedInside(n, at); }
    const flow = this.flows(n?.range?.[0] ?? (pair ? this.colon(pair) : 0)), to = this.end(n, pair), simple = n && (isAlias(n) || isScalar(n) || n.flow) && to > n.range![0], from = simple ? n.range![0] : pair ? this.colon(pair) : no(at, 'This place of the YAML file is not followed yet');
    if (!(n && isScalar(n)) && COMMENT.test(this.text.slice(from, to))) no(at, 'There are comments inside of what would be written again, and they would be lost');
    const complex = typeof value === 'object' && value !== null && Object.keys(value).length > 0 && !(Array.isArray(value) && value.every(x => typeof x !== 'object' || x === null));
    if (edits.some(e => e.from === from && e.to === to)) return;
    if (flow || (simple && (!complex || !pair || (n as { anchor?: string }).anchor || (n as { flow?: boolean }).flow))) { edits.push({ from, to, text: `${simple ? '' : ' '}${typeof value === 'object' && value !== null ? this.line(value) : this.word(value, flow, isScalar(n) ? n.type : null)}` }); return; }
    const begin = pair ? this.colon(pair) : from;
    if (COMMENT.test(this.text.slice(begin, from))) no(at, 'There are comments inside of what would be written again, and they would be lost');
    edits.push({ from: begin, to, text: this.put(value, pair ? this.indentOf((pair.key as Node).range![0]) : '') });
  }
  private unusedInside(n: unknown, at: string) { if (isMap(n) || isSeq(n)) n.items.forEach(i => this.unused(i, at)); }

  private news(node: YAMLMap | YAMLSeq, box: Box, indent: string) {
    return (from: number, to: number) => box.entries.slice(from, to).map(e => node.flow ? `${isMap(node) ? `${this.word(e.key, true)}: ` : ''}${this.line(e.next!.value)}` : isMap(node) ? `${this.word(e.key, false)}:${this.put(e.next!.value, indent)}` : `-${this.put(e.next!.value, indent, true)}`);
  }
  private flow(node: YAMLMap | YAMLSeq, box: Box, items: (Item | undefined)[]): Edit[] {
    const all = this.own(node), stay = items.map((i, at) => ({ i, at })).filter((x): x is { i: Item; at: number } => x.i !== undefined && x.i.index >= 0), made = this.news(node, box, ''), open = node.range![0] + 1, close = node.range![1] - 1, map = isMap(node) ? ' ' : '';
    const checked = (from: number, to: number, text: string): Edit => { if (COMMENT.test(this.text.slice(from, to))) no('', 'There are comments inside of what would be removed'); return { from, to, text }; };
    if (!stay.length) return [checked(open, close, box.entries.length ? `${map}${made(0, box.entries.length).join(', ')}${map}` : '')];
    const out: Edit[] = [], first = stay[0];
    if (first.i.index > 0 || first.at) out.push(checked(all[0].start, this.start(node, first.i), made(0, first.at).map(t => `${t}, `).join('')));
    stay.forEach(({ i, at }, n) => {
      const next = stay[n + 1], added = made(at + 1, next?.at ?? box.entries.length).map(t => `, ${t}`).join(''), end = all[i.index].end;
      if (next ? added || next.i.index !== i.index + 1 : added || i.index !== all.length - 1) out.push(next ? next.i.index === i.index + 1 ? { from: end, to: end, text: added } : checked(end, all[next.i.index].start, `${added}, `) : checked(end, all.at(-1)!.end, added));
    });
    return out;
  }
  private own(node: YAMLMap | YAMLSeq) { return node.items.map((x, index) => { const i: Item = isPair(x) ? { pair: x as Pair<Node, Node | null>, node: x.value as Node | null, index } : { node: x as Node, index }; return { start: this.start(node, i), end: this.end(i.node, i.pair), i }; }); }
  private block(node: YAMLMap | YAMLSeq, box: Box, items: (Item | undefined)[], pointer: string): Edit[] {
    const all = this.own(node), indent = this.indentOf(all[0].start), made = this.news(node, box, indent), stays = new Set(items.flatMap(i => i && i.index >= 0 ? [i.index] : [])), merged = isMap(node) ? node.items.flatMap((p, i) => merges(p.key) ? [i] : []) : [], out: Edit[] = [];
    merged.forEach(i => stays.add(i));
    if (!stays.size) {
      const holder = pointer ? this.holder(pointer) : undefined;
      if (!holder) return no(pointer, 'Nothing would be left at this place of the YAML file');
      const from = this.colon(holder), to = all.at(-1)!.end;
      if (COMMENT.test(this.text.slice(from, to))) no(pointer, 'There are comments inside of what would be removed');
      const value = isSeq(node) ? box.entries.map(e => e.next!.value) : Object.fromEntries(box.entries.map(e => [e.key!, e.next!.value]));
      return [{ from, to, text: this.put(value, this.indentOf((holder.key as Node).range![0])) }];
    }
    const lone = (at: number) => !this.text.slice(this.text.lastIndexOf('\n', at - 1) + 1, at).trim(), first = Math.min(...stays);
    all.forEach((a, i) => {
      if (stays.has(i)) return;
      if (lone(a.start)) { const from = this.text.lastIndexOf('\n', a.start - 1) + 1, e = this.lineEnd(a.end), to = this.text.startsWith('\r\n', e) ? e + 2 : e < this.text.length ? e + 1 : e; out.push({ from, to, text: '' }); return; }
      // It begins in the line of something else, such as "- a: 1". The next one takes its place.
      const to = i + 1 <= first ? all[i + 1].start : no(pointer, 'This place of the YAML file is not followed yet');
      if (COMMENT.test(this.text.slice(a.start, to))) no(pointer, 'There are comments inside of what would be removed');
      out.push({ from: a.start, to, text: '' });
    });
    let last: number | undefined;
    for (let i = 0; i < box.entries.length; i++) {
      const item = items[i];
      if (item) { if (item.index >= 0) last = item.index; continue; }
      let to = i; while (to < box.entries.length && !items[to]) to++;
      const texts = made(i, to);
      if (last === undefined) { const next = items[to], at = all[next && next.index > first ? next.index : first].start; out.push({ from: at, to: at, text: texts.map(t => t + this.eol + indent).join('') }); } else {
        const at = this.lineEnd(all[last].end);
        out.push({ from: at, to: at, text: texts.map(t => this.eol + indent + t).join(''), depth: steps(pointer).length });
      }
      i = to - 1;
    }
    return out;
  }
  private holder(pointer: string): Pair<Node, Node | null> | undefined { const m = this.real(this.at(pointer.slice(0, pointer.lastIndexOf('/')))); return isMap(m) ? this.visible(m).get(steps(pointer).at(-1)!) : undefined; }
}
