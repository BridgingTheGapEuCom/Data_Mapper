# Implementation Plan — Integration Data Mapper

## The point

Build a **local-first, file-based data mapping tool** that replaces the `reference/blank-data-mapping.xlsx`
workflow. One codebase, three delivery modes (hosted web, single-file offline HTML, desktop binary)
so it works in govt environments. North-star interaction: **click a field → see how it flows through
every hop.**

## Source context

| Source | What it gives us |
|---|---|
| `README.md` | Scope of captured data, WCAG requirement, "web app *or maybe not*", lightweight |
| `reference/data-mapper-poc.docx` | Model/mapping syntax, folder structure, function list, horizontal/vertical layout rules |
| `reference/blank-data-mapping.xlsx` | The real-world artifact being replaced — 5 hops × 9 columns, section layout, picklists |
| `reference/data-mapper.drawio` | 2D canvas mockup: alternating model / mapping / model layers, REQ/RES × Payload/Metadata/Error |
| docx `image1.png` | Legacy mapper tree UI — type icons, italics for optional |

All reference material lives in `reference/`, including `reference/mapper-screenshots/` (needed for S7).

---

## Architecture decisions

| Decision | Choice | Why |
|---|---|---|
| Runtime | Static SPA, **no server** | Air-gap friendly; nothing to accredit; "as lightweight as possible" |
| Stack | Vite + React + TypeScript | Node 22 already local; smallest viable toolchain |
| Rendering | **DOM + SVG overlay, never `<canvas>`** | Canvas is a WCAG dead end; DOM gives us free semantics + keyboard |
| State | `useReducer` now, a store library when a second component subscribes ([ADR 0006](docs/adr/0006-usereducer-before-a-store-library.md)) | Undo/redo comes free from snapshotting |
| Model format | OpenAPI 3.1 `components.schemas` (YAML) | Mandated by the PoC doc; interoperable |
| Mapping format | New YAML DSL + JSON Schema (ajv) | Git-diffable = "save as syntax for versioning" |
| Persistence | File System Access API → zip import/export fallback | Real folder workspace where supported, works everywhere else |
| Desktop | Tauri, deferred to S8 | ~5 MB binary vs Electron's ~120 MB. **Rust is not installed locally — needs setup** |

### Delivery modes (same bundle)

1. **Hosted** — static files behind any web server.
2. **Offline single-file HTML** — inlined bundle, opens from `file://`, project in/out via zip. This is
   the interim govt answer, available from S3.
3. **Desktop (Tauri)** — real `/workspace` folder access. S8.

---

## Data model

Mirrors the PoC doc's folder structure exactly:

```
workspace/{project}/models/**.yaml      # OpenAPI schemas, tagged payload|metadata|error
workspace/{project}/mappings/*.yaml     # mapping definitions
workspace/{project}/project.yaml        # manifest
```

Mapping file sketch:

```yaml
apiVersion: dm/v1
kind: Mapping
name: eshop.order → billingsys
hops:                                   # vertical layers, consumer → provider
  - id: consumer
    role: consumer                      # consumer | intermediary | provider
    interface:
      logicalName: crm.customer
      protocol: JMS                     # REST|SOAP|JMS|JDBC|AMQP|MQTT|SMF
      mode: async                       # sync | async
      payloadFormat: json               # json|xml|csv|blob
      uri: /customers
      method: POST
    channels:                           # horizontal axis
      request:  { payload: models/…#/Order, metadata: models/jms/headers.yaml#/H }
      response: { payload: …, metadata: …, error: … }
links:                                  # exactly one per called hop pair per channel
  - from: consumer
    to: eapi
    channel: request.payload
    rules:
      - from: ["$.orderItem[*].basePrice"]
        to: "$.lines[*].amount"
        targeting: for-each              # one-to-one | if-else | for-each
        when: "$.status == 'ACTIVE'"     # optional guard (the spreadsheet's "Mapping Rules")
        transform: [{ fn: concat, args: { separator: " " } }]
        note: free text
variables: [{ name: correlationId, scope: instance }]
layout: { hops: { consumer: { x: 0, y: 0 } } }
```

**Invariant from the PoC doc:** two models can never be adjacent — a mapping always separates them.
Enforce in the schema validator, not just the UI.

Per-attribute fields carried from the spreadsheet: `path`, `field`, `dataType`, `restriction/regex/length`,
`nillable`, `sensitive`, `cardinality (min/max)`, `comment`, `sample`.

### Topology is a DAG, not a chain

The spreadsheet can only draw a straight line. Real integrations do not stay in one: a process API
acting as an orchestrator calls several APIs in one column, each of which fronts its own backing
system in the next.

```
System A → channel → composition ─┬─ party adapter   → System B
                                  └─ billing adapter → System C
```

So a document carries an explicit `calls` list — the system-level call graph — and column position is
*derived* from it, never taken from `hops` order:

```yaml
calls:
  - { from: composition, to: partyAdapter, mode: parallel }
  - { from: composition, to: billingAdapter, mode: parallel, when: "if(billing.creditLimit > 0)" }
```

| Concern | Where it lives |
|---|---|
| Column assignment (longest-path layering) | `layerHops` in `src/domain/graph.ts` |
| "Adjacent hop" for the two-models invariant | `validateGraph` — one stage apart, both directions |
| Fan-out routing (which branches run, in what order) | `Call.when` / `Call.mode` |
| Per-field guards within a branch | `Link.when`, unchanged |
| Rendering | one column per stage; hops sharing a stage stack as panes |

Lineage needed no change — it was already a graph walk over `hopId::channel`. Fan-in falls out for
free: two branches can write the same composed field, and tracing that field pulls in both.

Why `calls` is separate from `links` rather than derived from them: a call declared before any field
is mapped through it would otherwise vanish from the view, and a routing decision belongs to the
call, not to an arbitrary field crossing it.

---

## Vertical slices

Each slice is independently demoable. Ensemble-friendly: small, test-first.

### S1 — Chain view + field lineage ★ north star
- Bundled fixture project (hand-converted from the xlsx `Ex. async JMSRESTJDBC` sheet).
- N-hop columns × field rows, grouped: `URI PARAMS / QUERY PARAMS / HEADERS / PAYLOAD`, sectioned
  `REQUEST / RESPONSE-positive / RESPONSE-error`.
- **Click a field → highlight its full path across all hops, dim the rest.**
- Read-only. No persistence. No editing.
- *Done when:* an architect can trace `basePrice → amount` across 5 hops by clicking once.

### S1b — Orchestrator fan-out
- `calls[]` on the document; columns derived by `layerHops`, not by `hops` order.
- Several hops per column, rendered as stacked panes; `validateGraph` re-defines "adjacent hop".
- Second fixture: composed service → 2 data services → 2 backing systems.
- *Done when:* clicking `x-correlation-id` on the orchestrator lights it up in **both** branches, and
  clicking a field that leaves via one branch leaves the other dark.
- Still open: a branch filter for when a column holds more than ~3 hops (vertical space runs out).

### S2 — Model tree + import
- Tree renderer with type indicator, cardinality, optional, sensitive, nillable (legacy-icon parity).
- Import OpenAPI YAML; **generate model from example JSON/XML** (a documented PoC function).
- Local `$ref` resolution only — no remote fetch.

### S3 — Persistence + offline build
- Save/load workspace via File System Access API; zip fallback.
- `dm/v1` JSON Schema + ajv validation with human-readable errors.
- Ship the single-file offline HTML build.

### S4 — xlsx importer
- Read the existing `reference/blank-data-mapping.xlsx` layout → `dm/v1` project.
- This is the adoption path — teams arrive with spreadsheets, not YAML.

### S5 — Mapping editing
- Create/edit rules; targeting behaviours (1:1, if/else, for-each).
- Transform pipeline: trim, concat, substring, cast, string search, tokenize, parse/render (CDATA),
  hex/base64 encode+decode, custom-annotated.
- Comments, sample data, mapping rules (IFs).

### S6 — Metadata, error, variables
- Protocol header picklists (HTTP req/res, JMS) seeded from the xlsx `Picklists` sheet.
- Error-case channel, runtime-generated variables, `isSensitive` masking in the UI.

### S7 — Canvas view
- The draw.io 2D layout: alternating model/mapping layers, user-positioned, saved to `layout`.
- Inspiration in `reference/mapper-screenshots/`.

### S8 — Exports + desktop
- Save as PNG/SVG; generate example payload from model; generate OpenAPI spec from model + mapping.
- Tauri packaging (requires Rust toolchain install).

---

## Accessibility (cross-cutting, gated per slice)

Target **WCAG 2.2 AA**. This is why the rendering decision is DOM-first.

- Chain view = real table semantics; trees = `role="tree"` with roving tabindex.
- Lineage never signalled by color alone — add a visible marker + `aria-current`.
- Lineage results announced through a live region ("`basePrice` maps to 4 fields across 5 hops").
- Full keyboard path for every mouse action; visible focus everywhere.
- Gate: `axe-core` in Playwright, zero serious/critical violations, per slice.

## Testing

- Vitest + Testing Library for units and component behaviour.
- Playwright + axe for the a11y gate and the lineage interaction.
- Golden-file tests on the mapping serializer — round-trip stability matters for git diffs.

## Non-goals for v1

Executing mappings at runtime · server/multi-user collaboration · auth · code generation for
Mule/Camel/BizTalk · remote `$ref` resolution.

## Risks

| Risk | Mitigation |
|---|---|
| Canvas-based UI would sink WCAG | DOM+SVG only, decided up front |
| 5-hop × 100-field views get unreadable | Lineage filtering is S1, not an afterthought |
| xlsx variants differ per team | S4 importer reports unmapped columns instead of guessing |
| File System Access API is Chromium-only | Zip fallback in the same slice |
| Tauri needs Rust, not installed | Desktop deferred to S8; single-file HTML covers air-gap sooner |

## Open questions

1. ~~Where is `mapper screenshots/`?~~ Resolved: present in `reference/mapper-screenshots/`.
2. Which govt environments specifically — does "no web apps" mean no hosted URL, or no browser at all?
   (Changes whether S8 is optional or mandatory.)
3. Is the xlsx column layout stable across teams, or does S4 need to be configurable?
4. Single-user files-in-git, or is shared editing expected later? Affects whether the format needs
   stable IDs from day one.
