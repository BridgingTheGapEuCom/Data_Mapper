import { findNodeAtLocation, parseTree, type JSONPath, type Node } from 'jsonc-parser';

// Changes to the text of a JSON file. Only the affected part changes; everything else keeps its bytes.

const WIDTH = 120;
/** JSON in the style of the examples: an object or a list is on one line when it fits there. */
function print(value: unknown, indent: string, step: string, used = 0): string {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  const list = Array.isArray(value), entries = Object.entries(value), [open, close] = list ? '[]' : '{}';
  if (!entries.length) return open + close;
  const flat = (v: unknown): string => !v || typeof v !== 'object' ? JSON.stringify(v) : Array.isArray(v) ? `[${v.map(flat).join(', ')}]` : Object.keys(v).length ? `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${flat(x)}`).join(', ')} }` : '{}';
  const line = flat(value);
  // An operation itself is always on several lines.
  if (!('id' in value) && indent.length + used + line.length < WIDTH) return line;
  const inner = indent + step;
  return `${open}\n${entries.map(([k, v]) => { const name = list ? '' : `${JSON.stringify(k)}: `; return inner + name + print(v, inner, step, name.length); }).join(',\n')}\n${indent}${close}`;
}

const end = (n: Node) => n.offset + n.length;
const nodeAt = (text: string, at: JSONPath) => findNodeAtLocation(parseTree(text)!, at)!;
const stepOf = (text: string) => /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ', eolOf = (text: string) => text.includes('\r\n') ? '\r\n' : '\n';
const indentAt = (text: string, offset: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', offset - 1) + 1))![0];

/** Adds an item to a list: after the one with this index, or at the end. */
export function append(text: string, at: JSONPath, value: unknown, after?: number): string {
  const list = nodeAt(text, at), last = after === undefined ? list.children!.at(-1) : list.children![after], step = stepOf(text), eol = eolOf(text);
  const indent = last ? indentAt(text, last.offset) : indentAt(text, list.offset) + step, item = (indent + print(value, indent, step)).replaceAll('\n', eol);
  return last ? `${text.slice(0, end(last))},${eol}${item}${text.slice(end(last))}`
    : `${text.slice(0, list.offset + 1)}${eol}${item}${eol}${indentAt(text, list.offset)}${text.slice(end(list) - 1)}`;
}

/** Takes an item out of a list, or a property out of an object, without touching its neighbours. */
export function cut(text: string, item: JSONPath): string {
  const parent = nodeAt(text, item.slice(0, -1)), all = parent.children!, name = item.at(-1)!, i = typeof name === 'number' ? name : all.findIndex(p => p.children![0].value === name);
  const [from, to] = all.length === 1 ? [parent.offset + 1, end(parent) - 1] : i < all.length - 1 ? [all[i].offset, all[i + 1].offset] : [end(all[i - 1]), end(all[i])];
  return text.slice(0, from) + text.slice(to);
}

/** Writes only what differs between two values. "at" leads to a property that is there. */
export function update(text: string, at: JSONPath, old: unknown, next: unknown): string {
  if (JSON.stringify(old) === JSON.stringify(next)) return text;
  const plain = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
  if (!plain(old) || !plain(next) || !Object.keys(old).length || !Object.keys(next).length) return put(text, at.slice(0, -1), at.at(-1) as string, next, []);
  const keys = Object.keys(next);
  for (const k of keys) text = Object.hasOwn(old, k) ? update(text, [...at, k], old[k], next[k]) : put(text, at, k, next[k], keys);
  for (const k of Object.keys(old)) if (!Object.hasOwn(next, k)) text = cut(text, [...at, k]);
  return text;
}

/** Gives a property another name. It keeps its place and its value. */
export function rekey(text: string, at: JSONPath, from: string, to: string): string {
  const name = nodeAt(text, at).children!.find(p => p.children![0].value === from)!.children![0];
  return text.slice(0, name.offset) + JSON.stringify(to) + text.slice(end(name));
}

/** Sets a property of an object. A new one is written after those that come before it in "order". */
export function put(text: string, at: JSONPath, key: string, value: unknown, order: string[]): string {
  const parent = nodeAt(text, at), all = parent.children!, name = (p: Node) => p.children![0].value as string, old = all.find(p => name(p) === key), step = stepOf(text), eol = eolOf(text);
  const written = (indent: string) => print(value, indent, step, key.length + 4).replaceAll('\n', eol);
  if (old) { const v = old.children![1]; return text.slice(0, v.offset) + written(indentAt(text, old.offset)) + text.slice(end(v)); }
  const before = order.slice(0, order.indexOf(key)), prev = all.findLast(p => before.includes(name(p))), next = prev ?? all[0];
  const indent = next ? indentAt(text, next.offset) : indentAt(text, parent.offset), property = `${JSON.stringify(key)}: ${written(indent)}`;
  if (!next) return `${text.slice(0, parent.offset)}{ ${property} }${text.slice(end(parent))}`;
  // On a line of its own only where the other properties are.
  const gap = text.slice(parent.offset, next.offset).includes('\n') ? eol + indent : ' ';
  return prev ? `${text.slice(0, end(prev))},${gap}${property}${text.slice(end(prev))}` : `${text.slice(0, next.offset)}${property},${gap}${text.slice(next.offset)}`;
}
