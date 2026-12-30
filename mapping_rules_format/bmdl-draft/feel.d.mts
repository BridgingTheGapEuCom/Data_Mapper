/** The parser of lezer-feel, as far as it is used. */
export interface FeelParser { parse(text: string): { iterate(spec: { enter: (node: { name: string; from: number; to: number; type: { isError: boolean } }) => void; leave: () => void }): void } }
export const FEEL_WORDS: string[];
export function isFeelName(name: string): boolean;
/** A name like this one that FEEL can read. */
export function feelName(name: string): string;
/** What is wrong with the text of an expression. "inputs" has the UDM type of each name, or of the items of a list. */
export function readFeel(parser: FeelParser, text: string, inputs: Record<string, string | undefined>): { severity: 'error' | 'warning' | 'info'; text: string }[];
