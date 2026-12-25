# Checkpoint 2: design for what the Mapping Editor still lacks

**Status:** agreed, with all five decisions. Steps 1 to 3 are built. Of step 4, the scenarios are done, and the test with a screen reader is still to be done by a person. It belongs to checkpoint 2 of [plan 4](./PLAN_4.md).

## What is there already

Every operation that the plan names has its form since [phase 2c](./PLAN_3.md). The card opens from a cell or a line, grows only when asked, and keeps its place.

| Operation | Create and change | Still missing |
| --- | --- | --- |
| `map`, one or several fields | Yes | |
| `transform`: functions, fixed values, words | Yes | Expressions, see decision 5 |
| `if` | Yes, with nested tests and all branches | Moving a rule to another case, the order of the cases, removing one case |
| `forEach`, also nested | Yes | |
| `let` | Yes, with what reads each value | |
| `use` | Yes, with its inputs | |
| `notMapped`, `accepted` | Yes, with a mandatory reason | |

Three things around the operations are missing too:

- The name of a mapping cannot be changed, and a mapping cannot be removed.
- A mapping cannot move to another version of a schema. After a schema gets a new version, its mappings have an error that only the file can solve. The audit did not report this.
- A field in a mapping does not lead to its schema, and a schema does not lead to its mappings.

## Part 1: about a mapping

The button **Inputs** in the bar becomes **About this mapping**. It opens the same card, with the inputs as one of its sections. The bar gets no extra button, and the editor still has no permanent panel.

```text
┌ About this mapping ───────────────────────── ⤢ ✕ ┐
│ Name      [Create Invoice: body                ] │
│ Fills     Invoice, of Billing Invoice            │
│                                                  │
│ Inputs                                           │
│ │ order      Order                               │
│ │ Used by orderReference, the loop for lines     │
│ │ [Rename]                                       │
│ │ …                                              │
│ [New input]                                      │
│                                                  │
│ Schemas                                          │
│   eShop Order       [0.1            ▾]           │
│   Billing Invoice   0.1, the only version        │
│                                                  │
│ File                                             │
│   Name      [Order to invoice                  ] │
│   Version   [0.1                               ] │
│   mapping.bmdl.json, with 1 more mapping         │
│ ──────────────────────────────────────────────── │
│ [Remove this mapping]                            │
└──────────────────────────────────────────────────┘
```

| Change | What happens |
| --- | --- |
| Name of the mapping | Written at once. Nothing refers to the name, so nothing breaks. |
| Version of a schema | The versions in the project can be chosen. A question first lists the errors that the other version brings, such as a field that is gone. It is allowed with errors, as in the Integration Editor, because solving them is the work that follows. |
| Name of the file's document | Written at once. |
| Version of the file | As for a schema: a question names the integrations that list the old version. They are not changed, and have an error until the new version is chosen under **Mapping files** there. |
| Remove the mapping | Only when nothing uses it. Otherwise the card says where it is used, with a link to each place. |

- A schema version is changed for one mapping. Mappings that reuse each other, and an integration, need the same version. When they differ, the question says so.
- When the last mapping of a file is removed, the file stays with an empty list. The checker accepts that, and the application never deletes a file.
- What a mapping fills cannot be changed. All its rules depend on it, so another output is another mapping.

## Part 2: the cases of a condition

### Moving a rule

**When** is now only in the form of a new rule. It also comes into the form of a rule that is there, set to the case that it is in.

```text
┌ Rule for currency ────────────────────────── ⤢ ✕ ┐
│ Filled with   [A fixed value                 ▾]  │
│ Fixed value   [USD                            ]  │
│ When          [otherwise if country = "US"   ▾]  │
│                 Always                           │
│                 if country = "DE"  (filled)      │
│               ✓ otherwise if country = "US"      │
│                 otherwise                        │
│ Description   [                               ]  │
│ [Change rule] [Cancel]                           │
└──────────────────────────────────────────────────┘
```

- The rule keeps its ID, description, accepted warnings and everything that the application does not know.
- A case in which the field is filled already is shown but cannot be chosen, because two rules for one field in one case are an error.
- Only the cases of conditions in the same mapping or loop are offered. A rule cannot leave its loop, because it may read the item.
- A move can bring a warning, for example when the old case made sure that a field is there. It is made, and the warning is shown, as for every rule.
- A case that becomes empty stays when others follow it, because it says when they apply. An empty last case goes, and so does a condition without any rules. Removing a rule works like this today.

### The order of the cases, and removing one

This is in the form that **Change the condition** opens. The first test that is true decides, so the order has a meaning.

```text
┌ Condition for currency ───────────────────── ⤢ ✕ ┐
│ The first case that is true applies.             │
│                                                  │
│ 1  Only when                    [↑] [↓] [Remove] │
│    country  is equal to  "DE"                    │
│    Fills currency, vatNumber                     │
│                                                  │
│ 2  Otherwise when               [↑] [↓] [Remove] │
│    country  is equal to  "US"                    │
│    Fills currency                                │
│                                                  │
│ Otherwise                                        │
│    Fills currency                                │
│                                                  │
│ Description   [                               ]  │
│ [Change condition] [Cancel]                      │
└──────────────────────────────────────────────────┘
```

- A case moves with its rules. **Otherwise** is always last.
- Moving and removing are part of the form. The file changes once, with **Change condition**, and that is one step for undo.
- Removing a case removes its rules. When the form is submitted, a question names the fields that are then filled in fewer cases, or not at all.
- The last test cannot be removed here. **Remove the condition…** in the card does that, and asks what happens to the rules.
- Separate conditions are never merged, and never treated as if they excluded each other.

### Rules inside rules

A rule in a loop or a condition keeps its own card. The way to it is the Mapping column, where every field has its cell. The large card already says what a rule is **inside**. The line of a loop becomes a link to its card, with **Back to the rule inside** to return. The condition is already one step away, with **Change the condition** in the same card.

No form opens inside another form. That way there is never more than one thing that is not written yet, and leaving it asks first, since checkpoint 1.

## Part 3: between mappings and schemas

**From a field to its schema.** With a field selected, in a mapping or in the details of an integration, the bar has **Show in schema**. It opens the schema with that field selected. For a message part, it opens the definition.

**From a schema to its mappings.** The Properties panel of a field or a definition gets a list below **Used in … places**:

```text
│ ▾ Used by 2 mappings                             │
│   Create Invoice: body      reads it, order      │
│   Get customer: response    fills it             │
```

- A link opens the mapping with the field selected.
- The list has the rules that name the field itself. A copy of the whole object around it is listed at that object, and not at every field inside.
- A message part that uses a definition is listed too, with a link to the integration.
- Going back is choosing the other tab. It still has its selection and scroll position.

## The Mapping column, lines and findings

Nothing new is needed. They are made from the file after every change, so a moved rule or another order shows at once. A condition stays one cell with all its cases in their order.

## Accessibility

- Every change works with the keyboard alone. The order is changed with buttons and not by dragging.
- After **↑** or **↓**, the focus stays on the same button of the moved case. When that button cannot be used any more, it goes to the other one. A message says the new place, such as "Case 2 of 3".
- The names of these buttons contain the test, such as "Move earlier: country is equal to US".
- After removing a case, the focus goes to the next one.
- A link to another document puts the focus on the field that it leads to.

## Decisions to review

| # | Question | Proposal | Why |
| --- | --- | --- | --- |
| 1 | Where are the properties of a mapping? | In the card, opened by **About this mapping** in place of **Inputs** | You asked for no permanent inspector, and the bar has no room for another button |
| 2 | Does a new file version also change the integrations that list it? | No, a question names them | This is how schema versions work, and a mapping file has the same rules |
| 3 | Can a schema version be chosen that brings errors? | Yes, after a question that lists them | Otherwise the mapping could not move at all until all rules fit both versions |
| 4 | Can a mapping have a description? | Yes, and the format description says so | The application shows one when it is there, but the format describes it only for operations and fields. This is the only change to the format in this proposal, and the rest works without it |
| 5 | Are expressions offered in checkpoint 3? | No; those in a file are shown and kept | The format has not decided on a language. This keeps our earlier decision, and differs from plan 4 |

## Order of building

| Step | Content | Checkpoint of plan 4 |
| --- | --- | --- |
| 1 | About a mapping | 5 |
| 2 | The cases of a condition, and the links between nested rules | 4 |
| 3 | Links between mappings and schemas | 5 |
| 4 | The four scenarios from start to end, and the manual test with a screen reader | 6 |

Checkpoint 3 has nothing left to build if decision 5 stays as proposed. Each step ends with tests, a check in both themes, and a review.

## Not part of this

New operations or functions, new properties in the format except decision 4, copying a mapping, moving a mapping to another file, automatic repairs after a schema change, and drafts or published versions.
