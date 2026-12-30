# RFC: UDM and BMDL, formats for describing data mappings

| | |
| --- | --- |
| **Status** | Draft, open for comments |
| **Date** | 2026-12-30 |
| **Author** | Radoslaw Przewuski |
| **Covers** | UDM 0.1 and 0.2, BMDL 0.1 and 0.2 |
| **JSON Schemas** | [UDM 0.2](./schemas/udm-0.2.schema.json), [BMDL 0.2](./schemas/bmdl-0.2.schema.json) |
| **Reference checker** | [check-core.mjs](./bmdl-draft/check-core.mjs) |
| **Decisions needed** | [Section 11](#11-decisions-and-open-questions) |

## Abstract

This document proposes two JSON formats. **UDM** (`*.udm.json`) describes the structure of a message, whatever schema language it came from. **BMDL** (`*.bmdl.json`) describes how one such structure is filled from others. Together they let an architect write down a mapping that tools can check and a developer can implement in any technology. Neither format is executed.

## Contents

1. [Introduction](#1-introduction)
2. [Terms](#2-terms)
3. [A complete example](#3-a-complete-example)
4. [UDM](#4-udm)
5. [BMDL](#5-bmdl)
6. [Checking](#6-checking)
7. [Versions and compatibility](#7-versions-and-compatibility)
8. [Security and privacy](#8-security-and-privacy)
9. [Alternatives considered](#9-alternatives-considered)
10. [Where the reference checker differs](#10-where-the-reference-checker-differs)
11. [Decisions and open questions](#11-decisions-and-open-questions)

## 1. Introduction

### 1.1 The problem

Mappings between systems are often kept in spreadsheets, or only in the code that implements them. A spreadsheet cannot be checked: a renamed field, a missing required value or a text copied into a number is found during development or later. Code can be checked, but it belongs to one product, and the people who decide the mapping often cannot read it.

The schemas have a similar problem. One integration can use XSD, OpenAPI and JSON Schema at once, and a mapping needs one way to point at a field in all of them.

### 1.2 Goals

- **Readable by a person and checkable by a tool.** References, types and required fields can be verified without any data.
- **Independent of vendor and schema language.** The result can be implemented in any integration product or language.
- **Stable.** Renaming or moving a field does not break the mappings that use it.
- **Honest about what is unknown.** A rule may be written in words. Tools then say that it was not checked, instead of guessing.
- **Usable in version control.** Plain JSON files.

### 1.3 Not goals

- **Execution.** There is no runtime and no engine. The formats do not define what happens when a real message is processed.
- **Generating code.** Nothing prevents it, but this document does not define it.
- **Replacing XSD, OpenAPI or JSON Schema.** The original stays the authority for everything that UDM cannot express.
- **Orchestration.** Which system calls which is described in `integration.json`, which is not part of this RFC. See the [format description](./bmdl-draft/README.md#the-integration-file).

## 2. Terms

The words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY have the meaning of BCP 14 (RFC 2119, RFC 8174) when they are in capitals.

| Term | Meaning |
| --- | --- |
| **Document** | One UDM file |
| **Definition** | A type in a document, with an ID |
| **Element** | A field of an object. In UDM this covers JSON properties, XML elements and XML attributes |
| **Mapping** | The description of how one output is filled from one or more inputs |
| **Operation** | One step of a mapping |
| **Path** | A list of element IDs that leads from a structure to a field in it |
| **Checker** | A tool that reports findings about these files. It reads no messages |

Both formats are JSON (RFC 8259), encoded in UTF-8. Dates and times in values use ISO 8601. A fixed `dateTime` is in **UTC** and ends with `Z`, for example `2026-12-24T10:30:00Z`.

## 3. A complete example

An order has a number, a status and an optional note. An invoice needs a reference, a state and a remark. The names differ, and the status uses codes.

**The source**, `order.udm.json`:

<!-- file: order.udm.json -->
```json
{
  "udmVersion": "0.1",
  "id": "udm_order",
  "version": "0.1",
  "name": "Order",
  "definitions": [
    {
      "id": "def_order",
      "name": "Order",
      "type": { "object": { "elements": [
        { "id": "el_order_number", "name": "number", "role": "property", "required": true, "nullable": false, "type": { "builtin": "string" } },
        { "id": "el_order_status", "name": "status", "role": "property", "required": true, "nullable": false, "type": { "ref": { "definition": "def_status" } } },
        { "id": "el_order_note", "name": "note", "role": "property", "required": false, "nullable": false, "type": { "builtin": "string" } }
      ] } }
    },
    { "id": "def_status", "name": "Status", "type": { "builtin": "string" }, "constraints": [{ "kind": "enum", "value": ["P", "S"] }] }
  ]
}
```

**The target**, `invoice.udm.json`:

<!-- file: invoice.udm.json -->
```json
{
  "udmVersion": "0.1",
  "id": "udm_invoice",
  "version": "0.1",
  "name": "Invoice",
  "definitions": [
    {
      "id": "def_invoice",
      "name": "Invoice",
      "type": { "object": { "elements": [
        { "id": "el_inv_reference", "name": "orderReference", "role": "property", "required": true, "nullable": false, "type": { "builtin": "string" } },
        { "id": "el_inv_state", "name": "state", "role": "property", "required": true, "nullable": false, "type": { "builtin": "string" } },
        { "id": "el_inv_remark", "name": "remark", "role": "property", "required": true, "nullable": false, "type": { "builtin": "string" } }
      ] } }
    }
  ]
}
```

**The mapping**, `order-to-invoice.bmdl.json`:

<!-- file: order-to-invoice.bmdl.json -->
```json
{
  "bmdlVersion": "0.1",
  "id": "bmdl_order_invoice",
  "version": "0.1",
  "name": "Order to invoice",
  "mappings": [
    {
      "id": "map_order_invoice",
      "name": "Order to invoice",
      "schemas": [
        { "document": "udm_order", "version": "0.1" },
        { "document": "udm_invoice", "version": "0.1" }
      ],
      "inputs": [{ "name": "order", "type": { "document": "udm_order", "definition": "def_order" } }],
      "output": { "document": "udm_invoice", "definition": "def_invoice" },
      "operations": [
        {
          "id": "op_reference",
          "map": { "source": { "from": "order", "path": ["el_order_number"] }, "target": ["el_inv_reference"] }
        },
        {
          "id": "op_state",
          "description": "Billing does not know the short codes.",
          "transform": {
            "function": "lookup",
            "inputs": { "value": { "from": "order", "path": ["el_order_status"] } },
            "table": { "P": "PENDING", "S": "SHIPPED" },
            "onNoMatch": "error",
            "target": ["el_inv_state"]
          }
        },
        {
          "id": "op_remark",
          "map": { "source": { "from": "order", "path": ["el_order_note"] }, "target": ["el_inv_remark"] }
        }
      ]
    }
  ]
}
```

A checker finds one problem, without seeing any order:

<!-- expect -->
```text
warning  op_remark: el_inv_remark: optional source, required target [optionalToRequired]
```

The architect now decides. They can use the function `default` to give a fallback value, or accept the warning and record why it is safe ([section 6.3](#63-accepting-a-warning)).

## 4. UDM

### 4.1 Document

| Member | | Meaning |
| --- | --- | --- |
| `udmVersion` | SHOULD | Version of the format: `0.1` or `0.2`. If it is missing, `0.1` is assumed |
| `id` | MUST | Identifies the document in all its versions |
| `version` | MUST | Version of this document, as text |
| `name` | SHOULD | Name for people |
| `source` | MAY | The original that it was imported from: `format`, `main`, `others`, `links` |
| `definitions` | MUST | List of definitions |

Any other version is an error ([section 7](#7-versions-and-compatibility)). A document that uses anything marked **0.2** below MUST have `udmVersion` `0.2`. All other documents SHOULD keep `0.1`, so that older tools can read them.

### 4.2 Definitions

| Member | | Meaning |
| --- | --- | --- |
| `id` | MUST | Identifies the definition |
| `type` | MUST | See [4.3](#43-types) |
| `name` | MAY | Makes the definition reusable |
| `constraints` | MAY | Limits for its values, see [4.6](#46-limits) |
| `description` | MAY | Text for the developer. **0.2** |

A definition without a `name` is **anonymous**. At most one place in the document may refer to it, and that place owns it. A second reference is an error. Adding a name makes it reusable without changing any ID.

### 4.3 Types

A type is an object with exactly one of these members:

| Member | Meaning |
| --- | --- |
| `builtin` | `string`, `integer`, `decimal`, `float`, `boolean`, `date`, `time`, `dateTime`, `binary` or `any` |
| `ref` | `{ "definition": "…" }`: a definition in the same document |
| `array` | `items` is a type. Optional: `minItems`, `maxItems`, and in **0.2** `nullableItems` and `uniqueItems` |
| `object` | `elements` is a list of elements. Optional: `composition`, and in **0.2** `entries` |
| `union` | A value of several kinds. **0.2**, see [4.7](#47-values-of-several-kinds) |

A reference MUST lead to a definition that exists in the same document. A `union` MUST be the type of a definition of its own. An `object` SHOULD be one too, so that its fields can be checked and referred to.

### 4.4 Elements

| Member | | Meaning |
| --- | --- | --- |
| `id` | MUST | Identifies the element. Mappings use it |
| `name` | MUST | The name in the message |
| `role` | MUST | `property` (JSON), `element`, `attribute` or `text` (XML) |
| `required` | MUST | `true` or `false`. There is no default |
| `nullable` | MUST | `true` or `false`. There is no default |
| `type` | MUST | See [4.3](#43-types) |
| `default` | MAY | The default that the schema declares. It MUST fit the type |
| `description` | MAY | Text for the developer |
| `sensitive` | MAY | `true` or `false`. If it is missing, nobody has decided yet |
| `examples`, `deprecated`, `access` | MAY | Example values; no longer to be used; `readOnly` or `writeOnly`. **0.2** |

- `required` and `nullable` are separate: a field can be missing, or be there with the value null.
- `role: text` is the text of an XML element that also has attributes. An object has at most one.
- A `default` never fills a target. Formats differ in whether a declared default is applied, so a mapping has to say it.
- `sensitive` applies to this element only, not to the fields inside it.

### 4.5 Rules between the fields of an object

`composition` is a list of rules. The elements themselves are declared as usual.

| `kind` | Meaning | |
| --- | --- | --- |
| `oneOf` | One of the `options` is used. With `required: false`, one or none | 0.1 |
| `anyOf` | All fields of at least one option are there. More than one option is allowed | **0.2** |
| `when` | The value of the field `by` decides which others are described, required or forbidden | **0.2** |

`oneOf`, for a payment by IBAN or by card:

```json
{ "kind": "oneOf", "required": true, "options": [["el_iban", "el_bic"], ["el_card_number"]] }
```

- An option of `oneOf` is **used** if one of its elements is there. It is **complete** if all its required elements are there. An element MUST NOT be in two options.
- `required` of an element in a `oneOf` counts only if its option is used.

`when`, for the same payment with a field that says the kind:

```json
{
  "kind": "when", "by": "el_kind", "only": ["el_bic"],
  "cases": [
    { "values": ["card"], "elements": ["el_card_number"], "required": ["el_card_number"] },
    { "values": ["iban"], "elements": ["el_iban", "el_bic"], "required": ["el_iban"] }
  ]
}
```

These are three separate facts, and none follows from another:

| Member | Says |
| --- | --- |
| `elements` | The case **describes** these fields. For other values, the schema says nothing about them, which does not forbid them |
| `required` | These fields MUST be there in this case |
| `only` | These fields MUST NOT be there, except in cases that have them in `elements` |

A case is a list of values. There are no expressions. A value MUST NOT be in two cases of one rule.

### 4.6 Limits

Limits belong to a definition: `"constraints": [{ "kind": "maxLength", "value": 20 }]`.

| Kinds | |
| --- | --- |
| `enum`, `minLength`, `maxLength`, `pattern`, `minimum`, `maximum` | 0.1 |
| `exclusiveMinimum`, `exclusiveMaximum`, `fractionDigits`, `totalDigits`, `format` | **0.2** |

- If a definition refers to another one, the limits of both apply.
- A lower limit above its upper limit is an error.
- A `pattern` describes the **whole** value, as in XSD. Its regex language is the one of the format in `source`. Without a `source`, it is not known.
- `format` is a remark, such as `uuid`. Checkers MUST NOT treat it as a guarantee.

### 4.7 Values of several kinds

**0.2.** A `union` is a value that is, for example, a text in one message and a list in another:

```json
{
  "id": "def_params",
  "type": { "union": { "kind": "oneOf", "options": [
    { "id": "opt_text", "name": "text", "type": { "builtin": "string" } },
    { "id": "opt_list", "name": "list", "type": { "array": { "items": { "builtin": "string" } } } }
  ] } }
}
```

`kind` is `types` (the kinds can never be confused), `oneOf` (exactly one fits) or `anyOf` (at least one fits). There MUST be at least two options. Null is not an option: a field says it with `nullable`.

An option ID can be a step of a path. `["el_params", "opt_list"]` means "the value of `params`, if it is a list".

### 4.8 Fields with unknown names

**0.2.** `entries` describes fields whose names are not known in advance, such as one label per language:

```json
{
  "id": "def_labels",
  "type": { "object": { "elements": [], "entries": {
    "id": "el_label",
    "key": { "id": "el_label_language", "type": { "builtin": "string" } },
    "value": { "id": "el_label_text", "type": { "builtin": "string" }, "nullable": false }
  } } }
}
```

A mapping treats them as a list of pairs with a name and a value. In the message, they stay ordinary fields. The type of `key` MUST lead to `string`.

An object **without** `entries` does not forbid other fields. It says nothing about them.

## 5. BMDL

### 5.1 File and mapping

A file has `bmdlVersion`, `id`, `version`, an optional `name`, and a list of `mappings`. `bmdlVersion` MUST be there. It is `0.1`, or `0.2` if the file uses something marked **0.2** below. Each mapping has:

| Member | | Meaning |
| --- | --- | --- |
| `id` | MUST | Identifies the mapping |
| `name` | SHOULD | Name for people |
| `description` | MAY | Text for the developer |
| `schemas` | MUST | The document versions it was designed for: `document`, `version` and an optional `path` |
| `inputs` | MUST | Each has a `name`, a `type` (`document` and `definition`), and in **0.2** an optional `required` |
| `output` | MUST | One `document` and `definition` |
| `let` | MAY | Named values, see [5.5](#55-named-values) |
| `operations` | MUST | List of operations |
| `notMapped` | MAY | Targets that are left out on purpose, see [5.8](#58-left-out-on-purpose) |

- One mapping fills **exactly one output**. A body and a path parameter need two mappings.
- Input names MUST be different and MUST NOT contain a dot.
- `"required": false` on an input says that the **whole input** can be missing, for example because a system answered with an error. If it is left out, the input is always there. A checker MUST treat everything that is read from an input that can be missing as optional.
- `path` is relative to the file, with `/` on every system. It says only where to look. `document` and `version` say which schema is meant.
- How the inputs are obtained is not part of a mapping.

### 5.2 Values and targets

A **value** is one of these:

| Form | Example |
| --- | --- |
| Something that has a name here, and an optional path | `{ "from": "order", "path": ["el_order_number"] }` |
| A fixed value | `{ "literal": "EUR" }` |

A **target** is a path, relative to the output or to the current item of the enclosing `forEach`. Paths use IDs and never names, so a renamed field does not break a mapping. Tools SHOULD show the names.

### 5.3 Operations

An operation has an `id`, and exactly one of `map`, `transform`, `forEach`, `if` and `use`. It MAY have a `description` and `accepted` ([section 6.3](#63-accepting-a-warning)).

| Operation | Does | Members |
| --- | --- | --- |
| `map` | Copies a value or an object | `source`, `target`, `fields`, `exclude` |
| `transform` | Fills a target with a calculated value | `target`, and one form of [5.4](#54-calculated-values) |
| `forEach` | Fills a list from a list, item by item | `source`, `as`, `target`, `operations`, `let`, `notMapped` |
| `if` | Does something only under a condition | `if`, `then`, `elseIf`, `else`, directly in the operation |
| `use` | Uses another mapping of the same file | `mapping`, `inputs`, `target` |

`map` and `use` without a `target` fill the whole current item. The others that fill something MUST have one.

**Two ways to copy an object.** They differ when the schema grows:

| | Meaning | A field that a later version adds |
| --- | --- | --- |
| With `fields` | Exactly these pairs. `exclude` lists what is left out on purpose | Is reported and not copied |
| Without `fields` | Everything. For a source and target with the same definition | Is copied without any message |

**Order has no meaning for targets.** A target MUST be filled by one operation only. Different branches of one `if` MAY fill the same target, because only one of them applies. Two separate `if` operations MUST NOT, even if their conditions seem to exclude each other.

**`use`** MUST bind every input of the other mapping. Both mappings MUST use the same version of every document that they share. A mapping MUST NOT use itself, directly or through others.

### 5.4 Calculated values

| Form | For | Can be checked |
| --- | --- | --- |
| `literal` | A fixed value | Yes |
| `function` | A function of the catalogue, [5.7](#57-functions) | Yes |
| `instruction` | A rule in words, for the developer | Its `inputs` only |
| `expression` | A calculation in FEEL. **0.2**, see [5.9](#59-expressions) | Its `inputs`, its syntax and its names |

Use the first form that is enough: a function of the catalogue, then an expression, and an instruction only for what cannot be calculated.

An instruction names what it reads in `inputs`, so dependencies are visible even though the text is not understood:

```json
{
  "instruction": "Normalise the VAT number according to the company rules.",
  "inputs": { "vat": { "from": "customer", "path": ["el_vat_number"] } },
  "target": ["el_inv_vat_number"]
}
```

### 5.5 Named values

`let` gives a name to a value that several operations need. It is allowed in a mapping, a `forEach` and the function `flatten`, and is visible only inside.

- It has a `name`, an optional `description`, and a `function`, `instruction` or `expression` ([5.4](#54-calculated-values)). It MUST NOT have a `target`. A fixed value needs no name, because it can be written where it is used.
- It MAY use an earlier `let` but not a later one.
- A name MUST NOT be defined again where it is already visible.

A dot reads a named part of a row or a group: `pick.order`, `shipment.items`.

### 5.6 Conditions

Conditions are used in `if`, `elseIf` and `where`.

| Form | Conditions |
| --- | --- |
| Compare two values | `equals`, `notEquals`, `greaterThan`, `greaterThanOrEqual`, `lessThan`, `lessThanOrEqual` |
| Is it there? | `exists`, `notExists` |
| Combine at least two | `and`, `or` |
| In words | `instruction`, with optional `inputs` |

```json
{ "and": [
  { "exists": { "from": "order", "path": ["el_order_note"] } },
  { "notEquals": [{ "from": "order", "path": ["el_order_status"] }, { "literal": "P" }] }
] }
```

There is no `not`, because every comparison has an opposite. Inside a branch that tested `exists`, a checker SHOULD treat the field as present.

### 5.7 Functions

A function is in the catalogue if other parts of a mapping build on its result, or if it is so common that choosing it is quicker than writing a sentence.

| Function | Inputs | Also | Result |
| --- | --- | --- | --- |
| `find` | `items` | `as`, `where`; `onNoMatch`, `onMultiple` | One item |
| `filter` | `items` | `as`, `where` | A shorter list |
| `split` | `value`, `separator` | | A list of texts |
| `itemAt` | `items`, `index` (from 0) | `onOutOfRange` | One item |
| `flatten` | | `each`, `let` | One row for each combination of nested items |
| `group` | `items` | `as`, `by` | Groups with their keys and `items` |
| `concat` | `values` | | `string` |
| `default` | `value`, `fallback` | `when` | Type of `value` |
| `lookup` | `value` | `table`, `onNoMatch` | `string` |
| `formatDate` | `value` | `pattern`, `onInvalid` | `string` |
| `toInteger` | `value` | `onInvalid` | `integer` |
| `toString` | `value` | | `string` |
| `multiply` | `values` | | `integer` or `decimal` |
| `generate` | none | `what` | Depends on `what` |

- `when` of `default` lists the cases `missing`, `null`, `emptyString` and `emptyList`. `0` and `false` are real values.
- `what` of `generate` is `uuid`, `currentDateTime`, `currentDate` or `randomNumber`.
- A function outside the catalogue is allowed, with `inputs` only. A checker MUST report it as information and MUST NOT guess its result.

**The `pattern` of `formatDate`** has only these parts. Capital and small letters are different:

| Part | Meaning | Example |
| --- | --- | --- |
| `YYYY` | Year, 4 digits | `2026` |
| `MM` | Month, 2 digits | `09` |
| `DD` | Day, 2 digits | `05` |
| `HH` | Hour from 00 to 23 | `14` |
| `mm` | Minute, 2 digits | `07` |
| `ss` | Second, 2 digits | `30` |

- Characters that are not letters, such as `/`, `-`, `:` and spaces, are written as they are. Other letters MUST NOT be used. Everything else, such as names of months, is an instruction.
- A `dateTime` is written in **UTC**. This can change the day: 00:30 on 1 January in Warsaw is still 31 December in UTC. Where the local day counts, use an instruction.
- A `date` has no time zone and is not converted.

`onNoMatch`, `onMultiple`, `onOutOfRange` and `onInvalid` are **notes to the developer**. No tool acts on them. These are the only values:

| Value | Meaning | Allowed in |
| --- | --- | --- |
| `"error"` | This must not happen. The developer decides how it is handled | All |
| `"missing"` | There is no value | All except `onMultiple` |
| `"first"` | Use the first one | `onMultiple` |
| `{ "literal": … }` | Use this value | `onNoMatch` of `lookup`, `onOutOfRange`, `onInvalid` |

Grouping needs no operation of its own: `flatten` and `group` are used in a `let`, and a `forEach` goes over the result. The [format description](./bmdl-draft/README.md#grouping) has an example.

### 5.8 Left out on purpose

```json
"notMapped": [{ "target": ["el_inv_remark"], "reason": "Billing fills this in" }]
```

The reason is mandatory. A target MUST NOT be both filled and listed here.

### 5.9 Expressions

**0.2.** An `expression` calculates **one value** in FEEL, the expression language of the OMG standard DMN. The structure of the output, its loops and its conditions stay in BMDL.

```json
{
  "expression": { "language": "feel", "text": "quantity * unitPrice * (1 - discount)" },
  "inputs": {
    "quantity": { "from": "line", "path": ["el_quantity"] },
    "unitPrice": { "from": "line", "path": ["el_unit_price"] },
    "discount": { "from": "line", "path": ["el_discount"] }
  },
  "target": ["el_amount"]
}
```

| Rule | Why |
| --- | --- |
| `language` MUST be `feel`. It means FEEL as in DMN 1.6 | One language that every tool can check. Another one needs a new version of BMDL |
| `text` MUST be one FEEL expression. Unary tests, such as `> 10`, are not allowed | They are a separate part of FEEL and have no value of their own |
| `text` MUST use only the names in `inputs`, the names that it defines itself, and the built-in functions of FEEL | Dependencies stay visible, and a renamed field breaks nothing |
| An input MUST be a simple value or a list of simple values | Otherwise the text would contain names of fields |
| Names in `inputs` MUST have only letters, digits and `_`, MUST NOT start with a digit, and MUST NOT be a word of FEEL, such as `for` or `date` | In FEEL, `unit-price` is a subtraction |
| The result MUST be a simple value | An object or a list is built with BMDL operations |
| `now()` and `today()` MUST NOT be used | `generate` does this |
| Functions MUST NOT be defined as `external` | They would call code outside the file |

The types of UDM become types of FEEL like this:

| UDM | FEEL |
| --- | --- |
| `string` | string |
| `integer`, `decimal`, `float` | number |
| `boolean` | boolean |
| `date`, `time` | date, time |
| `dateTime` | date and time |
| `binary`, `any` | Not allowed as an input |

**FEEL counts from 1.** The first item of a list is `items[1]`. In BMDL, `itemAt` counts from 0.

A checker reads the syntax and the names, and never calculates the result. It MAY work out the type of the result from the types of the inputs. If it does not, it reports the type as not checked.

### 5.10 One value from each item of a list

**0.2.** A total needs a value from every item, but a path cannot go through a list. An input of an `expression` or an `instruction` MAY therefore have `collect`:

```json
{
  "expression": { "language": "feel", "text": "sum(amounts)" },
  "inputs": {
    "amounts": {
      "from": "order", "path": ["el_order_lines"],
      "as": "line",
      "collect": { "from": "line", "path": ["el_line_amount"] }
    }
  },
  "target": ["el_inv_total"]
}
```

- `from` and `path` lead to a list. `as` names its current item, as in `forEach`, and is visible only in `collect`.
- The input is then a list with one value for each item, in the same order. An item without the value adds nothing to the list.
- It works for groups too: with `"from": "shipment.items"`, it collects a value from each row of the group.
- For lists inside lists, `flatten` comes first.
- `as` and `collect` MUST be used together.
- The text could name the field itself, as in `sum(lines.amount)`. This is shorter, but it is not allowed, because a renamed field would break the text.

## 6. Checking

### 6.1 The five checks

A checker reads files, never messages. It MUST NOT evaluate a condition or a function.

| Check | Severity | Question |
| --- | --- | --- |
| 1. Syntax | Error | Is the file valid UDM or BMDL? |
| 2. References | Error | Does everything exist that is referred to? |
| 3. Conflicts | Error | Is each target filled only once? |
| 4. Compatibility | Warning | Do types, limits, optional fields and fixed values fit? |
| 5. Completeness | Warning | Is every required target filled or marked `notMapped`? |

The table shows the usual severity. Four rules apply to all checks:

- **What a tool does not know MUST be an error.** This covers members, versions of the format, and words from a fixed list, such as a `role` or the `kind` of a limit. Otherwise a person could rely on a file, or change it, without seeing that a part of it was not understood.
- **What is known but cannot be checked MUST be reported as not checked,** never as correct. Examples are a rule in words, the type `any`, or a function of a company.
- If **no** value of the source can fit the limits of the target, this is an error, not a warning.
- Findings MUST NOT prevent saving a file. An unfinished mapping is a normal state.

### 6.2 When types fit

- A type fits itself, and `integer` fits `decimal`. Nothing else is converted silently: a `date` into a `string` is a warning, and `formatDate` or `toString` says what is meant.
- Two objects fit if they have the same definition. Otherwise their fields have to be mapped.
- Lists fit if their items fit.
- `any` is not checked.

### 6.3 Accepting a warning

A compatibility warning can be accepted with a reason. It is stored on the operation that it belongs to, so the developer sees it:

```json
"accepted": [{ "check": "optionalToRequired", "reason": "The shop always sends a note" }]
```

- `check` is one of `typeMismatch`, `notAList`, `optionalToRequired`, `comparison`, `noMatch`, `literalValue`, `limits` and `access`.
- The reason is mandatory. Only the decision is stored, not the warning.
- On a `map` with `fields`, each entry MUST name the `target` it is about. New fields then still get their warnings.
- If the warning no longer occurs, a checker SHOULD say that the entry is not needed any more.
- Completeness findings use `notMapped` instead.

An editor that finds something it does not know SHOULD open the file for reading only, and say why.

### 6.4 Conformance

| | MUST |
| --- | --- |
| **A UDM or BMDL file** | Cause no error. Warnings are allowed |
| **A checker** | Do the five checks, and report what it does not know as an error |
| **An editor** | Never remove or change what it does not know, and never change an ID that is in use |
| **An importer** | Say what the original contains that UDM cannot express |

### 6.5 JSON Schemas

There is a JSON Schema (draft 2020-12) for the latest version of each format: [UDM 0.2](./schemas/udm-0.2.schema.json) and [BMDL 0.2](./schemas/bmdl-0.2.schema.json). They accept files with version 0.1 too.

They cover the form of a file, which is most of check 1. They cannot see whether a reference exists, a target is filled twice, a type fits, or a file with version 0.1 uses something of 0.2. **A file that fits its JSON Schema can still have errors.**

## 7. Versions and compatibility

There are two kinds of versions:

| | Example | Changes when |
| --- | --- | --- |
| Version of the format | `udmVersion`, `bmdlVersion` | This specification changes |
| Version of a file | `version` | The content of that schema or mapping changes |

- Every revision SHOULD get a new `version`, such as `0.1.1`. Tools do not control this. Whoever changes a file that others already use is responsible for the effects.
- IDs stay the same between versions of a document.
- A mapping stays on the versions in its `schemas` until somebody moves it. A new schema version therefore does not change an existing mapping.
- UDM and BMDL have separate format versions. Each version of BMDL works with UDM 0.1 and 0.2.
- A version of the format that a tool does not know is an error. **The price:** a file of a newer version cannot be used in an older tool until that tool is updated. A new feature therefore always needs a new version of the format, and files SHOULD use the lowest version that has what they need.

## 8. Security and privacy

- **No execution.** Text in `instruction` and `expression` MUST NOT be executed by a tool that only reads or checks files. An expression cannot call code outside the file, because `external` functions are forbidden.
- **Paths.** `path`, `main`, `others` and `links` MUST be relative. Absolute paths and web addresses are errors, so opening a file never causes a network request. Because `../` is allowed, tools SHOULD NOT read files outside the folder that the user opened.
- **Text from others.** Names, descriptions and instructions can come from imported files. Tools MUST show them as text, not as HTML.
- **Personal data.** Real data MUST NOT be used in `examples`, `default` or `literal`. `sensitive: false` is the opinion of an architect, not a guarantee.
- **Copying whole objects.** A copy without `fields` also copies sensitive fields that a later version adds. Editors SHOULD show them when a mapping moves to that version.

## 9. Alternatives considered

| Alternative | Why not |
| --- | --- |
| **An expression language for the whole mapping**, such as jq or FEEL | Both were [compared with an earlier JSON proposal](./comparison-of-different-proposals/comparison.md). A whole mapping becomes one long text. It cannot be shown field by field, and its dependencies are hidden. FEEL is therefore used only for [single values](#59-expressions) |
| **jq for single values** | Its strength is restructuring, which BMDL does itself. It is defined by one tool and not by a standard, has no date type, and is harder to read for people who do not program. FEEL is a standard with decimal numbers and dates |
| **A tree of generic rules** ([proposal v3](./mapping_rules_format_v3.md)) | Everything is a referenced rule, even a simple copy. It is uniform but long, and refers to fields by name |
| **JSON Schema or XSD as the common model** | Each fits its own world. JSON Schema has no attributes, and XSD does not have the rules of JSON Schema. Neither has a stable ID for each field |
| **Fields referred to by name** | Easier to read in a text editor, but each rename breaks mappings. Editors can show names for IDs |
| **Defaults for `required` and `nullable`** | Shorter, but schema languages have different defaults. A forgotten value would look like a decision |
| **Several outputs in one mapping** | Then it is not clear what is reused by `use`, or which output is complete |

**The price of this design:** files are long, and IDs are hard to read without a tool. Rules in words cannot be checked.

## 10. Where the reference checker differs

These points were tested on 2026-12-30. The checker accepts them without any message:

| In this RFC | The checker today |
| --- | --- |
| Something unknown is an error | In UDM, it is only information, and an unknown `udmVersion` is a warning. In BMDL, an unknown member causes no message at all |
| `bmdlVersion` is mandatory | A missing or unknown one is not noticed |
| An input can be missing (0.2) | `required` on an input has no effect |
| Input names are different and have no dot | Two inputs with the same name are not noticed. A dot is only noticed where the input is used |
| An `expression` is FEEL, with a correct syntax and known names (0.2) | Its `language` and `text` are not read. Any content is accepted |
| `collect` (0.2) | Not known. The input counts as the whole list |
| A calculated value has one form | `instruction` and `function` together are accepted |
| The notes have defined words | Any value is accepted |
| The `pattern` of `formatDate` has six parts | Any text is accepted |
| A fixed `dateTime` is in UTC | Any time zone is accepted, and also none |
| What cannot be checked is reported | The fields of an `object` that is not a definition of its own are not checked, and this is not said |

The checker has to be changed, not the RFC. The JSON Schemas already follow the RFC, except for equal input names, UTC, the object that is not a definition, and the content of a FEEL text.

## 11. Decisions and open questions

### Decided

| | Question | Decision |
| --- | --- | --- |
| Q1 | Something in a file that a tool does not know | An error, in UDM and in BMDL ([6.1](#61-the-five-checks)) |
| Q2 | Is the version of the format mandatory? | Yes for BMDL. A UDM file without one has version 0.1 |
| Q3 | The language of `expression` | FEEL of DMN 1.6, only for single values, in BMDL 0.2 ([5.9](#59-expressions)) |
| Q4 | The words in the notes | Defined in [5.7](#57-functions) |
| Q5 | The pattern of `formatDate` | Six parts, and always UTC ([5.7](#57-functions)) |
| Q6 | A machine-readable schema | One for the latest version of each format ([6.5](#65-json-schemas)) |
| Q7 | Inputs that may be missing | `required` on an input, in BMDL 0.2 ([5.1](#51-file-and-mapping)) |
| Q8 | Draft or published | Not controlled by the formats or the tools ([section 7](#7-versions-and-compatibility)) |
| Q10 | Totals over a list | `collect` on an input, in BMDL 0.2 ([5.10](#510-one-value-from-each-item-of-a-list)) |

### Q9. When is it 1.0?

**Open.** This is decided together with the other BTG contributors. **A possible condition:** the checker follows this RFC, and a second team has described a real integration with it, or a second tool can read the files.

## References

- [Format description](./bmdl-draft/README.md): all details and reasons, and the integration file
- Examples: [order to invoice](./bmdl-draft/order-to-invoice/mapping.bmdl.json), [grouping, from XML](./complex_example/README.md), [a whole integration](./bmdl-draft/invoice-integration/integration.json)
- [OMG DMN 1.6](https://www.omg.org/spec/DMN/1.6), September 2026: the definition of FEEL
- BCP 14: RFC 2119 and RFC 8174, key words for requirements
- RFC 8259: the JSON data interchange format
