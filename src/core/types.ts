/**
 * `dm/v1` — the shape a mapping document takes on disk.
 *
 * Modelled directly on `reference/blank-data-mapping.xlsx`: a graph of hops (the sheet's
 * column groups) each carrying a field tree per channel (the sheet's row
 * sections), the calls between them, plus links between called hops (the
 * sheet's "Mapping Rules" column).
 *
 * The sheet can only draw a straight chain. The model cannot be limited to
 * that: a process API acting as an orchestrator calls several providers from
 * one column, so hops form a layered DAG and several can share a column.
 */

export type DataType =
  | 'String'
  | 'Integer'
  | 'Long'
  | 'Decimal'
  | 'Boolean'
  | 'Date'
  | 'DateTime'
  | 'Object'
  | 'Array'

export type Cardinality = { min: number; max: number | '*' }

export type FieldNode = {
  name: string
  type: DataType
  cardinality: Cardinality
  /** Enumerations, regex patterns, lengths — the sheet's "Restriction" column. */
  restriction?: string
  /** Drives masking in the UI. */
  sensitive?: boolean
  comment?: string
  sample?: string
  children?: FieldNode[]
}

/**
 * The horizontal axis of the PoC doc.
 *
 * Mirrors the spreadsheet's row hierarchy: a message is a request or a response,
 * and a response is split into a positive case and an error case, each with its
 * own headers and payload. Error is a *case of a response*, not a third
 * direction alongside request and response.
 *
 *   REQUEST          → uri params · query params · headers · payload
 *   RESPONSE
 *     POSITIVE CASE  → headers · payload
 *     ERROR CASE     → headers · payload
 */
export type Channel =
  | 'request.uriParams'
  | 'request.queryParams'
  | 'request.headers'
  | 'request.payload'
  | 'response.headers'
  | 'response.payload'
  | 'response.error.headers'
  | 'response.error.payload'

export type Direction = 'request' | 'response'

/** The spreadsheet's POSITIVE CASE / ERROR CASE split. */
export type ResponseCase = 'positive' | 'error'

export const DIRECTIONS: { id: Direction; label: string }[] = [
  { id: 'request', label: 'Request' },
  { id: 'response', label: 'Response' },
]

export const RESPONSE_CASES: { id: ResponseCase; label: string }[] = [
  { id: 'positive', label: 'Positive' },
  { id: 'error', label: 'Error' },
]

export const CHANNELS: {
  id: Channel
  label: string
  direction: Direction
  /** Only set for responses. */
  responseCase?: ResponseCase
}[] = [
  { id: 'request.payload', label: 'Payload', direction: 'request' },
  { id: 'request.headers', label: 'Headers', direction: 'request' },
  { id: 'request.uriParams', label: 'URI params', direction: 'request' },
  { id: 'request.queryParams', label: 'Query params', direction: 'request' },
  { id: 'response.payload', label: 'Payload', direction: 'response', responseCase: 'positive' },
  { id: 'response.headers', label: 'Headers', direction: 'response', responseCase: 'positive' },
  { id: 'response.error.payload', label: 'Payload', direction: 'response', responseCase: 'error' },
  { id: 'response.error.headers', label: 'Headers', direction: 'response', responseCase: 'error' },
]

/** Channels available for a direction, narrowed by response case where relevant. */
export function channelsFor(direction: Direction, responseCase: ResponseCase) {
  return CHANNELS.filter(
    (c) => c.direction === direction && (direction === 'request' || c.responseCase === responseCase),
  )
}

export type Protocol = 'REST' | 'SOAP' | 'JMS' | 'JDBC' | 'AMQP' | 'MQTT' | 'SMF'
export type PayloadFormat = 'json' | 'xml' | 'csv' | 'blob'

export type Interface = {
  logicalName: string
  protocol: Protocol
  mode: 'sync' | 'async'
  payloadFormat?: PayloadFormat
  uri?: string
  method?: string
}

export type Hop = {
  id: string
  /** Column-group heading from the sheet, e.g. "Mulesoft experience api". */
  title: string
  role: 'consumer' | 'intermediary' | 'provider'
  interface: Interface
  channels: Partial<Record<Channel, FieldNode[]>>
}

export type TransformFn =
  | 'trim'
  | 'concat'
  | 'substring'
  | 'cast'
  | 'tokenize'
  | 'parse'
  | 'render'
  | 'base64.encode'
  | 'base64.decode'
  | 'hex.encode'
  | 'hex.decode'
  | 'custom'

export type Transform = { fn: TransformFn; args?: Record<string, string>; note?: string }

/** One end of a link: a path within a hop's channel, optionally filtered. */
export type Endpoint = {
  path: string
  /** Array predicate from the sheet, e.g. `type=BILLING` in `addresses[type=billing]`. */
  filter?: string
}

export type Link = {
  id: string
  fromHop: string
  toHop: string
  channel: Channel
  from: Endpoint[]
  to: Endpoint
  targeting: 'one-to-one' | 'for-each' | 'if-else'
  /** The sheet's `if(...)` guards. */
  when?: string
  transform?: Transform[]
  note?: string
}

/**
 * One orchestration edge: this system calls that one.
 *
 * Kept separate from `Link` for two reasons. A call exists before any field is
 * mapped through it, so deriving the topology from `links` would make a
 * not-yet-mapped branch disappear. And when an orchestrator fans out, the
 * routing decision ("only call the finance system for billable accounts") is a
 * property of the call itself, not of any one field crossing it.
 */
export type Call = {
  from: string
  to: string
  /** Guard on whether the call happens at all — the fan-out routing rule. */
  when?: string
  /** Whether sibling calls out of the same hop run together or in order. */
  mode?: 'parallel' | 'sequential'
  note?: string
}

export type MappingDoc = {
  apiVersion: 'dm/v1'
  kind: 'Mapping'
  name: string
  description?: string
  hops: Hop[]
  /**
   * The system-level call graph. A plain chain is the degenerate case; an
   * orchestrator fanning out to several providers is the general one. Column
   * position is derived from this, never from `hops` array order.
   */
  calls: Call[]
  links: Link[]
}

/** Stable identity for a field occurrence. Used as the key for lineage sets. */
export function fieldKey(hopId: string, channel: Channel, path: string): string {
  return `${hopId}::${channel}::${path}`
}

export function formatCardinality(c: Cardinality): string {
  return `${c.min}..${c.max}`
}

export function isOptional(c: Cardinality): boolean {
  return c.min === 0
}

export function isRepeating(c: Cardinality): boolean {
  return c.max === '*' || (typeof c.max === 'number' && c.max > 1)
}
