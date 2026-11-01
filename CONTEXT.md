# Integration Data Mapper

The language of integration data mappings: how a field in one system's message becomes a field in the next system's message, across every system in an integration.

## Documents and topology

**Mapping document**:
One integration's full mapping: its hops, the calls between them, and the links that carry fields across those calls. One file on disk.
_Avoid_: Mapping file, project, spreadsheet

**Hop**:
One system's appearance in a mapping document, with its interface and its field trees. The UI says "system"; the model says hop, because the same system can appear in two documents with different interfaces.
_Avoid_: Node, layer, column

**Role**:
A hop's position in the integration: **consumer** (starts it), **intermediary** (passes it on), or **provider** (ends it).

**Interface**:
How a hop is reached: logical name, protocol, sync or async, payload format, URI and method.
_Avoid_: Endpoint (reserved for links), connection

**Call**:
One hop invoking another. Calls form the integration's call graph, and exist whether or not any field has been mapped across them yet.
_Avoid_: Edge, dependency, hop-to-hop link

**Stage**:
A hop's depth in the call graph, one past its deepest caller. Hops in the same stage are drawn in one column.
_Avoid_: Layer, level, column number

**Adjacent**:
Two hops one stage apart where one calls the other. Only adjacent hops can be linked.
_Avoid_: Neighbouring (in a list), next

**Fan-out**:
One hop calling several hops in the same stage, in parallel or in sequence, each call optionally guarded.
_Avoid_: Split, scatter (unless the integration pattern itself is meant)

**Fan-in**:
Several branches writing to the same field further along.

**Branch**:
The path of hops below one call out of a fan-out.

## Messages and fields

**Channel**:
One part of a message exchanged between hops: the payload, headers, URI params or query params of a request, a positive response or an error response.
_Avoid_: Section, tab, message part

**Direction**:
Request or response. Error is not a direction.

**Response case**:
Positive or error: which kind of response a channel belongs to. Matches the spreadsheet's POSITIVE CASE / ERROR CASE rows.
_Avoid_: Error direction, status

**Field**:
One named element in a hop's channel, with a type, cardinality, and optionally a restriction, sample, comment and sensitive flag. Fields nest.
_Avoid_: Attribute, property, column

**Path**:
A field's position within its channel's tree, `/`-delimited from the root: `addresses/postalCode`.
_Avoid_: XPath, JSONPath (those are notations a path may be written in, not the path itself)

**Field occurrence**:
A field in one specific hop and channel. The same name in two hops is two occurrences.

**Cardinality**:
How many times a field may occur: `min..max`, where `max` may be `*`. A minimum of 0 makes the field **optional**; a maximum over 1 makes it **repeating**.

**Restriction**:
A constraint on a field's values: enumeration, pattern or length.
_Avoid_: Validation, rule

**Sensitive**:
A field whose values must be masked wherever samples are shown.
_Avoid_: PII, secret, private

## Mappings

**Link**:
The rule that produces one target field from one or more source fields, across one call, in one channel.
_Avoid_: Mapping (too broad: that is the whole document), connection, wire

**Endpoint**:
One end of a link: a path, optionally with a filter that selects array items (`addresses[type=BILLING]`).

**Targeting**:
How a link writes its target: **one-to-one**, **for-each** (once per source item), or **if-else** (conditionally).

**Guard**:
A condition on a call or a link. On a call it decides whether the call happens; on a link, whether the field is written.
_Avoid_: Filter (that selects array items), predicate, mapping rule

**Transform**:
One step applied to values on their way through a link (trim, concat, cast, base64 encode, ...). A link's transforms run in order.
_Avoid_: Function, conversion

**Passthrough**:
A link that moves one field's value to the same path in the next hop, with no transform, guard or filter. A rename is not a passthrough.

## Lineage

**Trace**:
Selecting a field to see where its data comes from and goes to.
_Avoid_: Highlight, follow

**Seed**:
The field a trace starts from.

**Lineage**:
Every field occurrence and link a trace reaches, upstream and downstream of the seed. Includes everything beneath the seed, and never crosses into a branch the seed's data does not travel down.
_Avoid_: Path (that is a field's position), flow, impact
