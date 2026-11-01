# core/

The `dm/v1` model and the logic every feature shares. React-free; imports only `core/`.

## Model (`types.ts`)

- `fieldKey(hopId, channel, path)` is the identity of a field occurrence. Key everything by it: lineage sets, collapse state, React keys. Paths are `/`-delimited.
- `CHANNELS` is the ordered display list. Error channels carry `direction: 'response'` and `responseCase: 'error'`; error is never a third direction.

## Topology (`graph.ts`)

- `layerHops` puts each hop one stage past its *deepest* caller (longest-path layering), so no call points backwards or skips a column. Columns come from `calls`, never from `hops` order ([ADR 0003](../../docs/adr/0003-calls-separate-from-links.md)).
- Order within a stage follows the callers' order in the previous stage, tie-broken by `hops` order. Without it, a provider can sit above its sibling while its adapter sits below: crossed wires.
- `stageIndex` gives a hop's column; `paneOrder` gives its measured-pane slot. Two hops can share a column, so these are different numbers. Ribbons need the stage; geometry needs the slot.
- `validateGraph` is the single enforcement point for "adjacent" ([ADR 0004](../../docs/adr/0004-adjacency-means-one-stage-apart.md)): cycles, self-calls, duplicate calls, links between hops that never call each other, links spanning non-adjacent stages. A new structural rule goes here, with a test.
