# Import and export of schemas: design

**This document has two parts.** Part 1 is the conversion between formats, which is built. [Part 2](#part-2-keeping-the-original) is the new direction: an export in the format of the original keeps what UDM cannot say. Its approach is approved. [Phase A](#what-phase-a-has) is built and approved. [Phase B](#what-phase-b-has) is built and approved. [Phase C](#phase-c-the-design) has a design, and waits until the common limits are in UDM (see [the UDM coverage](./PLAN_6_DESIGN.md)). The other phases are not built.

**Status of part 1:** approved on 2026-12-25, with two adjustments, which are worked in: [patterns](#patterns) and [confirmations](#one-confirmation). All phases are built, see [what phase 2 has](#what-phase-2-has), [what phase 2.1 has](#what-phase-21-has), [what phase 3 has](#what-phase-3-has), [what phase 4 has](#what-phase-4-has) and [what phase 5 has](#what-phase-5-has).

**Contents:** [1 Agreed](#1-what-is-agreed) · [2 Conversion result](#2-the-result-of-a-conversion) · [3 Import](#3-the-import-step-by-step) · [4 Approximations](#4-rules-for-approximations) · [5 Origin](#5-where-a-schema-came-from) · [6 Originals](#6-keeping-the-originals) · [7 Newer versions](#7-newer-versions-and-stable-ids) · [8 Import tables](#8-what-each-format-becomes) · [9 Export](#9-export) · [10 Tests](#10-tests) · [11 References and safety](#11-references-and-safety) · [12 Large files](#12-large-files) · [13 Phases](#13-phases) · [14 Decisions](#14-decisions)

**Part 2:** [15 Goal](#15-the-new-goal) · [16 Three ways](#16-three-ways-to-do-it) · [17 What is stored](#17-what-is-stored) · [18 Links](#18-links-between-udm-and-the-original) · [19 Kinds of information](#19-three-kinds-of-information) · [20 Changes and conflicts](#20-changes-and-conflicts) · [21 Two ways to export](#21-two-ways-to-export) · [22 Guarantees](#22-what-is-guaranteed) · [23 Each format](#23-each-format) · [24 In the application](#24-in-the-application) · [25 Tests](#25-tests-of-part-2) · [26 Phases](#26-phases-of-part-2) · [27 Decisions](#27-decisions-for-part-2) · [28 Safe changes](#28-where-a-small-change-is-safe) · [29 Risks](#29-open-risks)

## 1. What is agreed

- UDM is the only schema format inside the application. Mappings refer to UDM, never to an original.
- JSON Schema, OpenAPI and XSD are supported **in both directions**. Both are core functions.
- The goal is a representation that can be trusted for mapping. It is not a perfect conversion between all formats. For an export in the format of the original, [part 2](#15-the-new-goal) proposes more.
- Nothing is lost silently, nothing is guessed, and nothing is fetched.
- An import makes new files. An export changes nothing in the project.
- Import and export are tabs in the existing application, with the tree of the Schema Editor.
- UDM gets no new way to combine types.

What changed since the first version:

| First version | Now |
| --- | --- |
| Lists of "changed" and "lost" | Four outcomes, the same for import and export |
| Unsupported alternatives always become one object | Only under five rules; otherwise the import refuses |
| Origin is one path | Format, main file and other files |
| The original is copied as text | Copied byte by byte |
| Patterns are copied unchanged | Wrong: the formats disagree about what a pattern means. See [patterns](#patterns) |
| An `oneOf` that only requires fields equals the `oneOf` of UDM | Only true in one case. See [section 4](#4-rules-for-approximations) |

## 2. The result of a conversion

Both directions give the same kind of result: the new document, if there is one, and a report.

| Outcome | Meaning | Example |
| --- | --- | --- |
| **Preserved** | The destination says the same | `maxLength: 40` |
| **Approximated** | The destination says something useful, but not the same | An `anyOf` that became one object |
| **Lost** | The destination cannot say it at all | `multipleOf: 5` |
| **Blocking** | There is no result that makes sense | A reference to a missing definition |

```ts
interface Note {
  outcome: 'approximated' | 'lost' | 'blocking';
  /** Which rule applies, such as "anyOf-merged". Notes with the same code are shown as one group. */
  code: string;
  text: string;
  /** The place in words, such as "Order / quantity". */
  at: string;
  /** The place in the external file: the one that was read, or the one that was made. */
  external?: { file?: string; pointer: string; line?: number };
  /** The place in UDM: in the result of an import, or in the source of an export. */
  udm?: { definition: string; element?: string };
  /** The result accepts or forbids other messages than the source, or a protection is lost. */
  significant: boolean;
}
interface Conversion<T> { result?: T; preserved: number; notes: Note[] }
```

- Preserved facts are only counted. A line for each would hide the others.
- Both directions name both places in the same way. So one list shows the report of an import and of an export.
- `significant` is the only grading. Losing `multipleOf` changes which messages are valid. Losing an example does not. It is fixed per rule in the tables, so nobody has to judge it.
- A blocking note that concerns one definition blocks only what uses that definition. The rest can still be taken over.

### One confirmation

The same rule applies to import and export:

| The report has | What happens |
| --- | --- |
| No notes | Nothing to confirm |
| Only ordinary notes | They are shown. Nothing to confirm |
| Significant notes | One box: "I have seen the 3 differences that change the meaning". Without it, the button does not work, and the reason is beside it |
| A blocking note | The conversion is refused. The note says what would help |

At an import, three significant losses need no confirmation, because the original is kept and they do not matter for a mapping: no other fields, the order of elements, and namespaces. They are in the report, marked "only the original says it".

It is a box in the tab, not a dialog. It covers all other significant notes together. When the report changes, for example after another choice, it is empty again.

**How we make sure that nothing is missed.** A converter marks every keyword, attribute and XML element that it has dealt with. What is left unmarked at the end becomes a "lost" note by itself, with the text "not understood". So a keyword that we forget is reported too. The same applies to export, for every property of UDM. This is checked in the tests.

## 3. The import, step by step

**Import schema** is beside **New schema**. It opens a tab.

```text
┌ Import: orders.yaml ─────────────────────────────────────────────┐
│ File     orders.yaml, OpenAPI 3.1                 [Other file]   │
│ Needs    common/types.yaml   not found            [Add files]    │
├──────────────────────────────┬───────────────────────────────────┤
│ Take over                    │ Order                             │
│ [Filter                    ] │   id *         string             │
│ [x] POST /orders             │   status *     string, 3 values   │
│ [ ] GET /orders/{id}         │   contact     object  approximated│
│ [x] Order                    │     email      string             │
│ [ ] Error                    │     phone      string             │
├──────────────────────────────┴───────────────────────────────────┤
│ 61 facts preserved · 1 approximated · 2 lost                     │
│ ▾ Approximated: the result does not say the same                 │
│     contact: needs "email" or "phone". Here both are optional.   │
│ ▸ Lost: 2                                                        │
├──────────────────────────────────────────────────────────────────┤
│ Name  [Orders API ]   File  [schemas/orders-api.udm.json       ] │
│ [x] I have seen the 2 differences that change the meaning        │
│ [Import]  [Cancel]                                               │
└──────────────────────────────────────────────────────────────────┘
```

1. **Choose the files:** a main file and the files it needs, or a folder. Missing files are named and can be added.
2. **Choose what to take over.** What a choice uses comes with it.
3. **Look at the result.** A field with an approximation says so in words, in its row. Each note leads to its field.
4. **Import.** The UDM file and the originals are added as one step, which undo takes back. They are written with **Save**.

Significant differences need [one confirmation](#one-confirmation). The original stays the authority for everything in the report.

The report is not stored. It can be made again from the originals with **Compare with the original** in **About this schema**, which is the same tab, read-only. An original of more than 5 MB cannot be compared.

## 4. Rules for approximations

UDM can say one thing about alternatives: *exactly one* (or *at most one*) of these groups of fields is used. Everything else follows these rules.

1. When UDM can say the same, it does. Nothing is reported.
2. When it cannot, all fields of the alternatives go into one object, so that each can be mapped. The note says which rule of the source is missing.
3. A field is required only if every alternative requires it.
4. A field that has a different type in the alternatives becomes `any` only if all of these types are simple values. The note names them.
5. Otherwise the import refuses.

| Source | Result | Outcome |
| --- | --- | --- |
| Exactly one of `card` and `iban`: `oneOf` that requires one field each | `oneOf` of UDM | Preserved |
| `email` or `phone` or both: `anyOf` | Two optional fields. Note: "at least one is required" | Approximated |
| `oneOf`: either `iban` with `bic`, or `card` | `oneOf` of UDM. Note: "the source also allows `card` together with only one of `iban` and `bic`" | Approximated |
| `oneOf` of `Person` and `Company`, both with `name`; `Person` has `birthDate`, `Company` has `vatNumber` | One object: `name` required, the others optional. Note: "either Person or Company" | Approximated |
| The same with a discriminator `kind` | As above, and `kind` allows the values of both | Approximated |
| `value` is a `string` or a `number` | `any`. Note: "text or number" | Approximated |
| `value` is a `string` or null | `string`, nullable | Preserved |
| `address` is a `string` in one, an object in the other | | **Blocking:** a mapping could not say which of them it fills |
| A list in one, a single object in the other | | **Blocking:** a mapping needs to know whether to repeat |
| A field whose alternatives have nothing in common, more than 20 of them | | **Blocking:** the result would be a list of unrelated fields |
| No type is given at all | `any` | Preserved: the source allows anything |

**`any` never stands for something that is missing or not understood.** It means that the source allows several kinds of simple values, or anything.

A blocked field does not have to end the import. The architect can choose one alternative for it, such as "Object". That is a decision of a person, and the note says "only the alternative *Object* was taken over".

The third row matters. In JSON Schema, a field of another alternative is not forbidden unless the schema says so, while UDM forbids it. The first version of this design called them equal.

## 5. Where a schema came from

One optional property of a UDM document. It belongs to that version of the document, because each version is its own file.

```json
{
  "udmVersion": "0.1",
  "id": "udm_order_batch",
  "version": "1.1",
  "source": {
    "format": "xsd",
    "main": "originals/order-batch-1.1/orders.xsd",
    "others": ["originals/order-batch-1.1/common/types.xsd"]
  },
  "definitions": []
}
```

| Property | Meaning |
| --- | --- |
| `format` | `json-schema`, `openapi` or `xsd`. The version, such as 3.1, is in the file itself |
| `main` | The file where the import started, relative to the UDM file, with `/` |
| `others` | The other files that were used. Left out when there are none |

- It says where the schema **came from**. It does not say that both are still equal, because the schema can be edited afterwards.
- There are no times, checksums, web addresses or synchronisation.
- What was taken over is not stored. For a newer version, the definitions that the old version has are chosen beforehand.
- Today's checker accepts a document with this property: I tried it, with no errors. It would only need one new rule, a warning when a file named here is missing. An older tool ignores the property.

## 6. Keeping the originals

**Folder.** Each import gets its own folder, named after the UDM file and its version:

```text
schemas/
  order-batch.udm.json
  order-batch-1.1.udm.json
  originals/
    order-batch-1.0/orders.xsd
    order-batch-1.0/common/types.xsd
    order-batch-1.1/orders.xsd
    order-batch-1.1/common/types.xsd
```

- The files keep their places relative to each other. The folder that contains all of them becomes the top, so a reference such as `../common/types.xsd` still leads to the right file.
- When single files are chosen, the browser gives only their names. A file is then put where the reference expects it, if exactly one file has that name. Otherwise the architect chooses. Choosing a folder avoids this.
- **Collisions.** If the folder exists, the next free name is used: `order-batch-1.1-2`. Nothing is overwritten or shared between imports. Names are compared without regard to upper and lower case, because Windows does the same.
- A file that the application would take for its own, such as `integration.json` or `*.udm.json`, cannot be an original. The import says so.

**Byte by byte.** Today files are read and written as text, which loses the encoding. The smallest extension:

| Where | Today | New |
| --- | --- | --- |
| `ProjectFolder.write` | `text: string` | `content: string \| Uint8Array`. The rest stays: without `expected`, it writes only if the file does not exist |
| `ProjectFile` | `text?` | Also `bytes?`, only for an original that is not saved yet |

The bytes that were chosen are the bytes that are written. The converter gets its own decoded copy, and never gives anything back.

**Saving** writes the originals first and the UDM file last. If something fails in between, there is no UDM file that names a missing original.

**Where they are seen.** **About this schema** names the originals and opens them as text, read-only. For this, the application also has to read `.xsd`, `.yaml` and `.yml`. Files that a `source` names are left out of the list **Example payloads**, where a JSON original would otherwise look like an example message. A project that was opened for reading only can show an import, but not save it, as with every other change.

## 7. Newer versions and stable IDs

**Import a newer version** is in **About this schema**. It compares the new file with the UDM version that is open, not with its original. So changes made by hand count too.

The new version is a new UDM file with the same document ID. Existing mappings stay on their version, and nothing is rewritten. An architect moves a mapping with **Schemas** in **About this mapping**, which lists the errors first. That exists already.

### What identifies something

| Thing | It is the same if |
| --- | --- |
| Reusable definition | It has the same name |
| Field | It has the same name and role, in the same definition |
| Definition without a name | It is in the same place: the object, the list, or the entry of the list of the same field |

- Names must be equal exactly. `orderId` and `OrderID` are two names.
- The type does not identify anything. A field that changes from text to number keeps its ID, and is shown as "different".
- A match needs exactly one candidate on **both** sides. If there are more, there is no match, and it is shown as "unclear".
- Whatever has no match gets a new ID, which is free in the whole project, older versions included. So an ID never returns with another meaning.

### What the architect sees

```text
│ Compared with Orders API 1.0          118 unchanged              │
│ ▾ 1 unclear                                                      │
│     Party / id is there twice         [Which one is it?     ▾]   │
│ ▾ 2 gone                                                         │
│     Order / currency   used by 2 mappings   [Is now…        ▾]   │
│     Order / note       no mapping names it  [Is now…        ▾]   │
│ ▾ 1 new                                                          │
│     Order / currencyCode                                         │
│ ▾ 1 different                                                    │
│     Order / quantity   used by 1 mapping    was integer, is text │
│ Version  [1.1]                                                   │
```

"No mapping names it" is not the same as "not used": a rule can copy the whole object around a field.

**Is now…** offers everything that is new and of the same kind, in the order of the schema. It offers no favourite. A new thing that was chosen once is no longer offered, so an ID cannot be given twice. "Used by" opens the list of mappings.

If something unclear or gone stays without an answer, the import continues with new IDs. Fields that mappings use and that are gone count as significant, so they are part of the one confirmation.

### The difficult cases

| Case | What happens |
| --- | --- |
| Renamed field | One gone, one new. **Is now…** keeps the ID |
| Field moved to another object | The same. The ID is kept, **but** a mapping refers to a field by its whole path. So a mapping that uses it still has to be corrected, and the note says so |
| Renamed definition | One gone, one new. After **Is now…**, its fields are compared by name |
| Reusable definition is changed | Its fields are compared once. All places that use it are named |
| The same definition is used in several places | It has one ID and its fields have one ID each, however often it is used. A place that now uses another definition keeps the ID of its field; the fields below are those of the other definition |
| A definition without a name gets one | The same thing if it is still used in the same place, and nowhere else. Otherwise gone and new |
| A named definition loses its name | Gone and new. **Is now…** can connect them |
| Single value becomes a list, or the reverse | The field keeps its ID. The object inside keeps its IDs too, because it is the entry of the same field. It is "different", and mappings need a loop or have one too many |
| The type of a list entry changes | As for a field: "different" |
| One definition becomes several | At most one of them can get the old ID, and only if the architect chooses it. The others are new. If nothing is chosen, all are new |
| Several become one | It can keep one of the old IDs. The others are gone, with the mappings that use them |
| Same name, other type | Same ID, "different". The mapping stays readable, and the checker reports what no longer fits |
| Same name twice in one object, which XSD allows | Always unclear |

What was written here is kept for everything that matches: the mark "sensitive", and a description if the source has none. If the source has another description, it is taken, and listed.

## 8. What each format becomes

An empty outcome means preserved. **M** marks what changes the meaning.

### All formats

| Source | UDM | Outcome |
| --- | --- | --- |
| Named type | Reusable definition | |
| Type written inside a field | Definition without a name | |
| Allowed values, lengths, number of entries, minimum, maximum | The same | |
| `> 0` for a whole number | Minimum 1 | |
| `> 0` for a decimal number | Minimum 0 | Approximated, M |
| Only one value is allowed (`const`) | A list of allowed values with one entry | |
| Pattern | [Patterns](#patterns) | |
| Description of a field | Description | |
| Description of a type, examples, comments | | Lost |
| Default | Default | |
| Default that does not fit its type | | Lost |
| A type that contains itself | The same | |
| A number too long for JavaScript, such as 9223372036854775807 | The nearest number | Approximated, M |

If two different things get the same name, such as an element and a type `Order`, the type becomes `Order type`. If that is not enough, a number follows. Each is reported as approximated.

### Patterns

Two questions are kept apart: **how much** of the value a pattern describes, and **in which language** it is written.

**How much.** In UDM, a pattern describes the whole value, as in XSD. In JSON Schema, it only has to be found somewhere in the value. Our examples have both styles, `[A-Z]{3}` and `^\S+@\S+\.\S+$`, and both already mean the whole value. So no file changes.

| Direction | Pattern |
| --- | --- |
| XSD to UDM and back | Unchanged |
| JSON Schema `^[A-Z]{3}$` to UDM | `[A-Z]{3}`. Only if both signs belong to the whole pattern, which `^a\|b$` does not |
| JSON Schema `[A-Z]{3}` to UDM | `[\s\S]*([A-Z]{3})[\s\S]*` |
| UDM `[A-Z]{3}` to JSON Schema | `^(?:[A-Z]{3})$` |

**Which language.** XSD and JSON Schema have different ones. A pattern counts as preserved only when it means the same in both, or when it goes back to the language that it came from.

| The pattern has | Example | In the other language |
| --- | --- | --- |
| Only what both languages read in the same way: characters, sets, groups, alternatives, repetitions | `[A-Z]{2,4}-[0-9]{4}` | Preserved |
| A sign that both have, but that stands for other characters | `\d` is any digit of any script in XSD, and only 0 to 9 in JSON Schema. The same for `\w`, `\s` and `.` | Approximated, M |
| A sign that is an instruction in one and a character in the other | `^` and `$` in XSD | Written in the way of the other language, if that is certain. Otherwise lost, M |
| Something that only one language has | `\i`, `[a-z-[aeiou]]` in XSD; `(?=…)`, `\b` in JSON Schema | Lost, M |
| Something that the converter does not know | | Lost, M |

- The language of a pattern in UDM is that of the `source` of the schema. Without a `source`, it is not known, and only the first row counts as preserved.
- A pattern that is lost is not in the exported file at all. It is never copied with a wrong meaning.
- UDM only describes this. Neither the application nor the checker starts to check patterns.

### JSON Schema, draft 4 to 2020-12

| Source | UDM | Outcome |
| --- | --- | --- |
| `string`, `integer`, `number`, `boolean`, `object`, `array` | `string`, `integer`, `decimal`, `boolean`, object, list | |
| `format` `date`, `time`, `date-time` | `date`, `time`, `dateTime` | |
| Other formats | | Lost |
| `allOf` of objects | One object. For limits on the same field, the stricter one | |
| `allOf` that contradicts itself | | Blocking |
| `oneOf`, `anyOf` | [Section 4](#4-rules-for-approximations) | |
| `additionalProperties: false` | | Lost, M; one line per file |
| A free set of keys | | Lost, M. Blocking if the object has nothing else |
| List with a different type per position | List of `any` for simple values | Approximated, M; otherwise blocking |
| `multipleOf`, `uniqueItems`, `not`, `if`, `contains`, `dependentRequired` | | Lost, M |

The drafts differ, so each has its own reader for these points. The rest is shared:

| | Drafts 4 to 7 | 2019-09 and 2020-12 |
| --- | --- | --- |
| Keywords beside `$ref` | Ignored by the standard. Reported as lost | Count, like `allOf` |
| Reusable types | `definitions` | `$defs`; `definitions` is accepted too |
| `exclusiveMinimum` | Draft 4: true or false. Later: a number | A number |
| Different type per position | `items` as a list | 2019-09: as before. 2020-12: `prefixItems` |
| `const`, and `true` or `false` as a schema | From draft 6 | Yes |
| `$dynamicRef`, `$recursiveRef` | | Blocking |

A file without `$schema` does not say which draft it is. The architect chooses, and nothing is assumed. The question comes only if the file uses something that is not the same in all drafts. A file that another one refers to is read like the main file, unless it says something else. The report says so, if it matters.

### OpenAPI

Its schemas follow the tables above.

| Source | UDM | Outcome |
| --- | --- | --- |
| Parameters of an operation | One definition each for path, query and headers, as in the examples | |
| `format` `float` and `double`; `byte` and `binary` | `float`; `binary` | |
| `readOnly`, `writeOnly` | | Lost, M |
| Discriminator | [Section 4](#4-rules-for-approximations) | |
| Ways to write a list in an address (`style`, `explode`) | | Lost |
| Content in JSON and in XML | The one in JSON. If the others say something else, this is lost, M | |
| Content other than JSON and XML | Not offered | Lost, M if there is no other |
| Cookies | Not offered | Lost, M |
| Callbacks, webhooks, links, servers, security | Not offered | Lost |

| Version | What differs |
| --- | --- |
| 3.1 | JSON Schema 2020-12. Built first |
| 3.0 | `nullable`; true or false for `exclusiveMinimum`; keywords beside `$ref` do not count |
| 2.0 | `definitions`; body and form parameters; one content type list for the file; no `oneOf`, `anyOf` or `nullable` |

A later version is refused, with its number.

**Interfaces.** The import tab can add the chosen operations to a system of an integration, or to a new system. It is part of the same step, so one undo takes back both. Without a choice, no integration changes.

| OpenAPI | Integration |
| --- | --- |
| Summary, or `operationId` | Name of the interface |
| Method and path | Protocol REST, method, address |
| Request, response 1xx, 2xx or 3xx | Request, response with its status |
| Responses 4xx, 5xx, `default` | Error with its status |

### XSD

| Source | UDM | Outcome |
| --- | --- | --- |
| Element, attribute, text beside attributes | Roles `element`, `attribute`, `text` | |
| `minOccurs`, `maxOccurs` | Required, list | |
| `nillable` | Nullable | |
| Extension of a type; groups and attribute groups | Their fields, copied in | Preserved for messages. The structure is lost |
| `xs:choice` that occurs once, with elements or sequences | `oneOf` | |
| `xs:choice` that repeats | Optional lists | Approximated, M |
| `xs:choice` inside a choice | One `oneOf`, if that says the same | Otherwise approximated, M |
| `positiveInteger` and similar | Reusable definition with that limit | |
| `duration`, `gYear`, `anyURI` and similar | `string` | Approximated, M |
| `fixed` | One allowed value | Approximated, M: an attribute that is left out has this value too |
| `xs:list`, `NMTOKENS` and similar | `string` | Approximated, M |
| `xs:union` | Allowed values: one longer list. Otherwise by [section 4](#4-rules-for-approximations) | Approximated, M |
| A group that can be left out as a whole, with several elements | Each of them is optional | Approximated, M |
| The same element several times in a sequence | One list | Approximated |
| `fractionDigits`, `totalDigits`, `unique`, `key`, `keyref` | | Lost, M |
| Order of elements | The order of the fields, without a promise | Lost, M; one line per file |
| Namespaces | | Lost, M; one line, with all namespaces |
| A type that others are made from, with `xsi:type` | Only its own fields | Lost, M |
| Abstract types, substitution groups | The known variants, by [section 4](#4-rules-for-approximations) | Approximated, M |
| `xs:any` | | Lost, M |
| Mixed content | Fields and a `text` | Approximated, M |
| `xs:redefine`, `xs:override`; XSD 1.1 `assert` and `alternative` | | Blocking; lost, M |

## 9. Export

### What is promised

- The file is valid in its format.
- Everything that the tables call preserved is in it with the same meaning. Everything else is in the report.
- It is **not** the original contract. What an import lost cannot come back, so it is not equal to the original, even without a single note. Part 2 proposes to [change this](#21-two-ways-to-export) for the format of the original.

If the schema has a `source`, the tab says at the top: "This schema was imported from orders.xsd. That file stays the authority. The export does not contain what the import lost."

### How it works

**Export** is in **About this schema**. It opens a tab with the format, the definition to start from, the text, and the same report as an import.

```text
┌ Export: Orders 1.1 ──────────────────────────────────────────────┐
│ Format  [XSD       ▾]   Start with  [GlobalOrderBatch         ▾] │
│ Target namespace  [http://erp.example.com/orders              ]  │
├──────────────────────────────────────────────────────────────────┤
│ <?xml version="1.0" encoding="UTF-8"?>                           │
│ <!-- Generated from "Orders" 1.1. Not the original contract. --> │
│ <xs:schema …                                                     │
├──────────────────────────────────────────────────────────────────┤
│ 118 facts preserved · 1 approximated · 1 lost                    │
│ ▾ Approximated: the order of elements is now fixed               │
│ ▾ Lost: 6 fields are marked as sensitive                         │
│ [x] I have seen the 2 differences that change the meaning        │
│ [Save a copy]                                                    │
└──────────────────────────────────────────────────────────────────┘
```

- **The box** is there only if a note changes the meaning. It is one box for all of them. Changing the format or the start clears it.
- **Save a copy** gives the file to the browser as a download, named `orders-1.1.generated.xsd`. The project is not touched.
- The file says inside that it is generated: a comment in XSD, `$comment` in JSON Schema, `info.description` in OpenAPI.

### What becomes what

| UDM | JSON Schema 2020-12, OpenAPI 3.1 | XSD 1.0 |
| --- | --- | --- |
| Fields, lists, limits, descriptions, defaults | Preserved | Preserved, with the exceptions below |
| Reusable definition | `$defs`, `components.schemas` | Named type. An element, if no other definition uses it or if the export starts with it |
| Definition without a name | Written in place | Written in place |
| `float` | `number`, in OpenAPI with `format`. Approximated in JSON Schema | `xs:double` |
| `binary` | Text with `contentEncoding: base64` | `xs:base64Binary` |
| `time`, `dateTime` | Approximated: JSON formats need a time zone, UDM does not say | Preserved |
| Role `property` | Preserved | Element. Approximated, M |
| Role `element` | Property. Approximated | Preserved |
| Role `attribute` | Property. Approximated, M | Preserved. Blocking if it is an object or a list |
| Role `text` | Property. Approximated, M | Text of a type with attributes. Beside elements: mixed content, approximated, M. One that can be missing is an empty text: approximated, M if its type does not allow that |
| Default | Preserved | Attribute: preserved. Element: approximated, because it counts when the element is empty, M if its type does not allow that. A field that has to be there as an attribute, a text, a list or an object: lost |
| `oneOf` | Preserved: each option forbids the fields of the others | `xs:choice`. With an attribute in it: lost, M |
| Nullable | Type or null | `nillable`. For an attribute: lost, M |
| "Sensitive" | Lost, M | Lost, M |
| `any` | No type | `xs:anyType` |
| Attribute and element with the same name | Blocking | Preserved |
| List directly in a list | Preserved | Blocking: XML needs a name for the inner list |
| Name that the format does not allow | Changed only for a definition in OpenAPI, and approximated | Blocking for a field, such as `order id`. Changed for a definition: approximated, M if it becomes an element |
| Fields that are not described | UDM does not say if they are allowed. JSON allows them | XSD forbids them. Approximated, M |
| Reusable list | Preserved | Written where it is used, approximated. Lost, M if nothing uses it |
| Unknown role, limit or composition | Lost, M | Lost, M |

"Sensitive" does not change which messages are valid. It still counts as M, because it matters when data leaves the company.

**XSD needs more care:**

- **Order.** Lists need `xs:sequence`, and a sequence has a fixed order. UDM does not know one. So the order of the fields is used, and this is always reported. The fields of a `oneOf` option are placed together.
- **Namespace.** The architect enters one, or none. The field starts with the namespace of the original, if there is one. An original with several namespaces cannot be made again, because UDM does not know which field was in which.
- **An empty list.** In XML, an empty list and no list look the same. A required list without a minimum becomes optional, and is reported.
- **Structure.** Extensions and groups do not come back. Their fields are in each type.

- **Limits.** XSD only allows a limit that is stricter than the one of the type before. One that is looser says nothing new and is left out. A list of allowed values keeps only those that fit the other limits.

**OpenAPI** contains only `components`, with an `info` part. It is a valid file, but it describes no interface: no paths, no servers, no security. The tab says so. A full description from an integration is separate work. It is saved as JSON or YAML.

## 10. Tests

Files are never compared as text. Three kinds of comparison are used.

**UDM → external → UDM.** The two UDM documents are compared by place, without IDs. The rule:

> The differences must be exactly those that the two reports announce. An unannounced difference is an error, and so is an announced one that is not there.

**External → UDM → external.** The same rule, with both files reduced to a common form: references followed, keywords sorted, `allOf` merged.

**Messages.** This is the strongest test, because it does not depend on our own reading of a format. Each test schema has example messages, valid and invalid. An independent validator checks them against the original and against the exported file. Where the two disagree, a significant note must exist. For XSD, `xmllint` is on this computer. For JSON Schema, [`@hyperjump/json-schema`](https://github.com/hyperjump-io/json-schema) is used, for tests only.

| | `@hyperjump/json-schema` 1.18.1 | `ajv` 8.20.0 |
| --- | --- | --- |
| Drafts | 4, 6, 7, 2019-09 and 2020-12 in one package | Draft 4 needs `ajv-draft-04`, last released in 2022 |
| OpenAPI | 3.0 and 3.1 documents | No |
| Licence | MIT | MIT |

I tried it with one schema per difference between the drafts: `exclusiveMinimum`, keywords beside `$ref`, `const` and `prefixItems`. Every draft gave its own, correct answer. It shares no code with the converters.

| Area | What is covered |
| --- | --- |
| Every line of the tables | One small file each, in each direction, with its expected outcome |
| Structure | Primitive types, objects, lists, required and nullable in all four combinations, named and unnamed definitions, recursion direct and through other types |
| Values | Defaults, all limits, patterns with and without `^` and `$` |
| Composition | Every row of section 4, the blocking ones too |
| XML | Attribute, text, choice, extension, groups, nillable |
| Files | Several files, circular references, a missing file, the same name twice, an unsafe path |
| Originals | Bytes are equal for UTF-8 with a mark at the start, UTF-16, windows-1250, and both line endings |
| Versions | Every row of "The difficult cases". No ID is used twice, and mappings are unchanged byte by byte |
| Nothing missed | An invented keyword in every place gives a "not understood" note |
| Real example | `source.xsd` and `target.xsd` against the UDM files that were made by hand |

In the real example, the hand-made files already have the same elements, attributes and named types as the XSD files, plus one added type, `PositiveInteger`. Known differences are the IDs, and `fixed`, which was left out by hand.

## 11. References and safety

- A reference is looked up **only among the files that were chosen**. An `http` address counts only if one of these files says that this is its own address (`$id`, or the namespace of an XSD). Nothing is ever requested.
- `file:` addresses, absolute paths, and paths that leave the chosen files are blocking. So is a reference that leads nowhere. The note names the file, the line and the reference.
- Circular references are normal. Each target is converted once and then referred to. A chain of references that never reaches a type is blocking.

What I tried in the browser and in Node:

| Input | Result | What the design does |
| --- | --- | --- |
| XML that grows when it is read ("billion laughs") | The browser refuses it | Blocking: what a file defines for itself is not used |
| XML with an outside entity | Nothing is requested, but the entity **becomes empty without a message** | Files that use such an entity are blocking |
| XML nested 20,000 deep | The browser refuses it | Blocking |
| YAML that grows through aliases | The library refuses it | Blocking |
| JSON with the same key twice | `JSON.parse` **keeps the last one without a message** | Blocking. `jsonc-parser`, which we have, finds it |

### The YAML library

I recommend [`yaml`](https://github.com/eemeli/yaml), version 2.9.1 or later.

| | `yaml` 2.9.1 | `js-yaml` 5.6.1 |
| --- | --- | --- |
| Licence | ISC | MIT |
| Needs other packages | None | One |
| Last release | September 2026 | December 2026 |
| Browser version | Yes | Yes |
| Gives the line of a value, for notes | Yes | Not checked |
| 6.4 MB | 2.0 s | 0.2 s (measured with version 4.3.2) |

It is slower, but it runs in the background, and it can say where each value is. Versions before 2.8.3 had a [known weakness](https://osv.dev/GHSA-48c2-rrv3-qjmp) with deep nesting, which is fixed. It is loaded only when a YAML file is read or written. JSON and XML need no library.

## 12. Large files

What I measured, on this computer:

| | Size | Time |
| --- | --- | --- |
| UDM with 5,000 definitions and 50,000 fields: open and check | 17.8 MB | 0.2 s |
| XSD with 8,000 types: read, and turned into a plain tree | 12.9 MB | 0.6 s |
| YAML with 5,000 types | 6.4 MB | 2.0 s |
| Types nested 500 deep: list of the Schema Editor | | 0.1 s |
| Types nested 2,000 deep: the same | | **4.5 s** |

So size is no problem, but depth is. There is also a trap: UDM is wordy, and 2,000 definitions already make 7.1 MB. With today's limit of 5 MB, such a schema could be imported, but not opened again. **The limit for UDM files has to rise together with the import.**

| Limit | Value | When it is passed |
| --- | --- | --- |
| One source file | 25 MB | Refused, with its size |
| All files of an import | 50 MB and 500 files | Refused |
| Fields in the result | 50,000 | Refused, with the advice to take over less |
| Nesting | 200 types | Blocking for that type |
| UDM file that can be opened | 25 MB, today 5 MB | As today: listed without content |
| Text shown in the export tab | The first 5,000 lines | It says so. The saved file is complete |

Fields are counted while they are made. So a small file that would grow without end stops at the limit.

**A responsive window.** Reading and converting run in a background thread (a worker), with a **Cancel** that ends it at once. The browser cannot read XML there, and does not say in which line something is. So the application has a small reader of its own (`xml.ts`), without a library. This was changed in phase 4: the first plan was to read an XSD in the window, which would have stopped for a moment.

The converters are plain functions in `src/domain/`, without browser code, like the rest of that folder.

## 13. Phases

Each phase ends with tests, a check in both themes and with the keyboard, and a review.

| Phase | Contents | Done when |
| --- | --- | --- |
| **1. Foundation** | Result and report for both directions; the import and export tabs; choosing files and following references; originals byte by byte; `source`; the background thread and the limits. A very small part of JSON Schema, only objects and simple types, shows that it works both ways | A small schema goes in and out again. Its original is equal byte by byte. A missing file is named |
| **2. JSON Schema and versions** | Import, all drafts; matching of IDs; **Is now…**; affected mappings. At the end, the export of JSON Schema | Every row of "The difficult cases" has a test. The round trips of JSON Schema hold |
| **3. OpenAPI** | 3.1, then 3.0, then 2.0; parameters; interfaces | The interfaces of an example integration can be made from a file |
| **4. XSD** | All of its table | The two XSD files give the same as the UDM files made by hand, except for the known differences |
| **5. Export** | OpenAPI and XSD; the full round trips | The rule of section 10 holds for every test file and every example schema |

### What phase 1 has

| Part | State |
| --- | --- |
| Report, groups, one confirmation | The same code and the same component for import and export |
| Nothing missed | Each property has to be dealt with, otherwise it is reported. Tested with an invented keyword in every place |
| References | Files, circles, unsafe paths, addresses, two files with the same name |
| Originals | Written as bytes, before the schema. An existing file is never overwritten, not even after a question |
| `source`, and what a pattern means | In the format description. The checker warns about a missing original |
| Background and limits | Built, with **Stop**. A YAML file with 4,000 types can be imported and opened |
| JSON Schema | Only objects, simple types, dates, descriptions and references, in both directions. Everything else is "not understood" or blocking. Both tabs say so |

`yaml` as a format to write comes with the export of OpenAPI.

### What phase 2 has

| Part | State |
| --- | --- |
| Import of JSON Schema | Drafts 4, 6, 7, 2019-09 and 2020-12, with all lines of the tables and of section 4. One of several kinds can be chosen in the report |
| Export of JSON Schema | Everything in the table, as draft 2020-12 |
| Patterns | Both questions are kept apart. A pattern that is not certain is left out and reported |
| Newer versions | Matching of IDs, **Is now…**, the mappings that use something, one confirmation. Mappings stay on their version |
| **Compare with the original** | Built, read-only |

How it was tested:

- Every line of the tables, and every row of "The difficult cases", has a test.
- Random schemas are converted there and back, and an independent validator judges the same messages before and after. Where it disagrees, a significant note has to exist. The test suite has 600 schemas in each direction. A longer run had 10,000 in each direction.
- All example schemas go out and come back. The only differences are the ones that the reports name.

What it cannot do, and says so:

- Keep a definition that can be null itself. In UDM only a field can be null, so the fields that use it say it instead.
- Say that the entries of a list can be null. This is lost, M.
- Decide if two patterns mean the same. If their text is different, the comparison says that they are written in another way and can still mean the same. **To do later:** recognise the ones that certainly mean the same. This blocks nothing.

### What phase 2.1 has

References inside a file, with one resolver for all formats (`sources.ts`). A format only says where its references, names and addresses are.

| A reference | Draft 4 | 6, 7 | 2019-09 | 2020-12 |
| --- | --- | --- | --- | --- |
| Pointer: `#/$defs/Address`, `#/definitions/Address`, `#` | Yes | Yes | Yes | Yes |
| Name: `#address` | `"id": "#address"` | `"$id": "#address"` | `$anchor` | `$anchor`, `$dynamicAnchor` |
| Part of a file with its own address: `address.json` | `id` | `$id` | `$id` | `$id` |
| `$recursiveRef`, `$dynamicRef` | – | – | If it has one meaning | If it has one meaning |

- However a reference is written, the same thing becomes **one definition**. Nothing is copied, unless there are more rules beside the reference.
- In a part with its own address, `#` means the start of this part, its names are its own, and it can have its own draft.
- Beside a `$ref`, drafts 4 to 7 ignore everything, also a name or an address.
- Something that contains itself refers to itself. This also works with more rules beside the reference: the result is one more definition, which refers to itself, and the report says so.
- A relative address starts from the address that a file says it has. If no chosen file has the result as its address, the file beside it counts.
- A file that does not say its draft is asked about if it has names, or addresses inside.

Refused, with a reason: a reference that leads nowhere, a name or address that is there twice, an address that no chosen file has, a circle without an end, and `$dynamicRef` or `$recursiveRef` if several parts of the files define its name.

How it was tested: random schemas are written with pointers, names and addresses. All have to give exactly the same result, and the validator has to agree. A longer run had 6,000 schemas. For 1,500 schemas, the result was compared with the one before this phase: everything that could be converted before is the same.

### What phase 3 has

| Part | State |
| --- | --- |
| Versions | 2.0, 3.0 and 3.1, as JSON or YAML. Another version is refused with its number |
| Schemas | Read by the reader of JSON Schema, with the rules of the version. References use the resolver of phase 2.1, also between files |
| Operations | Offered before the schemas. Each gives one definition for path, query and headers, and one for each content. Something that is shared, such as a common error, is there once |
| Interfaces | Added in the same step, to a system that is there or to a new one. An interface with the same method and address stays as it is, and is not added again |
| Newer versions | As for JSON Schema. Only the schema changes, not the interfaces |

A definition that has no name in the file is called after its operation, such as "createOrder request", or "GET /orders query" if there is no `operationId`. If the next version of the file adds an `operationId`, the name is another one, and **Is now…** connects them.

How it was tested:

- One interface of the example integration was written as an OpenAPI file and imported. The result has the same name, method, address, messages, statuses and kinds of parts, and the fields of its request are the same. The checker finds no errors in the new schema.
- 300 random schemas each are read as 3.0 and as 3.1. The independent validator judges the same messages before and after. As 3.1, the result is also the same as from plain JSON Schema.
- The validator does not know 2.0. This version only has tests of single cases.
- A file with 1,000 operations and 1,000 schemas takes about half a second.

What it cannot do, and says so:

- Take over forms, uploaded files, cookies and other content that is not JSON or XML.
- Say that the content of a request can be left out.
- Say which value of a discriminator belongs to which alternative.
- Use the names and rules for XML (`xml`), also if the content is XML.

### What phase 4 has

| Part | State |
| --- | --- |
| XSD 1.0 | Everything in its table, in one or several files, with namespaces |
| XSD 1.1 | What is the same as in 1.0. Its new rules are reported as lost |
| `include`, `import` | With the resolver of phase 2.1. A file without a namespace gets the one of the file that includes it. For an address on the internet, the chosen file with this namespace is used |
| What can be taken over | The elements and types of the main file, and of the files that it includes. What they use from other namespaces comes with them |
| Reading XML | A strict reader of its own, in the background, with lines for the report |

- If an element and a type have the same name, the type becomes "Order type", also if only the type is taken over. So the names are the same in the next version.
- Almost every XSD needs the one confirmation, because UDM keeps neither the order of elements nor namespaces.

How it was tested:

- The two XSD files of the example give the same as the UDM files made by hand. The only differences are the IDs, the spelling of `positiveInteger`, and the `fixed` value that was left out by hand. The example messages fit the result.
- Random schemas get random messages, valid and not valid. `xmllint` judges them with the XSD, and a small judge in the tests with the UDM. Where they disagree, a significant note has to exist. The test suite has 250 schemas with 25 messages each. A longer run had 6,000 schemas. The one that disagreed is a flaw of `xmllint`: it accepts too many repetitions of a group.
- 1,500 damaged XML files are judged by the reader and by `xmllint`.

What it cannot do, and says so:

- `xs:redefine` and `xs:override` are refused.
- Types that take the place of another one with `xsi:type` are only known for abstract types.
- For a group that repeats as a whole, it is not kept which entries belong together.
- A pattern of a type that is made from another one with a pattern: only the first is kept.

### What phase 5 has

| Part | State |
| --- | --- |
| XSD 1.0 | Everything in the table of section 9. The namespace starts with the one of the original, and can be changed |
| OpenAPI 3.1 | Only the schemas, as JSON or YAML. The writer of JSON Schema is used, so both say the same |
| Patterns for XSD | Signs such as `\d` are written out, because they stand for more characters in XSD. What is not certain is left out and reported |
| The import of XSD | Fields now have the order of the file. Before, those of an `xs:choice` came last |

How it was tested:

- **XSD to UDM and back, with messages:** `xmllint` judges the same messages with the original and with the export. Where it disagrees, a significant note has to exist.
- **UDM to XSD, with messages:** every file has to be valid for `xmllint`, and it has to accept what the UDM accepts. Then the file is imported again and compared with the start.
- The test suite has 200 random schemas for each direction. A longer run had 4,000 for each.
- **OpenAPI:** the same with `@hyperjump/json-schema`, and with 300 random UDM schemas out and back.
- **Example schemas:** each object with a name is exported as XSD, and read again. The two example messages fit the XSD files made from the hand-made UDM files.
- **Patterns:** 1,000 random ones mean the same before and after. `xmllint` judges the single signs only, because it makes mistakes with some longer patterns: it says that `-` does not fit `[^a]*[^b]`.
- 4,000 types with 40,000 fields need 0.2 seconds as XSD, and 0.5 seconds as YAML.

What it cannot do, and says so:

- An XSD with several namespaces does not come back as one with several namespaces.
- A list directly in a list is refused for XSD, and so are field names that XML does not allow.
- A list with one entry at most looks like a single element in XML, and comes back as one.
- A list that can be left out, but needs two or more entries if it is there, is exported exactly. When it is read again, only "none or more" is kept.
- If it is not certain that allowed values fit the pattern of their type, the values are left out of an XSD.

The import and export should also be tried with real files. The project has no real JSON Schema or OpenAPI file, and only the two XSD files of the example. A few without confidential content would help.

**Not part of this:** running mappings, or making them automatically; moving mappings to a new version automatically; downloading or watching schemas; WSDL, RAML, Avro, Protobuf, GraphQL and databases; a publishing process; full OpenAPI files from an integration; changes to the application's layout.

## 14. Decisions

All seven were approved on 2026-12-25.

| | Decision |
| --- | --- |
| 1 | A UDM document can have a `source` with `format`, `main` and `others` ([section 5](#5-where-a-schema-came-from)) |
| 2 | The rules for alternatives, with what they block ([section 4](#4-rules-for-approximations)) |
| 3 | A `pattern` in UDM describes the whole value. How much it describes and its language are separate questions, and a pattern is never copied into a language where it means something else ([patterns](#patterns)). No new checks of patterns |
| 4 | Significant differences need one confirmation, for an import and for an export ([one confirmation](#one-confirmation)) |
| 5 | UDM files can have up to 25 MB. Nesting and all other sizes are limited too ([section 12](#12-large-files)) |
| 6 | The export of JSON Schema is at the end of phase 2 |
| 7 | `yaml` is added to the application, and `@hyperjump/json-schema` to the tests |

# Part 2: keeping the original

**Status:** the approach was approved on 2026-12-25, with clarifications, which are worked in. Phases A and B are built. Part 1 describes what is built, and stays valid for conversions between formats.

## 15. The new goal

An architect imports a schema, changes it here, and exports an updated schema **in the same format**. What was not changed stays as it was, also if UDM cannot express it.

| | Part 1, built | Part 2, built for JSON Schema files |
| --- | --- | --- |
| Export in the format of the original | Made from UDM. What the import lost is missing | The original, with the changes of the architect |
| Export in another format | Made from UDM | The same as today |
| The original | Kept as evidence | Also the base of the export. It is still never changed |

- UDM stays small. It gets no properties of XSD, JSON Schema or OpenAPI.
- An exported file contains nothing about BTG.
- Mappings refer to UDM only, as today.

## 16. Three ways to do it

| | A. Only store what UDM cannot say | B. Store the original as a structure, and write that | C. Both, with links |
| --- | --- | --- | --- |
| Idea | A list of extra properties per UDM ID. The export makes a new file and adds them | A tree of the file is stored, changed and written | Originals, links to UDM, and UDM for editing |
| References, inheritance, several files | Have to be described again in a format of our own. That would become a second UDM, for three formats | Kept | Kept |
| Something we do not know | Lost, or put in the wrong place | Kept, if the tree has it | Kept |
| Comments, order, spelling | Lost | Lost, unless the tree has all of it | Kept |
| Main risk | Every gap in our knowledge is a silent loss | Writing a tree again changes the file | The links have to be right |

**Approved: C. The export is the text of the original with small changes in it, not a structure that is written again.**

### The structure is only a tool

A structure is still needed, but only for a moment, in memory. It is never stored, and never written.

```text
original ──read──> structure with positions ──> who owns a fact, what refers to it
                                                        │
UDM − imported state = changes of the architect ──> planned changes
                                                        │
original text ──────────────────────────────> text with small changes ──> read again and checked
```

1. The original is read into a structure in which each part knows where it starts and ends in the text.
2. References are followed in this structure, never by searching for a text.
3. The planned changes are made at these positions. Two changes that overlap are a defect, and end the export.
4. The result is read again, and compared with the plan. [Section 22](#22-what-is-guaranteed) says what is checked.

**A text is never searched and replaced.** In a small example, `#/$defs/Qty` was there three times, but only one of them was a reference. The others were an allowed value and an unknown keyword.

- **What is not touched is safe by construction.** It is copied, not understood and written again.
- **The application works like this already**, for UDM, BMDL and integration files (`json.ts`).
- **An original never changes, so a place in it never moves.** A file and a pointer are a permanent address.

## 17. What is stored

```text
schemas/
  orders-1.1.udm.json          what mappings use, as today
  orders-1.1.source.json       new, optional
  originals/orders-1.1/        as today, never changed
    orders.xsd
    common/types.xsd
```

UDM gets one optional property, `source.links`, with the path of the companion file. Nothing else about a format is in UDM.

```json
"source": {
  "format": "xsd",
  "main": "originals/orders-1.1/orders.xsd",
  "others": ["originals/orders-1.1/common/types.xsd"],
  "links": "orders-1.1.source.json"
}
```

Compared with the other ways: links inside UDM would add something to every field. A companion file that is only found by its name would be lost when one of the two is renamed.

### The companion file

```json
{
  "sourceVersion": "0.1",
  "document": "udm_orders",
  "version": "1.1",
  "files": [
    { "path": "originals/orders-1.1/orders.xsd", "sha256": "9f2c…" },
    { "path": "originals/orders-1.1/common/types.xsd", "sha256": "41ab…" }
  ],
  "import": { "chosen": ["…"], "picked": {} },
  "imported": {
    "def_order": {
      "at": ["0#/nodes/3"],
      "was": { "name": "Order", "type": "object" },
      "fields": {
        "el_order_qty": {
          "at": ["0#/nodes/3/nodes/0/nodes/2"],
          "was": { "name": "Qty", "role": "element", "required": true, "type": { "builtin": "integer" } }
        }
      }
    }
  },
  "changes": [
    { "on": "el_order_price", "property": "fractionDigits", "was": 2, "value": 4 }
  ],
  "decisions": [
    { "on": "el_order_discount", "about": "0#/nodes/5", "rule": "digits-of-text", "choice": "take-out", "for": "c03e9a" }
  ]
}
```

| Part | Meaning | Changes after the import |
| --- | --- | --- |
| `sourceVersion` | The version of this file format. It is separate from the version of UDM. A higher one than the application knows is not used, and not changed | Never |
| `files` | Which files the links lead into. The checksum shows if one was changed | Never |
| `import` | What the architect chose, so that the import can be repeated | Never |
| `imported` | **The imported state:** the places of each UDM thing, and what UDM said about it directly after the import | Never |
| `changes` | Values of properties that UDM does not have. Empty until phase C, which proposes [another form](#what-is-stored) | When one is edited |
| `decisions` | How conflicts were decided | When one is decided |

Who owns a fact is not stored. It follows from the original, and is found again when it is needed.

### The imported state

An import already approximates and leaves things out. So **a difference between UDM and the original is not a change of the architect.** Only a difference between UDM now and the imported state is one.

| | Original | Imported state | UDM now | Change of the architect |
| --- | --- | --- | --- | --- |
| Text or number | `anyOf` of both | `any` | `any` | None. `anyOf` stays |
| Maximum | 100 | 100 | 80 | Yes |
| Digits after the point | 2 | Nothing: UDM cannot say it | Nothing | None. The rule stays |

- Changes are not recorded one after the other. They are this difference. So their order does not matter, nothing has to be replayed, and **a change in a text editor is found too**.
- A change that was undone by hand is no difference any more.

Three forms were measured, with 5,000 types and 50,000 fields:

| Form | Size | Packed | If a newer converter reads the file differently |
| --- | --- | --- | --- |
| One checksum per field | 8.3 MB | 1.0 MB | Only says **that** something is different. The old value is gone |
| A checksum per fact | 13.5 MB | 0.7 MB | Says which fact, but not the old value |
| **The facts themselves** | 14.9 MB | 0.6 MB | Says which fact, and what it was |

I now recommend the facts, not the checksum of the first version of this design. The reasons are that a converter can change (phase 5 changed how two things are read), that a [newer version](#a-newer-version) needs the old values, and that a person can read them. Only long descriptions are a checksum. For the example `source.xsd` it is 18 KB. The UDM file of the large example has 17 MB, so the pair doubles in size. This is the price. The table was measured with long pointers for every field. Fields inside their definition, as above, need less.

| Situation | What happens |
| --- | --- |
| Saving | An import writes originals, then the companion file, then UDM. A later change touches only one of the two files. So a failure in between never leaves links without a file |
| Undo and redo | A change to the companion file is a step like any other. An import stays one step |
| Files moved or renamed together | All paths are relative, so nothing changes |
| Copied to another project | The UDM file, the companion file and the folder with the originals belong together. **About this schema** names them |
| Companion file is missing or not readable | The schema and its mappings work as today. Only the updated original is not offered, and the reason is given |
| An original is missing or was changed | The same. The links would lead to wrong places, so they are not used |
| `document` or `version` do not fit | The same, and the checker warns |
| A UDM file from today, without `links` | Works as today. **Connect with the original** repeats the import and compares it, with the same questions as for a newer version. Nothing is connected by guessing |
| An older version of this application | Ignores `links`, and lists the companion file as an example message |

## 18. Links between UDM and the original

There is no one-to-one relation, so two things are kept apart:

- **A link** says which place a UDM field or definition was read from. It is stored.
- **An owner** says which place is responsible for one *fact*, such as the name, "required" or the maximum. It is not stored. The converter knows it while it reads: today it already marks each keyword that it has dealt with, for the report. It would also note for which fact.

An example. In JSON Schema, one field has four owners:

| Fact of the field `qty` | Owner |
| --- | --- |
| Name | The key in `properties` |
| Required | The list `required` of the object around it |
| Type, maximum | The shared type `Quantity`, which it refers to |
| Description | Beside the reference |

### The difficult relations

| Relation | Example | How it is linked |
| --- | --- | --- |
| Named definition | `$defs`, `xs:complexType` | One place, one UDM definition, however often it is used |
| Definition without a name | A type inside an element | Its place, inside the field that it belongs to |
| **One place, several UDM things** | A base type, group or attribute group whose fields are copied into each type | Each has a link to the same place. The place is **shared** |
| **Several places, one UDM thing** | `allOf`; the same element twice; alternatives that became one object | All places. Each fact has its own owners |
| In the source, not in UDM | Keys, conditions, unknown keywords, wildcards | No link is needed. They stay, because they are not touched. The report names them |
| In UDM, not in the source | A field that was added | No link. That is how it is recognised as new |

### Which place is changed

1. The fact is different from the [imported state](#the-imported-state). Otherwise nothing is touched.
2. **One owner, used once:** it is changed.
3. **One owner, one UDM definition that is used in several places:** it is changed. That is what the architect did in UDM as well, where the editor already says how many places use it. The report lists them.
4. **Several owners:** all of them that stand against the new value. If two `allOf` parts have a maximum of 50 and 80, and the new one is 100, both are changed.
5. **A shared place:** if all UDM things that come from it have the same change, it is changed, and the report lists them. Otherwise this is a [conflict](#20-changes-and-conflicts).
6. **A place that is also used by something that was not imported:** this is always a conflict, because UDM does not show it. An example is a type that `Invoice` uses too, although only `Order` was taken over. The places are listed, and the architect chooses.

### When the converter gets better

A newer version of the application can read the same file differently, as phase 5 did. The [imported state](#the-imported-state) is not made again then, so no unchanged field looks changed. Only a field that **was** changed, and that is also read differently now, is asked about.

## 19. Three kinds of information

| Kind | Where it is edited | Where it is stored |
| --- | --- | --- |
| **Common:** names, types, required, nullable, limits, descriptions, definitions | Schema Editor, as today | UDM |
| **Only in this format, editable** | Properties, in a section of its own | `changes` in the companion file |
| **Only in this format, for reading** | Shown in words, with the line in the original | Nowhere: it is in the original |

**What can be edited first.** Only properties that are one value at one place, that no other rule depends on, and that are common in practice:

| Format | Property | Shown as |
| --- | --- | --- |
| JSON Schema, OpenAPI | `multipleOf` | Multiple of |
| | `uniqueItems` | Entries have to be different |
| | `additionalProperties`, only if it is missing, `true` or `false` | Other fields are allowed |
| | `format` of a text, such as `email` or `uuid` | Format |
| OpenAPI | `readOnly`, `writeOnly` | Only in responses, only in requests |
| XSD | `totalDigits`, `fractionDigits` | Digits, digits after the point |

For reading at first: **the namespaces of an XSD**, in **About this schema**; keys and uniqueness, the order of elements, conditions, `not`, `patternProperties`, alternatives that UDM cannot say, inheritance, wildcards, discriminators, `x-` extensions, and everything that is not understood.

A property that has the same meaning in UDM is never in this list. So one fact is never edited in two places.

**These changes are treated like changes to UDM.** They have a value from the original, so they are compared in the same way, for conflicts, for shared places and for a newer version. If a field with "digits after the point" becomes a text, that is a conflict, whoever wrote the 2.

**Changing a namespace is a separate function, for later.** It touches the declaration, every prefix that stands for it, every import in other files, and paths in keys. It also makes every existing message invalid. In a test, changing only the declaration made the file invalid.

## 20. Changes and conflicts

| Outcome | Meaning | What the architect does |
| --- | --- | --- |
| **Preserved** | Not touched. Only counted | Nothing |
| **Updated** | The source was changed as wanted. Consequences are named | Nothing. A significant consequence needs the [one confirmation](#one-confirmation) |
| **Conflict** | The change and a rule of the source do not fit together | Decides |
| **Unsupported** | The format, or this application, cannot write the change into the source | Undoes it, or changes it. It is never left out of an export |

Neither side ever wins by itself. A conflict never prevents editing or saving. It only prevents the export of the updated original.

### What each change does

| Change | Updated | Conflict | Unsupported |
| --- | --- | --- | --- |
| **Rename a field** | The name. Also what names it and is understood: `required`, `dependentRequired`, `discriminator`, simple paths in `xs:key`, `xs:unique` and `xs:keyref` | A path or condition that is too complex; the new name fits another rule, such as `patternProperties`; a shared place | A name that XML does not allow |
| **Add a field** | After the field that it follows in UDM. Its position is named for XSD | Beside `xs:any`, or into an object whose alternatives UDM cannot say | A role that the format does not have |
| **Remove a field** | It and its entry in `required`. If other fields are allowed, the note says that messages can still have it | A key, condition or discriminator uses it; a shared place; the last option of a choice | |
| **Change the type** | The type, with the limits from UDM | A rule that only made sense for the old type: `multipleOf` for a text, `fractionDigits` for a date; a type that another one restricts | Object to attribute |
| **Required, nullable** | `required`, `minOccurs`, `use`; `null` as a type, `nullable`, `nillable` | "Required" for a field of merged alternatives | Null in OpenAPI 2.0, and for an attribute |
| **Limits, allowed values** | At all owners that stand against the new value | A shared place; a derived XSD type that is stricter or looser than allowed afterwards; a pattern whose meaning is not certain | |
| **Reusable definition** | Once, for all places | It is also used by a type that restricts it | |
| **Rename a definition** | All references in all files | Two definitions would have the same name | A name the format does not allow. For OpenAPI and XSD, another one can be given |
| **Give a definition a name** | It moves to the reusable ones **with everything in it**, also what UDM does not know. A reference takes its place | Something refers into it, and that cannot be followed | |
| **Move a field** | The Schema Editor cannot do this today. When it can: the text moves with everything in it | A rule at the old place names it | |
| **Edit a property of the format** | Its place | It does not fit the type any more | |
| **Undo a change by hand** | The value is the same as in the imported state again, so nothing is touched | | |

"Conflict" for a shared place always offers the same:

- **Change it for all.** All places that are affected are listed **before** this can be chosen, also those that were not imported. The UDM of the others is changed too, as one step.
- **Only here.** Offered only if it is safe, see below. The preview shows what is added or copied.
- **Cancel:** the change in UDM is taken back.

Nothing is restructured without this choice.

**When "Only here" is offered:**

| Case | Offered | How |
| --- | --- | --- |
| A stricter limit for one use of a JSON type | Yes | Beside the reference, or with `allOf` in older drafts. The shared type stays |
| A looser limit for one use of a JSON type | Only as a copy | Beside the reference it has no effect, as tested |
| A simple XSD type for one element or attribute | Yes, if the limit is stricter | A type inside the element, made from the shared one |
| A JSON type that contains itself | No | The copy leads back to the old type at the next level, as tested |
| A type with `$anchor`, `$id` or `$dynamicRef` inside | No | The name would be there twice, or lead somewhere else |
| The base type of an XSD extension | No, at first | A type with its own copy of the base is no longer made from it. `xsi:type` and substitution groups fail then, as tested, and messages from outside can use `xsi:type` |
| A group or attribute group | Yes, if it has no own keys or wildcards | Its content is written into this type |
| A value with a YAML anchor | No, at first | |

For a rule that no longer fits: **Take the rule out**, or **Undo my change**. For names in a key: **Update the rule** is done by itself only when the path is simple.

**Unknown keywords.** An `x-` keyword can contain the old name of a field, and nobody can know what it means. It stays as it is. The report says: "`x-index` contains the text `qty`, which was renamed. It was not changed."

### How a decision is recorded

- "Undo my change" is a normal change to UDM. There is nothing else to record.
- Every other decision is in `decisions`, with a checksum of the value that it was made for. If the field changes again, the question comes again.
- It is not asked at every export. **About this schema** lists the decisions, and each can be taken back.

### A newer version

Today, a newer version takes everything from the new file, except descriptions that the source lacks, and "sensitive". That would throw away changes that were made on purpose. So three states are compared, fact by fact:

- **Before:** the imported state of the version that is open.
- **Mine:** its UDM now, and its `changes`.
- **New:** what the import of the new file gives.

| Before → New | Before → Mine | Result |
| --- | --- | --- |
| Same | Same | Stays |
| Different | Same | New |
| Same | Different | **Mine**, and it is listed |
| Different | Different, but both the same | That value |
| Different | Different | **Conflict:** "The new file says 60, you had changed it to 80". The architect chooses |
| Gone | Different | **Conflict:** "The new file does not have this field any more, you had changed it" |
| Not there | A field that I added | Mine. If the new file has a field with this name too, it is a conflict |
| Same | A field that I removed | It stays removed, and is listed. If the new file changed it, it is a conflict |

- Everything without a conflict is merged by itself. The import waits until each conflict is decided.
- The facts of one field can also contradict each other after the merge, such as a new type and an old limit. So the rules for conflicts run once more over the result.
- The imported state of the new version is **what the new file says**, not the merged result. So changes that were kept are still changes.
- IDs are matched as today, without guessing. Decisions are not carried over, because their reason is in the old file.
- The new version is a new UDM file with its own companion file. **Mappings stay on their version** until an architect moves them.
- Without a companion file for the old version, it works as today, and the tab says that changes made by hand are not kept.

## 21. Two ways to export

```text
Export   (•) Updated original: XSD, 2 files
         ( ) Another format   [JSON Schema 2020-12 ▾]
```

| | **Updated original** | **Another format** |
| --- | --- | --- |
| Base | The text of the original | UDM |
| Contains | Everything, all files | What UDM can say, and what was chosen as the start |
| Version | The one of the original, such as draft 7 or OpenAPI 2.0 | The newest |
| Report | What was changed, conflicts, consequences | As today. **New:** also what the original has and UDM does not |
| In the file | No mark | "Generated from…" |
| Offered for | Schemas with an original | Every schema |

- **One never replaces the other.** If the updated original is not possible, it stays chosen, with the reason, and the button does not work. The other way is only taken if the architect chooses it.
- A schema without an original has only the second one, without the choice.
- The second list also has the format of the original, as "XSD, made new from UDM". It is for somebody who wants a simple file from one definition. Its text says that the original is not used.
- The files have different names: `orders.xsd` as in the original, and `orders-1.1.generated.xsd`.

```text
┌ Export: Orders 1.1 ──────────────────────────────────────────────┐
│ (•) Updated original: XSD, 2 files, 1 changed                    │
│ ( ) Another format                                               │
├──────────────────────────────────────────────────────────────────┤
│ orders.xsd                          [x] Only what changed        │
│   41 - <xs:element name="Qty" type="ord:Quantity"/>              │
│   41 + <xs:element name="Quantity" type="ord:Quantity"/>         │
│  226 - <xs:field xpath="ord:Qty"/>                               │
│  226 + <xs:field xpath="ord:Quantity"/>                          │
├──────────────────────────────────────────────────────────────────┤
│ 2 changes · 1 conflict · everything else is not touched          │
│ ▾ Conflict: 1                                                    │
│     Order / discount is a text now. The original allows only     │
│     2 digits after the point.                                    │
│     [Take the rule out]  [Undo my change]                        │
│ ▾ Updated: 2                                                     │
│     Order / Quantity was renamed. The rule "UniqueLine" too.     │
│ [Save a copy]   Decide 1 conflict first                          │
└──────────────────────────────────────────────────────────────────┘
```

**Several files.** One file is saved as today. Several are saved as one `.zip`, with the folders of the original, so that the references work. A small writer without compression is enough, and needs no library.

## 22. What is guaranteed

| | Guarantee |
| --- | --- |
| **Nothing was changed** | The files are the originals, byte for byte. They are copied |
| **Something was changed** | Outside of the planned places, the text is the same. Every planned place, and everything that is known to depend on it, is in the report |
| **Something cannot be established** | It is a conflict or unsupported, and nothing is exported before it is decided |

**What we do not say:** that the original and the result mean the same. A file that can be read, or that a validator accepts, is no proof of that. Two tests show it:

- After a rename, an `xs:unique` rule had no effect any more. The XSD was valid.
- `xmllint` accepted two XSDs that break a rule of the standard: two elements with one name but different types in one sequence, and a restriction that no longer fits its base.

Also not guaranteed: that the original was correct; that systems which use the schema can work with the result; that an unknown keyword still makes sense after a change; the spacing of new text.

### How an export is checked

Each export checks itself before it can be saved. Each step has another question:

| Step | Question | If the answer is no |
| --- | --- | --- |
| 1. **Untouched text** | Are all differences to the original inside the planned places? | Defect: refused |
| 2. **Changed declarations** | Read again: does each changed declaration say what was planned, and nothing else? Are all others equal, part by part? | Defect: refused |
| 3. **What depends on it** | Is each thing that refers to a changed declaration, or that has its name, understood? That means references, keys, conditions, discriminators, derived types and alternatives | Conflict |
| 4. **Rules of the format** | Is the result allowed? See below | Conflict, with the rule |
| 5. **UDM** | Imported again: is it the UDM of the architect, except for what was approximated from the start or decided? | Defect: refused |

**Dependencies are found by a list of known constructs.** For each format, the list says which parts can refer to a name, a type or a place. A construct that is not in the list, and that stands around or beside the change, counts as "not established". So an unknown rule is a question, not a silence. An unknown keyword that only contains the same word far away is a note.

**Rules of the format.** The browser has no validator for XSD. So the application checks what a change can break:

| Format | Checked in the application |
| --- | --- |
| All | References lead somewhere. Names are there only once. A default and allowed values fit their type |
| JSON Schema, OpenAPI | The keyword exists in this draft and has a value of the right kind. The path parameters of an operation are complete |
| XSD | A limit fits its type, and is not looser than the one of the base. Elements with the same name in one content have the same type. It is always clear which element of the schema a message element belongs to. A key that is referred to exists. A type is not left empty by a removed choice |

In the tests, `xmllint` and `@hyperjump/json-schema` are used in addition. If the application itself should have a complete validator later, that is a new library and a decision of its own.

The check costs about one more import. 5,000 types took 0.6 seconds.

## 23. Each format

### JSON Schema

| Part | In the updated original |
| --- | --- |
| All drafts | Kept. New rules are written in the way of the draft, such as `exclusiveMinimum` in draft 4 |
| `$ref`, `$defs`, anchors, recursion | Kept. After a rename, references by path are updated. Those by anchor need no change |
| `allOf` | Fields and limits can be changed at their owners |
| `oneOf`, `anyOf` that UDM can say | Fields can be changed. The structure is for reading at first |
| `oneOf`, `anyOf` that became one object | The same. A field that is in several alternatives is changed in all of them |
| `additionalProperties` as a schema, `patternProperties`, `if`, `not` | For reading. Checked for names of fields |
| Unknown keywords | Kept. Names in them are reported |
| Keywords beside `$ref` in drafts 4 to 7 | They have no effect, and stay so. A new limit goes into an `allOf` around the reference |

### OpenAPI

| Part | In the updated original |
| --- | --- |
| 2.0, 3.0, 3.1 | Each stays what it is |
| Paths, operations, security, servers, examples, extensions | Kept |
| Schemas in components, requests, responses and headers | Can be changed |
| Parameters | One UDM definition comes from several parameters. Name, required, type and limits can be changed. Adding one is for later |
| Shared parameters and responses | A shared place, see [section 18](#18-links-between-udm-and-the-original) |
| Content in JSON and in XML | Only the one that was read is linked. If the other has its own schema, the report says that it was not changed |
| YAML | Changed in place, except for the cases in [section 28](#28-where-a-small-change-is-safe) |
| **Interfaces of an integration** | They are a copy. A new address or method in the integration does **not** go into the export at first. The tab says so |

If parts of one OpenAPI file were imported as two schemas, each export contains only the changes of its own schema. The report names the other schema.

### XSD

| Part | In the updated original |
| --- | --- |
| Namespaces, prefixes, includes, imports | Kept. New references use the prefix that the file has for the namespace |
| Global and local elements, types with and without names | Can be changed |
| Order of elements | Kept. A new element comes after the one that it follows in UDM |
| Extension | A field is changed where it is declared. If that is the base type, it is a shared place |
| Restriction of a complex type | It repeats the fields of its base. **For reading at first:** both have to change together |
| Groups, attribute groups | Shared places |
| Choice | Fields can be changed. The structure is for reading at first |
| Keys and uniqueness | Simple paths are updated. Others are a conflict. This is needed for the first version, because a rename would otherwise switch a rule off without a message |
| Mixed content, wildcards, `xsi:type`, substitution | Kept, for reading |
| Changing a namespace | Not at first. A separate function, see [section 19](#19-three-kinds-of-information) |
| `xs:redefine`, `xs:override` | Cannot be imported today |

## 24. In the application

No new editor and no new kind of tab. What is added:

| Where | What |
| --- | --- |
| **About this schema** | "Imported from orders.xsd (XSD). 3 changes since then." The files that belong together, the decisions, and **Compare with the original** as today. For XSD, the namespaces, for reading |
| **Properties of a field or definition** | One more section, "In the original", closed at first, with the number of entries |
| **Tree** | A conflict has the sign that a warning has today, with the text in Properties |
| **Export** | The [two ways](#21-two-ways-to-export), and the report with the new groups |

```text
┌ Properties ──────────────────────────┐
│ Quantity                             │
│ Name       [Quantity              ]  │
│ Type       [integer             ▾]   │
│ Maximum    [100                   ]  │
│ ▾ In the original (JSON Schema)   3  │
│   Multiple of   [5                ]  │
│   Used by a condition      line 48   │
│   x-index                  line 31   │
│   Comes from "Line", which "Return"  │
│   uses too                           │
└──────────────────────────────────────┘
```

- An entry that cannot be edited is a text, not a grey field. Its line number opens the original.
- A value that differs from the original has "Original: 5" below it, with **Take back**.
- Without an original, the section is not there.
- Conflicts are looked for in the background after a change. Editing never waits for it.
- Everything works with the keyboard, and nothing is said only by a colour.

## 25. Tests of part 2

| Test | How it is judged |
| --- | --- |
| Export without a change, for every test file of all formats | Same bytes |
| **Random schema, one random change** | The self-check. And messages: an independent validator (`xmllint`, `@hyperjump/json-schema`) has to give the same answer with the original and the export, except where the change says otherwise |
| Each row of "What each change does", for each format | Expected text and expected report |
| **A change and its opposite** | Same bytes as the original |
| Rename a field that a key, a condition, a discriminator or an unknown keyword names | Updated, conflict or note. The duplicates from the experiment are still refused |
| Shared places: base type, group, `allOf`, a type that was not imported | The question comes, and both answers work |
| Recursion, several files, the same name in two namespaces | The right file changes, the others keep their bytes |
| An invented keyword in every place, with each change | It is still there |
| Damage: companion file missing, broken, or for another document; original changed by one byte | No updated original, with a reason. Everything else works |
| A converter that reads differently, simulated | No change that nobody made |
| What the import approximated, exported without touching it | The original rule is still there |
| The updated original is not possible | It is refused, and nothing else is made |
| Two elements with one name and different types; a restriction that no longer fits | Our own check finds it, because `xmllint` does not |
| Undo, redo, save, reopen; a change in a text editor | Same export |
| A newer version: each row of the table in section 20 | |
| UDM and BMDL files from today | Unchanged, same findings of the checker |
| Large files | 25 MB within the limit of 60 seconds, without blocking the window |

To check the self-check, some tests damage the result on purpose, and it has to notice.

## 26. Phases of part 2

| Phase | Contents | Done when |
| --- | --- | --- |
| **A. Foundation** | See below | See below |
| **B. JSON Schema** | Owners, changes in the text, shared places, conflicts, decisions, the check of an export | All rows of [section 20](#20-changes-and-conflicts) for JSON Schema. 1,000 random changes, and the validator disagrees only where the report says so |
| **C. In the original** | The section in Properties, the first editable properties, signs in the tree | Each property can be edited, taken back, undone, saved and exported. Both themes, and with the keyboard |
| **D. OpenAPI** | 2.0, 3.0, 3.1, YAML in place, parameters | As B. Paths, security and extensions are unchanged after every change |
| **E. XSD** | Changes in the text, keys, inheritance, several files, digits | As B, with `xmllint` and our own checks. The two example files with one change of each kind |
| **F. Versions and other formats** | The comparison of three states; what the original has is in the report for another format; all tests again | Each row of the version table. No mapping changes |
| **Later** | Changing a namespace | Needs a design of its own |

Each phase ends with a report and a review. B has the most risk. If its review shows that the approach does not work well enough, D and E are not started, and A is still useful.

### Phase A, the first checkpoint

It changes no text of a schema yet. So it cannot damage one, and it tests what everything else needs: the links and the imported state.

| Step | Contents | Accepted when |
| --- | --- | --- |
| **A1. Format** | `source.links`, the companion file with its own version, descriptions of both, checker warnings | The example files and all UDM and BMDL files from today give the same findings. A missing, broken or wrong companion file gives a warning, never an error in a mapping |
| **A2. Imported state and links** | The three converters say where each field and definition comes from. An import writes the companion file, in one step with the rest | **Every** field and definition of all test files and 1,000 random schemas has a place, and at this place the original has its name. Shared places are recognised |
| **A3. Finding changes** | UDM now against the imported state. **About this schema** says "3 changes since the import" and lists them | Directly after an import: no change, for every test file, also where the import approximated. Each kind of change in the editor and in a text editor is found. A change and its opposite: none |
| **A4. Schemas from today** | **Connect with the original** | The examples can be connected. What is not certain is asked |
| **A5. Updated original, without changes** | The two ways to export, several files as `.zip` | All files come back byte for byte. With changes, it is refused with "not possible yet", and nothing else is made |

Also in A: YAML files with merge keys (`<<`). Today, the import takes `<<` for the name of a field, and its content is not understood. It should be read as what it means, or refused.

**Not part of phase A:** changing text, owners of facts, conflicts, new properties, newer versions.

### Clarifications before phase B

Phase A was approved on 2026-12-25, with these additions.

| | Clarification |
| --- | --- |
| **Goal of phase B** | An export of a JSON Schema that keeps its source, with the changes that are supported. A new name, type, "required" or limit in UDM changes the declaration it came from. Unrelated keywords, references, spacing, and comments where a file can have them, stay. A change that is not supported, or that is in conflict, stays blocked, with a clear reason |
| **Order of fields** | The order in UDM has no meaning for an export into an XSD. The order of the original stays, until a function is designed for changing it. An `xs:sequence` is never changed because fields have another order in UDM |
| **Tests and other files** | Tests must not depend on files in the folder that do not belong to the project. The correction is separate from import and export |
| **More tests** | More tests of the links for OpenAPI, in the OpenAPI phase. Real schema files and other browsers are needed before the whole function counts as complete |
| **When to stop** | Before anything new in a canonical format, and before conflicts are decided in another way than described here |

### What phase A has

| Part | What it does | Where |
| --- | --- | --- |
| Companion file | Made, read and checked. A long description is a checksum | `companion.ts` |
| Links | All three converters note the places while they read | `jsonRead.ts`, `openapi.ts`, `xsdRead.ts` |
| Changes | UDM now against the imported state, with the comparison that newer versions use. An ID that is still there is the same thing | `changesSince` in `companion.ts` |
| Connect | The import tab, with other words | `connectedSchema` in `create.ts`, `ImportView.vue` |
| Export | Two ways, and a `.zip` for several files | `ExportView.vue`, `zip.ts` |
| Checksums | SHA-256, written here, because the one of the browser is not there on every page | `sha256.ts` |
| Merge keys | Read as what they stand for. `"<<"` in quotes is still a name | `read.ts` |

**Decided while building:**

- **An original is read again as bytes for an export.** The application only keeps the text of a file in the folder, and a text does not say in which encoding it was written.
- **"Sensitive" is a change that does not concern the original**, because no other format has it. It is listed as "only in UDM", and does not prevent the export.
- **The order of fields is not a change.** UDM says nothing about it.
- **Another version number in Properties goes into the companion file too**, as one step. In a text editor it does not, and the checker warns.
- **A companion file that is there is never overwritten**, because it can be from a newer application. A new one gets another name.
- **A type of XSD itself has no place**, such as `xs:positiveInteger`. It is in no file.
- **After an import of a newer version, a description that was kept counts as a change.** The new file does not say it.
- **An example or another schema without an original can be connected too.** The architect chooses the file, and it is kept from then on.

**How it was tested**

| Test | Result |
| --- | --- |
| All sample files, both examples, 1,000 random JSON Schemas and 1,000 random XSDs | Every field and definition has a place, the place is there and has its name, and nothing counts as changed after the import |
| Each kind of change in the editor, and the opposite | Found, and gone again |
| Changes in a text editor, also other IDs and another order | Found, or rightly no change |
| Companion file missing, broken, newer, for another schema, and 2,000 random damages | A reason, no failure, and the schema works |
| Export after an import, after saving, and after reading the folder again, also UTF-16 with a mark at the start | Same bytes. Another program reads the `.zip` |
| 5,000 types with 50,000 fields | Compared in less than 3 seconds |

**Limits**

- The random OpenAPI files of the other tests are not used here. OpenAPI is tested with the sample and with small files.
- Not tested with real files of a project, in Firefox or Safari, or with a real folder on a disk.
- A field that was removed and added again with the same name counts as the same field.

### What phase B has

**Built:** changes in UDM are written into the original JSON Schema, as JSON or YAML. What cannot be written safely is refused with its reason, or decided by the architect. Approved on 2026-12-26, after a [last check](#the-last-check-of-phase-b).

| Part | What it does | Where |
| --- | --- | --- |
| Changes in the text | Small changes at exact places. The rest of the text is not touched | `jsonText.ts`, `yamlText.ts` |
| Who owns a fact | Noted by the import while it reads. Not stored | `jsonRead.ts` |
| What else depends on it | Everything that says something about a value: conditions, alternatives, other users, references | `jsonReach.ts` |
| Plan | Each change becomes a change in the original, or gets a reason. The same plan for JSON and YAML | `jsonUpdate.ts` |
| Meaning of what is around it | Whether alternatives and conditions still mean the same for everything else | `jsonEffects.ts` |
| What only the original says | Whether all of it is still there | `jsonKept.ts` |
| Decisions | What can be decided, and what it does to UDM | `decide.ts` |
| Steps and checks | A copy for one use, the plan, the result, all checks, and trying out the decisions | `update.ts` |
| Export tab | Conflict, Not possible, Updated, the decisions with their consequences | `ExportView.vue`, `DecisionList.vue` |

**What can be written**

| Change | What happens |
| --- | --- |
| Rename a field | Its name, and `required`, `dependentRequired`, `dependentSchemas`, conditions and references that name it |
| Add, remove a field | With everything in it. A new one comes after the field that it follows in UDM |
| Type, required, null, limits, allowed values, description, default | At the place that says it. If several say it, at all that stand against the new value |
| A limit for one use of a definition | Beside the reference, or with `allOf` in drafts 4 to 7. If the result is imported again, this field gets a type of its own with all limits. The report says so |
| Rename, add, remove a definition | With all references, in all files |
| Give a definition a name | It moves to the reusable ones, with everything that UDM does not know |
| A change inside of `oneOf` or `anyOf` | Only if the next table allows it |

**Alternatives and conditions**

| Case | Outcome |
| --- | --- |
| Only a name, a description or a default changes | Written |
| No message can fit two alternatives, before **and** after. Shown by a field with other values, other types, other limits, or a field that one requires and the other forbids | Written |
| The same change in all alternatives | Written |
| Anything else in `oneOf` | **Conflict.** It cannot be shown that other messages are not concerned. There is no note any more that asks the architect to check it |
| An alternative of `anyOf` gets less strict | Written, because messages of the others still fit. But not if it loses a name that it requires |
| `if`, `not`, `contains` or `propertyNames` depends on what changes, also behind a reference | Conflict |

What cannot be shown counts as not certain. So there are conflicts that are none, for example if two patterns exclude each other.

**Decisions**

| Decision | When it is offered | What it does |
| --- | --- | --- |
| **Take the rule out** | A rule of the original only makes sense for the old type, or a list of dependent names contains the field | Only this rule goes. It is named with its value |
| **Change it for everything** | A shared place | The other fields change in UDM too, in the same step. Users that were not imported are named |
| **A copy for this use** | A shared place, with one reference that only this use has | The reference is replaced by a copy. Not if the type contains itself, or has an address, an anchor or relative references of its own |
| **Undo this change** | If exactly this change can be taken back | An ordinary change in UDM. Nothing is recorded |

- **Tried before it is offered.** Each one is carried out with only this change, with all checks of an export. If that fails, it is not offered. If another question follows, it says so.
- **Shown before it happens:** what goes, what changes in UDM too, and the lines of the original. Then **Apply** or **Cancel**.
- **Recorded** in `decisions` of the companion file, with a checksum of the field. If the field changes again, the decision does not count any more, and the question comes again.
- **Listed** in "About this schema" and in the report. Each can be taken back there. Taking back a decision does not take back the fields that have followed; undo does both.
- "Export without this change" is not offered. A refused change stays blocked.

**YAML**

- Comments, quotes, the way of writing, anchors and aliases stay.
- One text can stand for several fields: an anchor with aliases, or `<<`. It is only changed if all of these fields have the same change. If not, it is a conflict with the name of the anchor.
- What would lose a comment, or take away an anchor that something else uses, is a conflict.

**What is not possible, and why**

*Unsupported by design.* UDM or JSON Schema cannot say it, or nobody can know what is meant. More work on the application would not change this.

| Case | Why |
| --- | --- |
| Which fields belong together ("one of several") | Several ways of writing it are right, and the original can have rules around it |
| A definition loses its name | Its places would each need a copy, which nobody has asked for |
| Another type for a field that differs between alternatives | UDM does not say which alternative is meant |
| A name that the application made from the place of a definition | The original has no name there |
| `float`, attributes | JSON Schema has neither |

*Not implemented yet.* It could be done, and is refused until then.

| Case | What is missing |
| --- | --- |
| Giving a name to something that is not in the main file | Where the definition goes, and the references between the files |
| A field moves to another object | The Schema Editor cannot do this either. A change like this from a text editor is refused |
| Writing into OpenAPI and XSD | The next phases |

*Blocked to be safe.* The change can be harmless, but the application cannot show it. It is a conflict, with "undo" and, where one works, another decision.

| Case | What is not certain |
| --- | --- |
| A change inside of `oneOf`, and `anyOf` that gets stricter | Whether another alternative fits now, or does not fit any more. Two patterns that exclude each other are not recognised, for example |
| `if`, `not`, `contains` or `propertyNames` depends on it | What the rule means afterwards |
| A name fits `patternProperties`, or there is a rule for names | Which rule is meant for the field |
| An anchor of a YAML file whose places have different changes | Which of the places should change |
| Comments of a YAML file would be lost | Whether they are still needed |

A result that contradicts itself, such as a minimum above the maximum, is a conflict too. That is not caution: such a file could not be used.

**Checks before a file can be saved**

1. Outside of the planned places, each file is letter for letter the same.
2. Each file says exactly what was planned, and every reference still leads somewhere.
3. **Everything that only the original says is still there:** `unevaluatedProperties`, conditions, extensions, remarks, addresses and so on. The original and the result are compared with each other, without UDM. The report says how many were compared.
4. Alternatives and conditions still mean the same for everything else.
5. Imported again, it is the UDM of the architect.

This is not a proof that both files mean the same. It shows that what is listed was changed, and that the checks found nothing else.

**Decided while building**

- **All or nothing.** If one change is refused, no file is made. The report says which ones are no problem.
- **`x-` keywords and examples are never changed.** The report says if one contains the old name.
- **UTF-16 stays UTF-16.** The design said that a changed file becomes UTF-8. That was not necessary.
- **A file that a newer application reads in another way than the import did is refused.** It has to be connected again.
- **No format was changed.** `decisions` was already in the companion file, and empty.

**How it was tested**

| Test | Result |
| --- | --- |
| One test for each kind of change, against the exact text that is expected | Only the expected signs are different |
| A schema full of keywords that UDM does not have, with 12 kinds of changes | The result is the original with only this change |
| Each of these keywords taken away on purpose | Noticed |
| 1,200 random changes in each run, a quarter of them in YAML. Each part of most schemas has a remark with a number. Offered decisions are taken | An independent validator gives the same answer for messages that have nothing to do with the change. No remark and no comment is lost |
| 5,000 random plans for the text of YAML files | The file says what was planned |
| 1,500 random pairs of alternatives that could exclude each other | The validator finds no message that fits two that are said to exclude each other |
| The schema of the Language Server Protocol, the 13 definitions of it that UDM can say | Every change is written, or has a reason. A field of it is used by a definition that was not imported, so it asks |
| In the browser: decide, save, open again, take back, undo, only with the keyboard | Works |
| 100 changes in 2,000 types | About 2 seconds, 3 for YAML. With five conflicts about 10, because every decision is tried |

**What the tests found:** a field inside of a list of objects was connected with the wrong place, so changing its type was refused. That was in the first part of phase B already, and is repaired.

#### The last check of phase B

**A real folder.** Chromium 159 in its own window, with the folder dialog of the system and the permission questions of the browser. Three files that refer to each other: JSON, JSON on one line, and YAML with comments and an anchor.

| Step | Result |
| --- | --- |
| Open a folder, import a folder with a schema and its two dependencies | Works. Nothing is on the disk before **Save** |
| Save | UDM, companion file and three originals. The originals are the same byte for byte |
| Close the browser, open it, **Reopen** the folder | No changes since the import, no findings |
| Rename fields in all three files, a new limit, a description, "required" | Written into the three files. Only these places are different |
| Two conflicts: a text with `multipleOf`, and a YAML anchor | Both stop the export. One is decided, one is undone |
| Save, close, choose the folder again, export again | The decision is there. The export is the same byte for byte |
| Afterwards | Originals, the files that do not belong to the application, and the folder of the import are unchanged. No file came or went |
| The exported files with another validator, 11 messages before and after | Different answers only for what was changed on purpose: the type of a field and "required". `unevaluatedProperties`, `oneOf`, patterns and limits still count |

This check is not part of the automatic tests, because it needs a desktop.

**What it found, and what is repaired.** No export was wrong for a message, but the report was not complete:

- **"No problem" was said too early.** Some checks need a result, and there is none while something else is a conflict. So a second conflict only came after the first was decided. Now the changes without a conflict are carried out by themselves, with all checks. If that is not possible, the report says "Not certain yet".
- **Too many changes got the blame** for a conflict in a YAML file or inside of `oneOf`. Now it is the nearest one.

- **A remark could go without a word.** A field cannot be null any more, and `{"type": "null", "x-why": "…"}` was an alternative of its own. It goes, which is right, but the report did not name `x-why`. Now it does, and the check of the result asks for it.
- **A right result was refused as a defect.** An object that can be null, and has `anyOf`, got a name. The check compared the wrong two alternatives.

The last two were found by many more random changes than in the normal run. With the repaired version, 16,800 more changes with other seeds gave no wrong answer.

All have tests. The random test also checks that everything called "no problem" can be written.

**The schema of the Language Server Protocol.** 13 of its 27 definitions can be imported. The other 14 have only two causes:

| Cause | Concerns | Kind |
| --- | --- | --- |
| `Type` has 11 alternatives. Its field `value` is a text, a number, a boolean or an object, depending on `kind` | `Type`, and the 13 definitions that use it | **Does not fit UDM:** a field has one type. `any` in its place would hide this, so it is not taken |
| `params` is one `Type` or a list of them | 3 of these 14: `Request`, `Notification`, `MetaModel` | **Left out on purpose:** the architect chooses one of the two. This works today |

- **Missing in the converter:** for `params`, the report offers a choice. For `value` it does not, because the choice is inside of alternatives. It could.
- **Defects:** none.
- With a simple `value`, 24 definitions can be imported. With both causes away, all 27.

**Does this matter for schemas of a company?** Mostly not. This one describes a programming language, where "a type is one of 11 things" is the main idea. Two things were looked at:

*20 patterns that are common in messages.* Without a problem: header and body with `allOf`, payment by kind, optional and null values, extension points, trees, conditions, lists. Blocked:

| Pattern | Kind | How much it matters |
| --- | --- | --- |
| An object that only has free names, such as labels | Does not fit UDM | **The most likely one.** Common for attributes and translations |
| One object or a list of them; a text or an object | Left out on purpose, with a choice | Sometimes, in older interfaces |
| A field whose kind depends on another one | Does not fit UDM. A choice is missing | Seldom |
| `"$schema": "http://json-schema.org/schema#"`, without a version | **Missing in the converter.** It could ask for the version, as it does without `$schema` | Older files. Easy to add |

*141 different real schemas on this computer*, from installed programs. Most are for settings, not for messages, so this is no measure for companies.

| | As they are | If those without a version are read as draft 7 |
| --- | --- | --- |
| Can be imported completely | 37 | 90 |
| In parts | 38 | 38 |
| Not at all | 66 | 13 |

The causes of the rest: free names (36 files), several kinds (35, of them 28 with a choice), files that are not there (7). None of the 141 made the application fail. Real schemas from integrations are still missing.

**Limits**

- The messages of the random test do not contain the changed field, except for changes that must not matter. So it finds damage around a change. The change itself is checked by the import and by the tests with exact texts.
- The random schemas are one file of draft 2020-12. Other drafts and several files have tests of their own, but only a few.
- There is one real JSON Schema in the tests, and it is not from an integration. The [open risks](#29-open-risks) ask for a few real ones. Phase B was approved without them.
- Trying out decisions stops after 10 seconds. The report says so.

### Phase C, the design

**Step C1 is built**, see [what it has](./PLAN_7_DESIGN.md#1-phase-c-part-1-for-reading). Steps C2 and C3 are not. This design is older than the newest parts of UDM: `uniqueItems`, `format` and most cases of `multipleOf` are in UDM now. The [newer assessment](./PLAN_7_DESIGN.md#2-phase-c-part-2-which-of-it-can-be-changed) says what is left. C2 waits for a decision, because the companion file gets something new. UDM and BMDL do not change.

**The goal.** Properties shows what the original says about a field and UDM cannot. The few values that are safe can be changed there. They go the same way as a change in UDM: planned, checked, a conflict if a rule stands against them. There is no second way to write a file.

#### What is shown

One more section in **Properties**, closed at first, only for a schema with a connected original.

```text
┌ Properties ──────────────────────────┐
│ weight                               │
│ Type       [decimal             ▾]   │
│ ▾ In the original (JSON Schema)   4  │
│   Multiple of   [0.01             ]  │
│     Original: 0.001     Take back    │
│   x-unit        "KGM"       line 12  │
│   Condition     uses it     line 30  │
│   Other rule    not         line 12  │
└──────────────────────────────────────┘
```

| Kind | Shown as |
| --- | --- |
| Can be changed | A field like the others. If it is different: the value of the original, and **Take back** |
| For reading | A text with the line. The line opens the original |
| Belongs to a reusable definition | A text with a link to the definition. It is changed there, as limits are today. Its page says how many places use it |
| Could be changed, but not here | A text with the reason, such as "two places of the original say this" |

#### What can be changed

| Property | Shown as | Only if |
| --- | --- | --- |
| `multipleOf` | Multiple of | The type is a number. The value is above 0 |
| `uniqueItems` | Entries have to be different | It is a list |
| `format` | Format | The type is a text. `date`, `time` and `date-time` are types in UDM, so they are changed there |
| `additionalProperties`: missing, `true` or `false` | Other fields are allowed | One place describes the object. With `allOf`, "no" would also forbid the fields of the other parts |

Everything else is for reading, also `x-` keywords. For OpenAPI and XSD, the section is for reading until their phases.

#### What is stored

The format has a list `changes`, but it was never said what an entry means. The [first idea](#the-companion-file) (`on`, `property`, `was`, `value`) is not enough. A trial import showed why:

| Problem | Example |
| --- | --- |
| Entries of a list have no ID in UDM | `tags` is a list of texts with `format: email`. There is nothing that `on` could name |
| A definition without a name can go and come back with another ID | A field gets its first limit |
| One field can have the rule at two places | `allOf` with `multipleOf` 2 and 3 |

So an entry names the exact place in the original. That is safe, because the originals never change, and their checksum shows it if they do.

```json
"changes": [
  { "on": "el_shipment_weight", "at": "0#/$defs/Shipment/properties/weight/multipleOf", "value": 0.01 },
  { "on": "el_shipment_tags", "at": "0#/$defs/Shipment/properties/tags/items/format" }
]
```

| Part | Meaning |
| --- | --- |
| `at` | The place of the rule: file, "#" and pointer, as in `imported`. If the original has nothing there, the rule is new |
| `value` | What it says now. **Without `value`, the rule is taken out** |
| `on` | The field or definition in UDM that it is shown at. If it is removed, the entry does not count. If it comes back with undo, it counts again |

- **No `was`.** The original says it. Two places for one fact could contradict each other.
- One entry for each place. If the value is the same as in the original again, the entry goes.
- Each edit is one step, with undo and **Save**, like a decision today.
- What an application does not understand in the list is kept, and **stops the export** with a reason. A change must not be left out without a word.

**Version 0.2.** The application of today does not look at `changes`. It would export the file without them and say nothing. So a companion file with entries gets `sourceVersion` 0.2. Older applications then refuse it, as the format says. Files without entries stay 0.1. The checker has to know both versions; this is one line in the checker and a test.

#### Together with decisions and conflicts

| Case | What happens |
| --- | --- |
| `multipleOf` was changed, then the type becomes a text | The same conflict as today. **Take it out** or **Undo** |
| The rule is taken out in Properties, then the type becomes a text | No conflict. There is no rule any more |
| The rule was taken out by a decision | Properties shows "taken out by a decision", with **Take back**. It is not in both lists |
| The place is also used by something that was not imported, or by a YAML anchor | Conflict, with the same ways out as in phase B |
| It is inside of `oneOf`, `anyOf` or a condition | The same check as in phase B. If it is not certain, it is a conflict |
| A new version of the schema | Phase F. Until then, the comparison lists the entries as "not carried over" |

**The checks of an export** stay all five. One is new: at each place of an entry, the result says exactly its value. The third check (what only the original says) allows only these places to be different.

#### Steps

| Step | Contents | Needs a decision |
| --- | --- | --- |
| **C1. For reading** | The section, with the lines and links. Asked in the background for the selected field, so that large schemas stay fast | No |
| **C2. Changing** | `changes`, the four properties, undo, save, export, the report | **Yes, 1 to 3** |
| **C3. Signs** | A field with a conflict has a sign in the tree, not only by its colour. Looked for when nothing was changed for a moment, and never while typing | No |

**Done when:** each property can be changed, taken back, undone, saved, opened again and exported, for JSON and YAML; the random test changes them too, with the independent validator; an entry that is not understood, or has a wrong place, stops the export and nothing else; both themes, only with the keyboard, and in a real folder.

**Not in phase C:** changing `x-` keywords, conditions, `not`, `patternProperties` or alternatives; a limit of this kind for only one use of a definition; what is [missing in the import](#the-last-check-of-phase-b).

#### To decide

| | Question | My recommendation |
| --- | --- | --- |
| 1 | An entry is `on`, `at` and `value`, and without `value` the rule is taken out | Yes |
| 2 | A companion file with entries has the version 0.2, and the checker knows it | Yes. The other way would be 0.1, with the risk that an older application leaves out changes without a word |
| 3 | A property of a reusable definition is only changed at the definition | Yes, as for limits today |

**Not part of part 2:** a full editor for XSD or OpenAPI; changing inheritance, choices or keys here; interfaces of an integration in an OpenAPI export; merging changes of several schemas into one original; downloads; checking whether a change breaks other systems.

## 27. Decisions for part 2

| | Decision | State |
| --- | --- | --- |
| 1 | The text of the original is changed in small places. A structure is only made in memory | **Approved** |
| 2 | A companion file `*.source.json` with its own version, and one small reference in UDM | **Approved.** The name `source.links` and the contents in [section 17](#17-what-is-stored) are my proposal |
| 3 | The imported state is stored | **Approved.** As the facts, not as checksums: **approved** |
| 4 | An export that cannot be shown to be safe is refused. No claim that both files mean the same | **Approved** |
| 5 | Shared places: for all, only here if it is safe, or cancel | **Approved.** The table of what is safe is my proposal |
| 6 | Newer versions compare three states. Mappings stay | **Approved** |
| 7 | First editable properties: those of JSON Schema and OpenAPI, and digits for XSD. Namespaces are only shown | **Approved** |
| 8 | Two ways to export, and never one instead of the other | **Approved** |
| 9 | Several files are saved as one `.zip`, with a small writer of our own | **Approved** |
| 10 | Interfaces of an integration are not written into an OpenAPI export at first | **Approved** |
| 11 | Merge keys in YAML are read as what they mean. This changes today's import | **Approved** |
| 12 | Phase A as described, with its five steps | **Approved** |

## 28. Where a small change is safe

Tested outside of the project, with small programs for the changes. Each result was read again and compared with what the change should do.

| Format | Random changes | Right | Wrong | Refused |
| --- | --- | --- | --- | --- |
| JSON, four ways of writing it (one line, spaces, tabs with Windows line ends, unusual spaces) | 17,807 | 17,807 | 0 | 0 |
| YAML, with comments, inline and in blocks, three kinds of quotes, both line ends | 11,331 | 10,682 | 0 | 649 |
| XSD: the two examples and random ones, both line ends | 8,999 | 8,999 | 0 | 0 |

- JSON was changed with the functions that the application already has. Replacing one entry of a list is missing there, and has to be added.
- Of the 649 for YAML, 634 were the last entry of a block, which the small program did not try. In the other 15, the program made a wrong text, and **reading it again found all of them.** This is why the check is part of every export.
- This shows that text can be changed safely. It does not show that the right place is chosen. That is what phase B has to prove.
- Copies of shared types, keys, limits and changed bases were tried one by one, with `xmllint` and `@hyperjump/json-schema`.
- **Not tried yet, only thought through:** definitions that move, references across several files, prefixes with two meanings, and changed encodings.

### Safe

| Construct | Note |
| --- | --- |
| Nested objects and lists, any depth and spacing | |
| Long numbers, unusual spellings, signs written as `\u…` | Not touched, because they are not read and written again |
| References by path, also in other files | Found in the structure. Names with `/`, `~` or spaces are written in the way of the format |
| XSD attributes over several lines, with both kinds of quotes | |
| `<xs:element …/>` that needs content | It is opened, and keeps its attributes |
| Comments beside a value | Stay. A comment above something that is removed stays too, and can be misleading. The preview shows it |

### Safe only with more work

| Construct | What is needed |
| --- | --- |
| YAML: the last entry of a block is removed | The empty block becomes `{}` or `[]` |
| YAML: a block is replaced by a single value, or a key has no value | The line has to be made new |
| YAML: folded or literal text | Becomes a text in quotes if it is changed |
| XSD: a prefix | The same namespace can have another prefix in each file, and a prefix can mean something else further inside. The one that is valid at this place is used. If there is none, it is a conflict |
| XSD: the type of an element is replaced by one inside it | The attribute goes and the content comes, as one change |
| A definition gets a name and moves | References that lead into it, or from it to somewhere near, have to be corrected |
| A file without a namespace that others include | It takes the namespace of each file that includes it, so it is a shared place |

### Not possible as a small change, or not safe

| Construct | Why | What happens |
| --- | --- | --- |
| YAML anchor or alias at the changed place | One text stands for several places | Conflict: for all, or cancel |
| YAML merge key (`<<`) at the changed place | The value comes from somewhere else | Unsupported at first |
| YAML with several documents | Not read today | Refused at the import, as today |
| References that depend on the way (`$dynamicRef`, `$recursiveRef`) | The target is not fixed | Refused at the import, as today |
| `$id` or `$anchor` is changed or copied | Others can use it from outside | Unsupported |
| The base type is changed for one derived type only | It would no longer be its base | Not offered |
| A complex type that restricts another one | Both have to change together, and `xmllint` does not find mistakes | Unsupported at first |
| A new optional element beside `xs:any` | It is no longer clear what an element belongs to. The XSD is invalid | Conflict |
| Two elements with one name, and only one gets another type | Forbidden by XSD | Conflict: both, or cancel |
| Paths in keys with `//`, `*` or alternatives (`\|`) | It is not certain which elements are meant | Conflict |
| XSD with entities of its own (`<!ENTITY`) | What is read is not what is in the text | Refused at the import, as today |
| Text in another encoding | New signs may not exist in it | UTF-8 and UTF-16 stay what they are, for JSON. Others only exist in XSD: the file becomes UTF-8, and its first line is corrected |
| `x-` keywords and texts that contain a name | Nobody can know what is meant | Not touched, with a note |
| Changes in alternatives that became one object | UDM no longer knows which alternative is meant | Fields that are the same in all: updated. Otherwise unsupported |

## 29. Open risks

| Risk | What it means | What we do |
| --- | --- | --- |
| **A dependency that we do not know** | A rule could lose its effect without a message, like the `xs:unique` in the test | A list of known constructs per format; everything else near a change is a question; tests with messages. The risk gets smaller, not zero |
| **Too many questions** | If too much counts as "not established", architects confirm without reading | Measured in phase B with real files. If a normal rename asks more than it should, the list is improved before OpenAPI starts |
| **No complete XSD validator in the application** | Some invalid files could be exported | Our own checks for what a change can break, and `xmllint` in the tests, which misses things too |
| **No real files** | The project has two real XSDs, and no real JSON Schema or OpenAPI file. The random ones only contain what we thought of | A few real files are still needed. Phase B was approved without them, after 141 schemas of installed programs were tried |
| **Links that are wrong** | The right change would be made at the wrong place | Phase A tests each link. The check of an export would find it as well |
| **The companion file is large** | For very large schemas about as large as UDM. A pair of 5,000 types needs about 32 MB | Read only when needed. Its limit is that of UDM, 25 MB |
| **Merging a change in Git** | Two people change the same schema: UDM can be merged, but `decisions` can be left over | A decision only counts for the value that it was made for |
