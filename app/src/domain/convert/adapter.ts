import type { Definition, UdmDocument } from '../formats';
import type { Report } from './report';
import type { Area, Reference, Sources } from './sources';

// What a format has to offer. Reading and writing are the two halves of one adapter, and use the same report.

export type FormatId = 'json-schema' | 'openapi' | 'xsd';
/** Something of a file that can be taken over. */
export interface Choice { key: string; label: string }

/** Something that a system offers, as an interface of an integration can describe it. "definition" is an ID in the result. */
export interface Operation {
  key: string; name: string; method: string; address: string;
  messages: { kind: 'request' | 'response' | 'error'; status?: string; description?: string; parts: { kind: string; definition: string }[] }[];
}
/** Where each field and definition was read from, by its ID: a file and a pointer in it. */
export class Origins extends Map<string, { file: string; pointer: string }[]> {
  link(id: string, places: { file: string; pointer: string }[]) {
    const all = this.get(id) ?? [];
    for (const p of places) if (!all.some(x => x.file === p.file && x.pointer === p.pointer)) all.push({ file: p.file, pointer: p.pointer });
    this.set(id, all);
  }
}
/** The schemas whose rules all hold for one value. "other" is one of several alternatives, so it does not decide alone. */
export type Owner = { file: string; pointer: string; other?: boolean };
/** By the ID of the field or definition that has the value. The entries of a list have " item" behind it. */
export type Owners = Map<string, Owner[]>;
export interface Found { definitions: Definition[]; origins: Origins; /** Only JSON Schema says it. */ owners?: Owners; /** The ones that were chosen. */ operations?: Operation[] }

/** What the architect has decided for a file. */
export interface Decisions { version?: string; picked: Record<string, number>; /** Reads as before the rule "one of several" was used for alternatives with fields of their own. */ earlier?: boolean }

export interface Adapter {
  id: FormatId;
  label: string;
  /** The label with the version, if a file says it. */
  called?: (value: unknown) => string;
  /** The end of the name of an exported file. */
  ending: string;
  recognises: (value: unknown) => boolean;
  /** Every reference in a file, also to the file itself. */
  references: (value: unknown) => Reference[];
  /** The file, and its parts that have an address of their own. What is around a part comes before it. */
  areas: (value: unknown, main: unknown, version: string | undefined) => Area[];
  /** What a file can be, if it does not say it and if it matters. */
  versions: (sources: Sources) => Choice[] | undefined;
  choices: (sources: Sources) => Choice[];
  /** The IDs in the result are only different from each other. They get their final form afterwards. */
  read: (sources: Sources, chosen: Set<string>, report: Report, decided: Decisions) => Found;
  /** The start is the ID of a definition. Without it, all are written. The namespace is only for XML. */
  write: (doc: UdmDocument, start: string | undefined, report: Report, namespace?: string) => string;
}
