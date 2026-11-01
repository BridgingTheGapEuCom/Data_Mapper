# CLAUDE.md

Integration Data Mapper — a local-first tool for integration architects to define, read, and trace
data mappings between systems. Replaces a spreadsheet workflow (`reference/blank-data-mapping.xlsx`).

**North star:** click a field → see how it flows through every hop in the chain.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Typecheck + build | `npm run build` (`tsc -b && vite build`) |
| Unit tests | `npm test` (vitest, `src/**/*.test.ts`) |
| Test watch | `npm run test:watch` |
| Preview build | `npm run preview` |

Node 22 local. No lint config, no e2e harness, no CI yet.

## Hard constraints — do not violate

1. **No server.** Static SPA only. Target environments are air-gapped/govt; nothing to accredit.
2. **No `<canvas>` for the mapping UI.** DOM + SVG overlay only. Canvas is a WCAG dead end; DOM
   gives semantics and keyboard for free.
3. **`base: './'` in `vite.config.ts` stays.** The bundle must open from `file://`.
4. **WCAG 2.2 AA is a gate, not a follow-up.** Every slice ships accessible.
   - Chain view uses real table semantics; trees use `role="tree"` with roving tabindex.
   - Lineage is never signalled by color alone — visible marker + `aria-current`.
   - Lineage results announced via live region (`role="status"` in the status bar).
   - Every mouse action has a keyboard path; visible focus everywhere.
5. **Two models can never be adjacent.** A mapping always separates them. Enforce in the schema
   validator, not just the UI. "Adjacent" means *one stage apart in the call graph* — see
   `validateGraph` in `src/domain/graph.ts`. Never `hops` array order; fan-out breaks that.
6. **No remote `$ref` resolution.** Local refs only.

## Layout

```
src/
  domain/        pure logic, no React — types.ts, graph.ts, lineage.ts, tree.ts (+ *.test.ts)
  ui/            ChainView, HopPane, Inspector, Ribbons
  fixtures/      customerOnboarding.ts — hand-converted from the xlsx
                 orchestratedFanout.ts — the orchestrator fan-out case, not in the xlsx
  App.tsx        top-level state: doc/group/channel/filter/collapsed/selected
PLAN.md          slice roadmap S1–S8, architecture decisions, open questions
```

`src/domain` must stay React-free and unit-tested. New logic goes there, not into components.

## Data model (`dm/v1`)

Defined in `src/domain/types.ts`. Shape mirrors the spreadsheet, except that the topology is a
layered DAG rather than a straight line — a process API acting as an orchestrator calls several
providers at once, which the spreadsheet cannot draw:

- `MappingDoc` = `hops[]` + `calls[]` + `links[]`.
- `Hop` = one system pane: `interface` (protocol, sync/async, payload format, uri) +
  `channels` (a `FieldNode[]` tree per channel).
- `Call` = one orchestration edge, `from` hop → `to` hop, plus `when` (fan-out routing guard) and
  `mode` (`parallel|sequential`). **Column position is derived from `calls`, never from `hops`
  array order.** Kept separate from `Link` so a declared-but-unmapped branch still shows up, and so
  routing decisions live on the call rather than on an arbitrary field crossing it.
- `Channel` = `{request|response|error}.{payload|headers|uriParams|queryParams}` — the horizontal
  axis. `CHANNELS` is the ordered display list with group labels.
- `FieldNode` = name, type, cardinality, restriction, sensitive, comment, sample, children.
- `Link` = one called-hop pair, one channel: `from: Endpoint[]` → `to: Endpoint`, plus
  `targeting` (`one-to-one|for-each|if-else`), `when` guard, `transform[]` pipeline, `note`.
- **`fieldKey(hopId, channel, path)`** is the identity of a field occurrence. Paths are
  `/`-delimited. Use it as the key for everything — lineage sets, collapse state, React keys.

### Topology (`src/domain/graph.ts`)

`layerHops(doc)` assigns each hop a column: one stage past its *deepest* caller (longest-path
layering), so no call ever points backwards or skips a column. Hops sharing a stage render as
stacked panes in one column.

- Order within a stage follows the callers' order in the previous stage, tie-broken by `hops` order.
  Without that, `systemC` can sit above `systemB` while its adapter sits below — reads as crossed wires.
- `stageIndex` / `paneOrder`: a hop's column and its measured-pane slot are different numbers now.
  Ribbons need the stage (which gutter, which direction); geometry needs the pane slot.
- `validateGraph(doc)` is the enforcement point for "adjacent hop": cycles, self-calls, duplicate
  calls, links between hops that never call each other, links spanning non-adjacent stages.

### Lineage (`src/domain/lineage.ts`)

`computeLineage(doc, seed)` walks forward and backward independently from the seed field. It is a
graph walk over `hopId::channel` buckets, so fan-out and fan-in work without special-casing.
Three behaviours to preserve:

- **Subtree-aware:** selecting `addresses` lights up flows of everything beneath it.
- **Directional:** a field reached downstream keeps going downstream only. Walking back up would
  drag in sibling flows that merely share a target — reads as noise.
- **Branch-honest:** a field that leaves via one branch must not light up the other. `orchestratedFanout`
  has `customer/phoneNumber` leaving through the billing branch only; the party branch stays dark.

`buildAdjacency` buckets links by `hopId::channel`; pass it in when computing repeatedly.
`describeLineage` produces the screen-reader/status-bar sentence.

## Scope of data to capture

Model relationships · per-attribute mapping · transformations (iterate, concat, split, parse) ·
cardinality · simple/complex types · namespaces · restrictions/enums/length · comments · sample data ·
mapping rules (IFs) · `isSensitive` masking · protocol metadata (HTTP/JMS/AMQP/SMF/MQTT/JDBC) +
custom metadata · error-handling data · interface identity (app, path/URI) · interface type
(sync/async, protocol, payload format JSON/XML/CSV/blob).

## Delivery modes (one bundle)

1. Hosted static files.
2. Single-file offline HTML, opens from `file://`, project in/out via zip — the interim govt answer.
3. Desktop via Tauri (deferred, S8; Rust not installed locally).

## Non-goals for v1

Runtime mapping execution · server/multi-user collaboration · auth · code generation for
Mule/Camel/BizTalk · remote `$ref` resolution.

## Reference material in-repo

| File | Use |
|---|---|
| `Data Mapper PoC.docx` | Model/mapping syntax, folder structure, function list, layout rules |
| `Blank Data Mapping.xlsx` | The artifact being replaced — 5 hops × 9 columns, picklists |
| `data mapper` (draw.io) | 2D canvas mockup for the S7 canvas view |
| `mapper screenshots/` | How other tools solved mapping readability — inspiration, not to copy |

Note: `PLAN.md` lists `mapper screenshots/` as missing. It is present.

## Working style

- Test-first, one vertical slice at a time (see `PLAN.md` S1–S8). Each slice independently demoable.
- Comments explain *why*, not *what* — match the existing density in `src/domain`.
- Golden-file tests on any serializer: round-trip stability matters because files are git-diffed.
