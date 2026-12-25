# Import and export of schemas: design

**Status:** approved on 2026-12-25, with two adjustments, which are worked in: [patterns](#patterns) and [confirmations](#one-confirmation). All phases are built, see [what phase 2 has](#what-phase-2-has), [what phase 2.1 has](#what-phase-21-has), [what phase 3 has](#what-phase-3-has), [what phase 4 has](#what-phase-4-has) and [what phase 5 has](#what-phase-5-has).

**Contents:** [1 Agreed](#1-what-is-agreed) · [2 Conversion result](#2-the-result-of-a-conversion) · [3 Import](#3-the-import-step-by-step) · [4 Approximations](#4-rules-for-approximations) · [5 Origin](#5-where-a-schema-came-from) · [6 Originals](#6-keeping-the-originals) · [7 Newer versions](#7-newer-versions-and-stable-ids) · [8 Import tables](#8-what-each-format-becomes) · [9 Export](#9-export) · [10 Tests](#10-tests) · [11 References and safety](#11-references-and-safety) · [12 Large files](#12-large-files) · [13 Phases](#13-phases) · [14 Decisions](#14-decisions)

## 1. What is agreed

- UDM is the only schema format inside the application. Mappings refer to UDM, never to an original.
- JSON Schema, OpenAPI and XSD are supported **in both directions**. Both are core functions.
- The goal is a representation that can be trusted for mapping. It is not a perfect conversion between all formats.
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

It is a box in the tab, not a dialog. It covers all significant notes together. When the report changes, for example after another choice, it is empty again.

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
- It is **not** the original contract. What an import lost cannot come back, so it is not equal to the original, even without a single note.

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
