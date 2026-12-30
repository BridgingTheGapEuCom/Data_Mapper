import type { FeelParser } from './feel.mjs';

export type State = 'mapped' | 'unchanged' | 'some' | 'described' | 'undecided' | 'missing' | 'skipped';
export type Severity = 'error' | 'warning' | 'accepted' | 'info';

export interface Finding {
  severity: Severity;
  rule: 'syntax' | 'reference' | 'conflict' | 'compatibility' | 'completeness';
  message: string;
  at: { id?: string; mapping?: string; operation?: string; interface?: string; call?: string; part?: string; target?: string[] };
}

export interface Source {
  parse(file: string): unknown;
  exists(file: string): boolean;
  list(folder: string): { name: string; folder: boolean }[];
  /** Without it, the text of an expression is not checked. */
  feel?: FeelParser;
}

/** A UDM type, the names inside a row or a group, or null when it is not known. */
export type ValueType = { builtin: string; /** Limits of a value that a function or a rule makes. */ known?: Record<string, unknown> } | { ref: { definition: string } } | { array: { items: ValueType; nullableItems?: boolean; minItems?: number; maxItems?: number; uniqueItems?: boolean } } | { union: { kind: string; options: { id: string; name: string; type: ValueType }[] } } | { object: { elements: { id: string; type: ValueType }[] } } | { row: Record<string, ValueType> } | null;
/** "scopes" is what each mapping and each loop can read, by its ID. */
export type Findings = Finding[] & { progress: Map<string, Partial<Record<State, number>>>; scopes: Map<string, Record<string, ValueType>> };
export interface FunctionInfo { inputs: Record<string, { type?: string; many?: boolean; optional?: boolean }>; needs?: string[]; options?: string[] }
export const functions: Record<string, FunctionInfo>;
export const codes: string[];
export const fallbackCases: string[];
export const generated: Record<string, string>;
/** The parts of an object, with its dynamic entries as one more part: a list of pairs with a name and a value. */
export function partsOf<E>(object: { elements: E[] } | undefined): E[];
/** The object whose parts a type has: its own, or for a type of several kinds one that stands for them, with an option as each part. */
export function objectOf<O>(type: { object: O } | object | undefined | null): O | undefined;
/** The rules of an object of one kind: "when", "anyOf" or "oneOf". */
export function rulesOf<R extends { kind: string }>(object: { composition?: R[] } | undefined, kind: string): R[];
/** What a "when" says about one field: for which values it is described ("only": and must not be there for the others), required, or has a certain kind of value. */
export function casesOf(rule: { only?: string[]; cases?: { values: unknown[]; elements?: string[]; required?: string[]; options?: Record<string, string> }[] }, id: string): { depends: boolean; only: boolean; there: unknown[]; required: unknown[]; options: { values: unknown[]; option: string }[] };
/** In words, what these definitions use that version 0.1 of UDM does not have. */
export function newerThan01(definitions: { type: unknown }[]): string[];
/** In words, what these mappings use that version 0.1 of BMDL does not have. */
export function newerBmdl(mappings: object[]): string[];
/** What a schema or a mapping file has that is not known here. Such a file has an error, and is not changed. */
export function unknownIn(doc: unknown): { id?: string; text: string; mapping?: string; operation?: string }[];
export type Folder = { readonly dir: string };

type Nested<C> = { calls?: C[] };
/** The calls and message kinds that a part of a call can come from. A status counts as a kind of its own. */
export function originsOf<C extends Nested<C>>(message: string, call: C, parent: C | null | undefined, siblings: C[]): [C, string[]][];
export const states: Record<State, string>;
export function open(dir: string, source: Source): Folder;
export function check(folder: Folder): Findings;
