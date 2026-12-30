// The parts of the canonical files that the application reads. The checker, not these types, decides what is valid.

export interface DefinitionRef { document: string; definition: string }

export type Type =
  | { builtin: string }
  | { ref: { definition: string } }
  | { array: { items: Type; minItems?: number; maxItems?: number; /** Only written if it is true. */ nullableItems?: boolean; /** No entry is there twice. Only written if it is true. */ uniqueItems?: boolean } }
  | { object: ObjectType }
  | { union: Union };

/**
 * A value of one of several kinds. Each kind is a step of a path: "params, if it is a list". "types": the kinds can never
 * be mixed up. "oneOf": exactly one fits. "anyOf": at least one fits, and it can be more. Null is no kind, but a word of
 * the field. It is always a definition of its own.
 */
export interface Union { kind: string; options: { id: string; name: string; type: Type }[] }

/** The fields of an object whose names nobody knows before. In a message, each of them is a field like the others. */
export interface Entries {
  id: string;
  key: { id: string; type: Type; description?: string; sensitive?: boolean };
  value: { id: string; type: Type; nullable: boolean; description?: string; sensitive?: boolean };
}

/**
 * A rule between the fields of an object. "oneOf": exactly one of the options is there. "anyOf": all fields of at least one option
 * are there. "when": the value of one field says which others are there.
 */
export type Composition = { kind: string; required: boolean; options: string[][] } | When;
export interface When { kind: 'when'; /** The field whose value decides. */ by: string; /** Fields that must not be there except in the cases that name them in "elements". */ only?: string[]; cases: Case[] }
/**
 * What holds for these values. A field that some case has in "elements" is described by the cases that name it. For other values
 * nothing is said about it, so it is not forbidden. This needs "only".
 */
export interface Case { values: unknown[]; elements?: string[]; required?: string[]; /** Which kind a value of several kinds has: field -> option. */ options?: Record<string, string> }
export const isWhen = (c: { kind: string }): c is When => c.kind === 'when';
/** The rules about groups of fields. An object that stands for several kinds has one too. */
export const choicesOf = (o: { composition?: Composition[] } | undefined) => (o?.composition ?? []).filter((c): c is Exclude<Composition, When> => !isWhen(c));
export const whenOf = (o: { composition?: Composition[] } | undefined) => (o?.composition ?? []).filter(isWhen);

export interface ObjectType {
  elements: Element[];
  entries?: Entries;
  /** Never in a file: this object stands for one of the dynamic entries with this ID. See "partsOf" in the checker. */
  pair?: string;
  /** Never in a file: this object stands for a value of several kinds, and says what kind of choice it is. See "objectOf". */
  union?: string;
  composition?: Composition[];
}

export interface Element {
  id: string;
  name: string;
  role: string;
  required: boolean;
  nullable: boolean;
  type: Type;
  default?: unknown;
  description?: string;
  sensitive?: boolean;
  /** Values that somebody gave as an example. They are no rules, and can contain personal data. */
  examples?: unknown[];
  deprecated?: boolean;
  /** "readOnly": only in what a system answers. "writeOnly": only in what is sent to it. */
  access?: string;
}

export interface Definition { id: string; name?: string; description?: string; type: Type; constraints?: { kind: string; value: unknown }[] }

/** Where this version of a schema came from. The paths are relative to its file. */
export interface Origin { format: string; main: string; others?: string[]; /** The file that says where each field comes from. */ links?: string }

export interface UdmDocument { udmVersion?: string; id: string; version: string; name?: string; source?: Origin; definitions: Definition[] }

export interface FileRef { document: string; version: string; path?: string }

export interface Operand { from?: string; path?: string[]; literal?: unknown; /** One value from each item of the list, for a text that reads it. "as" is the item. */ as?: string; collect?: Operand }

/** A function, an instruction, an expression or a literal: what "transform" and "let" have in common. */
export interface Calculation {
  function?: string;
  instruction?: string;
  expression?: unknown;
  literal?: unknown;
  inputs?: Record<string, Operand | Operand[]>;
  as?: string;
  where?: Condition;
  each?: { source: Operand; as: string; keepEmpty?: boolean }[];
  by?: { name: string; value: Operand }[];
  let?: LetValue[];
}

export interface LetValue extends Calculation { name: string; description?: string }

export type Condition = { [test: string]: unknown };

/** A target that stays empty on purpose. */
export interface Omission { target: string[]; reason: string }

export interface Operation {
  id: string;
  description?: string;
  map?: { source: Operand; target?: string[]; fields?: { source: string[]; target: string[] }[]; exclude?: string[] };
  transform?: Calculation & { target: string[] };
  forEach?: { source: Operand; as: string; target: string[]; let?: LetValue[]; operations: Operation[]; notMapped?: Omission[] };
  use?: { mapping: string; inputs: Record<string, Operand>; target?: string[] };
  if?: Condition;
  then?: Operation[];
  elseIf?: { if: Condition; then: Operation[] }[];
  else?: Operation[];
}

export interface Mapping {
  id: string;
  name?: string;
  description?: string;
  schemas: FileRef[];
  inputs: { name: string; type: DefinitionRef; required?: boolean }[];
  output: DefinitionRef;
  let?: LetValue[];
  operations: Operation[];
  notMapped?: Omission[];
}

export interface BmdlDocument { bmdlVersion?: string; id: string; version: string; name?: string; mappings: Mapping[] }

export interface PartRef { call: string; part: string }

/** Without a schema, the part is not finished. */
export interface MessagePart { id: string; kind: string; schema?: DefinitionRef }

export interface Message { kind: string; status?: string; description?: string; parts?: MessagePart[] }

export interface Interface {
  id: string;
  name: string;
  logicalName?: string;
  protocol?: string;
  method?: string;
  address?: string;
  status?: { id: string; schema?: DefinitionRef };
  messages: Message[];
}

export interface System { id: string; name: string; interfaces?: Interface[] }

export interface Fill { part: string; mapping?: string; inputs?: Record<string, PartRef>; unchanged?: PartRef }

export interface Call {
  id: string;
  interface: string;
  fills?: Fill[];
  notMapped?: { part: string; reason: string }[];
  calls?: Call[];
}

export interface IntegrationDocument {
  id: string;
  version: string;
  name?: string;
  description?: string;
  schemas: FileRef[];
  mappingFiles?: FileRef[];
  systems: System[];
  flow: { startedBy: string; calls: Call[] };
}
