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
}

export type Findings = Finding[] & { progress: Map<string, Partial<Record<State, number>>> };
export type Folder = { readonly dir: string };

type Nested<C> = { calls?: C[] };
/** The calls and message kinds that a part of a call can come from. A status counts as a kind of its own. */
export function originsOf<C extends Nested<C>>(message: string, call: C, parent: C | null | undefined, siblings: C[]): [C, string[]][];
export const states: Record<State, string>;
export function open(dir: string, source: Source): Folder;
export function check(folder: Folder): Findings;
