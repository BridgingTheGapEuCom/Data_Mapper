import type { JSONPath } from 'jsonc-parser';
import { append, cut, put } from './json';
import type { Content } from './project';

// What the changes to schemas and to integrations have in common. Nothing is corrected or decided here: the checker says
// what is wrong with the result. A change is refused only when it cannot be written, or would leave something behind that
// points nowhere.

/** The new text of a file. "select" is what to show next. A question comes before the change. */
export interface FileEdit { path: string; text: string; label: string; select?: string; /** Other files that change together with it, as one step. */ also?: { path: string; text: Content }[]; question?: { text: string; /** What it is about, one by one. */ items?: string[]; answer: string } }
export type Change = { refused: string } | { edit: FileEdit };

export class Refusal extends Error {}
export const refuse = (text: string): never => { throw new Refusal(text); };
export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export const listed = (all: string[]) => all.length > 3 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0];
export const words = (name: string) => name.replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').replace(/\W+/g, '_').replace(/^_+|_+$/g, '').toLowerCase();

/** A file while it is being changed. */
export class Text<T> {
  constructor(public text: string) {}
  get doc() { return JSON.parse(this.text) as T; }
  /** Sets a property. No value takes the property out of the file. */
  put(at: JSONPath, key: string, value: unknown, order: string[]) {
    const there = at.reduce<unknown>((x, k) => (x as Record<string | number, unknown>)[k], this.doc) as Record<string, unknown>;
    if (value !== undefined) this.text = put(this.text, at, key, value, order);
    else if (Object.hasOwn(there, key)) this.text = cut(this.text, [...at, key]);
  }
  add(at: JSONPath, value: unknown, after?: number) { this.text = append(this.text, at, value, after); }
  take(at: JSONPath) { this.text = cut(this.text, at); }
}
