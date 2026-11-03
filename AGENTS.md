# Data Mapper: guide for contributors and coding agents

This is the one instruction file for everyone working in this repo, human or coding agent (Claude Code, Codex, Cursor, Copilot and the rest). Folders with local rules carry their own `AGENTS.md`. Every `CLAUDE.md` is a one-line `@AGENTS.md` import, so Claude Code loads the same text; write guidance in `AGENTS.md`, never in `CLAUDE.md`.

Data Mapper is an open-source, local-first tool for integration architects to define, read and trace data mappings between systems. It replaces a spreadsheet workflow (`reference/blank-data-mapping.xlsx`).

**North star:** click a field → see how it flows through every hop in the chain.

Human contributors: start with [CONTRIBUTING.md](CONTRIBUTING.md). This file holds the engineering rules both of you follow.

## Gate

`npm run check` runs typecheck, lint, format check and tests. It is the definition of done; the pre-commit hook runs the same checks on every commit. Node 22. No e2e harness or CI yet.

A change that touches the UI is also checked in a real browser (`npm run dev`), keyboard included. Tests passing is not the same as the feature working.

## Hard constraints

1. **No server.** Static SPA only; target environments are air-gapped. Local `$ref` resolution only. ([ADR 0001](docs/adr/0001-static-spa-no-server.md))
2. **DOM + SVG overlay for the mapping UI, never `<canvas>`.** ([ADR 0002](docs/adr/0002-dom-and-svg-never-canvas.md))
3. **`base: './'` in `vite.config.ts` stays.** The bundle must run from any path.
4. **WCAG 2.2 AA is a gate, not a follow-up.** Every slice ships accessible.
   - Chain view uses real table semantics; trees use `role="tree"` with roving tabindex.
   - Lineage is never signalled by colour alone: visible marker + `aria-current`.
   - Lineage results are announced through the status bar's live region (`role="status"`).
   - Every mouse action has a keyboard path; visible focus everywhere.
5. **Two models are never adjacent; a mapping always separates them.** Adjacent means one stage apart in the call graph, never neighbours in the `hops` array. Enforced in `validateGraph`, not just the UI. ([ADR 0004](docs/adr/0004-adjacency-means-one-stage-apart.md))

## How we build: first principles

Before adding or changing a behaviour (a model rule, a view, a transform, an importer):

1. **State its purpose** in a sentence: what it lets an integration architect do or see, or which failure it prevents (an unreadable trace, a wrong mapping, a keyboard dead end, a broken offline build).
2. **Name the ground truth** it answers to, outside your own reading of the code: the spreadsheet and PoC doc in `reference/` for the model, the WCAG 2.2 success criteria for accessibility, a golden file for anything serialised, the running app for anything visible.
3. **Write the test first**, and watch it go red for the right reason before making it green.
4. **Fix at the source.** When a component keeps compensating for the same problem, the problem is upstream. Crossed ribbons in a fan-out were fixed by ordering hops in `layerHops`, not by rerouting ribbons in the view.
5. **Decide in `core/` and features' pure `.ts` files; render in components.** A rule that lives in a component can't be tested without a DOM, and the next view will reimplement it differently.
6. **Record judgement calls.** When the spreadsheet is ambiguous and you pick a reading, write it down: fixture readings go in the README's "Fixture fidelity" section, design decisions in an ADR.

## Architecture

```
src/
  core/          dm/v1 types, call-graph layering and validation, tree helpers. React-free.
  features/<f>/  one folder per feature: components, pure logic, CSS, tests, index.ts
  shared/        domain-agnostic UI primitives and shared CSS
  app/           composition root: App.tsx, view-state reducer, global CSS and tokens
  fixtures/      sample documents + __golden__/ snapshots
reference/       the xlsx, PoC docx, draw.io mockup, screenshots of other tools
docs/adr/        architecture decisions, numbered
```

Dependencies point one way: `app → features → shared, core`. ESLint enforces the boundaries, so a lint error naming a "restricted zone" means the import is in the wrong direction; move the code, never loosen the rule. ([ADR 0005](docs/adr/0005-feature-folders-with-enforced-boundaries.md))

- **New logic goes in a `.ts` file with a test**: `core/` if two or more features need it, otherwise the feature's own folder. `.ts` files are React-free; components are `.tsx`, hooks `use*.ts`.
- **A new feature** gets a folder, an `index.ts` exporting its public surface, and an `AGENTS.md` (plus the `CLAUDE.md` import) once it has a rule worth stating.
- **CSS lives beside its component** and is imported by it. Colours always come from the tokens in `app/global.css`.
- **View state** changes only through actions in `app/state.ts`.

Each folder's `AGENTS.md` holds its local rules: lineage behaviours, ribbon geometry, topology ordering and so on. Read it before changing that folder.

## Vocabulary

`CONTEXT.md` is the glossary: hop, call, stage, channel, link, guard, lineage and the rest. Use its terms in code, comments, commit messages and issues; when a new concept needs a name, add it there first.

## Data model

`dm/v1` is defined in `src/core/types.ts`. A document is `hops` + `calls` + `links`: a layered DAG, not the spreadsheet's straight line, because an orchestrator fans out to several providers. Columns are derived from `calls`, never from `hops` order ([ADR 0003](docs/adr/0003-calls-separate-from-links.md)).

## Working style

- Test-first, one vertical slice at a time (`PLAN.md`, S1–S8). Each slice independently demoable.
- Comments explain *why*, not *what*; match the density in `src/core`.
- Anything that serialises gets golden-file tests in a `__golden__/` folder beside the test (`toMatchFileSnapshot`): files are git-diffed, so round-trip stability matters. After an intentional change, regenerate with `npm test -- -u` and review the golden diff like code.
- Decisions that are hard to reverse, surprising, and the result of a real trade-off get an ADR in `docs/adr/`.
- Anything a piece of work leaves open (a question for the maintainers, a scoped-out follow-up) goes into `PLAN.md` under "Open questions" or a GitHub issue, not only into a chat or PR thread.

## Git, commits and the changelog

- **Branches:** day-to-day work lands on `develop`; `main` takes releases via pull request. Create other branches only when a maintainer asks for one.
- **Commits** follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, imperative mood, with the *why* in the body. Types: `feat`, `fix`, `docs`, `refactor`, `test`, `perf`, `build`, `ci`, `chore`. Scope is a folder or feature: `core`, `chain-view`, `lineage`, `app`, `deps`. PRs are squash-merged, so the PR title follows the same format. The `commit-msg` hook (`scripts/commit-msg.mjs`) enforces this rule and the next one.
- **Humans author every commit.** AI tools may assist, but the person committing is the author and answers for every line. Commits and PRs carry no AI attribution: no `Co-Authored-By` trailer naming a model or tool, no "Generated with ..." footer, no AI service account as author or committer.
- **Agents commit only when the human asks**, and push only when asked. Prepare the change, run `npm run check`, and propose the commit message.
- **Changelog:** `CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com/). Every user-visible or behaviour-changing commit adds an entry under `[Unreleased]` *in the same commit*, shaped `**Short title** (scope): what changed, and why it matters.` Newest first within each section. Pure refactors, tests, tooling and CI may skip it.
- **Stage selectively** (`git add <your files>`). Other people or agents may have work in progress in the same tree; never sweep whole directories.
- **Reformat commits** (a Prettier pass, a mass rename) stand alone and get their hash added to `.git-blame-ignore-revs`.

## Scope

Captures: model relationships · per-attribute mapping · transformations (iterate, concat, split, parse) · cardinality · simple/complex types · namespaces · restrictions/enums/length · comments · sample data · mapping rules (IFs) · `isSensitive` masking · protocol metadata (HTTP/JMS/AMQP/SMF/MQTT/JDBC) + custom metadata · error-handling data · interface identity (app, path/URI) · interface type (sync/async, protocol, payload format JSON/XML/CSV/blob).

Delivery, one bundle: hosted static files · single-file offline HTML (S3, the interim govt answer) · Tauri desktop (S8; Rust not installed locally).

Not in v1: runtime mapping execution · server or multi-user collaboration · auth · code generation for Mule/Camel/BizTalk · remote `$ref` resolution.
