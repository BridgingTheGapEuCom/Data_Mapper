# High-Level Data Mapping Operations

User-facing transformation patterns for data mapping rules (Layer 2), combining common integration patterns with real cases from `Blank Data Mapping.xlsx`. For the minimal underlying primitives these derive from, see [1-atomic-ops.md](./1-atomic-ops.md).

| #  | Operation                       | What it does                                                                          | Example                                                                   |
| -- | ------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1  | **Direct copy & rename**        | Map a source field straight to a target field under the same or a new name.           | `source.name` → `target.FirstName`                                        |
| 2  | **Whole-object copy & omit**    | Copy an entire object or subtree as-is while dropping specific fields.                | Copy `order` as-is, omitting `customerId`                                 |
| 3  | **Default / fallback**          | Supply a fallback value when a source field is missing, null, or empty.               | `nickname` or `"Guest"` if empty                                          |
| 4  | **Constant / literal**          | Set a target field to a fixed value regardless of the source payload.                 | `currency` = `"USD"`                                                      |
| 5  | **Conditional (`if` / `case`)** | Choose a value or target structure based on one or more conditions.                   | `quantity == 0` → `"OUT"`, `< 5` → `"LOW"`, else `"AVAILABLE"`            |
| 6  | **Conditional include / omit**  | Include or completely skip a target field or header based on a condition.             | Emit `ACK` only if `status == "201"`, `NACK` if `status != "201"`         |
| 7  | **Value translation (lookup)**  | Convert codes or enums between systems using a lookup table.                          | `"P"` → `"PENDING"`, `"C"` → `"COMPLETE"`                                 |
| 8  | **Array mapping (`map`)**       | Loop through a list (including nested lists) and reshape each item for the target.    | `orders[].items[]` → `orders[].lines[]`                                   |
| 9  | **Filtering (`filter`)**        | Keep only list items that match a condition (still returns a list).                   | `addresses[type == "BILLING"]`                                            |
| 10 | **Single-item selection**       | Extract one matching item or field from a list instead of returning a list.           | First `emailAddresses[type == "BUSINESS"].email`                          |
| 11 | **Wrap & flatten**              | Wrap flat fields into nested objects, or flatten nested objects/lists to flat fields. | `{ firstName }` → `{ data: { firstName } }` or `contact.email` → `EMAIL`  |
| 12 | **Combine & split**             | Merge multiple source fields into one target field, or split one field into several.  | `firstName` + `" "` + `lastName` → `fullName`                             |
| 13 | **Type & format conversion**    | Convert values between formats or types across layers.                                | `"2026-12-11"` → `"11/12/2026"`, `"42"` → `42`                            |

---

## Discord Postable Format

```markdown
## High-Level Data Mapping Operations (Layer 2)
1. **Direct copy & rename** — Map a source field to a target field (`name` → `FirstName`)
2. **Whole-object copy & omit** — Copy a whole object as-is while dropping specific fields (copy `order`, omit `customerId`)
3. **Default / fallback** — Use a fallback value when a field is missing or empty (`nickname` → `"Guest"`)
4. **Constant / literal** — Set a target field to a fixed value (`currency` = `"USD"`)
5. **Conditional (`if` / `case`)** — Pick a value or structure based on conditions (`0` → `"OUT"`, `< 5` → `"LOW"`)
6. **Conditional include / omit** — Include or skip a field/header based on a condition (`ACK` if `status == "201"`)
7. **Value translation (lookup)** — Convert codes/enums via a lookup table (`"P"` → `"PENDING"`)
8. **Array mapping (`map`)** — Loop through lists (including nested lists) and reshape each item
9. **Filtering (`filter`)** — Keep only matching items and return a list (`addresses[type == "BILLING"]`)
10. **Single-item selection** — Pull out just one matching item/field instead of a list (first `"BUSINESS"` email)
11. **Wrap & flatten** — Wrap flat fields into nested objects (`{ data: { ... } }`) or flatten nested fields to flat columns (`STREET`, `EMAIL`)
12. **Combine & split** — Merge multiple fields into one (`firstName` + `lastName`) or split one field into several
13. **Type & format conversion** — Convert data types or formats across layers (date format, string → number)
```
