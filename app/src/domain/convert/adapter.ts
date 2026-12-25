import type { Definition, UdmDocument } from '../formats';
import type { Report } from './report';
import type { Area, Reference, Sources } from './sources';

// What a format has to offer. Reading and writing are the two halves of one adapter, and use the same report.

export type FormatId = 'json-schema' | 'openapi' | 'xsd';
/** Something of a file that can be taken over. */
export interface Choice { key: string; label: string }

/** What the architect has decided for a file. */
export interface Decisions { version?: string; picked: Record<string, number> }

export interface Adapter {
  id: FormatId;
  label: string;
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
  read: (sources: Sources, chosen: Set<string>, report: Report, decided: Decisions) => Definition[];
  /** The start is the ID of a definition. Without it, all are written. */
  write: (doc: UdmDocument, start: string | undefined, report: Report) => string;
}
