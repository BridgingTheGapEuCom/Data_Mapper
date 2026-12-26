# UDM coverage: assessment

**Status:** complete. Checkpoints 0 to 7 are built and approved: the assessment with its [seven decisions](#10-decisions) and [clarifications](#clarifications), checkpoints [1](#11-what-checkpoint-1-has), [2](#12-what-checkpoint-2-has), [3](#13-what-checkpoint-3-has), [4](#14-what-checkpoint-4-has), [5](#15-what-checkpoint-5-has), [6](#16-what-checkpoint-6-has), and [7, the validation](#17-what-checkpoint-7-found). What is left is in [the backlog](#18-limits-and-backlog). UDM is not extended only to take over the last blocked definitions.

Sections 1 to 10 describe the state before checkpoint 1. They say what UDM cannot say, how often that matters in real schemas, and what to do about it.

UDM stays the canonical model. The principle for every decision here: UDM says what is needed to understand and document a mapping. The original and its companion file keep the rest.

## 1. The result in short

| Finding | Consequence |
| --- | --- |
| **Two gaps cause nearly all blocked definitions:** free names, and values of several kinds | With both closed, 449 blocked definitions of 4,248 become 39. This was measured with a prototype that is not part of the project |
| Both fit into the paths that BMDL has today | **BMDL does not change.** Loops, `find`, `if` and the rules for "one of several" work for them |
| Everything can be added without a change to existing files | UDM 0.1 files stay valid as they are, and keep their IDs |
| `multipleOf` was in none of the 153 files. `format` and the description of a definition were lost thousands of times | The order of phase C changes, see [section 7](#7-one-fact-in-one-place) |
| Two of the blocked cases are defects of the converters, not limits of UDM | They can be repaired first |
| 1,883 of the 2,859 significant remarks were about words that no standard knows, such as `markdownDescription` | They hide the remarks that matter. This also needs no change of UDM |
| **There is one real danger:** a converter that reads more stops the export of changes for schemas that were imported before | It was reproduced, and there is [a way around it](#6-compatibility) |

## 2. What was measured

153 real files. They come from programs on this computer and from the examples of this project. Nothing was downloaded.

| Group | Files | Examples |
| --- | --- | --- |
| JSON Schema, messages | 71 | Language Server Protocol, Debug Adapter Protocol, Agent Client Protocol, Copilot API and events, Cucumber messages, CMake file API, container images |
| JSON Schema, settings | 27 | Settings of tools. They are no messages, and are only here for comparison |
| OpenAPI | 9 | SendGrid, Docker Engine, Rubrik, OOXML Automation, a part of Kubernetes, our shop example |
| OpenAPI, generated from gRPC | 35 | Examples of grpc-gateway. They are similar to each other, so they are counted apart |
| XSD | 8 | MSBuild, ffprobe, printer drivers, xcb |
| XSD of this project | 3 | The two files of `complex_example`, and the orders sample |

Left out: 13 XSD files that are only parts of others or are not valid themselves.

**What is missing:** real schemas from your integrations, and large standards such as ISO 20022, UBL or SAP IDocs. The numbers for XSD say little, because there are only 11 files.

### The metrics

A definition counts as blocked if it, or something that it uses, cannot be imported.

| Group | Definitions imported | Blocked | Blocked with the prototype | Approximations | Significant losses | Places with a manual choice | Files that need the confirmation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON Schema, messages | 2,296 | 229 | 16 | 348 | 1,225 | 20 | 65 of 71 |
| JSON Schema, settings | 192 | 43 | 5 | 107 | 864 | 254 | 21 of 27 |
| OpenAPI | 968 | 132 | 16 | 17 | 193 | 0 | 6 of 9 |
| OpenAPI, generated | 343 | 45 | 2 | 2 | 46 | 0 | 4 of 35 |
| XSD | 329 | 9 | not tried | 53 | 14 | 0 | 8 of 8 |
| XSD of this project | 23 | 0 | not tried | 3 | 12 | 0 | 3 of 3 |

- Each extension alone: free names 449 → 143, several kinds 449 → 380.
- The Language Server Protocol: 13 of 27 definitions today, all 27 with the prototype. It only needs "several kinds".
- The 39 that are left: files or definitions that are not there (about 15), the defect with `allOf` (7), allowed values that are objects (about 10), and a few single cases.
- The approximations and losses of the largest file, the Copilot API, were counted for 785 of its 1,273 definitions. The other columns have all of them.
- The prototype shows what could be imported. It does not show that every rule is kept: some approximations only appear once a definition is not blocked any more.

### Export fidelity

| Way | Result |
| --- | --- |
| **Updated original** without changes | The same, byte for byte, for all 143 files that can be imported at least in part. This includes some of the files that are left out above |
| **JSON Schema made only from UDM**, with messages against both schemas (492 definitions, another validator) | All 2,573 messages that the source accepts are accepted. Of 5,207 that it refuses, 4,879 are refused too |
| Without the messages that only have an extra field | 4,838 of 4,898 (98.8 %) |
| XSD made only from UDM, for both files of `complex_example` | The example messages are valid |

The messages were made by a script from the schemas, with up to 60 definitions of each file. 37 of the 98 JSON Schema files could not be used for this test, for example because of their draft. The second test is only a sample.

So an export from UDM is never too strict in this test. It only allows too much, and mostly in one way: UDM does not say that other fields are forbidden.

### Information for mappings that is lost

| What | How often | In files |
| --- | --- | --- |
| Description of a definition | 2,734 | 96 |
| `format`, such as `uuid` or `int64` | 2,230 | 52 |
| Examples of values | about 1,190 | 11 |
| Objects with free names | 435 places: 327 with only free names, 50 with fixed ones too, 58 with a pattern for the names | 63 |
| Values of several kinds | 404 places, 328 of them in settings files | 27 |
| Alternatives of objects | 91: 59 told apart by a value such as `kind`, 14 by a required field, 18 not at all | 19 |
| Entries of a list have to be different | 66 | 12 |
| Deprecated | 41 | 8 |
| Only in requests, only in responses | 29 | 6 |
| Conditions (`if`) | 14, of them 8 "if this field has this value, that one is required" | 5 |
| Limits with "more than", "less than" | 12 | 4 |
| Entries of a list can be null | 3 | 2 |
| `multipleOf` | 0 | 0 |

## 3. The inventory

**Kind:** U = missing in UDM. C = limit or defect of a converter. K = checker or editor. S = belongs to the source. R = restriction that should stay.

**Size:** S, M or L, for everything together: format, checker, editors, converters, tests.

**Native export** means *Updated original*. Without a change it always gives the original back, so the column only says what happens with changes.

### Structure

| | Limitation and example | Kind | Import | Mapping | Native export | Other formats | UDM change | Size |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **Only free names.** `labels: { "colour": "red" }` | U | Blocked, with everything that uses it | Cannot be documented | Not possible, because there is no import | None | Yes | L |
| 2 | **Fixed and free names together** | U | The free ones are lost | The target has fields that nobody sees | Kept | Lost | Yes, the same as 1 | with 1 |
| 3 | **Several kinds, one of them an object or list.** `params` is one thing or a list of them | U | Blocked, or one kind is chosen | One kind is silent about the others | Kept, also with a choice | Only the chosen kind | Yes | L |
| 4 | **Several simple kinds.** `id` is a text or a number | U | `any`, and limits are lost | The checker says "not checked" | Kept | Allows anything | Yes, the same as 3 | with 3 |
| 5 | **A field has another kind in each alternative.** `value` depends on `kind` | U | Blocked | See 3 | See 3 | None | Yes, 3 and 8 | with 3 |
| 6 | **Entries of a list can be null** | U | Lost | No warning for a required target | Kept | Forbids null | Yes, small | S |
| 7 | **Many alternatives without a common field.** An event with 140 kinds of `data` | U | Blocked above 20 | See 3 | None | None | Yes, 3 | with 3 |
| 8 | **Fields that depend on a value.** `kind: "card"` needs `cardNumber` | U | One object with all fields. What belongs together is lost | "Required if" is only known to the architect | Kept. Some changes are a conflict | Allows too much | Yes | M |
| 9 | **At least one of several fields.** Mail or phone | U | Lost | No warning if none is filled | Kept | Allows too much | Yes, small | S |
| 10 | Each position of a list has its own type | R | List of `any`, or blocked | A mapping by position is hard to read | Kept | Allows too much | No. 3 of 153 files | |

### Limits and remarks

| | Limitation and example | Kind | Import | Mapping | Native export | Other formats | UDM change | Size |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 11 | **Format.** `uuid`, `int64`, `email` | U | Lost, as a small remark | The developer does not see it | Kept | Lost | Yes, one more limit | S |
| 12 | **Digits.** An amount with 2 digits after the point | U | Lost, significant | Rounding is not seen | Kept. Cannot be changed | Lost between XSD and JSON | Yes, two more limits | S |
| 13 | **"More than 0"** for decimal numbers | U | Becomes "at least 0" | Small | Kept | Allows 0 | Yes, two more limits | S |
| 14 | **Entries have to be different** | U | Lost | A filter or a group may be needed | Kept | Lost | Yes, small | S |
| 15 | **Description of a definition** | U | Lost | What an object means is not seen | Kept. Cannot be changed | Lost | Yes, small | S |
| 16 | **Examples, deprecated** | U | Lost | The mapping workbook has a column "Sample" | Kept | Lost | Yes, small | S |
| 17 | **Only in requests or responses** | U | Lost, significant | A required target that nobody may send is reported as missing | Kept | Lost in OpenAPI | Yes, small | S |
| 18 | `multipleOf` that is not 0.1, 0.01 and so on | S | Lost | Seldom needed | Kept | Lost | No | |
| 19 | No other fields allowed (`additionalProperties: false`) | S | Lost, significant, in nearly every JSON Schema | None: a mapping only fills fields that are known | Kept | Allows more | No | |
| 20 | Number of fields, rules for names in general, `contains`, `not` | S | Lost | Seldom needed | Kept | Lost | No | |

### Converters, checker and editors

| | Limitation and example | Kind | Effect | UDM change | Size |
| --- | --- | --- | --- | --- | --- |
| 21 | **Defect:** a base type that is reached more than three times through `allOf` counts as "made of itself" | C | 7 definitions of SendGrid are blocked. Reproduced with a small schema | No | S |
| 22 | **Defect:** an XSD group that contains itself is copied without end | C | 9 definitions of xcb are blocked. Reproduced. The same in JSON Schema works | No | M |
| 23 | Words that no standard knows are significant losses | C | 1,883 of 2,859 significant remarks. JSON Schema says that such words mean nothing | No | S |
| 24 | `oneOf` with fields of its own, such as "`iban` or `card`", does not use the rule "one of several" that UDM has. The import of XSD does | C | 9 places. The rule is lost | No | S |
| 25 | `$schema` without a version is refused | C | Older files. It could ask, as it does without `$schema` | No | S |
| 26 | Allowed values that are objects, such as `[{}]` | C | 10 definitions. An empty object can be read | No, for `{}` | S |
| 27 | Alternatives inside alternatives that are lists | C | 3 files | No | S |
| 28 | **The checker does not compare the limits** of a source and a target. A text of 50 characters into one of 35 gives no warning | K | A common mistake in real mappings is not found | No | M |
| 29 | **The checker says nothing about properties that it does not know** in an object, a list or a limit | K | An older application would leave out something new without a word | No | S |
| 30 | One entry with a fixed name cannot be filled by an operation, only in words. The same holds for one entry of a list today | K, BMDL | See [section 5](#5-mappings-and-the-editors) | No | |

### XSD

| | Limitation | Kind | Recommendation |
| --- | --- | --- | --- |
| 31 | Order of elements | S | Stays in the original. A mapping does not depend on it. When UDM alone is exported, the order of the fields is used, as today |
| 32 | Namespaces | S | Stay in the original. Shown for reading in phase C |
| 33 | Inheritance and restrictions | S | The fields are copied, as today. For a message this is complete |
| 34 | `xsi:type`: a type that is made from another one can take its place (1 of the 11 files) | U, later | "Several kinds" could say it. Only if real files need it |
| 35 | Keys and uniqueness (`key`, `keyref`, `unique`) | S | Stay in the original. They are rules about a whole document |
| 36 | Groups | C | Copied, as today. Only defect 22 has to be repaired |
| 37 | Mixed content | R | A text and the elements, as today. The places of the text matter for documents, not for messages |
| 38 | Repeating choices (25 places) | R | Optional lists, as today. The loss is the order **between** the lists. To keep it, UDM would need a list that has no element of its own, which no path could name clearly |
| 39 | Elements and attributes | | Complete, with roles |
| 40 | `xs:any`, `anyAttribute` | S | Stay in the original. They have no value type, so there is nothing to map |
| 41 | Entries of a list can be nil | U | With 6 |
| 42 | `xs:list`: several values in one text | R | A text, as today. `split` describes it |

## 4. The extensions, by value

| Rank | Extension | Why | Size |
| --- | --- | --- | --- |
| 1 | [Free names](#free-names) | 435 places in 63 files. Unblocks 306 definitions alone | L |
| 2 | [Several kinds](#several-kinds) | Rarer, but there is no way around it. Needed for the last 104 definitions | L |
| 3 | [Small facts](#small-facts): format, description of a definition, examples, deprecated | The most frequent losses. Little work | S |
| 4 | [Small facts](#small-facts): digits, "more than", different entries, requests and responses | Not frequent here, but expected in amounts and APIs. Little work | S |
| 5 | [Null in a list](#null-in-a-list) | Rare. Very little work | S |
| 6 | [Rules that depend on a value](#rules-that-depend-on-a-value) | 59 of 91 alternatives, and 8 of 14 conditions | M |
| 7 | At least one of several fields | 6 places | S |

### Free names

An object can have `entries`: any number of fields whose names are not known.

```json
{ "id": "def_labels", "name": "Labels", "type": { "object": {
  "elements": [],
  "entries": {
    "id": "el_labels_entries",
    "key": { "id": "el_labels_key", "type": { "builtin": "string" } },
    "value": { "id": "el_labels_value", "type": { "builtin": "string" }, "nullable": false }
  }
} } }
```

- **For a mapping, it is a list of pairs.** The path to `el_labels_entries` is the list. In an entry, `el_labels_key` is the name and `el_labels_value` the value.
- Fixed fields stay in `elements`. A fixed name is never an entry.
- The value can have any type, also a reusable definition, so limits work as everywhere. A rule for the names, such as `patternProperties` with one pattern, is a `pattern` of the type of `key`.
- Without `entries`, UDM says nothing about other fields, as today. It does not mean that they are forbidden.
- Several patterns with different types: the first version keeps this only in the original, and reports it.

| Format | Import | Export from UDM |
| --- | --- | --- |
| JSON Schema, OpenAPI | `additionalProperties` with a type; one `patternProperties` | The same |
| XSD | Nothing. `xs:any` has no type | There is nothing that says the same. The report says so, and does not make up a structure |

### Several kinds

A new sort of type, beside `builtin`, `ref`, `array` and `object`:

```json
"type": { "union": { "kind": "oneOf", "options": [
  { "id": "opt_params_one", "name": "one", "type": { "ref": { "definition": "def_type" } } },
  { "id": "opt_params_list", "name": "list", "type": { "array": { "items": { "ref": { "definition": "def_type" } } } } }
] } }
```

| `kind` | Means | From |
| --- | --- | --- |
| `types` | One of several kinds that can never be mixed up | `"type": ["string", "number"]`; `xs:union` |
| `oneOf` | Exactly one option fits | `oneOf` |
| `anyOf` | At least one option fits. It can be more than one | `anyOf` |

- **An option is a step in a path.** `["el_params", "opt_params_list"]` means "params, if it is a list".
- Null is not an option. The field says it with `nullable`, as today.
- `any` stays for "really anything".

**When it is used.** Not for every `oneOf`. A field that all alternatives have should be mapped once, not once for each alternative.

| The alternatives | In UDM |
| --- | --- |
| Different kinds | `union`. All alternatives that are objects are one option together |
| Only objects | One object with all fields, as today, with a [rule](#rules-that-depend-on-a-value) if a value tells them apart |
| Only objects, all of them reusable definitions, and no field in common | `union` of references. This replaces the block above 20 |
| `allOf` | One object, as today. It is no alternative |

### Null in a list

`"array": { "items": …, "nullableItems": true }`. It is only written if it is true. The list itself can be null through its field, as today. So all four combinations are clear.

### Rules that depend on a value

`composition` gets a second kind of rule. The checker of today already accepts an unknown kind, and says so.

```json
"composition": [{
  "kind": "when", "by": "el_pay_kind",
  "cases": [
    { "values": ["card"], "elements": ["el_pay_number"], "required": ["el_pay_number"] },
    { "values": ["iban"], "elements": ["el_pay_iban", "el_pay_bic"], "required": ["el_pay_iban"] }
  ]
}]
```

- `elements`: this case describes these fields. `required`: they have to be there in this case. In the first design, `elements` also meant that they are not there in other cases. The review of checkpoint 5 has corrected this: now only a field in `only` is forbidden elsewhere, see [below](#three-facts-that-are-separate).
- A case can also name the option of a `union`: `"options": { "el_value": "opt_value_text" }`.
- **No expressions.** One field of the same object, and a list of values. Everything else stays in the original, and the report says so.
- "At least one of" is a third kind, `anyOf`, with the same shape as `oneOf`.

### Small facts

| Fact | Where | From |
| --- | --- | --- |
| `format` | Limit: `{ "kind": "format", "value": "uuid" }`. It is a remark, not a check | `format`. Dates and times stay types |
| `fractionDigits`, `totalDigits` | Limits | XSD; `multipleOf` 0.1, 0.01 and so on, which says exactly the same |
| `exclusiveMinimum`, `exclusiveMaximum` | Limits. Whole numbers keep the other form, as today | JSON Schema, OpenAPI, XSD |
| `uniqueItems` | Property of a list | JSON Schema, OpenAPI |
| `description` | Property of a definition | All |
| `examples` | Property of a field, a list of values. They can contain personal data, so the report counts them | JSON Schema, OpenAPI |
| `deprecated` | Property of a field | JSON Schema, OpenAPI |
| `access`: `readOnly` or `writeOnly` | Property of a field | JSON Schema, OpenAPI |

## 5. Mappings and the editors

This was tried with the checker of today. The new structures were written in the form that they have for a mapping: a list of pairs, and "one of several".

| Mapping | Result today |
| --- | --- |
| A loop over free names that fills name and value | Correct, without a finding |
| Read the entry called "colour": `find`, where the name is "colour" | Correct, without a finding |
| Each kind of the source to the same kind of the target | Correct, without a finding |
| Only one of two kinds is filled | Warning "one is required but filled only in some cases" |
| `if` the value is a text (`exists` with the option), otherwise a fixed value | Correct, without a finding |
| A text option into a plain required text | Warning "optional source, required target" |

**So BMDL needs nothing new.** The checker needs one common function that says which steps a type has. `null` in a list works like an empty row of `flatten` today.

**What cannot be written:** one fixed field into one entry, such as `orderId` into `metadata["order"]`. Today this is also so for one entry of a list. At first, it is described in words. An operation for it would be a change of BMDL, and is not proposed here.

### In the trees

```text
Source                                  Target
▾ order              object             ▾ shipment         object
  ▾ labels           free names           ▾ metadata       free names
      (name)         string ───────────────── (name)       string
      (value)        string ───────────────── (value)      string
  ▾ params           one or list          · payment        object
      as one         Type                     kind         string
    ▾ as list        list of Type             number       string   if kind is card
```

| Place | Change |
| --- | --- |
| Schema Editor, tree | The rows above. They have names in brackets, so they are not mistaken for fields |
| Schema Editor, Properties | Type "Several kinds" with its options. "Other names are allowed" with the type of the value. The small facts as lines |
| Mapping Editor | The rows can be connected as every field. A loop over free names is the loop of today |
| Forms | `find` gets no new form. "Exists" can name an option |
| Remarks of a field | Format, digits, examples and "if kind is card" where the description is shown today |

The type of a field is looked at in 70 places in 20 files. This is the largest part of the work, and the most likely source of mistakes. A field with a type that the application does not know is shown as "unknown" today, and does not break it.

## 6. Compatibility

All changes only add something. No file has to be migrated.

| Concerns | Effect |
| --- | --- |
| **UDM 0.1 files** | Valid, unchanged, and never rewritten by themselves |
| **Version of the format** | A file gets `udmVersion` 0.2 when something new is used in it. Nothing looks at `udmVersion` today, so an **older** application is not warned: it refuses a `union` ("has no type"), but says nothing about `entries`, `nullableItems` and new limits. From now on, the checker has to look at it |
| **IDs of fields and definitions** | Unchanged. Entries, names, values and options get IDs of their own |
| **References of BMDL, loops** | Unchanged. New steps are IDs, as the others |
| **Message parts of an integration** | Unchanged. They name a definition |
| **Matching of versions** | An option is the same if it has the same name, or else the same type. An object has only one `entries`. Never guessed |
| **Checker** | Existing files get no new findings from the extensions. Comparing limits (28) does give new warnings, so it is a decision of its own |
| **Export into other formats** | The report has a line for everything that a format cannot say. XSD has no free names and no several kinds, except for simple values |

### The danger: schemas that were imported before

To write a change into an original, the application reads the original again and expects the same result as at the import. If the converter now finds more, the result has other definitions. A test with the prototype:

| Schema imported today, then the new converter | Result |
| --- | --- |
| Export without changes | The same, byte for byte |
| "Required" of another field is changed | Refused: "reads the original in another way than the one that imported it" |
| The same, but the original is read in the old way | Works |

**So both ways of reading stay.** The companion file says which one was used (`import.reading`). A file without it is read in the old way, so existing projects work as before. The new reading only comes with an explicit step, **Read the original again**. It shows what UDM would get, keeps all IDs that match, and is one step with undo. The checks of phase B do not change.

A companion file with the new reading gets `sourceVersion` 0.2, because an older application would read the original in the old way.

## 7. One fact in one place

When UDM learns something that only the original said until now:

| Case | Which one counts |
| --- | --- |
| Imported with the old reading | The original. UDM does not have the fact, and that is **not** a change |
| Imported with the new reading | UDM. It is compared with the state at the import, as every other fact |
| "Read the original again" | The value moves into UDM. If it was edited in the companion file, the edited value moves, and its entry is removed in the same step |
| UDM already has another value, such as one written by hand | The application asks. It never decides |
| A fact that UDM has in the list `changes` | Not accepted by the application. So there are never two values |

**Phase C should wait.** Of its four properties, `uniqueItems` and `format` would move into UDM, and most uses of `multipleOf` become digits. No file has an entry in `changes` yet. So if UDM comes first, there is nothing to migrate. What is left for phase C:

- showing what only the original says, for reading
- "other fields are allowed", and `multipleOf` with other numbers

## 8. Possible without changing UDM

| | What | Effect |
| --- | --- | --- |
| 1 | Repair the two defects (21, 22) | 16 definitions |
| 2 | Words that no standard knows are a small remark (23) | Two of three significant remarks go. They stay in the report |
| 3 | Use "one of several" for `oneOf` with fields of its own (24) | 9 places |
| 4 | Ask for the version (25), read `{}` as an allowed value (26), lists in alternatives (27) | About 10 definitions, and older files |
| 5 | Compare the limits of source and target (28) | Finds real mistakes in mappings |
| 6 | Report properties that the checker does not know (29) | Safer for all later versions |
| 7 | No confirmation for what the original keeps and no mapping needs: no other fields, order, namespaces | With 2, the confirmation goes for 50 of the 107 files that need it. It stays for an export into another format |

## 9. Plan

The order of your proposal is kept, but each extension is built through all layers before the next one starts. So nothing is there that cannot be used.

| Checkpoint | Contents | Accepted when |
| --- | --- | --- |
| **1. Repairs** | Section 8, 1 to 4 and 6. Point 7, if decided | The 7 definitions of SendGrid and the 9 of xcb can be imported. All tests of today pass without a change. No format changes |
| **2. Foundation and free names** | `udmVersion` 0.2; both readings; one function for the steps of a type; `entries` in the checker, both editors, JSON Schema, OpenAPI, native export | All 327 objects with only free names can be imported, if nothing else in them is blocked. A loop and a `find` over free names are made with the mouse and with the keyboard. Every existing file has the same findings as before. A schema from an old import can still be changed and exported |
| **3. Several kinds, null in a list** | `union` and `nullableItems`, through all layers, also for XSD | All 27 definitions of the Language Server Protocol. About 39 of the 4,248 definitions are blocked, as with the prototype, less what checkpoint 1 repaired. This is a measure, not a target: nothing is added only to lower it. No choice is needed for a kind |
| **4. Small facts** | All of [section 4](#small-facts), and the comparison of limits, if decided | Amounts keep their digits from XSD to JSON Schema and back. No loss of `format`, or of the description of a definition |
| **5. Rules that depend on a value** | `when` and "at least one of". Warnings in the checker | The 59 alternatives have their rule. A target with a fixed `kind` gets a warning for what this case needs |
| **6. Old imports, versions** | "Read the original again", comparison of versions with the new parts | One undo takes everything back. No ID changes without a reason that is shown |
| **7. Validation** | The measurement of section 2 again, with the same files and with your real ones; random tests with the new structures; browser, both themes, keyboard | All metrics are shown before and after. No message that a source accepts is refused by an export |

Phase C, then OpenAPI and XSD (phases D and E), follow afterwards.

**For every checkpoint:** the native export stays byte for byte the same without changes, and the report names everything that is not kept.

**Risks**

| Risk | Answer |
| --- | --- |
| 70 places look at the type of a field | One function for the steps of a type, first. The compiler then finds the places |
| A `union` with many options is a long list in the tree | It is closed at first, and has the search of today. To be judged with the 140 options |
| The files of the measurement are not from integrations | A few real ones from you, before checkpoint 3 if possible |
| UDM grows until it is a second JSON Schema | Nothing is added that the Mapping Editor cannot use. That is why 18 to 20 and most of XSD stay out |

## 10. Decisions

| | Question | Recommendation |
| --- | --- | --- |
| 1 | Free names are `entries`, and a mapping sees them as a list of pairs | Yes |
| 2 | Several kinds are a new type `union`, with `types`, `oneOf` and `anyOf` kept apart. Alternatives that are all objects stay one object | Yes |
| 3 | The small facts of section 4 and `nullableItems` become part of UDM. `multipleOf` in general, "no other fields", order, namespaces and keys do not | Yes |
| 4 | Rules that depend on a value are a list of cases for one field, without expressions | Yes |
| 5 | `udmVersion` 0.2 only for files that use something new. Old imports keep the old reading until "Read the original again" | Yes |
| 6 | No confirmation at an import for "no other fields", order and namespaces, because the original keeps them. The checker compares limits, which can give new warnings in existing mappings | Yes to both |
| 7 | Phase C waits until checkpoint 4 is done | Yes |

### Clarifications

From the approval:

- **Free names:** the Mapping Editor has to make clear that a pair is a dynamic property, not a normal field. BMDL only changes if an important mapping cannot be documented with what it has.
- **Several kinds:** `types`, `oneOf` and `anyOf` keep their different meanings. An import is not faithful only because it is no longer blocked. Every approximation stays in the report.
- **Rules that depend on a value:** the checker tells a certain violation from a possible one.
- **Versions:** an unknown version or structure is never ignored in silence. Tests cover old imports with changes that are not exported yet, and with recorded decisions.
- **Confirmations:** none for what is only absent from UDM and safely kept in the original. They stay for approximations that could mislead, for losses in another format, and for an import without the original. The report always names everything.
- **Comparing limits:** a possible incompatibility, unless an error can be proven. Known functions count. An unknown one is never taken as safe. Mappings are not changed by themselves.

## 11. What checkpoint 1 has

| Repair | What is different now |
| --- | --- |
| **Base types through `allOf`** (21) | Only what really leads back to itself is refused. Before, being reached four times was enough |
| **XSD groups that contain themselves** (22) | The type inside of such a group becomes a definition with a name, used from everywhere. The report says so |
| **Words that JSON Schema does not have** (23) | In the report, but not significant. A known word in another spelling, such as `maxlength`, stays significant, because it was meant as a rule. So does everything unknown in OpenAPI 2.0 and 3.0 |
| `nullable: true` where it has no effect | Says this now, instead of "not understood". It stays significant |
| **"One of several" for `oneOf`** (24) | Used where it is correct, see below |
| **`$schema` without a version** (25) | The version is asked for, if it matters |
| **The empty object as the only value** (26) | An object without fields, with an approximation. Other objects as values are still refused |
| **Lists in alternatives of alternatives** (27) | Can be imported, with an approximation |
| **Properties that the checker does not know** (29) | A remark for each, in a document, definition, field, type, list, object, rule or limit. Another `udmVersion` than 0.1 is a warning |
| **Confirmations** | "No other fields", order and namespaces need none at an import. They are marked "only the original says it" |

**When a `oneOf` becomes "one of several":**

| The alternatives | Result |
| --- | --- |
| Each needs a field of its own, and allows no other fields | The rule says all of it. No approximation |
| Each needs exactly one field of its own, and others can be there too | The rule for these fields. The approximation stays in the report |
| The value of a field decides too, such as `kind` | No rule. This needs checkpoint 5 |

### Old imports

**The two ways of reading came earlier than planned.** The repair of `oneOf` already makes the application read some originals in another way. So an old import is read as before, and a new one in the new way. The companion file did not change for this: the application takes the way that gives the stored state of the import. A connection with an original, and a comparison with it, do the same.

Checkpoint 2 still needs the stored mark (`import.reading`), because more differences come then.

### The effect on the same files

| Group | Blocked definitions, before → now | Approximations | Significant losses | Files that need the confirmation |
| --- | --- | --- | --- | --- |
| JSON Schema, messages | 229 → 228 | 348 → 359 | 1,225 → 303 | 65 → 28 of 71 |
| JSON Schema, settings | 43 → 43 | 107 → 105 | 864 → 45 | 21 → 18 of 27 |
| OpenAPI | 132 → 125 | 17 → 17 | 193 → 194 | 6 → 6 of 9 |
| OpenAPI, generated | 45 → 45 | 2 → 2 | 46 → 46 | 4 → 4 of 35 |
| XSD | 9 → 0 | 53 → 61 | 14 → 15 | 8 → 3 of 8 |
| XSD of this project | 0 → 0 | 3 → 3 | 12 → 12 | 3 → 3 of 3 |

- JSON Schema and OpenAPI together: 449 → 441 blocked. This was expected: the rest needs free names and several kinds.
- More approximations are no step back. They are in definitions that were blocked before.
- 1,741 remarks about unknown words are not significant any more. 86 of the 1,883 were `nullable`, which stays significant.
- The empty object has no effect on these files yet: it is always the value of a free name.

### How it was tested

| Test | Result |
| --- | --- |
| Schemas imported with the version before, 641 changes in 65 files, exported with both versions | The same bytes, the same rows and the same reasons, 641 of 641 |
| Ten frozen imports of that version, with changes that were not exported and with four decisions, in the test suite | The same as that version wrote |
| Export without changes | Byte for byte the same, for every file that can be imported. In one very large file, this was tested with 351 of its 1,273 definitions |
| Random alternatives with the new rule: 621 schemas, 39,744 messages, another validator | Where the report has no approximation, both agree about every message made of known fields. Elsewhere, all 363 messages that are refused too much are reported as an approximation |

### What is left

- **Regression, resolved in checkpoint 2:** a field in such a rule could not be made optional or be removed in *Updated original* of a new import. See [what can be written now](#the-regression-with-oneof).
- The rule does not say what else belongs to an alternative that allows other fields.
- Everything that needs free names, several kinds or rules by value.
- The checker does not compare limits yet. This is part of checkpoint 4.

## 12. What checkpoint 2 has

Objects with free names, through all layers. The format is the one of [section 4](#free-names). BMDL did not change.

| Layer | What is there |
| --- | --- |
| **UDM** | `entries` with `key` and `value`. `udmVersion` becomes 0.2 when a file uses them, and goes back to 0.1 when they are taken out |
| **Checker** | Errors for what is missing or impossible in `entries`. In a mapping, entries are followed like a list. A file that uses them but says 0.1 gets a warning |
| **Schema Editor** | Entries are added to an object and taken out in Properties. Their value, limits, description and "sensitive" are changed like those of a field |
| **Mapping Editor** | A row **(dynamic entries)** with the mark `{…}` and "any name → string", and below it **(name)** and **(value)**. A screen reader hears what they are |
| **JSON Schema, OpenAPI** | Import and export. The object stays an object |
| **XSD** | The export says that it cannot say this. Nothing is made up |
| **Updated original** | Changes of the value, of the names, and of the fields beside them are written into the right place |
| **Versions** | The entry, its name and its value keep their IDs in a new version of the schema |

### What an import makes of the rules

| JSON Schema | UDM |
| --- | --- |
| `additionalProperties` with a schema | Any name |
| One `patternProperties` | Names with this pattern |
| Several patterns with the same schema | Names that fit one of the patterns |
| Several patterns with different schemas, or a pattern and a rule for all others | What all of them have in common. **Approximation:** a name can fit several patterns, and then all of them hold. They are never called alternatives |
| A pattern that a fixed field fits too | The field stays a field. **Approximation**, because the rule holds for it too |
| `propertyNames` | Limits of the name |
| `additionalProperties: true` or nothing | No entries, as before |

### Changes in the original

| Change | Result |
| --- | --- |
| Type, limits, null, description of the value; the pattern or limits of the names; fields inside of the value; entries that are new or gone | Written |
| A fixed field beside them | Written, and the rules for other names stay as they are |
| New entries, and the original allows no other fields | Conflict, with the way out to take that rule out |
| A pattern that would hold for a fixed field, or does not hold for it any more | Conflict |
| Several different patterns | They stay as they are. A change of what they have in common is refused, because nobody knows which one is meant |

### The regression with `oneOf`

The meaning of the import stays as it is. In a new import, the fields of alternatives are in a rule "one of several". These changes can now be written again:

| | Changes |
| --- | --- |
| **Safe, written** | Removing an optional field, or one of several required ones. Removing all fields of an alternative, which removes the alternative. Making a field required. Making one optional while another one of its alternative stays required. Removing the only required one together with making another one required |
| **Conflict** | Removing a field when it cannot be shown that a message never fits two alternatives. The only way out is to undo it |
| **Refused** | Removing only the required field that tells an alternative from the others, or making it optional. Changing which fields belong together. Adding a field to an alternative |

Every refusal says why and offers to undo this one change. Two ways around are named: making another field required first, or removing the rest of the alternative too.

If the only required field became optional, the other alternatives would also accept messages of this one, or refuse messages that were valid before. This is why it is never written.

In the Schema Editor, a removed field now also leaves its rule. Before, the rule kept the ID of a field that was gone.

### Old imports

- The file with the links has `import.reading` now, and version 0.2. It says in which of three ways the original was read: before checkpoint 1, with checkpoint 1, or with entries.
- An old import has no such number. It is read in one of the first two ways, never with entries.
- **Compare with the original** and **Updated original** use this way. Nothing is imported again.
- In an old import, new entries cannot be written into the original. The export says that this needs the later step "Read the original again" (checkpoint 6).

### The effect on the same files

| Group | Blocked definitions, before → now | Files that can be imported whole |
| --- | --- | --- |
| JSON Schema, messages | 228 → 86 | 54 → 61 of 71 |
| JSON Schema, settings | 43 → 38 | 10 → 11 of 27 |
| OpenAPI | 125 → 0 | 3 → 9 of 9 |
| OpenAPI, generated | 45 → 2 | 31 → 34 of 35 |
| XSD | 0 → 0 | 11 → 11 of 11 |
| **All** | **441 → 126** | |

| Cause | Before → now |
| --- | --- |
| Free names | 347 → 0 |
| Several kinds | 103 → 110 |
| A definition or file that is missing | 12 → 12 |
| Files from the internet | 3 → 3 |
| Others | 6 → 3 |

- "Several kinds" has seven more, because these definitions had free names as well. Checkpoint 3 is about them.
- No blocked definition was made possible by leaving something out: approximations and losses of the new definitions are in the report.

### How it was tested

| Test | Result |
| --- | --- |
| Test suite | 1,182 tests |
| In the browser | 186 tests. The mapping of `tests/domain/dynamic.ts` is written in the forms, with the mouse and with the keyboard |
| Changes of schemas from both older versions, exported with that version and with this one: 1,714 for each | Nothing that was written before is refused now, and what is written has the same bytes. One change is written now that was refused. A few others are still refused, with a better reason |
| Frozen imports of both older versions, with changes that were not exported and with decisions | The same as those versions wrote |
| Export without changes, for every file that can be imported | Byte for byte the same |
| Random schemas and changes with patterns, other names, rules for names and alternatives | What is written gives the changed schema again when it is read, or no file is made |

### What is left

- Several different patterns are one entry with what they have in common. The original keeps them.
- Values of several kinds, also in an entry, are still blocked (checkpoint 3).
- The rule "one of several" itself cannot be changed in the original.
- A change of an entry in OpenAPI is not written into the original yet, like every other change there (phase D).

## 13. What checkpoint 3 has

Values of several kinds, and lists with null in them, through all layers. The format is the one of [section 4](#several-kinds). BMDL did not change: a kind is a step of a path, so "params, if it is a list" can already be said.

| Layer | What is there |
| --- | --- |
| **UDM** | `union` with `kind` and `options`, and `nullableItems` of a list. An option has only `id`, `name` and `type`. `udmVersion` is 0.2 only in a file that uses them |
| **Checker** | Errors for what is missing or impossible. In a mapping, "exactly one" and "at least one" are told apart, also in branches of a condition |
| **Schema Editor** | The type **one of several kinds**. What was there stays as the first kind, with its IDs and limits. Kinds are added, renamed, changed and removed in Properties. Two always stay. **Items can be null** for a list |
| **Mapping Editor** | Each kind is a row, such as **(as string)**, with the mark `1/n` or `1+/n`. All ways of mapping work for it |
| **JSON Schema, OpenAPI** | Import and export. `oneOf` stays `oneOf`, and `anyOf` stays `anyOf` |
| **XSD** | Simple kinds are an `xs:union`. An object or a list as one of the kinds cannot be said in XSD: the export has a significant loss |
| **Updated original** | Changes inside of a kind, new and removed kinds, names, the choice, and null are written into the right place |
| **Versions** | A kind keeps its ID if it has the same name, or if it is the only one of its type. If two could be meant, nobody guesses |

### The three words

| `kind` | Meaning | Comes from |
| --- | --- | --- |
| `types` | The kinds can never be mixed up | A list of types in JSON Schema |
| `oneOf` | Exactly one fits | `oneOf` |
| `anyOf` | At least one fits | `anyOf`, `xs:union` |

- They are never exchanged. If `types` has to become `anyOf` in an export, because a list of types cannot say all of it, the report says so.
- Null is no kind. It is asked of the field, or of the entries of a list.

### Alternatives that are objects

| Alternatives | UDM |
| --- | --- |
| Objects with a field in common | One kind with all of their fields, so a shared field is mapped once. **Approximation:** which fields belong together is only kept where UDM has a rule for it |
| Reusable definitions with nothing in common | One kind for each definition |
| More than 20 without a common field, and not all of them reusable | Still blocked. One can be chosen in the report |

### Changes in the original

| Change | Result |
| --- | --- |
| Limits and fields of one kind; one more kind; one less; null; the choice between `oneOf` and `anyOf`; one kind becomes several, or the reverse | Written |
| One more kind in a `oneOf`, and a message could fit it and another one | Conflict |
| Removing a type from a list of types, and a rule that only the original has is about it | Conflict, with the way out to take that rule out |
| A name for a type in a list of types; a list of types becomes `oneOf`; an object in a list of types | Refused. The original has no place for it |
| Several alternatives of the original that are one kind in UDM | They stay. A change of what they have in common is refused, because nobody knows which one is meant |

### Old imports

- A new import has reading 4. The number of the reading, of the file with the links and of UDM are three different numbers.
- Older imports are still read in the way of their time. New kinds, or null in a list, cannot be written into their originals. The export says why.

### The effect on the same files

| Group | Blocked definitions, before → now | Files that can be imported whole |
| --- | --- | --- |
| JSON Schema, messages | 86 → 14 | 61 → 67 of 71 |
| JSON Schema, settings | 38 → 4 | 11 → 23 of 27 |
| OpenAPI | 0 → 0 | 9 → 9 of 9 |
| OpenAPI, generated | 2 → 2 | 34 → 34 of 35 |
| XSD | 0 → 0 | 11 → 11 of 11 |
| **All** | **126 → 20** | |

What is still blocked: 11 definitions and 1 file that are missing, 3 files from the internet, 2 with too many alternatives, 2 lists with an object for each position, 1 that allows nothing.

**This does not say that the imports are exact.** These are counted separately, with the new definitions in them:

| In the reports of all files | Before → now |
| --- | --- |
| Approximations | 557 → 508 |
| Significant losses | 620 → 622 |

- There are 55 fewer approximations of `oneOf` and 6 fewer of a list of types, because the kinds are kept now.
- There are 12 more of `anyOf`. They are in files where definitions were blocked before.

**The Language Server Protocol:** all 27 definitions are there, before it were 13. Its report has 4 approximations and 1 significant loss. All of the approximations are alternatives that are one object now. The file is in `tests/samples/lsp`, with its license (MIT).

### How it was tested

| Test | Result |
| --- | --- |
| Test suite | 1,281 tests |
| In the browser | 193 tests. The mapping of `tests/domain/union.ts` is written in the forms, with the mouse and with the keyboard. One schema has 60 kinds |
| Changes of schemas from all three older versions, exported with that version and with this one: 5,219 in all | Nothing that was written before is refused now, and what is written has the same bytes. The one change that is written now and was refused before is from checkpoint 2 |
| Frozen imports of all three older versions | The same as those versions wrote |
| Export without changes, for every file that can be imported | Byte for byte the same |
| Random schemas and changes with kinds | What is written gives the changed schema again when it is read, or no file is made. Messages are judged in the same way by an independent validator, or by `xmllint` for XSD |

### What is left

- Which fields belong to which object, when several objects are one kind. Rules by value are checkpoint 5.
- A list with an object for each position is still blocked.
- In the Schema Editor, a list that is written directly in a field, without a definition of its own, is still only changed in the file. An import never makes one.
- A change in OpenAPI is not written into the original yet (phase D).

## 14. What checkpoint 4 has

The small facts of [section 4](#small-facts), through all layers, and the comparison of limits in a mapping.

| Layer | What is there |
| --- | --- |
| **UDM** | The limits `format`, `fractionDigits`, `totalDigits`, `exclusiveMinimum` and `exclusiveMaximum`; `uniqueItems` of a list; `description` of a definition; `examples`, `deprecated` and `access` of a field. `udmVersion` is 0.2 only in a file that uses them |
| **BMDL** | No new structure. `accepted` can name two more checks: `limits` and `access` |
| **Checker** | The new facts have to be valid and possible. In a mapping, the limits of both sides are compared, see below |
| **Schema Editor** | All of them in Properties |
| **Mapping Editor** | They are in the notes of a field. Warnings are at the operation and can be accepted, as before |
| **JSON Schema, OpenAPI, XSD** | Import and export, see below |
| **Updated original** | Each fact is written into its own place, for JSON Schema |
| **Versions** | Compared and described. Examples are never shown there, only that they are others |
| **Examples** | Their values are shown only in the Properties of the Schema Editor. Everywhere else it only says that there are some |

### When two rules are the same

| Rule | Is the same as | Otherwise |
| --- | --- | --- |
| `multipleOf` 1, 0.1, 0.01 … of a decimal | `fractionDigits` 0, 1, 2 … | Another step, or any step of a `float`, stays a significant loss. The original keeps it |
| `multipleOf` 1, 0.1 … of a whole number | Nothing. It is always true | |
| "More than 3" of a whole number | "At least 4" | For all other numbers, both stay as they are |
| `totalDigits` 5 of a whole number | From -99999 to 99999 | JSON Schema and OpenAPI cannot say it for other numbers. A significant loss |

- The numbers are compared as they are written, digit by digit, so 19.99 has two digits. `0.010` and `1e-2` are the same step.
- What JavaScript cannot hold exactly is never treated as exact. A step of 0.01000000000000000001 stays a loss. A limit or a default with too many digits is an approximation in the report, and such a number cannot be typed in Properties.
- **Some validators calculate `multipleOf` in binary.** `ajv`, for example, refuses 19.99 for `multipleOf: 0.01`, with its normal settings. The exported rule is right, and it is the only one that JSON Schema has. Whoever uses such a validator has to set its precision.
- XSD can have "more than" and "at least" for the same end only one at a time. The stricter one is written, and the report names the other.
- XSD has no place for `format`, `uniqueItems`, `examples`, `deprecated` and `access`. The report names each.

### Limits in a mapping

| What is known | Result |
| --- | --- |
| No value of the source can fit, such as at least 50 characters into 35 | Error |
| Some values of the source may not fit, such as up to 50 characters into 35 | Warning, `limits` |
| The source says nothing about it, and the target has a limit | Information |
| Patterns and formats that are not the same | Never judged. It is said that they are not compared |
| The source is one of several kinds | At most a warning |
| Copy, `concat`, `split`, `default`, `multiply`, a generated `uuid`, a whole number that becomes a text | The limits of the result are calculated |
| Every other function, words, a lookup | Not known, so nothing is assumed |
| A field that only responses have, used in a request | Warning, `access`. If the kind of the message is not known, nothing is said |

### Old imports

- A new import has reading 5. Older imports are still read in the way of their time, so they do not get a limit that they did not have.
- The new facts cannot be written into their originals. The export says why. "Read the original again" is checkpoint 6.
- With reading 5, UDM is the only place for these facts. They are not accepted in the list `changes`.

### The effect on the same files

| In the reports of all files | Before → now |
| --- | --- |
| Approximations | 508 → 496 |
| Significant losses | 622 → 524 |
| All losses, with remarks | 22,998 → 17,303 |
| Files that need the confirmation | 102 → 99 of 153 |
| Blocked definitions | 20 → 20 |

| What was lost before | Before → now |
| --- | --- |
| Description of a definition | 2,765 → 0 |
| `format` | 2,237 → 0 |
| `uniqueItems` | 67 → 0 |
| `readOnly`, `writeOnly` | 30 → 0 |
| "More than", "less than" (approximated) | 12 → 0 |
| Digits after the point | 1 → 0 |
| Remarks, such as `examples` and `deprecated` | 7,602 → 7,029. The rest is mostly `title` |

Most of the difference is descriptions and formats. They do not change which messages are valid. The limits are rare in these files.

### How it was tested

| Test | Result |
| --- | --- |
| Test suite | 1,352 tests |
| In the browser | 196 tests, among them the way from an import through the Schema Editor into the original, and a warning that is accepted |
| Export without changes, 69 JSON Schemas | Byte for byte the same |
| 838 changes of the new facts in them | 590 are written. The others are refused with a reason, mostly because the place is shared or the draft does not have the word |
| 1,326 changes of schemas imported with checkpoint 3, exported with both versions | Nothing is refused that was written before, and what is written has the same bytes. 27 more can be written now, see below |
| Frozen imports of all four older versions | The same as those versions wrote |
| Amounts from XSD to JSON Schema and back, with `xmllint` | The same answer for every amount. `totalDigits` of a decimal is lost on the way, and the report says so |
| 1,000 more random schemas, with `xmllint` | No difference |

### Errors of before that were found and corrected

- A long description could not be changed or removed in an original. Only its checksum was known.
- An object with "one of these fields" beside another kind was exported to JSON Schema in a way that refused the other kind.
- Definitions in a group with a name, such as `definitions/fields/id`, could not be changed. The export stopped with a message about a defect.

### What is left

- **Facts without a place:** a description of an entry of a list or of a kind that has no definition of its own; a second description, where a field has one already; `title`; examples outside of a field; defaults of definitions and entries.
- **In an original JSON Schema:** `totalDigits` cannot be written. Drafts before 2019-09 have no `deprecated`, before 7 no `readOnly`, and before 6 no `examples`.
- **Objects as alternatives** lose which of their fields belong together (checkpoint 5).
- **A list with an object for each position** is blocked, and so is a schema that allows nothing.
- **Older imports** need "Read the original again" for the new facts (checkpoint 6).
- **OpenAPI and XSD:** changes are not written into the originals (phases D and E).

## 15. What checkpoint 5 has

Rules between the fields of an object, as in [section 4](#rules-that-depend-on-a-value): by the value of one field, and "at least one of". They are lists of values and fields, without expressions.

| Layer | What is there |
| --- | --- |
| **UDM** | `when` and `anyOf` in `composition`. `udmVersion` is 0.2 only in a file that uses them. The format is described in the [README](../mapping_rules_format/bmdl-draft/README.md#fields-that-depend-on-a-value) |
| **BMDL** | Nothing new |
| **Checker** | The rules have to be valid. In a mapping, it follows which value the deciding field gets, see below |
| **Schema Editor** | "Depends on a value" at a field, "At least one of its fields" at an object, and all cases at the deciding field |
| **Mapping Editor** | A mark at each field, such as `for card *` or `only card *`, and the rule in words in its description |
| **JSON Schema, OpenAPI** | Import and export, see below. XSD 1.0 cannot say these rules, and the report says which are lost |
| **Updated original** | What a case requires, and a new field of one case. Other changes of a rule are refused |
| **Versions** | A rule is compared for each value: "the rule for kind = iban was …, is …" |

### Three facts that are separate

The first version of this checkpoint said that a field of one case is not there in the others. Most schemas do not say this. So the rule got one more word, `only`, and `elements` means less than before.

| Fact, for a value of the deciding field | In UDM | In JSON Schema |
| --- | --- | --- |
| The field is **described** | `elements` | It is in the `properties` of this alternative, or of `then` |
| The field is **required** | `required` | `required` of this alternative, or of `then` |
| The field is **forbidden** for all other values | `only` | `not`, `false`, or `additionalProperties: false` in all other alternatives |

- The importer never takes "not described" for "forbidden".
- An export writes a field that belongs to some cases into these cases, and not beside them. Otherwise its type would also hold for the other values. An object with dynamic entries is an exception, and the report says so.
- The old meaning was never committed or released. A file that somebody has made with it is still valid, and only loses the ban.

### What an import makes of the rules

| In the source | In UDM | In the report |
| --- | --- | --- |
| Alternatives that one required field tells apart, with values that never overlap | `when`. With `only` for the fields that the source forbids for all other values | Nothing |
| A field that is forbidden for one value, described for another, and not mentioned for a third | `when`, without the ban | **Approximated**, `partly-forbidden` |
| Null is allowed only in some cases | Null is allowed in all of them | **Approximated**, `null-by-case` |
| A field that is described only for values that can never be there | It is described for all | **Approximated**, `never-described` |
| The same with a `discriminator` of OpenAPI, and no values in the schemas | `when`, with the values of the `discriminator`: its `mapping`, or the names of the definitions. No field is limited to its cases because of it | **Approximated**, `discriminator-values`. In OpenAPI, a `discriminator` is a hint and refuses no message. UDM is stricter: for the value "Card", the fields of a card are required. A value that it does not name is not refused |
| The field has another object, list or simple type in each case | `when` with `options` | Nothing |
| The field has the same type with other limits in each case | One type for all cases | **Approximated**, `differs-by-case` |
| `if` about the values of one field; `then` and `else` with `required`, new fields, or fields that must not be there | `when` | Nothing, if all of it can be said |
| `anyOf` where each alternative only requires fields | `anyOf` | Nothing |
| `anyOf` of objects without a deciding field | `anyOf`, with only what each alternative requires | **Approximated**, `open-alternatives`, if only some of them describe a field: UDM always says what it is |
| `oneOf` of objects that overlap | The same `anyOf`. It is **not** made into a `when` | **Approximated**: "exactly one" is lost |
| An alternative of `oneOf` that requires fields, and nothing forbids the others | As before: "one of several" only where it says the same | As before |
| `dependentRequired`, or `if` about a field that is there | Nothing. This is about being there, not about a value | **Lost** |
| `if` about two fields, a pattern or a limit; `then` with a limit | Nothing | **Lost** |
| Values without a case that require something | Nothing | **Lost**, `other-values` |

A rule that cannot be kept stays in the original, and *Updated original* writes it back as it is.

### What a mapping needs

| The mapping | What the checker says |
| --- | --- |
| Gives the deciding field a fixed value, also in each branch of an `if` | "kind is always card, so this field is required, but not mapped" |
| Copies it, and the source has the same values | "if kind is iban, this field is required, but not mapped" |
| Fills a field of another case | A warning only if the field is in `only`. Otherwise an information that the schema does not describe it there |
| Copies or calculates it, and the values are not known | The same with "It is not known if it can have this value". The footer does not count it as missing |

### Changes in the original

- A case can be found if one alternative or one condition is for exactly its values. If there are several, or none, the change is refused.
- After each change, the original is read again and has to give the UDM of the project. If not, nothing is written.
- A new field of one case is written if the original says the same as UDM about the other values: it forbids it there, or it does not. If not, the change is refused with this reason.

### Old imports

A new import has reading 6. Older imports are read in the way of their time, so no rule appears in them. A rule cannot be written into their originals. "Read the original again" is checkpoint 6.

### The effect on the same files

| In the reports of all 153 files | Before → now |
| --- | --- |
| Significant losses | 524 → 430 |
| Significant approximations | 467 → 423 |
| All approximations | 496 → 482 |
| Blocked definitions | 22 → 18, see [below](#how-blocked-definitions-are-counted) |
| Files that can be imported whole | 144 → 146 |
| Files that need the confirmation | 99 → 99 |

| What is less, and what is new | Before → now |
| --- | --- |
| `if`, and `then` | 47 fewer of each |
| `anyOf` that is approximated | 80 fewer |
| `oneOf` that is approximated | 10 fewer |
| Rules about required fields | 7 fewer |
| Limits that differ between cases | 29 new. They were hidden in the notes about `anyOf` and `oneOf` before |
| Null that is allowed only in some cases | 18 new, for the same reason |
| Fields that only some alternatives of `anyOf` describe | 6 new |

The significant approximations were 399 before the correction. The other 24 were there too, but were not called significant, or not reported at all.

### How blocked definitions are counted

The first report of checkpoint 5 used another set of files than the one of checkpoint 4.

| What is counted | Checkpoint 4 | Checkpoint 5 |
| --- | --- | --- |
| The 153 files of all earlier reports | 20 | 18 |
| The same, and 13 parts of XSD schemas opened alone. These are 44 blocked definitions: files that they need are missing, or they are only used through others | 64 | 62 |
| The 153 files, with every definition tested | **22** | **18** |

- The 64 was a mistake in the report: the number of all 166 files, beside other numbers of the 153. No definition got blocked.
- The 20 was too low by two. For one file with 1,273 definitions, the measurement stopped after a minute, when 779 were tested. Tested to the end with the version of checkpoint 4, 3 are blocked and not 1.
- Four definitions of two files can now be imported. None that could be imported before is blocked now.

| Message | Refused by the source, and by UDM too |
| --- | --- |
| A required field is left out | 97.1 % → 99.1 % |
| Null where it is not allowed | 99.5 % → 99.5 % |
| Another type | 99.7 % → 99.8 % |

### How it was tested

| Test | Result |
| --- | --- |
| Test suite | 1,439 tests, 6 of them are left out |
| In the browser | 201 tests, among them a rule written with the keyboard, both themes, and the way from an import into the original |
| 20 small schemas that differ only in what they say about the other cases, with 106 messages and the right answers written by hand | `ajv` and the validator of the test suite agree, for the source and for both exports |
| 5,100 random schemas with rules, each with about 150 messages, with `ajv`. In 2,400 of them, fields can also be null | No statement of the report is wrong: what is called exact gives the same answers in both directions. After an export and a new import, the rules are the same. In 3 schemas with a value that is never allowed, a kind that is never used is gone |
| 4,961 random changes of such schemas, written into the original, with `ajv` | 3,741 are written, and none means something else than UDM. The others are refused with a reason |
| Export without changes of all schemas | Byte for byte the same |
| 1,326 changes of schemas imported with checkpoint 4, with both versions | The same rows, the same reasons and the same bytes |
| 139 files with each of the five older ways of reading, with both versions | The same UDM, the same reports and the same exports. Every original that was not edited comes back byte for byte |
| Frozen imports of all five older versions | The same as those versions wrote |
| The mappings of the examples | The same findings as before |

### What is left

- **Another limit in each case** is not kept, only reported.
- **A rule about a field being there**, and not about its value, is not kept.
- **"Exactly one" of objects that overlap** is approximated as "at least one". About groups of fields, it stays "one of several", which can be too strict. Both need the confirmation.
- **A nested rule inside of a case** is not kept.
- **Changes of a rule in the original:** other values, a field in another case, a new rule and another "at least one of" are refused.
- **A second deciding field** for one field can be changed, but not added in the Schema Editor. `oneOf` between fields is still only shown.
- **XSD** loses both kinds of rules.

## 16. What checkpoint 6 has

"Read the original again" for schemas that an older version imported, and a complete comparison of versions. UDM, BMDL and the companion file have no new format.

### How the two states are brought together

Three states are compared for each fact of each field:

| State | Where it comes from |
| --- | --- |
| **Imported** | The original, read in the old way |
| **Now** | The schema of the project, with the changes of the architect |
| **New** | The same original, read in the way of today |

| What is found | What happens |
| --- | --- |
| Only the new reading is different | The new fact is taken |
| Only the architect changed it | The change stays |
| Both say the same now | Nothing to do |
| Both are different | A question |
| The structure changes of something that a mapping or integration uses | A question |
| The new reading does not have a thing that was changed or is used, needs a definition that was removed, or has a definition with the name of one made by hand | A question |
| A new rule names a field that the architect removed | A question |

- **No answer is chosen.** "Apply" stays off until every question is answered. An answer counts only for what was asked. If the schema changes in the meantime, it is asked again.
- **"Required" belongs to the rules.** If a field gets into a rule such as "one of several", "required" means something else for it. So both are decided together.
- **The preview does not trust the plan.** It compares the schema before and after. A second check, which does not know how the result was made, looks at all references, rules and IDs.

### IDs

Two things are the same if they have the same place in the original and the same name in the same object. A name that is there twice, or a similar structure, is never enough. Then the thing is new, and the old one is shown as removed or asked about. A field that was made by hand, and that the original has too, is connected with it and listed.

The comparison of versions had one guess: a kind of a value with another name was taken for the same if it was the only one with this type. This is gone. The architect can connect the two.

### Saving

A browser cannot write two files in one step. So this is not called atomic:

1. The new links are written into a **new file**. The old one is never overwritten.
2. Then the schema is written. Its file names the links that belong to it, and it is the only file that is replaced.

| If saving ends | What is in the folder |
| --- | --- |
| Before step 2 | The old schema with its old links, and one file that nothing uses |
| After step 2 | The new schema with its new links |

If a file with the name of the new links is there already, saving stops with the reason, and the schema is not written. Before "Apply", the originals are read from the folder again and have to be the ones of the preview.

If the file with the links is missing, cut off or damaged when a project is opened, the schema says so, nothing is exported into the original, and "Connect with the original" makes the links again. The parts of the file are compared with each other, and before each export also with the original. The schema itself can be used as before.

### Decisions about the original

A decision stays if the change that it was made for is still the same. If the difference is another one now, it does not count any more, and the preview says why. If it is still needed, the export asks again. In all frozen imports with a decision about a limit that was not known before, this is the case, because the new reading knows the limit.

### How it was tested

| Test | Result |
| --- | --- |
| Test suite | 1,534 tests, 6 of them are left out |
| In the browser | 212 tests, among them: edit, save, open again, read again, undo, redo, save and export; saving that ends in the middle; both themes and the keyboard |
| 56 frozen imports of all five older versions, with changes and decisions | All IDs and all changes stay. The export gives the same bytes as the older version in 54. Two are refused, see below |
| 163 files with each older way of reading, without changes: 502 schemas | 500 are the same as a new import. In 2, only the order of the fields is another one. No question, and nothing looks like a change afterwards |
| 69,205 IDs in these schemas | 31 are gone, all in one file, where the new reading has a reference in place of an object. The preview lists them, and asks if a mapping uses them |
| 1,912 runs with 5,541 random changes | No change and no used ID is lost without an answer. The checks of the result find nothing. No export is wrong |
| *Updated original* of 474 of these | Possible in 377 before, and in 387 afterwards. 3 that were possible are refused now |
| An independent validator, with the original and with an export of the new state | Everything that the original allows is allowed |

The refused ones are correct: the older version did not see a rule of the original that stands against the change.

### What is left

- **Not in the original format, but in UDM:** some new facts can be read but not written back, as described for checkpoints 2 to 5. The export says which.
- **An answer is for one place.** There is no "keep mine for all".
- **A companion file with entries under `changes`** is refused. Nothing writes them so far, and their meaning would be a guess.
- **Files with old links stay** in the folder. The application deletes nothing.
- **An original that was changed** cannot be read again. "Connect with the original" and "Import a newer version" are for this.
- **The order of the fields** stays as it is in the schema, also if the original has another one.

## 17. What checkpoint 7 found

This checkpoint checks what was built. UDM, BMDL and the companion file have no new format, and nothing can be done now that was not possible before.

### The 153 real schemas

Every version was measured again in the same way. So these numbers replace the ones in the sections before.

| | Before checkpoint 1 | Now |
| --- | ---: | ---: |
| Files that are imported whole | 107 | 146 |
| Definitions imported | 4,151 | 4,591 |
| Definitions blocked | 458 | 18 |
| Of these: UDM or the import cannot do it | 443 | 3 |
| Of these: the file is not complete, a file is missing, or it is on the internet | 15 | 15 |
| Structure said in a simpler way, important | 303 | 328 |
| Another approximation, important | 37 | 94 |
| Lost, important | 1,632 | 422 |
| Only in the original, which keeps it | 15,024 | 16,746 |
| Facts kept | 71,164 | 109,550 |
| Files that need a confirmation | 94 | 97 |
| *Updated original* without changes, same bytes | 138 | 149 |
| *Updated original* without changes, other bytes | 0 | 0 |
| Export as JSON Schema or OpenAPI / as XSD | 138 / 84 | 148 / 88 |

Two files cannot be read: one is not a schema, and one is not valid JSON. The approximations and confirmations are more, because more definitions are imported.

One change was tried in each of about 414 places:

| Change | Written before | Written now |
| --- | ---: | ---: |
| Another name | 265 | 322 |
| Required | 267 | 317 |
| Description | 242 | 322 |
| Type | 224 | 281 |
| New field | 267 | 317 |
| Field removed | 214 | 303 |

The others are refused with a reason. Most often, the same place of the original is used somewhere else too.

### Defects that were found and corrected

| Defect | What happened | Now |
| --- | --- | --- |
| An object with rules that can also be null | The export refused null, and nothing said so | Null is allowed |
| Null in two alternatives of `oneOf`, also inside of other alternatives | It was read as "can be null" without a remark | An important remark that has to be confirmed. See below |
| Limits and null of a list in a list | A change was not seen. *Updated original* said that nothing is different | The change is seen, and written or refused |
| A list of anything, from JSON to XSD | The XSD refused null in it | Null is allowed |
| Dates from JSON to XSD | XSD always checks them, JSON Schema often does not. Nothing said so | An important remark |
| A change takes away the only reference to another file | Refused as a defect of the application | It is written. A change in the file that nothing uses any more is refused with the reason |
| *Read the original again*: definitions without a name that go away | They were counted, but not named | They are in the list "Removed" |

### Null in more than one alternative

`oneOf` allows null only if exactly one alternative does. UDM says for each field if it can be null, and nothing about how often it fits. The import now works out if null really fits the whole value:

| The source | What happens |
| --- | --- |
| Null fits, for example because another alternative allows it | "Can be null", which is exact. No remark |
| Null fits two alternatives of a `oneOf`, so it is not allowed | "Can be null", with an important remark that has to be confirmed |
| It is not certain, because the schema contains itself | The same, and the remark says that it is not certain |

"Cannot be null" would be exact in the second case. It is not used, because it would be another way of reading: every schema imported so far would count as read in an older way, and no real schema has this case. The author most likely meant that null is allowed, too.

15 cases, each in a field and in a list, and 600 random schemas were compared with an independent validator. No difference was without a remark, and nothing that the source allows was refused. In a few deep cases the remark is there although another alternative allows null.

An export in **Another format** compares the new file with UDM. The view says so now, and leads to **Compare with the original** for what the import changed.

### Meaning, checked by other programs

| Test | Messages | Result |
| --- | ---: | --- |
| 7,146 random schemas, exported as JSON Schema and OpenAPI | 544,400 | One difference is left, see below |
| 3,698 changes in the original | 240,252 | No difference |
| 6,569 XSD to JSON Schema, and 299 JSON Schema to XSD, without an important remark | 96,308 | What fits before also fits afterwards |
| 548 definitions of real files | | What the original allows is allowed. The exceptions are 2 definitions of null itself, with a remark |

This was repeated with other random schemas after the correction for null: 4,019 schemas with 306,080 messages, 2,099 changes in the original with 134,400 messages, and 1,211 exports between XSD and JSON Schema. There was no difference without a remark. The numbers for the 153 real schemas are the same as before the correction.

### Speed and memory

The largest schema has 1,273 definitions. With the file it needs, this gives 3,035 definitions in UDM. Measured in Chromium:

| Step | Time | Longest time without an answer |
| --- | ---: | ---: |
| Choose the files, until the preview | 1.4 s | 0.1 s |
| Import and open | 0.5 s | 0.4 s |
| Expand all, scroll, filter | up to 0.2 s | 0.1 s |
| Select a field | 0.2 s | 0.15 s |
| Another name | 0.4 s | 0.4 s |
| Undo or redo | 0.3 s | 0.3 s |
| Export without changes | 0.5 s | 0.1 s |
| Compare with the original | 1.4 s | 0.15 s |

The page needs up to 60 MB. A value with 400 alternatives stays below 0.1 s for each step in the editor. The time for the import grows with the square of the number of alternatives: 0.3 s for 500, 3.9 s for 2,000, and 9 s for an export with a change. This runs beside the page, so the page can be used.

One change was tried, to read the text of a file less often. It made no clear difference, so it was not kept.

### Older projects

A project with imports of all five older versions opens, shows and exports the same bytes without *Read the original again*. Looking at it writes nothing. A change writes only the file that was changed, and its `udmVersion` stays.

### What is left

- **Exports with an important remark can be stricter** than the original, for example if alternatives have fields with the same name.
- **The checks for accessibility** are automatic, in Chromium. Nobody has tried it with a screen reader, and no other browser was tested.
- **No schema of a real company** was there to test, except the example of this project.
- **The original of an OpenAPI file or XSD** can be exported only without changes.

## 18. Limits and backlog

The work on the coverage of UDM ends here. Nothing in this list is started.

| Topic | State now | What it needs |
| --- | --- | --- |
| **OpenAPI: changes in the original** | Exported only without changes | Phase D |
| **XSD: changes in the original** | Exported only without changes | Phase E. The order of elements, namespaces and types that extend others need decisions of their own |
| **What only the original says** | The originals keep it, and the report names it. 422 important losses in the 153 files. **Properties** shows it since [phase C, part 1](./PLAN_7_DESIGN.md#1-phase-c-part-1-for-reading) | [Numbers about real edits](./PLAN_7_DESIGN.md#decided), then a decision about changing `additionalProperties` |
| **A sign in the tree** | A field has to be selected to see what only its original says | A sign at a field or definition with such information, and a clearer one if it affects which messages are valid. Not only by colour, and with a text for a screen reader. If the original is missing or was changed, the sign says "not known", and never "nothing". An unknown word is never shown as a rule |
| **Shared definitions** | A change in a place that something else uses too is refused. This is the reason for about 330 of 570 refused changes | *Change for all uses* is built, [step 1](./PLAN_7_DESIGN.md#step-1-as-it-is-built). *Specialize this use* comes later, and needs its own approval |
| **One decision for several fields** | If a shared part is used by another field of the schema and by something that was not imported, each field needs its own decision, and this is refused. 7 of the 2,336 trial changes, all in one file | [A small step](./PLAN_7_DESIGN.md#step-2-which-of-the-21-could-work): one decision counts for all fields that follow. It needs its own approval |
| **Null in nested alternatives** | If null fits more than one alternative of a "oneOf", the original forbids it, and UDM says that it can be null. The report says so. Where it is not certain, it says that too: 13 notes in the 153 files are more careful than they would have to be | No plan. An exact answer would need a new way of reading, and older imports would then differ |
| **Lists where each position has its own type** | Blocked, 2 definitions in the 153 files | No plan. UDM has no such list |
| **Schemas that allow nothing, or only null** | Blocked, with the reason | No plan. There is nothing to map |
| **Files that are not complete** | 15 definitions: 11 name something that is not in the file, 1 needs a missing file, 3 need an address on the internet | The missing files. This is no limit of UDM. Nothing is downloaded |
| **Very large choices** | 500 alternatives need 0.3 s, 2,000 need 3.9 s, and 9 s with a change in the original. The page can be used meanwhile | Only if a real schema has it |
| **Browsers and accessibility** | Automatic checks, in Chromium | A test with a screen reader, and other browsers |

3 blocked definitions are a limit of UDM or of the import. The other 15 are not.

## 19. What to do next

A recommendation. Each step waits for its approval.

| Step | Content | Done when |
| --- | --- | --- |
| **1. Test with people and real schemas** | The way from import to export with a screen reader, for example Orca or NVDA, and once in Firefox. Some schemas of real companies, on the computer of their owner | There is a list of problems, and the serious ones are corrected |
| **2. Phase C, first part** | Show in Properties what only the original says. Nothing can be changed | Every such fact of a field can be found without opening the original |
| **3. Phase C, second part** | A few values can be changed, chosen by what step 1 shows | Each change is written into the original, or refused with a reason |
| **4. Phase D** | Changes in the original of OpenAPI. Most of the parts for JSON Schema can be used again | The same tests as for JSON Schema |
| **5. Phase E** | Changes in the original of XSD, after a design of its own | The same, with `xmllint` |

### Before shared definitions are changed

This is done, see [the assessment](./PLAN_7_DESIGN.md#3-changing-a-shared-definition).

A short design has to compare three ways, with real examples from the 153 files:

| Way | Good for | Danger |
| --- | --- | --- |
| **Change it everywhere** | A correction of the shared definition | Other messages change too. All of them have to be shown before, also the ones that were not imported |
| **Only for this use** | One message that is different | The original gets a copy, or a rule beside the reference. Not every version of the formats allows this |
| **Refuse**, as today | Everything where it is not certain what is meant | The architect has to change the original by hand |

It can be made at any time after step 1. It should be decided before phase D, because OpenAPI files share most of their definitions.
