# Atomic Data Mapping Operations

Minimal, orthogonal core primitives (Layer 1) for the data mapping model. Everyday user-facing patterns in [2-high-level-ops.md](./2-high-level-ops.md) (Layer 2) can be derived from or exposed as reusable presets on top of these primitives.

## Core Primitives

| # | Primitive | Role | Semantics | Example |
| --- | --- | --- | --- | --- |
| 1 | **`map`** | Field / literal assignment | Assign a source path (including nested paths for wrap/flatten) or a fixed literal to a target path. Auto-creates intermediate target objects. | `map(source.name → target.FirstName)`, `map("USD" → target.currency)` |
| 2 | **`omit`** | Whole-object copy & exclude | Shallow-copy an object or subtree while dropping specified keys; child rules merge onto and override the copied base object. | `omit(source.order, ["customerId"]) → target.order` |
| 3 | **`if`** | Branch & structural guard | Evaluate a condition to either choose between values (`if / else`) or structurally include/omit a target field or array item when false. | `if (paymentType != "CASH") { map(paymentDue → paymentDue) }` |
| 4 | **`forEach`** | Array iteration | Iterate over a source array (including nested arrays) to produce target items. Skips items when an inner `if` guard does not emit; supports flattening nested lists (`flatMap`). | `forEach(orders → orders) { forEach(items → lines) { ... } }` |
| 5 | **`select`** | Many-to-one item extraction | Extract a single item or field from a list (`first` match or positional index `at`), bridging array-to-scalar cardinality. | `select(first, emailAddresses, type == "BUSINESS").email → email` |
| 6 | **`transform`** | Extensible value computation | Apply a reusable function/expression to one or more inputs (`concat`, `split`, `lookup`, `formatDate`, `convert`, math, string ops, or custom rules). | `transform(formatDate, purchaseDate, "YYYY-MM-DD", "DD/MM/YYYY")` |
| 7 | **`let`** | Scoped intermediate binding | Compute a value once in the current scope and reuse it across multiple target mappings (e.g., single-pass `split` into multiple fields). | `let dims = transform(split, dimensions, "x")` |

## How High-Level Operations Derive from the Atomic Core

Every operation in [2-high-level-ops.md](./2-high-level-ops.md) (verified against [examples.md](./examples.md) and [challenging-example.md](./challenging-example.md)) maps onto the atomic core as follows:

| # | High-Level Operation ([2-high-level-ops.md](./2-high-level-ops.md)) | Atomic Derivation | Notes |
| --- | --- | --- | --- |
| 1 | **Direct copy & rename** | `map` | Direct field-to-field path binding. |
| 2 | **Whole-object copy & omit** | `omit` (+ `forEach` for arrays) | Child `map`/`transform`/`if` rules merge onto and override the copied object. |
| 3 | **Default / fallback** | `if` + `map` (or `transform`) | `if (isEmpty(x)) map(fallback) else map(x)`. |
| 4 | **Constant / literal** | `map` | `map` accepts a literal value as input. |
| 5 | **Conditional (`if` / `case`)** | `if` + `map` | Multi-branch `case` is chained `if / else if / else`. |
| 6 | **Conditional include / omit** | `if` + `map` | Structural `if` with no `else` omits the target key when false. |
| 7 | **Value translation (lookup)** | `if` + `map` or `transform` | Small static enums via chained `if`; large/reusable tables via `transform(lookup)`. |
| 8 | **Array mapping (`map`)** | `forEach` + `map` | Nested `forEach` handles arbitrarily nested lists. |
| 9 | **Filtering (`filter`)** | `forEach` + `if` + `map` | `forEach` omits items where the inner `if` guard evaluates to false. |
| 10 | **Single-item selection** | `select` (+ `map`) | Stops at the first match (or reads an index) to output a scalar instead of a list. |
| 11 | **Wrap & flatten** | `map` (objects), `forEach` / `select` (lists) | Nested source/target paths wrap or flatten objects; `forEach` (`flatMap`) flattens nested lists and `select` pulls indexed items to flat fields. |
| 12 | **Combine & split** | `transform` (+ `let` + `select`) | Combine uses multi-input `transform(concat)`; Split computes once with `let` + `transform(split)` and reads parts with `select(at)`. |
| 13 | **Type & format conversion** | `transform` | Uses built-in or reusable conversion functions (`formatDate`, `convert`). |

## Two-Layer Design Rationale

- **Layer 1 (Atomic Core — this file):** Keeps the underlying JSON schema small, orthogonal, and easy to validate or extend with OpenAPI-style reusable components (see [mapping_rules_format_v3.md](../mapping_rules_format_v3.md)).
- **Layer 2 (High-Level Ops — [2-high-level-ops.md](./2-high-level-ops.md)):** Gives non-coders and analysts familiar, self-explanatory presets in the UI (matching [SETTLED.md](../../docs/SETTLED.md)) while compiling to or composing from Layer 1 underneath.

---

## Discord Postable Format

```markdown
## Atomic Data Mapping Operations (Core Layer)
1. **map** — Assign a source path (incl. wrap/flatten) or fixed literal to a target path
2. **omit** — Copy an object/subtree as-is while excluding specific keys (children override/merge)
3. **if** — Branch between values (`if`/`else`) or structurally include/omit a field or array item
4. **forEach** — Iterate over arrays (incl. nested); skips unemitted items (filter) and supports list flattening
5. **select** — Extract one item/field from a list (`first` match or index `at`) for many-to-one mapping
6. **transform** — Apply an extensible value function (`concat`, `split`, `lookup`, `formatDate`, `convert`, custom)
7. **let** — Bind an intermediate value once per scope for reuse across multiple target fields (e.g., `split`)
```
