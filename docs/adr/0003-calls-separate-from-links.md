# Calls are separate from links, and columns come from calls

The spreadsheet draws a straight chain, but an orchestrating process API calls several providers at once. So a mapping document holds an explicit `calls` list (the system-level call graph), and each hop's column is derived from it by longest-path layering, never from `hops` array order.

`calls` is not derived from `links` for two reasons. A call exists before any field is mapped through it, and a derived graph would make that unmapped branch vanish. And fan-out routing ("only call billing for billable accounts") belongs to the call, not to whichever field happens to cross it.

## Consequences

- A hop's column (stage) and its slot among measured panes are different numbers once two hops share a column.
- Order within a column follows the callers' order in the previous column, so branches do not visually cross.
