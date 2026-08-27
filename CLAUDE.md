# CLAUDE.md

Integration Data Mapper — a local-first tool for integration architects to define, read, and trace
data mappings between systems. Replaces a spreadsheet workflow (`Blank Data Mapping.xlsx`).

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
   validator, not just the UI.
6. **No remote `$ref` resolution.** Local refs only.

## Layout

```
src/
  domain/        pure logic, no React — types.ts, lineage.ts, tree.ts (+ lineage.test.ts)
  ui/            ChainView, HopPane, Inspector, Ribbons
  fixtures/      customerOnboarding.ts — hand-converted from the xlsx
  App.tsx        top-level state: group/channel/filter/collapsed/selected
PLAN.md          slice roadmap S1–S8, architecture decisions, open questions
```

`src/domain` must stay React-free and unit-tested. New logic goes there, not into components.

## Data model (`dm/v1`)

Defined in `src/domain/types.ts`. Shape mirrors the spreadsheet:

- `MappingDoc` = `hops[]` + `links[]`.
- `Hop` = one system column: `interface` (protocol, sync/async, payload format, uri) +
  `channels` (a `FieldNode[]` tree per channel).
- `Channel` = `{request|response|error}.{payload|headers|uriParams|queryParams}` — the horizontal
  axis. `CHANNELS` is the ordered display list with group labels.
- `FieldNode` = name, type, cardinality, restriction, sensitive, comment, sample, children.
- `Link` = one adjacent-hop pair, one channel: `from: Endpoint[]` → `to: Endpoint`, plus
  `targeting` (`one-to-one|for-each|if-else`), `when` guard, `transform[]` pipeline, `note`.
- **`fieldKey(hopId, channel, path)`** is the identity of a field occurrence. Paths are
  `/`-delimited. Use it as the key for everything — lineage sets, collapse state, React keys.

### Lineage (`src/domain/lineage.ts`)

`computeLineage(doc, seed)` walks forward and backward independently from the seed field.
Two behaviours to preserve:

- **Subtree-aware:** selecting `addresses` lights up flows of everything beneath it.
- **Directional:** a field reached downstream keeps going downstream only. Walking back up would
  drag in sibling flows that merely share a target — reads as noise.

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
