# Phase D: changes in the original of an OpenAPI file

**Status: Phase D is complete.** The direction and the five recommendations were approved, and so are all six checkpoints: [D1](#16-what-checkpoint-d1-has), [D2](#17-what-checkpoint-d2-has), [D3](#18-what-checkpoint-d3-has), [D4](#19-what-checkpoint-d4-has), [D5](#20-what-checkpoint-d5-has) and [D6](#21-what-checkpoint-d6-has). [Section 22](#22-what-phase-d-is-and-what-it-is-not) says what is supported, what is not, and what is left. More is only built when somebody needs it.

**What works:** changes of the named schemas, of the schemas inside of requests and responses, and of parameters and headers, are written into an OpenAPI file, also if the API has several files. Everything else is given out unchanged, or the application says why a change is not written.

Before phase D, an OpenAPI file could be imported, and its original could be exported again without changes. A change in UDM could not be written into it. Phase D added this, in the way it works for JSON Schema.

1. [The proposal in short](#1-the-proposal-in-short)
2. [What a trial has shown](#2-what-a-trial-has-shown)
3. [What is used again, and what is new](#3-what-is-used-again-and-what-is-new)
4. [The three versions](#4-the-three-versions)
5. [Where a schema can stand](#5-where-a-schema-can-stand)
6. [Parameters and headers](#6-parameters-and-headers)
7. [Shared schemas, and the effect on the API](#7-shared-schemas-and-the-effect-on-the-api)
8. [What names a schema or a field without a reference](#8-what-names-a-schema-or-a-field-without-a-reference)
9. [JSON, YAML and several files](#9-json-yaml-and-several-files)
10. [Decisions and refusals](#10-decisions-and-refusals)
11. [Projects that exist](#11-projects-that-exist)
12. [Checks and tests](#12-checks-and-tests)
13. [Checkpoints](#13-checkpoints)
14. [Risks](#14-risks)
15. [Decisions](#15-decisions)
16. [What checkpoint D1 has](#16-what-checkpoint-d1-has)
17. [What checkpoint D2 has](#17-what-checkpoint-d2-has)
18. [What checkpoint D3 has](#18-what-checkpoint-d3-has)
19. [What checkpoint D4 has](#19-what-checkpoint-d4-has)
20. [What checkpoint D5 has](#20-what-checkpoint-d5-has)
21. [What checkpoint D6 has](#21-what-checkpoint-d6-has)
22. [What phase D is, and what it is not](#22-what-phase-d-is-and-what-it-is-not)

## 1. The proposal in short

- **One planner.** The planner of JSON Schema also plans the schemas in OpenAPI. There is no second one. What is around the schemas gets a small part of its own.
- **The effect on the API is shown.** One schema is often used by many operations. Before a change is accepted, every operation that it reaches is listed.
- **UDM stays as it is.** Methods, addresses, status codes, security, servers and extensions stay in the original only. UDM, BMDL and the file with the links do not change.
- **Six checkpoints.** Each one can be reviewed, and is useful without the next one.
- **Refuse rather than guess.** Changing the name of a path parameter, or adding a parameter, is refused in this phase.

## 2. What a trial has shown

The check that refuses OpenAPI was taken out in a copy of the application, outside the project. Then small changes were tried with the 44 OpenAPI files that were used for [the coverage of UDM](./PLAN_6_DESIGN.md): another name, "required", description and type. This is no result of a finished function. It shows what is missing.

| Question | Result |
| --- | --- |
| Without a change, is the file the same, byte for byte? | Yes, in all 44 files |
| Changes in `components/schemas` and `definitions` | 108 of 462 written |
| The same, if a use by an operation is not taken for "was not imported" | **292 of 465 written** |
| Changes in parameters, headers, and schemas inside of a response | None written |
| Was a wrong file given out? | None was seen. The checks that are there stopped each one that they found wrong. They do not know OpenAPI yet, so this is no proof |

There was a time limit for each file, so the two rows for schemas do not have exactly the same changes.

The trial found four causes. They decide the order of the work.

| Cause | What it means | Where it is solved |
| --- | --- | --- |
| **Operations count as something that was not imported** | A schema that an operation uses is refused, although the operation was imported too | [Section 7](#7-shared-schemas-and-the-effect-on-the-api) |
| **The path and query parameters of an operation have the same link** | Both groups say "this operation". After reading the file again, they are mixed up. This stopped 160 of the 173 changes that were left | Checkpoint D1. They are told apart by their kind and by the links of their fields. The file with the links does not change |
| **The check for lost information does not know what is around a schema** | It compares `paths` as one value. So each change inside of it looks like a loss | Checkpoint D1 |
| **A parameter is not a field of an object** | Its name is a value, and "required" is its own. The planner looks for `properties` and a list | Checkpoint D4 |

### What real files have

| | Operations | Schemas | Used by more than one operation | The most for one schema |
| --- | --- | --- | --- | --- |
| SendGrid, 3.1 | 334 | 145 | 95 | 114 operations |
| Docker Engine, 2.0 | 108 | 160 | 78 | 108 operations |
| OOXML Automation, 3.0 | 148 | 113 | 67 | 87 operations |

- Schemas inside of an operation are common too: 394 places in SendGrid have one.
- 76 places offer more than one type of content, such as JSON and XML, in the real files with this. In all but one, the schema is the same. 12 of them have it written twice.
- SendGrid has 384 examples beside a schema.
- No file has a discriminator or links. Only our own example has a callback. These need tests that we write.

## 3. What is used again, and what is new

| Used as it is | Has to learn OpenAPI | New |
| --- | --- | --- |
| Changes in JSON and YAML text | The planner: where schemas have their names, and which keywords a version has | Which operations use a schema, and how |
| Links, imported state, finding changes | What was not imported, and what uses a place | Writing a parameter or a header |
| Conflicts, decisions, taking back, undo | The check for lost information | The checks for what [has a name but no reference](#8-what-names-a-schema-or-a-field-without-a-reference) |
| The comparison before and after, the `.zip` for several files | *Change for all uses*: a part for operations | An independent check of the whole file |
| The effects on mappings and integrations | | |

The rules of OpenAPI go into one new file beside the importer. The planner asks it where names and schemas are. It does not get "if this is OpenAPI" in many places.

## 4. The three versions

A file always keeps its version. Nothing is written that this version does not know.

| | 2.0 | 3.0 | 3.1 |
| --- | --- | --- | --- |
| Named schemas | `definitions` | `components/schemas` | `components/schemas`, and `$defs` inside of a schema |
| Null | Cannot be said. **Refused.** `x-nullable` is an extension, and is never written | `nullable: true` beside a type | A list of types |
| "More than" and "less than" | True or false beside the limit | True or false beside the limit | A number |
| Beside a `$ref` | Has no effect | Has no effect | Counts |
| A new description or limit for a field that is a `$ref` | `allOf` around the reference | `allOf` around the reference | Beside the reference |
| "One of", "any of" | Not there. Refused | There | There |
| One fixed value | A list with one entry | A list with one entry | `const` |
| Examples of a field | One. More than one is refused | One. More than one is refused | A list |
| "Deprecated" for a field | Not there. Refused | There | There |
| Fields with free names, with a rule for the names | Not there. Refused | Not there. Refused | There |
| Another language for schemas | No | No | `jsonSchemaDialect`. A known draft is used. An unknown one is refused, as in the import |

The importer has most of these rules already. The planner uses the same list, so reading and writing cannot say different things.

## 5. Where a schema can stand

| Place | In phase D |
| --- | --- |
| `components/schemas`, `definitions` | Changed in place |
| Inside of a request or a response | Changed in place. The definition in UDM got its name from the application. Giving it another name is refused, because the original has no place for it |
| `components/requestBodies`, `components/responses`, `responses` | A shared place. All operations that use it are listed |
| `components/parameters`, `components/headers`, `parameters` | The same |
| The body parameter of 2.0 | Its schema is changed as any other |
| Callbacks and webhooks | Not imported, so not changed there. If they use a schema that changes, they are listed |
| Forms, files, cookies | Not imported. They stay as they are. They are listed if they use a changed schema |

**Several types of content.** The import takes one, normally JSON.

| The other one | What happens |
| --- | --- |
| Refers to the same schema | It changes too, and is listed |
| Has the same schema, written twice | A question: change both, or only the one that was imported. **The import says nothing about this today**, so without a question the two would differ from then on, and nobody would know |
| Has another schema | It stays. The report says so |

**New and removed definitions.** A new definition that is used goes into the list of schemas of this version. A removed one is taken out only if nothing uses it any more, as with JSON Schema.

## 6. Parameters and headers

UDM has one object for the path, one for the query and one for the headers of an operation. The original has a list, or, for the headers of a response, names with a value.

| Change in UDM | In the original |
| --- | --- |
| Description | At the parameter, where the import reads it. If it stands at the schema, it is changed there |
| Required | `required: true` or `false` at the parameter. A path parameter is always required, so this is refused |
| Limits, formats, default, examples | At the parameter in 2.0. In its schema in 3.0 and 3.1, or where the import found it |
| Type, one simple type for another | Written, if default and examples still fit |
| Type, to a list or an object | **Refused.** `style`, `explode` and `collectionFormat` say how it looks in the address. This would have to be decided too |
| Name, in the query or a header | Written, if no other parameter of this operation has it. Upper and lower case do not count in headers |
| Name, in the path | **Refused.** The name is also a part of the address, and in other operations of the same address |
| Add, remove, or put into another group | **Refused** in this phase |

**A shared parameter** can stand in `components`, or once for all operations of an address. Then *Change for everything that uses it* lists all of them. *Only here* would need a copy in the operation. This is not in this phase.

## 7. Shared schemas, and the effect on the API

### An operation is not "not imported"

A use has one of three kinds. Today there are only two.

| Kind | Example | What happens |
| --- | --- | --- |
| **Shown in UDM** | Another field has the same place | As today: a decision |
| **A use in the API** | The answer of `GET /orders` | **New.** It is listed, with method, address, line, and where it is used |
| **Not known in UDM** | A schema that was not chosen, a callback, a form | As today: it is listed and has to be confirmed |

### What the architect sees

The preview of *Change for all uses* gets one more part. It is the same for a schema that only one field of UDM has. This example is made up:

```text
Order / total is called amount now

  Operations that use it (3)
    GET  /orders              response 200      line 24
    POST /orders              request           line 33
    GET  /orders/{orderId}    response 200      line 52
  Not in this schema (1)
    callback "done" of POST /orders             line 44
  [ ] I have seen that this changes the API for these 4 uses
```

- The list is complete. The number is always the number of the whole list, also if only the first entries are shown.
- Operations that were not chosen in the import are listed too, and marked.
- For a description or an example, the operations are listed, but there is nothing to confirm.
- The answer is stored as the decision *for all* of today. If later another operation uses the schema, the original is another one, and the decision does not count any more. This works today already.

### What is said about callers

A sentence is only given where a rule is certain. **There is never "compatible" or "safe".**

| Change | In a request | In a response |
| --- | --- | --- |
| Another name or type | Calls of today can fail | Who reads it may not find it |
| Required now | Calls without it can fail | No sentence |
| Not required any more | No sentence | Who reads it may miss it |
| A stricter limit | Calls of today can fail | No sentence |
| A looser limit | No sentence | A reader may get values that it does not expect |

Everything else says: *It is not known what this means for callers.* A full comparison of two versions of an API is a function of its own, and is not in this phase.

**Mappings and integrations** are shown as today, in a part of their own. An integration has a copy of the method and the address. Phase D does not change either of them, so the copy stays right.

## 8. What names a schema or a field without a reference

A `$ref` is followed today. These are only text, and would be wrong after a change of a name.

| | Example | What happens |
| --- | --- | --- |
| **Discriminator, the field** | `propertyName: kind` | Changed with the field, if all alternatives change. If not, refused |
| **Discriminator, the schema** | Without a `mapping`, the name of the schema is a value in the message | A new name of the schema is **refused**, because messages would change. With a `mapping` for it, the mapping is changed, and the value stays |
| **Links between operations** | `$response.body#/id` | A new name of a field that is named there is refused, with the line |
| **Callbacks** | `{$request.body#/url}` | The same |
| **Form encoding** | `encoding: { photo: … }` | The same |
| **Examples and defaults** | An example has the old name, or a value of the old type | It stays as it is. The report names each one that does not fit any more, with its line. The application does not write examples again |
| **Extensions** | `x-…` | They stay. If one contains the old name as a text, the report says so |

An entry that is not understood is never passed over: a new name is refused if something could mean it and this is not certain.

## 9. JSON, YAML and several files

**YAML** is changed in place with what is there for JSON Schema: comments, order, anchors and the way values are written stay. OpenAPI adds cases that need tests:

- status codes such as `200:`, which YAML reads as a number;
- addresses as names, with `/`, `{` and `~`;
- anchors for whole responses or lists of parameters;
- names such as `on` and `no`, and versions such as `2.0`.

**Several files.** A reference can lead to a schema, a parameter, a response or a whole path in another file.

| Case | What happens |
| --- | --- |
| The place is in another file that was chosen | This file is changed. All changed files are named, and come as `.zip` |
| The other file is no OpenAPI file, but only has a schema | It gets the version of the main file, as in the import. If its `$schema` says another draft, this counts |
| A file is missing | Nothing is downloaded. What needs it cannot be imported, as today. If a file is missing, it could use every place. So what it could use cannot change then, see [D5](#20-what-checkpoint-d5-has) |
| An address on the internet | The same |
| Another API, outside of the project, uses the file | This cannot be known. The preview says that only the chosen files were looked at |

**One file, two schemas.** If parts of one file were imported as two schemas, each export has only its own changes. The export names the other schema. They are not put together, because this could hide a conflict.

## 10. Decisions and refusals

The decisions stay the same: *for everything that uses it*, *only here*, and *undo this change*. There is one new question, for a schema that is written twice for two types of content.

*Only here* makes a copy of the schema for one operation. The copy gets its name in the list of schemas of this version.

**Refused in phase D, each with its reason:**

- the name of a path parameter; adding or removing a parameter; a parameter that becomes a list or an object;
- null, "one of" and everything else that [the version](#4-the-three-versions) does not know;
- a new name for a schema that is a value in a message;
- a new name for a field that a link, a callback or an encoding names;
- a change of the method, address, status code or type of content. UDM does not have them;
- everything that is refused for JSON Schema today.

Nothing is refused by exporting something else. *Another format* stays a separate choice.

## 11. Projects that exist

| | |
| --- | --- |
| UDM 0.1 and 0.2, BMDL | Do not change |
| The file with the links | Does not change, so there is no new version of it. All that is needed can be read from the original |
| Imports of readings 1 to 6 | Each is read in its own way. If a link is not certain, the change is refused, and *Read the original again* is offered as today. Never by itself |
| Schemas without an original | As today: *Connect with the original* first |
| Path and query groups with the same link | They are told apart while reading. Old files with links need no change. This is tested with an import of today, before anything is changed |

If a checkpoint finds that the file with the links does have to change, the work stops for a review.

**Why nothing of OpenAPI goes into UDM.** A mapping needs to know what a message contains. The method, the address and the status belong to an interface of an integration, and are there already. The rest is only needed to write the original, and the original has it. No reason for a change was found.

## 12. Checks and tests

**Before a file is given out:**

1. Read again, it gives the schema as it is now, with the same links.
2. Outside of the planned places, each byte is the same.
3. Everything that UDM does not know is still there: paths, security, servers, extensions, examples.
4. Every reference that led somewhere still does.
5. The list of operations is the same, with the same methods and addresses.

**Tests:**

| Test | How |
| --- | --- |
| Is the file valid? | The official description of 3.0 and 3.1 is in the validator that the tests use already. A file may have mistakes from before, but no new one |
| 2.0 | Its official description is in [the tests](./tests/fixtures/openapi-2.0/README.md) |
| Does the schema mean what was asked for? | Random messages, checked with an independent validator before and after. Schemas of 2.0 are checked as draft 4, after what is only in OpenAPI was replaced |
| Real files | All 44 files, with changes in each kind of place. Each result is written, or refused with a reason |
| Random files | Small API files with shared schemas, parameters and several types of content, in all three versions, as JSON and YAML |
| The list of operations | A second, simple program finds the uses too, and both lists have to be the same |
| The checks themselves | Some tests damage the result on purpose. It has to be noticed |
| JSON Schema | The results for all 153 schemas stay the same. The 1,851 trial changes that are written today still are |
| The page | Keyboard, both themes, automatic accessibility checks, and the longest list with 114 operations |

## 13. Checkpoints

Each one ends with a report and a review. A later one is not started before.

| | Content | Done when |
| --- | --- | --- |
| **D1. Foundation** | The links are certain. The list of uses in the API. The checks know OpenAPI. **Still nothing is written** | Without a change, all 44 files come back the same. The second program finds the same uses. The results for JSON Schema are the same |
| **D2. Named schemas** | Changes in `components/schemas` and `definitions`, in one file, for 2.0, 3.0 and 3.1, as JSON and YAML. The list of operations in the preview. [What has a name but no reference](#8-what-names-a-schema-or-a-field-without-a-reference) | Each trial change is written or refused with a reason. Paths, security and extensions are the same after each one |
| **D3. Requests and responses** | Schemas inside of operations, shared requests and responses, several types of content | The same. No second copy of a schema is forgotten without a question |
| **D4. Parameters and headers** | [Section 6](#6-parameters-and-headers) | The same, for each kind of parameter in each version |
| **D5. Several files** | References over files, changed files as `.zip`, one file with two schemas | The same. No file is changed that is not named before |
| **D6. Validation** | Real files, random files, old projects, speed, the page, documents | All tests of section 12. A list of what stays refused, with numbers |

Until D5, a change in an API with several files was refused with this reason.

**D1 and D2 bring the most.** Together, they cover the named schemas, which is where the trial wrote 292 changes. If the work has to stop early, it can stop after each one.

## 14. Risks

| Risk | What is done |
| --- | --- |
| A change of a common schema reaches a hundred operations, and nobody reads the list | Grouped by request and response, with the number first. The confirmation names the number |
| A change for OpenAPI breaks JSON Schema | The comparison of all 153 schemas is a part of every checkpoint |
| A use is missed, because it is only a text | [Section 8](#8-what-names-a-schema-or-a-field-without-a-reference), and a second program for the list |
| The trial files are too similar | 35 of the 44 come from one tool. Real files from your integrations would help. They stay on your computer |
| Very large files | The largest here has 1.5 MB, and some of its trial changes ran into the time limit. It is measured in D1, before more is built on it |

## 15. Decisions

All five were approved as recommended.

| | Question | Decision |
| --- | --- | --- |
| 1 | Has a use by an operation to be confirmed, also if the operation was imported? | **Yes**, once for each change that is more than a description or an example. An imported operation has callers too |
| 2 | Refuse the name of a path parameter, and adding or removing parameters? | **Yes**, in this phase. They change the address or the shape of a call |
| 3 | If the same schema is written twice for two types of content: ask? | **Yes.** Without an answer, nothing is written |
| 4 | The official description of OpenAPI 2.0, for the tests | Added, with the licence (Apache 2.0) and where it comes from. The tests never download anything |
| 5 | Start with D1 and D2 only, and decide about the others afterwards? | **Yes**. D2 starts after the review of D1 |

Added with the approval: that every link is still certain does not mean that callers are not concerned. Both are said apart, and it is never said that a change is compatible if this is not known.

## 16. What checkpoint D1 has

### What is new

| Part | What it does |
| --- | --- |
| [openapiPlaces.ts](./src/domain/convert/openapiPlaces.ts) | One table of what 2.0, 3.0 and 3.1 can say. Reading and writing use the same one. It knows every place of a schema in an API, and which operations use it: method, address, part of the message, status, type of content, line |
| [surround.ts](./src/domain/convert/surround.ts) | What the planner has to know about a file around its schemas: where names are, and where definitions go. It also has **the switch** that says which formats are written. OpenAPI is not switched on |
| [openapiRefuse.ts](./src/domain/convert/openapiRefuse.ts) | Why a change is not written, for each kind of change |

The planner, the text changes, the decisions, taking back, and reading the result again are those of JSON Schema. The check for lost information now also compares everything around the schemas exactly.

### What the four causes of the trial are now

| Cause | Now |
| --- | --- |
| Operations count as something that was not imported | Solved. A use by an operation is known as such |
| Path, query and header groups have the same link | Solved. They are told apart by the links of their fields. If this is not certain, nothing is found |
| The check does not know what is around a schema | Solved. A changed operation, status, parameter, security or extension is noticed |
| A parameter is not a field of an object | As planned, D4 |

### Where schemas are found

| Place | Found | Its uses are listed |
| --- | --- | --- |
| Named schemas; `$defs` in 3.1 | Yes | Yes |
| Inside of a request or a response, also a shared one | Yes | Yes |
| Parameters and headers, of an operation, an address, or shared | Yes | Yes |
| Callbacks, webhooks (3.1), forms, cookies, headers of a form part | Yes, but they are not imported | Yes |
| Several types of content | Yes, and whether the others are a reference, a copy, or different | Yes |
| Other chosen files | Yes | Yes |
| A file that is missing, an address on the internet | No | It is said that this is not certain |

### Results

| Check | Result |
| --- | --- |
| 44 real OpenAPI files, without a change | All come back byte for byte |
| 30,786 places in these files, with 85,223 uses, compared with a second program | No difference |
| 784 trial changes in these files | All refused, each with its reason |
| JSON Schema and all other formats: 166 files imported by the version before and by this one | The same |
| 1,509 trial changes in JSON Schema, by both versions | The same. 1,215 are written by both. Two very large files were stopped at the time limit, so not all of their changes were tried |
| The largest API here, with 334 operations | The list of uses takes 0.12 seconds |

**Is it ready for D2?** In the tests only, the switch was turned on, to see what the planner can do. This is no function of the application.

| Change in the 44 files, only in this trial | Written | Decision needed | Refused |
| --- | --- | --- | --- |
| Named schemas (468) | 446 | 15 | 7 |
| Content of a response (36) | 29 | 0 | 7 |
| Parameters (216) and headers (8) | 17 | 39 | 168 |

- In the tests with small APIs, each result that was written is valid by the official description of its version, and means what was asked for.
- The refused changes of parameters are the missing D4. The checks stopped each one that was found wrong. The 17 written ones were not looked at one by one.

### What was found and corrected

- **Forms that a version does not have.** The planner wrote null as a list of types into 3.0, which is not valid. In 2.0, the official description even accepts it, but the text of 2.0 does not have it. The checks did not notice, because the import is patient. They do now: such a result is not given out.
- **A field that is called "default", "examples", "enum" or "const".** The check for alternatives did not look into it, also in JSON Schema. It could miss that a change concerns other alternatives. It looks now.

### What D2 had to decide or build

All of this is done, see [section 17](#17-what-checkpoint-d2-has).

| | |
| --- | --- |
| **Writing in the way of each version** | Null in 3.0 as `nullable`; a description beside a reference in 2.0 and 3.0 with `allOf`; one example as `example`; `byte`, `float` and `double` as `format`. Until then, these are refused |
| **Taking null away in 3.0** | The planner does not know `nullable` yet. Refused |
| **The list of operations** | The data is there. The part in the preview and the confirmation are not |
| **Names without a reference** | [Section 8](#8-what-names-a-schema-or-a-field-without-a-reference). A discriminator is followed for the uses. Links, callbacks and encodings that name a field are not checked yet |
| **A remark about a name** | *This name is still in the original* comes too often in an API, because names there are common words |

Also open, for later checkpoints: the question for a content that is written twice (D3; it is recognized and refused today), parameters and headers (D4), and changes in another file (D5).

No reason was found to change UDM, BMDL, the file with the links, or the way older imports are read.

## 17. What checkpoint D2 has

Changes in `components/schemas` (3.0, 3.1) and `definitions` (2.0), in one file, as JSON and as YAML.

### What is new

| Part | What it does |
| --- | --- |
| [jsonUpdate.ts](./src/domain/convert/jsonUpdate.ts) | The same planner as for JSON Schema. It now writes in the way of each version |
| [openapiNames.ts](./src/domain/convert/openapiNames.ts) | Names that are only a text, examples that show the old state, and what can go wrong for callers |
| [ApiUses.vue](./src/ui/convert/ApiUses.vue) | The list of operations |
| [ChangeForAll.vue](./src/ui/convert/ChangeForAll.vue) | The part that shows and confirms "change for all uses" also confirms a change of the API |
| A new state in the export: **To confirm** | The change can be written, but somebody has to agree to what it does to the API |

The confirmation is a decision like the others. The format of the file with the links did not change.

### How each version is written

| What | 2.0 | 3.0 | 3.1 |
| --- | --- | --- | --- |
| Null | Refused | `nullable: true`, and null in a list of values | `type` with "null" |
| Null of a reference or of several kinds | Refused | One more alternative that allows only null | One more alternative |
| Something new beside a reference | The reference goes into `allOf` | The reference goes into `allOf` | Beside it |
| Examples | One, as `example` | One, as `example` | Several, as `examples` |
| Binary | `format: byte` | `format: byte` | `contentEncoding` |
| Float | `format: double` | `format: double` | `format: double` |
| Anything but null | Refused | Refused | A list of types |
| Several kinds | Refused | `oneOf`, `anyOf`; no list of types | All |
| A rule for the names of fields | Refused | Refused | Yes |

### What is asked, and what is only shown

| Change | What happens |
| --- | --- |
| A description, an example, the name of a schema | Written. The operations are listed |
| Any other change of a schema that an operation uses, also over other schemas | **To confirm.** The operations are shown with method, address, request or response, status, type of content and line. An operation that was not imported is marked |
| A change of a schema that no operation uses | Written |
| It is not certain which operations use it | Refused, with the reason |

The application says in separate sentences that the references are right, and that it is **not known** whether callers still work. It lists what can go wrong, for example *Calls without it can fail*. It never says that a change is compatible.

### Names without a reference

| Name | What happens |
| --- | --- |
| The field of a discriminator gets another name | Both are written, if the change is for all of its schemas. Otherwise it is refused |
| This field goes, is optional, or gets other values | Refused |
| A schema whose name is a value in the messages gets another name | Refused, because messages would change |
| The same, but a mapping of the discriminator has a value for it | The mapping leads to the new name. The value stays |
| Alternatives beside a discriminator | Refused |
| A field that a link, a callback or the encoding of a form names | Refused, with the line |
| Examples that show a changed field | Not changed. The report says in which lines they are |

### What is still refused

| Change | Until |
| --- | --- |
| The content of a request or a response that has no name of its own | D3 |
| Parameters and headers | Not in D2, see [D4](#19-what-checkpoint-d4-has). New ones, other names of path parameters and taking one out stay refused |
| Any change in an API with several files | Came with [D5](#20-what-checkpoint-d5-has) |

### Results

| Check | Result |
| --- | --- |
| 44 real OpenAPI files, without a change | All come back byte for byte |
| 1,258 trial changes of named schemas in these files, each question answered with "for all" | 1,104 written, 12 stay a conflict, 140 are null in 2.0 and refused, 2 refused for another reason |
| Written files, checked with the official description of their version | None became invalid |
| 80 random APIs for each version, each with a random change | Written correctly, or refused with a reason |
| 1,506 trial changes in JSON Schema, before and after D2 | The same |
| The largest file here, 1.5 MB | About 2 seconds until the question, about 1 second after it |

In five very large files, the trial stopped at its time limit, so not all of their changes were tried. Three of the 44 files are not valid by the official description before any change.

### Null of a reference, checked with messages

3.0 has no null of its own. So a reference that can be null gets one more alternative: `anyOf: [{$ref}, {type: string, nullable: true, enum: [null]}]`. In 3.1, this alternative is `{type: "null"}`. The check compares messages before and after: exactly the same ones have to be accepted, and null.

| Checked with | 3.0 | 3.1 |
| --- | --- | --- |
| `@hyperjump/json-schema`, which is a part of the tests | 135 of 135 as intended | 119 of 119 |
| `kin-openapi` for Go | 135 of 135 | 119 of 119 |
| `openapi-schema-to-json-schema` with Ajv (3.1: only Ajv) | 135 of 135 | 119 of 119 |

- Each case is a kind of schema (19 or 18) at one of the places where a reference can stand, with 31 messages. The two others are not a part of the project. They were on the computer already, and nothing was downloaded.
- Refused, with a reason: null would fit two alternatives of `oneOf`; rules beside the reference that 3.0 ignores, and that would begin to count.
- Another form is often seen: `nullable: true` beside `allOf`. It is not used, because the tools do not agree about it: `kin-openapi` accepts null there, and `@hyperjump/json-schema` does not, as 3.0.3 wants it.

### What was found and corrected

- **A question without an answer.** A change could be shown as *To confirm* although it was not possible after that. There was no button and no reason. It now says that it is not possible, and why.
- **A question that got lost.** Beside a change that is never possible, another change could not be confirmed.
- **A new schema and the field that uses it.** They were tried one without the other, so no question was offered.
- **A heading of the wrong level** in the list of operations, for screen readers.

### Limits

- A name inside of an example, a description or an extension is not changed. For examples and extensions near to the change, the report says so.
- "What can go wrong" knows names, types, required, null and simple limits. For a pattern, for example, it says nothing. The sentence that it is not known is always there.
- In 3.0, null of a reference is written as an alternative that allows only null, see below. A generator of TypeScript types shows it as `B | ("" | null)`: null is there, and an empty text that the schema does not allow.

### What D3 needs

The list of operations and the confirmation are there. D3 has to build the question for a content that is written for several types: change one, or all of them. Today this is recognized and refused.

## 18. What checkpoint D3 has

Changes of schemas that are written into a request or a response, in one file, for 2.0, 3.0 and 3.1, as JSON and YAML.

### Where

| Place | 2.0 | 3.0 and 3.1 |
| --- | --- | --- |
| Request | The parameter with `in: body` | `requestBody` of an operation |
| Response, for each status and for `default` | `responses` of an operation | `responses` of an operation |
| Shared parts | `responses` | `components/responses`, `components/requestBodies` |

Each place is its own. The same content in two operations, or for two statuses, is two places, and only the changed one is written. A schema inside of an operation that only refers to a named schema **is** this named schema.

### Several types of content

The import takes one type of a content, JSON first. What the others say decides what happens:

| The other type | What happens |
| --- | --- |
| Refers to the same named schema | There is only one schema. It changes for all, and all types are in the list of operations. One type alone is not offered |
| Has a copy that says the same | For each copy, you choose **Changes too** or **Stays as it is**. Nothing is chosen before. Each copy is shown with method, address, status, type and line |
| Says something else | It is not changed. The report says so, with the line |

- The type that the import took always changes. Otherwise the schema and the file would say different things.
- After each choice, exactly this choice is tried and checked. The lines, the operations and the confirmation belong to it. Another choice has to be confirmed again.
- The question is also asked for a description or an example.
- If a choice is not possible, the reason is shown. Example: in YAML, both types can be one text (`&a` and `*a`). Then they change together or not at all.
- In 2.0, one schema is for all types. They are shown beside the operation.

The choice is a decision like the others, one for each copy, with the rule `media`. UDM, BMDL and the version of the file with the links did not change.

### Shared parts

- For a shared response, all of its operations are shown and change together. To change only one of them, it would need a content of its own in the original. The application says this, and does not do it.
- A rule that comes from a named schema over `allOf` can be changed for all, or this use gets a copy of its own. The named schema does not change then. This is not offered while the content has copies for other types, because nobody could say which of them gets it.

### What is still refused

| Change | Reason |
| --- | --- |
| Taking the content of a request or a response out | It has to be done in the original |
| Another name for such a content | The application made the name from the place |
| Parameters and headers | Not in D3, see [D4](#19-what-checkpoint-d4-has) |
| Any change in an API with several files | Came with [D5](#20-what-checkpoint-d5-has) |
| One type alone, if the other one needs something that would be gone | The report names the reference |

### Results

| Check | Result |
| --- | --- |
| Each kind of change, in four places, three versions, JSON and YAML, for one, two and three types | Written and valid, or refused with a reason. An independent validator accepts and refuses the right messages |
| 150 random APIs for each version, with random choices | Only the chosen places are different |
| 44 real files, without a change | All come back byte for byte |
| 91 trial changes of requests and responses in them | 80 written, 11 are null in 2.0 and refused |
| 30 files made from the real ones, with 337 contents written into the operations | 889 trials: 804 written, 85 refused |
| 1,507 trial changes in JSON Schema, before and after | The same |
| A file of 470 KB with three types | About 1 second for the question, 1 second for another choice, half a second after it |

In these 30 files, all changes were written except null in 2.0 (85). No written file was invalid, and a comparison that does not know the application found no change in a wrong place. The real files themselves have no content with a copy for another type, so this part was tried only with the files made for it. In a few large files, the trial stopped at its time limit.

### What was found and corrected

- **A copy of its own was never offered if an operation uses the schema** (since D2). The confirmation of the operation took the place of the decision about the copy. Now both are kept.
- **A confirmation could be ticked while another choice was still being tried**, and was then lost. The box waits for the result now.

### Limits

- Some copies for one use are not offered, because the fields would come in another order when the file is read again. This was so before, and is the same for JSON Schema.
- For 2.0, the messages are checked as JSON Schema draft 4, on which it is built.
- The messages of D3 were checked with one independent validator. For null of a reference, there were three (see D2).

### What D4 and D5 need

- **D4:** parameters and headers are recognized, and have their place, operation and line. What is missing is the writing for 2.0, where a parameter is its own schema, and for a parameter with `content`.
- **D5:** the choice of types and the list of operations work inside of one file. For several files, the operations of all files have to be found first, and a copy could be in another file.

## 19. What checkpoint D4 has

Changes of parameters and headers, in one file, for 2.0, 3.0 and 3.1, as JSON and YAML.

### Where

| Place | 2.0 | 3.0 and 3.1 |
| --- | --- | --- |
| Path, query and header parameters of an operation | `parameters` of the operation | The same |
| Parameters for all operations of an address | `parameters` of the address | The same |
| Shared parameters | `parameters` of the file | `components/parameters` |
| Headers of a response, for each status and for `default` | `headers` of the response | The same |
| Shared headers | Not in this version | `components/headers` |

A parameter is known by its name, its kind (path, query or header) and who has it. A query parameter `id` and a header `id` are never mixed up. A header of a response is a place of its own, with its status.

Cookies and form fields are not imported, so they cannot be changed.

### How each version is written

| Change | 2.0 | 3.0 and 3.1 |
| --- | --- | --- |
| Name | `name` at the parameter. For a header of a response, the key in this response | The same |
| Description | At the parameter, or where the import read it. Beside a reference, only this reference changes | The same |
| Required | At the parameter. A header of a response cannot say it | At the parameter or header |
| Type, limits, default | At the parameter itself | In its schema |
| Examples | No place, so refused | At the parameter or in its schema, where the import read them |
| Deprecated | Cannot be said, so refused | At the parameter |

### How a value is written in the call

`style`, `explode`, `collectionFormat` and `allowReserved` are never changed.

- One simple type for another is written. The default and the examples have to fit the new type. If not, this is a conflict.
- A single value cannot become a list or an object, and a list cannot become a single value.
- This is also checked for a named schema that a parameter uses. So a change of a named schema that D2 allowed can be refused now, if a parameter would be written in another way.
- An object in the query can be spread into one query parameter for each field. Another field name is then another query name. The report says so, and the change is refused if the name is already there.

### Shared parameters and headers

- All operations that use it are shown and confirmed, also the ones that were not imported.
- If the schema has the parameter once for each operation, all of them change together. The preview lists them.
- *Only here* is not offered. It would need a copy in the operation.
- The name of a response header belongs to its response. Its limits can belong to a shared header, and then change for all that use it.

### Names that would collide

A name is refused if the operation has it already, or if an operation has its own parameter in place of the one of the address. Upper and lower case do not count in headers. It is also refused for a name that OpenAPI ignores in headers (such as `Authorization`), and for a name that a security rule uses. Names in links and callbacks change too if this is certain.

### What is still refused

| Change | Reason |
| --- | --- |
| Another name for a path parameter, or making it optional | It is a part of the address |
| Adding, taking out or moving a parameter or a header | It changes how the API is called |
| To or from a list or an object | UDM does not know how it is written in the call |
| Exchanging two names in one step | Each change is confirmed alone, and one alone would collide with the other |
| Null | A parameter has no null, except with `content` |
| Any change in an API with several files | Came with [D5](#20-what-checkpoint-d5-has) |

### Results

| Check | Result |
| --- | --- |
| Each kind of change, in each place, three versions, JSON and YAML | Written as in a file made by hand, or refused with a reason. All written files are valid OpenAPI |
| Random APIs, checked by a second program | Only the right places are different |
| 44 real files, without a change | All come back byte for byte |
| 933 trial changes of parameters and headers in them | 549 written, 376 refused, 8 conflicts |
| The trials of D2 and D3, before and after | The same result for each change that was tried both times |
| 1,497 trial changes in JSON Schema, before and after | The same |

- Of the 549 written files, 494 are valid. The other 55 come from two files that were not valid before (27 parameters in each have a type that OpenAPI 2.0 does not allow there).
- These two files were checked again with 74 written changes, more than the 55. The messages of the validator are exactly the same before and after. With the 27 old mistakes set aside, in memory only, each result is valid. No changed parameter is one of the 27. Double names, names in the address and references are the same too. So no change brought a new mistake. The old ones are still there.
- No change was found in a wrong place.
- The 376 refused ones are mostly lists (117), *deprecated* and examples in 2.0 (148), and path parameters (104).
- For five large files, the trial stopped at its time limit. The real files have only 17 headers of responses, and only two of the files with parameters are 3.1. The tests made by hand cover these.

### What was found and corrected

- **In 2.0, a new type for a required parameter was a conflict.** `required` was read as the rule of an object with this name. In a parameter it only says that it has to be there.

### Limits

- In one real 3.1 file, a change with its confirmation needed up to 7.5 seconds. This was measured while 14 trials ran at the same time.

### What D5 and D6 need

- **D5:** a shared parameter or header can be in another file. Then its operations have to be found in all files.
- **D6:** speed for large files, and more real files for 3.1 and for headers of responses.

## 20. What checkpoint D5 has

Changes in an API with several files, for 2.0, 3.0 and 3.1, as JSON and YAML. Also: one file that several schemas come from.

### What can be in another file

| Part | In another file |
| --- | --- |
| Schema | In a list (`definitions`, `$defs`, `components/schemas`), at the top of a file, or the whole file |
| Parameter, response, request, header | Yes |
| All operations of an address | Yes |
| JSON Schema | Yes. If it has its own `$schema`, this counts for how it is written |

- A change is written where the part is described. References change only if a name changes.
- A new schema always goes into the main file. The other file then refers to it.
- Two different paths to one file are one file.
- References in a circle are followed once.

### Which files and operations are affected

1. The application starts at the main file and follows every reference in the files that were chosen.
2. It goes through all operations of the main file, and lists where each part is used. It does this also for other APIs among these files. Their operations are shown with the name of their file, and with *was not imported*.
3. A file is changed if a changed part, or a reference to a new name, is in it. All others stay as they are, byte for byte.

If this is not certain, the change is refused:

| Case | What is refused |
| --- | --- |
| A reference leads to a file that was not chosen, or to an address on the internet | What the missing part could use, see below. This also counts for an API with one file |
| A reference could mean two things | The same |
| Another API among the files has another version of OpenAPI | Every change, because the same part would be read by two sets of rules |
| A reference leads to nothing inside of a file that is there | Nothing. The report says that the list may not be complete |

Nothing is downloaded.

### What a missing part could use

OpenAPI says what each kind of part can refer to. A schema refers to schemas, and to nothing else. So a missing schema cannot use a parameter or a header. This is certain, wherever the reference is.

| Missing part | What can still change |
| --- | --- |
| Schema | Parameters and headers: name, required, *deprecated*. In 2.0 also their type and limits, because they are not a schema there |
| Header, request | In 3.0 and 3.1: the same. In 2.0, neither of them can be a reference |
| Parameter | The names of headers of a response |
| Response | In 2.0: parameters. In 3.0 and 3.1: nothing, because it can have links, and links name parameters and fields |
| Address, link, callback | Nothing |
| Example | Everything. It only contains data |
| A place that is not understood, such as `x-…` | Nothing |

Descriptions, examples and other remarks can always change.

**A schema inside of an operation** has no name, but it has an address, such as `#/paths/~1orders/get/…/schema`. Tools that put several files together write such references. So a missing schema could use it too, and the change is refused. Choosing the missing file solves this.

### What is shown before the export

For each changed file: its path, each changed declaration with its line, the operations, the mappings and integrations, and the text before and after. Files without a change are listed too. Conflicts, refusals and confirmations stand in the same report.

If one change is refused or not confirmed, there is no file at all.

### One file, several schemas

The application looks for other schemas in the project with the same original. The content of the file decides, not its name.

| Case | What happens |
| --- | --- |
| The other schema has no changes, or the same ones | The export is made |
| It changes other places | The export is made. It has only the changes of this schema, and says that the others are not in it |
| It changes the same place in another way | No file is made for either of them. Both are named, with the line |
| Its change is not finished, and is at the same place | The same, because the result is not known |
| It is not connected with its original | No file is made if a shared file would change. Connecting it solves this |

- Two rules of one declaration count as the same place, for example another type and another limit. Nobody has looked at them together.
- The results of two schemas are never put together.
- Two versions of one schema (with the same ID) are not compared. They are one schema at two times. The report names the other version, and says that its changes are not in the export.
- If another schema comes from a file with the same name and another content, the report says so. It could be a newer copy. The two are not compared, and nothing of it is in the export.

### The archive

- With several files, the export is one `.zip` with all originals: the changed ones and the others.
- The paths are the ones of the import. Only the folders that all files have in common are left out.
- An archive is not made if two paths are the same (upper and lower case do not count), or if a path would lead out of the folder.
- Before, the whole set is read again. It has to give the same schema, and no reference may be lost.
- The files of the project are not changed. The browser saves the archive as one download. What happens when it is unpacked is not in the hands of the application.

### Results

| Check | Result |
| --- | --- |
| Tests made by hand, three versions, JSON and YAML | Written as expected in the right files, others the same byte for byte. The set is put together by a second program, and is valid OpenAPI. Messages are checked against it |
| Random APIs, as one file and as four files | The same result, or refused |
| 38 real APIs with 120 files, 37 of them with more than one file | Without a change, all files come back byte for byte |
| 651 trial changes in them | 541 written, 91 refused, 19 conflicts. No reference was lost, no other file was different, and the validator says the same before and after |
| 29 real APIs, cut into four files, 988 trial changes | 814 written, 174 refused. For 986, the result is the same as with one file. The other two are explained below |
| The trials of D2, D3 and D4 | 112 changes have another result. All of them are refused now because a file is missing, see below |
| 1,509 trial changes in JSON Schema | The same |

- **The two that are different:** with one file, a named schema that nothing uses is imported too, and then stands against the change. With several files, only what is used is imported from the other files.
- **Speed:** four files need the same time as one, about 1.0 second for an API with 1.5 MB. With a second schema from the same files, it was 1.8 seconds.

### The changes that are refused now

D5 first refused every change if a file was missing. The review looked at each result that was different: 134 changes, in three real files. In each one, a single schema is missing. The first report said 98. It had not counted 36, because they were compared by another name.

| Before | With the first rule | Changes | With the final rule |
| --- | --- | --- | --- |
| Written | Refused | 22: names, required, *deprecated*, and in 2.0 types and limits of parameters | Written again. A missing schema cannot use them |
| Written | Refused | 10: type, limit or default of a parameter in 3.0 and 3.1 | Refused. They are in a schema |
| Written | Refused | 52: named schemas | Refused. The missing schema could use them |
| Written | Refused | 45: schemas inside of an operation | Refused, for the same reason |
| Conflict | Refused | 5: named schemas | Refused. There was no result before either |
| Refused or conflict | Written | 0 | |

### What was found and corrected

- **Too much was refused if a file was missing.** Now only what the missing part could use.
- **A newer copy of an original was passed over without a word.** Now the report names it.
- **A place that gives several fields named only one of them.** So a mapping of the other field was missing in the list of its file.

### What is still refused

| Change | Reason |
| --- | --- |
| *Only here* for a part of another file | A copy is only made inside of one file |
| Moving a part that is not in the main file | The same |
| A schema that is a whole file cannot be taken out | The file would be empty |
| Everything that D2, D3 and D4 refuse | See there |

### Limits

- Only the files that were chosen, and this project, are looked at. Other APIs that use the same files are not known.
- A newer copy of a file is only noticed if it has the same name. It is never compared.
- A named schema in another file that nothing in the main file uses is not imported.
- Among the real APIs, most have two or three small files. For large ones, the APIs were cut by a script.

## 21. What checkpoint D6 has

D6 only checks. It has no new function, and no mistake was found in the application. New are three tests that go the whole way in the browser.

### Is the result right?

| Check | Result |
| --- | --- |
| 44 API files, 2,984 changes. For the largest files, a time limit ended the trial early | 2,296 written, 679 refused, 9 in conflict. No file that was valid is invalid afterwards |
| Small messages before and after, checked with an independent validator | 579 changes, 1,931 messages. Each one is accepted or rejected as asked |
| A file with mistakes from before | 37 changes. The validator says the same before and after. This does not say that the file is valid |
| 38 real APIs with several files | 651 changes: 541 written, 91 refused, 19 in conflict. No reference is lost, and files without a change are the same, byte for byte |
| 29 APIs, cut into 4 files | 976 changes. 974 end as in one file. 2 do not: one schema is only imported from the single file |

The messages test names, *required* and types of single fields. They do not test whole requests.

### Is everything from before still right?

| Check | Result |
| --- | --- |
| Schemas that 12 earlier states of the application imported, with all six ways of reading. 25 to 34 files each | All are opened, and come back byte for byte. All 1,218 changes that the earlier states wrote are written now, with the same text |
| JSON Schema, 166 files compared with the state before phase D | 1,508 changes, none is different |
| Import, and export as JSON Schema, OpenAPI and XSD, for 166 files, 24 of them XSD | All the same as before phase D |
| UDM, BMDL and the file with the links | Not changed |

### Speed

**How it was measured:** one thing at a time, Node 26 and Chromium, a computer with 24 cores. Other programs of the user were running and used about a quarter of it, so the numbers are not from a quiet computer. *Median / worst*, in milliseconds, with 15 repeats, or 7 for the files over 1 MB. The changed fields are spread over the file.

| API | Size | Import | Nothing changed | Description changed | Name changed |
| --- | --- | --- | --- | --- | --- |
| Stoplight, 1 file | 1.5 MB | 154 / 180 | 261 / 331 | 1,696 / 4,545 | 3,184 / 5,909 |
| The same, cut into 4 files | 1.9 MB | 187 / 211 | 245 / 275 | 1,499 / 4,458 | 2,889 / 5,157 |
| Docker, 1 file | 464 KB | 184 / 226 | 238 / 280 | 990 / 2,970 | 1,833 / 3,306 |
| The same, cut into 4 files | 561 KB | 79 / 113 | 115 / 190 | 586 / 1,731 | 1,066 / 2,083 |
| grpc-gateway, 1 file | 237 KB | 31 / 47 | 44 / 57 | 286 / 354 | 598 / 641 |
| A real one with 3 files | 5 KB | 3 / 7 | 2 / 7 | 9 / 28 | 15 / 21 |

The slowest ones are fields that several places use. For them, the possible answers are worked out too.

In the browser, with the API of 1.5 MB, 7 times: a change of a description takes 200 / 239 ms until it is on the screen. The page *Export* is ready after 1,899 / 1,908 ms. Meanwhile, the window never stood still for more than 65 ms. With 4 files it is the same.

### What occurs in real files, and what does not

| Case | Real files | Only made for the tests |
| --- | --- | --- |
| 2.0 | 38 files, 35 of them from one project | |
| 3.0 | 4 files | Random files |
| 3.1 | 1 file, and 9 small APIs with several files | The sample *shop*, random files |
| Several files | 37 APIs with 2 or more files. The largest has 5 KB in 3 files | **Large APIs with several files: only cut by a script** |
| 2.0 with several files | None | Cut by a script, random files |
| Query and path parameters, response headers in 3.0 | Yes | |
| Response headers in 2.0 and 3.1, header and cookie parameters, form fields | None | Written by hand and random files |
| `oneOf` with a discriminator, links, callbacks, webhooks | 1 or 2 files each | Written by hand |
| Several schemas from one API, a newer copy of an original | None | Written by hand |

### The whole way

| Way | Result |
| --- | --- |
| Import, change, compare, confirm, export, save, open again, export again. With 2.0 as JSON in the light theme, and 3.1 as YAML in the dark one, both with two files | With the keyboard only. The automatic accessibility checks find nothing. The second export is the same as the first. The originals in the project are not changed |
| The confirmation is left with *Cancel* | Nothing is decided, and no file can be saved |
| *Stop* while a large file is written, then *Try again* | Works, and the window can be used in the meantime |

A person with a screen reader has not tried it.

### What stays refused

These are the reasons for the 688 changes that were refused or in conflict. A change of each kind was tried on each field, also where it makes no sense.

| Reason | Changes |
| --- | --- |
| 2.0 or 3.0 cannot say it: null, *deprecated*, an example of a parameter | 370 |
| It is not certain what else uses it, because a file is missing | 102 |
| A parameter or header that is a list: how it is written in the call is not known | 100 |
| The name of a path parameter, and that it is optional | 96 |
| Others: a default that does not fit, a rule that stands against it, several uses | 20 |

### What is left

- **Large real APIs with several files, and real 3.1 files,** are not tested enough. There are none here.
- Very many changes at once in a large API are not measured.
- The limits of [D5](#20-what-checkpoint-d5-has) stay: *Only here* and moving a part work in one file only, and other APIs that use the same files are not known.
- An update in a worst case takes about 6 seconds for 1.5 MB.

## 22. What phase D is, and what it is not

**It is an editor for the schemas in an OpenAPI file. It is not an editor for OpenAPI files.**

| Can be changed | Cannot be changed here |
| --- | --- |
| Named schemas, and schemas inside of requests and responses | Addresses, methods, operations and their names |
| Names, types, limits, texts and *required* of parameters and headers, as [section 6](#6-parameters-and-headers) and [D4](#19-what-checkpoint-d4-has) say | Adding, removing or moving parameters; the name of a path parameter; how a value is written in the call |
| What UDM can say, and the version of OpenAPI too | Security, servers, tags, links, callbacks, examples of whole messages, and `x-…` |

What cannot be changed stays in the file as it was. It is not lost, but it is not checked against the change either, except for the names that [section 8](#8-what-names-a-schema-or-a-field-without-a-reference) lists.

**What is not promised:**

- That every OpenAPI file, or every change, works. A change that is not certain is refused.
- That everything in OpenAPI is understood. What is not understood is kept and, where it can matter, named.
- That an API still works with its users after a change. The application shows the operations that a change affects. Whether it is compatible has to be decided by people.

### The backlog

These limits are accepted. Each one waits for a real need.

| Limit | What would help |
| --- | --- |
| Large APIs with several files that people maintain were not tested. The large ones here were cut by a script | One or two real ones |
| Few real files of 3.1: one, and nine small APIs with several files | More real files |
| Some cases were only tested with files made for it: 2.0 with several files, header and cookie parameters, form fields, headers in 2.0 and 3.1, several schemas from one API. See [the list](#what-occurs-in-real-files-and-what-does-not) | The same |
| Very many changes at once were not tested | A real case, to know how many are normal |
| Nobody has tried it with a screen reader. There are only automatic checks and tests with the keyboard | A person who uses one |
| Some changes are refused on purpose. See [the reasons](#what-stays-refused) | A real case for one of them |

### Tests that have to stay

| What | Where |
| --- | --- |
| All six older ways of reading | `oldImports`, `reread`, `openapiFiles` |
| JSON Schema | `update`, `updateSafe`, `updateRandom0` to `3` |
| XSD, import and export | `xsd`, `xsdWrite`, `meaning` |
| 2.0, 3.0 and 3.1 | `openapiNamed`, `openapiInline`, `openapiParameters`, `openapiParameterRules` |
| References in several files, and the archive | `openapiFiles`, `companion` |
| Confirmation of changes of the API | `openapiUpdate`; in the browser `original`, `for-all` |
| What only the original says | `onlyOriginal`, `factsUpdate`; in the browser `only-original` |
| Conflicts and refusals | `twoSchemas`, `openapiMissing`, `openapiReady` |
| Keyboard, stopping, recovery | In the browser: `journey`, `recovery`, `reread` |
