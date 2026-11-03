# Data Mapper

**Read a data mapping the way you read a diagram, not a spreadsheet.**

A lightweight tool for integration architects to define and trace how data flows between systems.
Click a field → see every hop it touches, end to end.

It replaces the `reference/blank-data-mapping.xlsx` workflow: same information, actually navigable.

![Tracing POSTAL back through five systems: the chain view with a field's full lineage highlighted, and the flow path and mapping rules in the inspector](docs/chain-view.png)

Above: `POSTAL` in the billing system traced back to `addresses/postalCode` in the CRM. Connectors
live in the gutters between systems, the flow path lists every hop, and the one rule that does real
work — `postalCode[type=BILLING] → POSTAL` — surfaces while three plain passthroughs collapse to a
single line.

## Status

Slice 1 of 8 — read-only chain view with field lineage, running on bundled fixtures.
No editing, no persistence yet. Roadmap in [PLAN.md](PLAN.md).

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # 63 tests
npm run check   # typecheck + lint + format + tests, also run on every commit
```

## Why not just a web app

Some target environments won't accept hosted web apps. So the build is deliberately boring —
a static SPA with no server — and ships three ways from one codebase:

| Mode | Status |
|---|---|
| Hosted static files | works today |
| Single-file offline HTML, opens from `file://` | slice 3 |
| Desktop binary (Tauri, ~5 MB) | slice 8 |

## Two decisions worth knowing

**DOM + SVG, never `<canvas>`.** Canvas can't be made accessible without rebuilding everything the
browser already gives you. WCAG 2.2 AA is a per-slice gate here, not a cleanup task.

**Files, not a database.** Mappings are YAML in git. Diffable, reviewable, no shared server.

## What it captures

**Structure** — relationships between models · per-attribute mapping · cardinality of child objects ·
simple and complex types · namespaces

**Rules** — transformations (iterate, concat, loop, split, parse) · conditional mapping (IFs) ·
restrictions, enumerations, field length

**Context** — comments · sample data per attribute · `isSensitive` flag for masking

**Interfaces** — logical name and owning application · path/URI · sync vs async ·
protocol (REST/SOAP/JMS/JDBC/AMQP/MQTT/SMF) · payload format (JSON/XML/CSV/blob)

**Metadata** — standard protocol headers (HTTP/JMS/AMQP/SMF/MQTT/JDBC) · custom metadata ·
error-handling data

## Layout

```
src/core/       the dm/v1 model, call-graph layering and validation: pure, React-free
src/features/   one folder per feature: chain-view, lineage, inspector, scope, theme
src/shared/     domain-agnostic UI primitives
src/app/        composition root and the view-state reducer
src/fixtures/   two sample projects (a linear chain, an orchestrator fan-out) + golden files
reference/      the spreadsheet, PoC doc, canvas mockup and screenshots this was built from
docs/adr/       architecture decisions
```

Terms like hop, call, stage, link and lineage are defined in [CONTEXT.md](CONTEXT.md).

## Driving it

Pick a mapping in the top-left. Two are bundled:

**Linear chain** — the spreadsheet's `Ex. async JMSRESTJDBC`: CRM → 3 Mulesoft layers → billing
system over JDBC.

**Orchestrated fan-out** — a composed service calling two data services in parallel, each fronting
its own backing system. Columns four and five hold two systems each, stacked:

```
System A → channel → composition ─┬─ party adapter   → System B
                                  └─ billing adapter → System C
```

- **Click any field** to trace it. Click again, or `Esc`, to clear.
- **Scope picker is breadcrumbed** — `Request | Response` › `Positive | Error` › `Payload | Headers`.
  An error is a *case of a response*, matching the spreadsheet's `POSITIVE CASE` / `ERROR CASE` rows,
  so the Error tab only appears under Response. Empty channels are struck through and disabled.
- Response and error ribbons are **dashed and run right-to-left** — traffic flowing back.
- **Keyboard:** `↑` `↓` move, `→` `←` expand and collapse, `←` on a leaf jumps to its parent,
  `Enter` traces, `Tab` moves between systems, `/` focuses the filter.
- Worth a look on the linear chain: trace `POSTAL` in the billing system — it walks back to
  `addresses/postalCode` and surfaces the one non-trivial rule, `postalCode[type=BILLING] → POSTAL`,
  with 3 passthroughs collapsed out of the way.
- Worth a look on the fan-out: `x-correlation-id` on the composed service (Request › Headers) lights
  up **both** branches. Then trace `customer/phoneNumber` — it leaves via the *billing* branch only,
  and the party branch stays dark. That is the question a spreadsheet cannot answer.

Lighthouse accessibility: 100. Dimming untraced rows never drops text below 4.5:1 — the type badges
drop out instead of the text fading.

## Fixture fidelity

Field names, types, cardinalities, restrictions and mapping rules are transcribed from the
spreadsheet. Two readings were judgement calls:

- Sheet row 29 has a stray `contact: Object` whose children use `contactInformation` paths (row 30+).
  Modelled as `contactInformation`.
- JMS and HTTP headers that share a spreadsheet row (`JMSCorrelationID` / `client_id`) are treated as
  layout coincidence, not a mapping. Only same-name headers are linked.

## Reference material

| File | What it's for |
|---|---|
| `reference/data-mapper-poc.docx` | Mapping syntax, folder structure, function list |
| `reference/blank-data-mapping.xlsx` | The artifact being replaced — and the S4 importer target |
| `reference/data-mapper.drawio` | 2D canvas mockup for the eventual canvas view |
| `reference/mapper-screenshots/` | How other tools solved readability — inspiration, not a template |

## Not in v1

Executing mappings at runtime · multi-user collaboration · auth · code generation for
Mule/Camel/BizTalk · remote `$ref` resolution.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md); coding agents and humans share the engineering rules in [AGENTS.md](AGENTS.md). Please report security issues privately as described in [SECURITY.md](SECURITY.md). Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © BridgingTheGap
