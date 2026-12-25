# Phase 2c: writing complete mapping rules

**Status:** agreed. Stage A is built. Stage B is built. The first half of stage C is built: the list of named values, with `find`, `filter` and `split`, and new names for them. The second half is being built: `flatten`, `group`, loops over named values and new names for loop items.

## Goal

An architect can write and change every rule that BMDL has, without opening the file. The Mapping Editor can now copy a field and loop over a list; it shows everything else, but does not change it.

The format does not change. The application still never runs a rule: it writes what the architect says, and the checker looks at the syntax, the references and the types.

## What the examples use

Counted in the 11 mappings of the seven example files. It decides the order of the stages.

| Rule | Times | Now |
| --- | --- | --- |
| Copy of a field or an object | 40, of which 8 list several fields | One field at a time |
| Loop | 14 | Over a list of an input |
| Value for one field: function, fixed value, words | 33 | File only |
| Named value (`let`) | 17 | File only |
| Condition (`if`) | 9, of which 2 fill several fields in a branch | File only |
| Reused mapping (`use`) | 2 | File only |

The functions used most are `find` (8), `filter` (4), `concat` (4) and `itemAt` (3). In the examples, `find` and `filter` are always named values.

## How it works for the architect

1. Select a target field that is not filled. Next to **Map to another field** there is **Write a rule**.
2. The operation card opens at that field, with a form. **Value** says what sort of rule it is: a copy, a fixed value, a function, or in words.
3. The form shows only what that sort needs. A value that is read is chosen from a list of what can be read at this place, by name, with a filter. **Choose in the schema** picks it by a click or Enter in a tree, as **Map to another field** does.
4. **Add rule** writes it. Until then the file has nothing of it, so there is never half a rule.
5. An existing rule has **Edit** in its card. It opens the same form, filled in.

- The form is the card, which can already grow. There is no new panel, no dialog over the page and no new view. Columns, lines and the Mapping column stay as they are; the new rule appears in them.
- A rule that would add an error is not written, and the form says why. One that adds only a warning is written, and the warning is shown. This is how mapping two fields works today.
- A mapping that is used in several places asks first, as today.
- Everything works with the keyboard. One rule is one step for undo.

## Stages

Each one ends with tests, a check in the browser in both themes, and a review.

### Stage A: a rule for one field

- Fixed value, with an input that fits the type of the field, and its allowed values when there are any
- In words, with the fields that the text is about
- The functions that give one value: `concat`, `default`, `lookup` with its table, `formatDate`, `toInteger`, `toString`, `multiply`, `itemAt`, `generate`
- What to do in unhappy cases (`onNoMatch`, `onOutOfRange`, `onInvalid`, `when`), as the notes for the developer that they are
- Edit an existing rule, also from a copy into a function; description of a rule
- **Leave out on purpose**, with a reason, and taking that back
- **Accept** a warning, with a reason, and taking that back

### Stage B: conditions

- **Only when…** on a rule puts it in a condition
- An editor for the test: comparisons, "is there", words, and groups with *all of* and *any of*, also nested
- Other branches: *otherwise when* and *otherwise*
- Another field in a branch that is there
- Removing a branch or the condition. The question names every field that is no longer filled, or filled in fewer cases

It removes a limit of today: the only rule of a branch that shares its condition with other fields cannot be removed.

### Stage C: named values

- A list of the named values of a mapping or a loop, opened from the bar: add, edit, remove. One that is still used cannot be removed; its uses are listed
- `find` and `filter`, with the test editor of stage B
- `split`, `flatten` and `group`
- A loop over a named value, such as the groups that `group` makes
- A new name for a loop item or a named value, which also changes every place that reads it

### Stage D: reuse and what is left

- Fill an object with another mapping of the same file, and say where its inputs come from
- Copy several fields at once: the application proposes pairs with equal names, and the architect confirms each of them; `exclude` for what is left out
- Add an input to a mapping that is there, rename it, or remove it. The question names the integrations that then need a new origin

## How it is built

- `ruleEdit.ts`, beside `edit.ts`, makes every change as a new text of the file, with the helpers of `json.ts`. Properties that the application does not know stay where they are. An operation keeps its ID when it is edited.
- `lineage.ts` already works out which names can be read in a loop. The list of values uses it, so there is no second rule for that.
- The functions are now a list of cases inside the checker. It gets a table of them, with their inputs and options, which the checker and the form both use. The form then cannot offer what the checker rejects. No rule of the checker becomes stricter or weaker.
- The test editor is one component, for `if`, `find` and `filter`.
- **Main test:** every rule of the examples is opened in the form and written back without a change, and the file must keep every byte. This shows that the form loses nothing, also for unusual rules.

## Decisions to review

| # | Question | Proposal | Why |
| --- | --- | --- | --- |
| 1 | Where is a rule edited? | In the operation card | You asked for no permanent inspector in the Mapping Editor. The card is already where a rule is read |
| 2 | Is a condition made per field or for a group of fields? | Per field, and then other fields can be added to it | Seven of the nine conditions in the examples fill one field per branch. The application never merges two conditions by itself |
| 3 | What if the rule in the form is wrong? | An error is not written; a warning is | The same as for mapping two fields. Errors that a file already has still never prevent saving |
| 4 | Can the architect type the name of a function that is not in the list? | No; such a function in a file is shown and kept | "In words" covers it, and a typing mistake would look like a custom function |
| 5 | Are expressions offered? | No; those in a file are shown and kept | The format has not decided on a language yet |

## Not part of this

New operations or functions, running or previewing a rule, suggesting rules from names (except the pairs in stage D, which the architect confirms), changes to layout or lines, import and export.

## Risks

- **Stage C is the hardest.** Rows and groups have names inside names, such as `shipment.order`. If it becomes too large, `flatten` and `group` become a stage of their own.
- **A reused mapping or a loop can change what other rules may read.** The checker is asked before every change, and the question names what would break.
- **Large files:** the checker runs when a rule is written, not at every key.
