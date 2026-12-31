# Phase E: changes in the original of an XSD

**Status: all six checkpoints are built.** E1 is complete, see [section 16](#16-what-e1-has-shown). E2 is complete, see [section 17](#17-what-e2-has-shown). E3 is complete, see [section 18](#18-what-e3-has-shown). E4 is complete, see [section 19](#19-what-e4-has-shown). E5 is complete, see [section 20](#20-what-e5-has-shown). E6 is complete, see [section 21](#21-what-e6-has-shown).

Today, an XSD can be imported, and its original can be exported again if nothing was changed. A change in UDM cannot be written into it. Phase E adds this, in the way it works for JSON Schema and OpenAPI.

1. [The proposal in short](#1-the-proposal-in-short)
2. [What real files show](#2-what-real-files-show)
3. [What an edit can break without a message](#3-what-an-edit-can-break-without-a-message)
4. [What is used again, and what is new](#4-what-is-used-again-and-what-is-new)
5. [How the text is changed](#5-how-the-text-is-changed)
6. [What each part of XSD means for an edit](#6-what-each-part-of-xsd-means-for-an-edit)
7. [Which edits are possible](#7-which-edits-are-possible)
8. [Who else uses a part](#8-who-else-uses-a-part)
9. [Several files](#9-several-files)
10. [Checks before a file is given out](#10-checks-before-a-file-is-given-out)
11. [Tests](#11-tests)
12. [Checkpoints](#12-checkpoints)
13. [Risks](#13-risks)
14. [Decisions](#14-decisions)
15. [What phase E does not do](#15-what-phase-e-does-not-do)
16. [What E1 has shown](#16-what-e1-has-shown)
17. [What E2 has shown](#17-what-e2-has-shown)
18. [What E3 has shown](#18-what-e3-has-shown)
19. [What E4 has shown](#19-what-e4-has-shown)
20. [What E5 has shown](#20-what-e5-has-shown)
21. [What E6 has shown](#21-what-e6-has-shown)

## 1. The proposal in short

| | |
| --- | --- |
| **What** | A supported change in UDM is written into the XSD that it came from. Everything else in the file stays, byte for byte |
| **How** | The parts around the planner are used again. The planner itself is new for XSD, because XSD works in another way than JSON |
| **First** | Only the foundation: exact places in the text, and a list of who uses what. Nothing is written |
| **Then** | Simple changes in one place, then shared parts, then several files, then new and removed fields |
| **For reading only** | Order, choices, restriction of complex types, namespaces, substitution groups, the rules for keys, wildcards |
| **Not changed** | UDM, BMDL and the file with the links. There is no second model of the schema: what only XSD knows is read from the original each time |

## 2. What real files show

Until now, the project had 11 usable XSD files. On this computer, there are 207 different ones in installed programs. Nothing was downloaded. They are public standards: Office Open XML (ISO 29500), Java EE and Jakarta EE, Maven, Spring, the Android repository, MSBuild, WSDL and others.

| | |
| --- | --- |
| Files | 207. The largest has 242 KB |
| Can be imported as main file | 183. For 145, all of it |
| Of these, with several files | **106.** One has 17 files |
| Fields with a place of their own in the files | 17,079 |

**Not as varied as it looks:** 83 of the files are versions of Java EE and Jakarta EE. And there is no ISO 20022, UBL, SAP IDoc or schema of a company.

### Where the fields are

A place is counted once, however many schemas import it. If several rows fit, the one that is hardest to change counts.

| Where | Places | Share |
| --- | --- | --- |
| In one place, with nothing special around it | 11,860 | 69% |
| In a part that others use: a group, a base type, a global element | 2,892 | 17% |
| The text of an element with attributes | 984 | 6% |
| In a choice | 848 | 5% |
| Its name is in the path of a key | 203 | 1% |
| Beside `xs:any` | 151 | 1% |
| In a restriction, or in several alternatives | 141 | 1% |

69% is the most that the first writing checkpoint can reach. It is no promise.

### What occurs

| Part | Files with it | Part | Files with it |
| --- | --- | --- | --- |
| `xs:sequence` | 162 | Extension of a complex type | 37 |
| `xs:choice` | 108. In 79 files, one that repeats | `xs:any` | 37 |
| `xs:group` | 107 | Mixed content | 25 |
| `xs:include` | 83 | `xs:all` | 24 |
| `xs:import` | 66 | Substitution groups | 16 |
| `xs:attributeGroup` | 57 | Restriction of a complex type | 12 |
| `xs:key`, `xs:keyref`, `xs:unique` | 54 | Without a namespace | 12 |
| `xs:union` / `xs:list` | 46 / 36 | `nillable` | 2 |
| `fixed` | 26 | `xs:redefine` | **0** |

- Of 600 paths in keys, 586 are simple. So most renames can correct them.
- 7,376 of 8,690 local elements use a type with a name. Changing their type means naming another one.
- All files are UTF-8.

**Found on the way:** one file, `XMLType.xsd` of Eclipse, ends the import with an internal error instead of a reason. This was a defect of the import. It was repaired in E1.

## 3. What an edit can break without a message

26 small cases were tried with two validators that do not depend on each other: `xmllint`, and the one in Java.

| Edit | `xmllint` | Java | Meaning |
| --- | --- | --- | --- |
| An element is renamed, but not in the path of `xs:unique` | Valid | Valid | **The rule has no effect any more. Nobody notices** |
| A field of a base type is renamed, becomes required or gets another type, and a restriction repeats it | Valid | Refused | `xmllint` alone is not enough |
| Two elements with one name get different types | Valid | Refused | The same |
| The field of an `xs:key` becomes `nillable` | Message accepted | Message refused | The same |
| The field of an `xs:key` becomes optional | Schema valid | Schema valid | Messages without it are refused by the key |
| An element becomes optional before `xs:any` or before one with the same name | Refused | Refused | It is not clear any more what an element belongs to |
| A limit or an allowed value does not fit the base type; a default does not fit; `use="required"` with a default; an entry of `xs:all` occurs twice; a member of a substitution group gets another type | Refused | Refused | |

**What follows:**

- That a validator accepts the file proves little. The application has to know what depends on a name or a type.
- The tests need both validators.
- The application has no XSD validator. It checks the rules that its own edits can break, see [section 10](#10-checks-before-a-file-is-given-out).

## 4. What is used again, and what is new

| Part | Today | In phase E |
| --- | --- | --- |
| Changes since the import, decisions, undo, taking a change back | Do not depend on the format | Used as they are |
| Report, preview, confirmation, export tab, list of changed files | The same | Used. Some words change: "element" and "type" instead of "operation" |
| Several files, `.zip`, other schemas from one original | The same | Used |
| *Change for all uses*, *Only here* | The steps are general. How a use is found is not | The steps are used. The uses come from the new list |
| The order of an update: plan, write, read again, compare | In `update.ts`, mixed with parts for JSON | **Separated**, without a new result for JSON Schema and OpenAPI |
| The planner | `jsonUpdate.ts`, about 1,500 lines about words of JSON Schema | **New for XSD.** |
| Text with places | For JSON and YAML | **New for XML** |
| Who uses what | For OpenAPI | **New for XSD** |
| The import | Knows for each field where its element is | Stays. Where a type or a limit comes from is found in the new list |

### The choice: one planner, or two

| Way | For | Against |
| --- | --- | --- |
| **A. The planner for JSON learns XML** | One planner | Order, prefixes, inheritance and how often something occurs have nothing like them in JSON. Each change would risk 4,500 tested edits of JSON Schema and OpenAPI |
| **B. A planner for XSD, and everything around it shared** (recommended) | Each planner knows one format. The checks and the page stay the same | `update.ts` has to be separated first. Some ideas are there twice |
| **C. The XSD is made new from UDM** | Little work | Not allowed: it loses what UDM does not know |

## 5. How the text is changed

The file is never written from a tree. Small parts of the text are replaced.

| Topic | Rule |
| --- | --- |
| **Places** | Today's reader knows the line of an element. A new one also knows where each element, attribute and value starts and ends in the original text. It has to find the same tree as today's reader |
| **An attribute** | Only the value between its quotes changes. The kind of quotes stays |
| **A new attribute** | After the last one, with a space. If each one has its own line, on a new line with the same spaces |
| **`<xs:element …/>` that needs content** | It is opened, and keeps its attributes |
| **A new element** | On its own line, with the spaces of its neighbour and the line ends of the file |
| **Prefixes** | A new `xs:` element uses the prefix of the file at this place. A name uses the prefix that is valid there. If there is none, the change is refused, and no declaration is added |
| **Comments, spaces, order, `xs:appinfo`** | Not touched. A comment above a removed element stays, and the preview shows it |
| **Special characters** | `<`, `&`, quotes, tabs and new lines are written in the way of XML |
| **Encoding** | Stays. A character that it does not have is written as `&#x…;` in a value or text. In a name this is not possible, and the change is refused |
| **`<!DOCTYPE` and `<!ENTITY`** | Not touched. If a file uses an entity of its own, it cannot be imported, as today |

An earlier trial with 8,999 random changes of XSD text had no wrong result. It showed that the text can be changed safely, not that the right place is chosen.

## 6. What each part of XSD means for an edit

### Elements, order and choices

| Part | Rule |
| --- | --- |
| `xs:sequence` | The order is never changed. Another order in UDM is no change of the original, as decided before |
| **New element** | After the one that it follows in UDM, if both are in the same sequence. Otherwise it is asked or refused. The report says in which order messages have to be |
| `minOccurs`, `maxOccurs` | UDM has the result of all levels: an element that has to be there, in a sequence that can be left out, is optional in UDM. So they can be changed only if everything around the element occurs exactly once |
| `xs:choice` | Name, type and text of an entry can change. How often it occurs, and which entries there are, is for reading. An option that can be empty changes the whole choice |
| `xs:all` | An entry occurs at most once in XSD 1.0. So it cannot become a list |
| `xs:any` beside it | A change is only written if it stays clear what an element belongs to |
| The same element several times | UDM has one list for it. All of its places need the same type. For reading at first |
| Repeating groups | UDM has lists that do not know which entries belong together. Names, texts and types can change, numbers cannot |

### Names and namespaces

| Part | Rule |
| --- | --- |
| Namespace of the file | For reading. A change would make every message invalid |
| Local name | Changed where the element or attribute is declared. Its namespace stays |
| `elementFormDefault`, `form` | For reading. They decide if a local element has a namespace |
| Two fields with one name in two namespaces | They have two places, and the links tell them apart. Names are compared together with their namespace |
| Name of a global element, type or group | Every reference in all files changes with it, with the prefix that is valid at each place. The name of a global element is what messages start with, and a type name can be in messages as `xsi:type`. So it needs a confirmation |

### Types

| Part | Rule |
| --- | --- |
| **Another simple type** | `type="…"` gets the new name. UDM has fewer types than XSD: if UDM still says the same, `xs:token` stays `xs:token` |
| **New limits on a type of XSD** | The attribute becomes a small type inside the element. It is made from the type that was there, so `xs:token` is not lost |
| **Limits, allowed values** | Changed where they are written. A limit can be stricter than the one of the base type, never looser. A list of allowed values loses or gets only the values that are different, so that their descriptions stay |
| `xs:length` | UDM has a smallest and a largest length. If only one changes, it becomes two limits |
| `xs:pattern` | Changed if the type has one, and the new one means the same in XSD. Several are for reading |
| `xs:whiteSpace`, `xs:list`, `xs:union` | For reading |
| Simple type to complex, or the other way | Refused at first |
| **Extension** | A field is changed where it is declared. In a base type, this changes all types made from it, and all of them are shown. *Only here* is not possible, because messages can use `xsi:type` |
| **Restriction of a complex type** | For reading, and so is each base that is restricted, with everything in it. Both sides would have to change together, and `xmllint` does not find mistakes |
| `abstract`, `block`, `final` | For reading |

### Attributes and groups

| Part | Rule |
| --- | --- |
| Attribute | Name, text, `use`, type, default. A default is not possible for a required one. An attribute cannot be null |
| `xs:attributeGroup`, `xs:group` | A shared part. A change is for all types that use it, and they are shown before |
| `use="prohibited"`, `xs:anyAttribute` | For reading |
| Text beside attributes | Its type and limits belong to the extension. Changed like a simple type, but not in the first writing checkpoint |

### References and substitution

| Part | Rule |
| --- | --- |
| `ref="…"` | How often it occurs and its text belong to this place. Name, type, null and default belong to the global element, which is shared |
| Local into global, or back | Refused. It can change the namespace in messages. One exception since E3: *only here* for an element or attribute with a simple type. The new local part keeps the name and the namespace (`form`), and this is checked |
| Substitution groups | For reading: the head, its members and their types. The members have to fit the head |

### Keys

| Case | Rule |
| --- | --- |
| A name in a simple path, such as `t:item/t:id` or `.//t:item` | Changed together with the element or attribute, in every key that leads to it. The report names the key |
| A path with `*` or several alternatives | It is not certain what is meant. Refused |
| The field of a key becomes a list, gets a complex type or becomes null | Refused |
| The field of a key becomes optional | To be confirmed: messages without it are still refused by the key |
| Its simple type changes | Compared with the other end of `xs:keyref`. If the two do not fit any more, refused |
| The rules themselves | For reading |

### Null, defaults and fixed values

| Part | Rule |
| --- | --- |
| `nillable` | Only for elements. With `ref`, it belongs to the global element. Null for each entry of a list belongs to the element too |
| `default` | Has to fit the new type and its limits. For an element, it counts if the element is empty, not if it is missing. The report says so |
| `fixed` | For reading at first. UDM has it as the only allowed value, which is not quite the same. It cannot be null at the same time |

### XSD 1.1

It is no goal. `xs:assert` and `xs:alternative` contain conditions that nobody here can check. If a type or something around it has one, only descriptions can change.

## 7. Which edits are possible

| Edit in UDM | Checkpoint | Stays refused |
| --- | --- | --- |
| Description | E2 | If the text is in several languages, or contains elements |
| Name of a local element or attribute | E2 | In a restriction; in a path that is not certain; a name that XML does not have, or that is there already |
| Required, optional | E2 | In a choice or a repeating group; if it is not clear any more what an element belongs to |
| Smallest and largest number of entries | E2 | In `xs:all`; from one to many for an attribute |
| Null | E2 | For an attribute, and with `fixed` |
| Default | E2 | If it does not fit |
| Another simple type | E2 | `xs:list`, `xs:union`, `fixed` |
| Limits and allowed values of a type inside of an element | E2 | Looser than the base type |
| The same for shared parts: types with a name, groups, base types, global elements | E3 | Where a restriction or substitution group is involved |
| Name of a definition | E3 | If two would have the same name |
| *Only here*, for a simple type | E3 | If it is not stricter. For a complex type |
| Any of these in several files | E4 | [Section 9](#9-several-files) |
| Add a field | E5 | Where the place is not certain; in a restricted type |
| Remove a field | E5 | If a key needs it; if a choice would be empty |
| Add or remove a definition | E5 | If something uses it |
| Order, choices, inheritance, namespaces, keys | Not in phase E | |
| What XSD cannot say: free names, conditions, *deprecated*, `format`, examples, access | Never | The report says that XSD has no place for it |

## 8. Who else uses a part

XSD has no operations. What matters is: **which messages are different afterwards?** A message starts with a global element.

For a change of a shared part, the list shows:

- the global elements that can contain it, and so the messages that change
- the types that are made from it, and the groups and elements that use it
- parts that were not imported, because UDM does not show them
- the file and line of each

**When it has to be confirmed:**

| Case | Confirmation |
| --- | --- |
| The part is used in one place, and UDM shows it | No |
| It is used in several places, or by something that was not imported | Yes |
| The name of a global element or type changes | Yes |
| A key gets another effect | Yes |
| Only a description | No |

The list never says that a change is compatible. It says what can go wrong, for example *Messages without it are not valid any more*. Whether a system can live with this is decided by people.

**What the list cannot know:** files that were not chosen can use every global element and type too, and messages can use `xsi:type`. The report says so.

## 9. Several files

| Topic | Rule |
| --- | --- |
| `xs:include` | One namespace in several files. A change is written into the file that declares the part |
| `xs:import` | Another namespace. The same. A new reference is only written if the file has a prefix and an import for it already |
| **A file without a namespace that others include** | It takes the namespace of each one that includes it. So it is a shared part for all of them, and the list shows each namespace |
| `xs:redefine`, `xs:override` | Cannot be imported, as today. None of the 207 files has one |
| Files that include each other in a circle | Each file and each part counts once |
| Two parts with one name in one namespace | The import refuses it already. A new name must not lead to it, in all files |
| **A file is missing** | As in [D5](./PLAN_8_DESIGN.md#what-a-missing-part-could-use): what it could use cannot change. A missing XSD can use every global part, make new types from them and restrict them. So only descriptions can change. **Exception:** the namespace of `xml:lang` belongs to the W3C, is fixed, and uses nothing. 18 of the 207 files miss something else |
| Several schemas from the same files | As today: conflicts are found, and nothing is put together |
| `.zip` | As today: all files, with their folders. References by path are never changed |
| `schemaLocation` on the internet | Never opened. It counts only if the file was chosen |

## 10. Checks before a file is given out

If one of them fails, there is no file.

| Check | How |
| --- | --- |
| 1. Only the planned places are different | The text is compared outside of them |
| 2. The tree is what was planned | Both files are read and compared element by element, with all attributes, texts and namespaces. For XSD this is possible for the whole file, and it is stricter than for JSON |
| 3. Every reference leads to the same part as before | Types, elements, groups, bases, keys and substitution groups, in all files |
| 4. Every path in a key still finds the same elements | The paths are followed before and after |
| 5. The rules of XSD that an edit can break | See below |
| 6. Read again, it gives the UDM of the architect | As today |

**Rules of XSD that the application checks itself:** it is clear what each element belongs to; one name has one type in one content; no attribute is there twice; limits and allowed values fit the base type; defaults fit; a required attribute has no default; `xs:all` has no lists; the field of a key is simple and not null.

If the original breaks one of these rules already, this is not the fault of the change. It is named, and only new mistakes stop the export.

## 11. Tests

| Test | How |
| --- | --- |
| **Valid XSD 1.0** | `xmllint` **and** the validator of Java. Neither one is enough, see [section 3](#3-what-an-edit-can-break-without-a-message). Both work without the internet. `xml.xsd`, which 79 of the real files name by its address, is given to them from the computer |
| **Messages** | Random messages, valid and not valid, checked before and after with both validators. After a rename, the message is renamed too. Every difference has to be the wanted one |
| **Keys** | Messages with a value that is there twice, or that is missing, before and after each rename |
| **Who uses what** | A second, separate program, written with `lxml`, has to find the same uses |
| **Real files** | The 207 files, with each kind of change in places that are spread over the file. Each one is written, or refused with a reason |
| **Random files** | The random XSDs of today, with keys, groups, extensions and several files added |
| **The checks themselves** | Some tests damage the result on purpose. It has to be noticed |
| **From before** | All six older ways of reading, all tests of JSON Schema and OpenAPI, and the 4,500 trial edits, with the same results |
| **The page** | The whole way with the keyboard, both themes, automatic accessibility checks, *Stop*, saving and opening again |

**Files for the tests:** small ones, written by hand, for each row of [section 6](#6-what-each-part-of-xsd-means-for-an-edit), and the two of `complex_example`. The real files belong to others. They stay outside of the project, and only the numbers are written down.

**Without Java or `xmllint`,** these tests are left out, as today for `xmllint`, and the result says how many.

## 12. Checkpoints

Each one ends with a report and a review. None starts by itself.

| Checkpoint | Contents | Accepted when |
| --- | --- | --- |
| **E1. Foundation** | Places in the text; who uses what, in all files; `update.ts` separated; the checks of [section 10](#10-checks-before-a-file-is-given-out); the tests with Java; the defect in the import. **Nothing is written** | For all 207 files, the new reader finds the same tree as today's. For the 183 that can be imported, the original comes back byte for byte, and the second program finds the same uses. The checks find each of the bad cases of section 3. JSON Schema and OpenAPI give the same results for all trial edits |
| **E2. One place, one file** | The rows "E2" of [section 7](#7-which-edits-are-possible), with paths in keys | Each trial edit is written or refused with a reason. No file that was valid becomes invalid for Java or `xmllint`. No message is judged in another way than wanted. No key loses its effect. The number of written edits is reported, and compared with the 69% |
| **E3. Shared parts** | Types with a name, groups, base types, global elements, *Only here* for simple types, the list and the confirmation | The same. The second program finds the same messages. No change of something shared without the list |
| **E4. Several files** | Include, import, files without a namespace, `.zip`, several schemas from one original | The same. No file is changed that was not named before. References are complete |
| **E5. New and removed fields** | Fields and definitions, with their place in the order | The same. The report says where the new element is |
| **E6. Validation** | All tests again, speed, the whole way in the browser, a list of what stays refused | As D6. **Goal for speed:** a usual change in the largest real schema, 12 files of Word, in 2 seconds. The import of it takes 0.3 seconds today |

**Why several files come before new fields:** 106 of the 183 real schemas have several files. Without E4, not even a simple change can be written for them.

**If the work has to stop early:** after E2 for simple files, after E4 for most others. After each checkpoint, what is built can be used.

## 13. Risks

| Risk | What we do |
| --- | --- |
| **A dependency that nobody notices,** such as a key | The list of uses is built first, and compared with a second program. What is not known is refused |
| **Separating `update.ts` changes JSON Schema or OpenAPI** | It is a step of its own in E1. All trial edits have to give the same bytes |
| **The rule "clear what an element belongs to" is hard** | A small, separate check, compared with Java on random files. If it is not certain, the edit is refused |
| **UDM is simpler than XSD.** A field can come from several levels | Only edits where one place decides alone. The others are refused with the reason |
| **Too much is refused** | Measured after E2, before more is built |
| **The two validators do not agree** | Each case is looked at with the standard. None is simply believed |
| **The real files are not like yours** | One or two schemas of your integrations would help most. You can run the trial yourself, and pass on only the numbers |

## 14. Decisions

| | Question | Recommendation |
| --- | --- | --- |
| 1 | One planner for all formats, or a separate one for XSD with everything else shared? | **Separate,** see [section 4](#the-choice-one-planner-or-two) |
| 2 | Is a complex type that restricts another one, or is restricted, for reading only? | **Yes.** It concerns 12 of 207 files |
| 3 | When does a change need a confirmation? | As in [section 8](#8-who-else-uses-a-part): if it is shared, if a global name changes, or if a key gets another effect |
| 4 | If a file is missing, can only descriptions change? | **Yes,** except for the namespace of `xml:lang`. The same strict rule as in D5 |
| 5 | Several files before new and removed fields? | **Yes** |
| 6 | Can the tests use the validator of Java, if Java is there? | **Yes.** The application itself does not need it |
| 7 | Can a character that the encoding does not have be written as `&#x…;`? | **Yes.** An [earlier design](./PLAN_5_DESIGN.md#28-where-a-small-change-is-safe) said that the file becomes UTF-8. This way, less changes |
| 8 | Is the defect of the import repaired in E1? | **Yes,** with a test. It gives a reason instead of an error |

**The first step:** E1, and only E1. It writes nothing, so it cannot damage a file. And it shows if the list of uses is right, which everything else depends on.

## 15. What phase E does not do

- It is no editor for whole XSD files, and no validator.
- It does not say that a change is compatible, or that every XSD works.
- It does not change namespaces, the order of elements, choices, inheritance, keys or substitution groups.
- It does not download files, and does not read `xs:redefine` or the conditions of XSD 1.1.
- It does not change UDM, BMDL or the file with the links. If something cannot be done without this, it is refused, and the need is written down.
- Phase C, part 2, is not a part of it.

## 16. What E1 has shown

### What is built

| File in `src/domain/convert` | What it does |
| --- | --- |
| `xml.ts`, `xmlText.ts` | The exact place of each tag, name, value, comment and CDATA. Small changes in the encoding of the file. Not connected to the application |
| `xsdPlaces.ts`, `xsdPaths.ts` | Who uses what, over all files. What each path of a key leads to. What is not certain |
| `xsdRules.ts` | The rules of XSD from [section 10](#10-checks-before-a-file-is-given-out). Only new mistakes count |
| `update.ts`, `updateParts.ts`, `jsonResult.ts`, `textEdits.ts` | The shared part of the export, separated from the part for JSON Schema and OpenAPI |

### The 207 real files

| | |
| --- | --- |
| Read, with exact places | 206. The other one, `jspxml_2_0.xsd`, defines own short forms such as `&RTexpr;`. It is refused with a reason, as before |
| Places, compared with another XML reader | 61,829 elements, 79,448 attributes and 2,610 comments and similar parts. No difference |
| Can be imported | 184: 145 whole, 39 in part. It was 183. The new one is `XMLType.xsd` |
| Cannot be imported | 23: 13 name types of a file that is not there, 9 have nothing to take over (such as `xml.xsd`), and the one above |
| Exported again without a change | All 184, byte for byte |
| Import, compared with before | The same for 206. The other one is `XMLType.xsd` |

### Who uses what

| | |
| --- | --- |
| Names that were followed | 80,680. 61,192 lead to a part of the files, 18,686 are a part of XSD, 800 lead to nothing, 1 is not valid, and 1 is a list that only XSD 1.1 allows |
| Compared with a second program, in `lxml` | The same, but for two files. One uses this list. The other declares an attribute twice, which is not valid |
| Compared with the model that Java builds | The same for all 141 schemas that Java reads without an error |
| Rules of keys | 396. For 33, it is not certain what they mean |

**A key that is lost in silence:** 421 elements and attributes that a key uses were renamed alone. Each lost rule was found. For the tests in the project, both validators accept such a schema, and then also messages that the rule was there to refuse.

### The rules of XSD

5,787 random changes were made in schemas that Java accepts, and judged by all three.

| | |
| --- | --- |
| Found by Java, and not by the application | 30. 21 are in a file that describes XML itself, which is always named as uncertain. The others are 4 defaults that do not fit, 4 types with another base, and 1 in a file that describes XSD itself |
| Found by the application, and not by Java | 31. Nearly all are in a file that describes XSD itself, where Java does not look. The others are keys that lose their value or can be missing |
| Java and `xmllint` do not agree | In 98 |

So this check is a help, and no proof. In E2, Java and `xmllint` have to judge each trial edit too.

### What E2 can build on

- **Safe to write:** what is in one place in one file, if nothing uncertain concerns it. Descriptions, limits, allowed values, how often something is there, and local names together with the paths of keys.
- **Has to be refused:** a change where a key, a reference or a missing file is not certain. A path where one step leads to several elements, if only one of them is renamed.
- **Always the same places:** a name is changed without its prefix. In a path of a key, it is never written with `&#x…;`. Where it is declared (`name="…"`), this is allowed: every program reads it as the letter itself.

## 17. What E2 has shown

### What is built

| File in `src/domain/convert` | What it does |
| --- | --- |
| `xsdUpdate.ts` | The planner for XSD: which change can be written, where, and why not |
| `xmlEdit.ts` | Several small changes of one XML file. Afterwards, the new file is compared with the plan, element by element |
| `xsdResult.ts` | Writes the file, and makes the checks of [section 10](#10-checks-before-a-file-is-given-out) |

### What can be written

Only in one place, in an original with one file:

| Change | How |
| --- | --- |
| Description | Of a field, and of a definition. A field that uses a global element gets a description of its own |
| Name of a local element or attribute | With all paths of keys that lead to it |
| Required, optional, number of entries, one value or a list | `minOccurs`, `maxOccurs`, `use` |
| Null | `nillable` |
| Simple type | Another type of XSD, or a type of the file that has a name |
| Limits, pattern, allowed values | Where they are. A field with a named type gets a small type of its own, made from the named one. So it can only be stricter |
| Default, and another value for `fixed` | Only if it is certain that the value fits |

### What is refused

| Case | Later |
| --- | --- |
| Several files | E4 |
| A place that several fields or parts use: types with a name, groups, base types, global elements | E3 |
| New and removed fields | E5 |
| A field of a key that would be optional, null, a list, or have another type | Needs a decision |
| A path of a key with `*`, with several ways, to several elements, or beside `xs:any` | Only for reading |
| How often something is there, in a choice or in a group that repeats | Only for reading |
| Restricted complex types, substitution groups, lists in one text, `xs:union`, several patterns | Only for reading |
| Text beside attributes; descriptions with several texts, languages or elements | Not planned yet |
| A missing file that could use the place | Only descriptions are written. The file for `xml:` is no problem |
| What XSD cannot say | Never |

### The 30 mistakes that only Java found in E1

| Number | Construct | Edit that caused it | Can E2 do it | Uncertain before | What finds it now |
| --- | --- | --- | --- | --- | --- |
| 13 | Global attributes of the `xml:` namespace, such as `xml:lang` | Another name for one that `ref` leads to | No. It is global, and these files have nothing to import | Yes | Names of global parts are refused |
| 8 | Attribute group of the same files | A second attribute with the type `xs:ID` | No. UDM has no `xs:ID` | Yes | Groups are refused |
| 3 | Default of an element: `xs:base64Binary`, a pattern with `\i` and `\c`, a complex type | A default that does not fit | Yes, the first two | No | **New rule:** a default is only written if it is certain that it fits |
| 1 | Default of an attribute with a union or list | The same | Yes | No | The same rule |
| 1 | Allowed values of a type in `XMLSchema.xsd` | A value was taken away that is a default somewhere | Yes, for a type inside of an element | No | The same rule, also when only the type or a limit changes |
| 4 | Type with a name and allowed values (`devices-1.xsd`, `devices-3.xsd`) | Another base type. 1 became a circle, 3 a list | No | No | Types with a name are refused. In E3, this needs a rule |

Each case that E2 could make has a test, and so do the refusals.

### Java and xmllint

Neither of them is a proof. In the 98 cases of E1 where they do not agree, only Java refuses the schema. The application refuses all 98 too:

| Reason | Cases | What it means |
| --- | --- | --- |
| The same element with two types in one content | 77 | `xmllint` does not look at this |
| It is not clear what an element belongs to | 16 | `xmllint` misses some cases |
| A restriction that is no restriction | 4 | `xmllint` does not look at it. Restrictions are not changed |
| A default that does not fit its type | 1 | See the new rule above |

- `xmllint` also refuses one valid case: exactly two of an element, and then the same element again.
- One case in the tests of E2 looked like a new disagreement. It was a mistake of Java 18: it has no text for one of its errors, and stops. The test program then counted all later messages as refused. This is repaired, and has a test.
- For the messages of written edits, the two agree 28,974 times and do not agree 7 times, before and after the edit. The 7 are in `pattern.xsd`: `xmllint` does not check if an `xs:IDREF` leads to something. E2 does not change such types.

### The real files

Each of the 184 schemas that can be imported was tried. For each kind of change, up to 10 fields per schema were changed.

| | |
| --- | --- |
| Exported without a change | All 184, byte for byte |
| With several files | 106. All 212 trial edits are refused with the reason |
| With one file | 78. In 64 of them, at least one edit was written |
| Trial edits in one file | 3,855. **1,767 written (46%)**, 2,088 refused with a reason |
| Refused because something else uses the place | About 1,130, more than half of them. This is E3 |
| Schemas that were valid | None became invalid, for Java and for `xmllint` |
| Schemas that were not valid for one of them | 97 written edits. The messages of both are the same as before |

| Change | Written | Refused |
| --- | --- | --- |
| New description | 396 | 172 |
| Description away | 41 | 133 |
| Name | 275 | 293 |
| Optional | 94 | 65 |
| Required | 152 | 257 |
| A list | 57 | 83 |
| Number of entries | 30 | 64 |
| Null | 148 | 86 |
| Type | 173 | 247 |
| Longest text | 121 | 174 |
| Pattern | 113 | 182 |
| Largest number | 17 | 19 |
| Allowed values | 26 | 29 |
| Default | 124 | 284 |

The 69% of section 2 is about places, over all schemas. The 46% is about edits, and also counts what XSD does not allow.

### Messages

For 1,697 of the written edits, messages were made: valid ones, wrong ones, and values just inside and outside of a limit. Both validators judged them before and after.

| | |
| --- | --- |
| Judgements that can be compared with UDM | 50,386 |
| Different from UDM | 266 |
| Of these, an original with `xs:anyAttribute` | 244. After a new name, the old one still fits, because any name is taken. The report said that it does not fit. **This is corrected** |
| Of these, messages that had another mistake | 22 |

In the project, the same is done with random schemas and changes. In larger runs with about 100,000 judgements, nothing was different.

### What this does not prove

- Keys, `xs:any` and the order of elements are not in UDM. They are compared in the original, not with UDM.
- Messages are samples. That they are judged as wanted is no proof for all messages.
- Without Java or `xmllint`, their tests are left out, and the test run lists them as skipped.

### The last check, with faults on purpose

For a limit, a number of entries, *required*, an allowed value and a type, a test makes the application write something else than what was wanted. The wrong file is a valid XSD, and it is what the plan says. For the first four, only the last check can see it: the file is imported again and compared with UDM. No file is given out, the reason names the field and both values, the other changes are not blamed, and nothing that was given in is different.

### What it means for E3

- Shared parts are the largest reason for a refusal in schemas with one file.
- A new base for a type with a name needs the rule from the 4 cases above.
- 106 of the 184 schemas get nothing before E4.

## 18. What E3 has shown

### What is built

| File in `src/domain/convert` | What it does |
| --- | --- |
| `xsdReach.ts` (new) | Who gets a change: all uses over all steps, types made from it, kinds of messages, rules that compare values, and uses that were not imported |
| `follow.ts` (new) | What else is different in UDM after one change of the original. It compares two imports, so nothing is guessed |
| `xsdUpdate.ts`, `xsdResult.ts` | Ask, refuse, or write a shared part. All checks of E2 stay |
| `XsdImpact.vue` (new), `ChangeForAll.vue` | The same page as for JSON Schema and OpenAPI, with a part for XSD |

Decisions, conflicts, undo and export are the ones of JSON Schema and OpenAPI.

### What can change for all uses

| Shared part | Changes |
| --- | --- |
| Simple type with a name | Limits, allowed values, the type below, name, description |
| Complex type with a name, also a base type and one that contains itself | Name of the type; everything that E2 can do with its fields |
| Group, group of attributes | The same for its fields |
| Global element or attribute | Name with all references, limits, simple type, default, null, description |
| What a key compares | Names with their paths, limits. Entries that can be left out |

### When it is asked

| | |
| --- | --- |
| Other fields, several uses, or a use that was not imported | Yes |
| New name of a global part, also with one use | Yes. Messages and other files can use the name |
| A rule of a key looks for this place, or only one side of a key and its reference gets a limit | Yes |
| A part with a name that is used once, and no new name | No. The report says that other files are not known |

The page always says what nobody can know: other files, `xsi:type`, and programs that read or write the messages. A choice counts only for the change that it was made for.

### What is refused, also if somebody would agree

| Case | Why |
| --- | --- |
| A type that is a restriction, or that another one restricts, also over a group or a base type | Both would have to change together |
| Substitution groups | Only for reading |
| The field of a `key` becomes optional, null, a list or another type | The XSD could still be valid, but the key would refuse messages that UDM allows |
| A path of a key that is not certain | It could find something else |
| A file is missing that could use the place | The effect is not known |
| A default somewhere that does not fit any more, two parts with one name, a type made from itself | XSD does not allow it, or it is not certain |
| Lists in one text, `xs:union`, a group inside of a choice | Only for reading |
| Two fields want something else at the same place | A conflict |

### For one use only

| Case | |
| --- | --- |
| A limit for one field with a simple type that has a name | Written since E2. The field gets a small type of its own. It can only be stricter |
| A reference to a global element or attribute with a simple type that has a name | **New.** The reference becomes a part of its own, with the same name, namespace, type and default. No ID changes. All other uses stay byte for byte |
| The same, if a key looks for this element | Refused. The path would find something else |
| A field of a shared complex type, a group or a base type | Refused, with the reason: the copy would be a new part with new IDs, and mappings would still lead to the old one. This needs a workflow of its own |

### A gap of E2 that is closed

If the field of a key was a **reference** to a global element, E2 did not see the key. It wrote "optional" or "a list" without a word. Both are refused now, with tests. For an element that is described in its place, E2 was right.

### The real files

Up to 20 fields and 10 definitions of each schema were changed. This is another sample than in E2.

| | |
| --- | --- |
| Exported without a change | All 184, byte for byte |
| With several files | 106. All 212 trial edits are refused. This is E4 |
| With one file | 78. In each of them, at least one edit was written |
| Trial edits in one file | 2,965, and 103 more were left out because of the time |
| Written | **1,870 (63%)**. 499 of them only after a confirmation |
| Refused | 1,095: 996 not possible, 99 in conflict with a rule |
| Asked, and then refused | None |
| Fields only, to compare with E2 | 61%. E2 had 46% |

| Asked because of | Written |
| --- | --- |
| Something shared | 403 |
| A global name | 95 |
| A key | 1 |

- 53 of them have a use that was not imported, and the page says so.
- A copy for one use is rare in schemas with one file: 3 references in all of them can get one, and all 3 were written. In the others, the global part has fields, or is in another file.
- The slowest edit took 10 seconds, in a schema with very many uses. It can be stopped.

### Tests by others

| | |
| --- | --- |
| Java and `xmllint` on the 1,870 files | No schema became invalid. Where one of them refused the original already, its messages are the same |
| Judgements of messages that can be compared with UDM | 42,574. **250 are different** |
| Of these: any attribute is allowed (190), two attributes with one name in different namespaces (38), a choice (8), a key (2) | UDM cannot say this. The original does, and it is right |
| Of these: the message of the trial had no namespace | 12 |
| The list of uses, made again with another program (`lxml`) | 1,684 global parts. The same for 1,666. The other 18 are in `XMLSchema.xsd`, which describes XSD itself and is refused |
| Random schemas where nearly everything is shared | In larger runs, about 2,500 schemas. Nothing was different |
| 28 faults on purpose in the new code | The tests find each one |

### Keys and types made from others

- A valid XSD says nothing about keys. An optional key field is valid for both validators, and the key then refuses each message without it. So this is decided by a rule of the application, and not by a validator.
- With `unique`, it is the other way: entries without the value are not compared any more. This is asked, and a test shows it with both validators.
- A limit in a base type also counts in all types made from it. They get it in UDM too, in the same step.
- Messages can name another type with `xsi:type`. These are listed apart, as "only if".

### What this does not prove

- That all IDs stay does not say that a mapping still fits. The page shows what is new from the checker, and says that the rest is not certain.
- Other files that use the original are not known. The application cannot find them.

### What it means for E4 and E5

- E4: 106 of 184 schemas have several files. All uses are already found over files, but only one file is written.
- E4: a missing file blocks 283 of the trial edits, because it could use everything.
- E5: a new field in a shared type, a group or a base type will need the same list and the same questions.
- A copy of a complex type for one use needs new IDs, and a decision about the mappings that use it.

## 19. What E4 has shown

### What is built

| File in `src/domain/convert` | What it does |
| --- | --- |
| `xmlEdit.ts` | The changes of several files at once, each in its own text and encoding |
| `xsdUpdate.ts`, `xsdResult.ts` | Every place has its file. All checks of E2 and E3 run for each file that changes |
| `xsdPlaces.ts`, `xsdReach.ts` | The same place once for each namespace that its file counts for |
| `XsdImpact.vue`, `ChangeForAll.vue` | Name each file that would change, and each namespace |

### What works now

| Topic | |
| --- | --- |
| Everything of E2 and E3, with `xs:include` and `xs:import` | The change goes into the file that says it |
| A new name | It is written into the references and the paths of keys in all files, with the prefix that each file uses |
| A file without a namespace that others include | It is asked. The page names each namespace, and all of them get the change |
| `.zip` | All files with their folders. Only the named ones are different |
| Several schemas from the same files | A conflict is found also in an included file |

The page says before the confirmation: "2 files change: ship.xsd, place.xsd. All others stay as they are, byte for byte."

### What is refused in several files

| Case | Why |
| --- | --- |
| A type of a file that this file neither includes nor imports, or without a prefix | A new `xs:include`, `xs:import` or prefix is not written |
| A name that means something else in each namespace of a file | One text cannot say both |
| A new name for a type that UDM has once for each namespace | Both would get the same name, and in UDM only one can have it |
| A copy for one use, if the global part has another namespace than the file of the use | A part of its own could not have that namespace |
| A new limit for a global element with a built-in type, if the element itself was not imported | A new import would make a new definition from it. This is the same in one file |

### A gap of E2 that is closed

A type can say with `final` that no other type is made from it. A new limit for one field did that anyway, and the result was no valid XSD. Java and `xmllint` found it in a real schema. It is refused now.

### The real files

The files of E1 to E3 are not there any more. These were collected again from programs that are installed on this computer, so the numbers cannot be compared one by one. Up to 8 fields and some definitions of each schema were changed.

| | |
| --- | --- |
| Schemas | 180, of which 110 have several files |
| Exported without a change | All 180, byte for byte |
| Trial edits in several files | 1,588. Another 4,611 were left out because of the time |
| Written | **1,096 (69%)**, at least one in each of the 110 schemas. 437 of them only after a confirmation |
| Refused | 492: 449 not possible, 43 in conflict with a rule |
| Asked, and then refused | None |
| Changed in another file than the main one | 589 |
| Changed in two files | 17 |
| A file changed that was not named | None |
| Java and `xmllint` on the 1,096 results | No schema became invalid. Where one of them refused the original already, its messages are the same |
| The slowest edit | 10 seconds. It can be stopped |

**Schemas with one file:** 2,869 trial edits were made with the last version and with this one. No result is different, byte for byte.

### Tests

| | |
| --- | --- |
| Random schemas in one file and in three that include each other in a circle | 1,600 schemas, 5,559 written changes. The same is written, asked and refused. 65 schemas were left out, see below |
| Messages before and after, by Java and `xmllint` | Over an import, with a key in another file, and with a file that counts for two namespaces |
| 15 faults on purpose in the new code | The tests find 14. The other one takes away a check that only makes sure of something: no input was found where it matters |

### What this does not prove

- None of the real schemas had a written change in a file that counts for several namespaces. Only the tests show this case.
- Messages of the real schemas with several files were not compared with UDM. For E3 this was done with one file.

### What was seen on the way

If a field is there twice, and its two references are in different files, the import takes them as two descriptions. The field then gets the values of its type, and not the name of the type. This was so before E4. To change it, existing imports would be read in another way, so it stays. The 65 random schemas that were left out have this.

### What it means for E5

- A new field goes into one file, and its type has to be known there. The rule for references is there already.
- If E5 should use types of files that are not included yet, it needs a decision: may the application write an `xs:include` or `xs:import`?

## 20. What E5 has shown

**Decision:** the application does not write a new `xs:include`, `xs:import` or prefix. A new field can only use a type that its file can use already.

### What is built

| File in `src/domain/convert` | What it does |
| --- | --- |
| `xsdRoom.ts` (new) | Finds the one certain place for a new field, or says why there is none |
| `xsdUpdate.ts` | Writes new fields and definitions, takes others out, and asks for shared parts |
| `xsdResult.ts` | Reads the result again: the new part is where it should be, has its type, and the order is the one of UDM |
| `follow.ts` | Gives a new field to all others that come from the same place of the original, or takes it out there too |

### Where a new field goes

| Where | Rule |
| --- | --- |
| `xs:sequence` | After the field that it follows in UDM, and before the next one. The report names both, and the line in the new file |
| `xs:all` | The same place, but the order has no meaning |
| A type that extends another one | Only after all fields of the base type |
| A group that others use too | Behind the group, if there is such a place. Otherwise inside it, and then it is asked |
| No elements yet | The type gets an `xs:sequence` |
| An attribute | In the type itself, never in a shared attribute group |
| A new definition | At the end of the main file, or of a file that all of its users include or import already |

### What is asked

| Change | Why |
| --- | --- |
| A field more or less in a shared type, a group or a base type | All others get it too. The list and the questions are the ones of E3 |
| A definition less | Messages and other files can use its name |

### What is refused

| Case | Why |
| --- | --- |
| In a choice, or in a group that can be left out or repeated | UDM does not show it well enough to know the place |
| Between the fields of a base type | XSD only allows new fields after them |
| Next to an element that is there several times, or if UDM has another order | The place is not certain |
| In a type that restricts another one, that is restricted, or that is abstract | Several types would have to change together |
| In a type that can take the place of an abstract one, if that one is in UDM too | The abstract one would show the field too |
| The first element of a type, if the base type has text between its elements, or if another type depends on it being empty | XSD does not allow it |
| It would not be clear if an element belongs to an `xs:any` | XSD does not allow it |
| A field without the role element or attribute, or a text | XML has no place for it |
| A new object without a name, if several parts would get it | Each would need a definition of its own |
| A field that a key needs, or that has a key in it | The key would lose its effect |
| One of several alternatives is taken out | Choices are only for reading |
| A definition that is still used | The report names one use with its line |
| A file is missing | What it uses is not known |

The comment above a removed element stays in the file. The report says so.

### Mistakes that the tests found

| Found by | Mistake |
| --- | --- |
| Random schemas | A new field in the middle of a base type was refused without need |
| Random schemas, `xmllint` | An element that is there twice gave the new field a place that UDM does not say. It is refused now |
| Real schemas, Java and `xmllint` | A type that extends one with `mixed` got its first element, and the result was no valid XSD. It is refused now |
| Real schemas | A simple type that nothing used any more stopped the change. It stays in the file and in UDM now |
| The page | The report did not say the place before the confirmation. It does now |

### The numbers

| Real schemas | |
| --- | --- |
| Schemas | 180 (110 of them with several files) |
| Trial edits, new and removed parts | 2,265 |
| Written | 1,556, in 152 schemas. 460 of them after confirming |
| Refused, with a reason | 709 |
| Valid before, and not valid any more | 0, for Java and for `xmllint` |
| Edits of E2 to E4, compared with the version before | 2,419, all with the same result |

The time for each run was limited, so the large schemas with several files got only a part of their edits.

| Random schemas | |
| --- | --- |
| Written edits | 2,784 |
| Messages that UDM, Java and `xmllint` were compared on | 91,470 results, all the same |
| Of these, messages with the new field in a wrong place | 10,510 |

24 faults were put into the code on purpose. The tests noticed 21. One was no real fault. The other two switch off a second check of the result, which only matters if the first part of the code is wrong.

### What it means for E6

- Large schemas are slow: the slowest edit of the real files took about 12 seconds. The goal is 2 seconds for a usual change.
- New fields next to a choice, and fields in types that take the place of an abstract one, are the refusals that people will meet most.

## 21. What E6 has shown

E6 checks phase E as a whole, and makes slow changes faster. It has no new kind of change.

### Is the result right?

| Check | Result |
| --- | --- |
| 180 real schemas, 110 of them with several files, all kinds of change | 5,803 tried: 4,116 written, 1,345 of them after confirming, and 1,687 refused with a reason. Each schema has at least one written change |
| Java and `xmllint` for each written change | No schema that was valid is invalid afterwards |
| Compared with the version before E6 | 5,480 changes, none is different |
| New random schemas: UDM, Java and `xmllint` about each message | 70,644 results, all the same |

For the largest schemas, a time limit ended the trial early.

### Speed

*Median / worst* of 12 fields, in milliseconds, with Node. It is the time until the first answer. If the change has to be confirmed, the answer has the question and everything that it affects.

| Schema | Before: description | Now: description | Before: name | Now: name |
| --- | --- | --- | --- | --- |
| Word, 12 files, 500 KB | 1,725 / 1,885 | 1,375 / 2,805 | 329 / 379 | 379 / 446 |
| Excel, 10 files, 543 KB | 521 / 718 | 468 / 552 | 504 / 824 | 471 / 683 |
| VML, 17 files, 561 KB | 2,375 / 2,828 | 1,740 / 2,081 | 425 / 507 | 443 / 574 |
| XHTML, 1 file with 4,700 fields in UDM | 3,158 / 3,492 | 2,243 / 2,544 | 2,730 / 2,812 | 1,938 / 2,162 |

- Other programs ran on the computer too, so single values can be too high. The numbers for VML and XHTML were measured with both versions side by side.
- **The goal of 2 seconds is reached for a usual change** in the Word schema. In the browser, the page *Export* was ready after 870 to 880 ms for 4 fields that nothing else shares. The window never stood still for more than 50 ms.
- It is **not** reached for the XHTML schema, where very many elements share the same groups. After confirming, each further answer takes about 0.7 seconds.
- In the Word schema, names were refused, because a file is missing there. So its fast times for names are the times of a refusal.
- What was slow: the original was read again for each look at it, and the rules of XSD were checked twice.
- The 12 to 14 seconds of section 20 were measured while 20 programs ran at the same time, and with all confirmations.

### The whole way

| Way | Result |
| --- | --- |
| Import, change, compare, confirm, export, save, open again, export again. With `xs:include` in the light theme, and `xs:import` in the dark one | With the keyboard only. The automatic accessibility checks find nothing. The second export is the same as the first |
| The confirmation is left with *Cancel* | Nothing is decided, and no file can be saved |
| *Stop* while a large XSD is written, then *Try again* | Works |

A person with a screen reader has not tried it.

### A mistake that was found, older than phase E

The page *Compare with the original* read the original a second time, and then only took the parts whose names the schema has. For an API, whole operations were left out, and were shown as "only in the schema". It takes what the import took now. The test was too fast to see it, and waits for the last result now.

### What stays refused

A change of each kind was tried in many places, also where it makes no sense.

| Reason | Changes |
| --- | --- |
| A file is missing, so it is not certain what else uses it | 270 |
| The element has only a text and attributes, or it is that text | 232 |
| The type restricts another one, or is restricted | 221 |
| It is in a choice | 210 |
| Other parts would get it too, and this is not possible for them | 130 |
| Defaults: they do not fit, may not fit, or the attribute is required | 126 |
| The description has several texts, or a language or a source | 97 |
| What was chosen as a type is an element in the original | 97 |
| The place for a new field is not certain | 64 |
| It is in a group that can be left out or repeated | 48 |
| Abstract types, and elements that take the place of others | 38 |
| It would need a new reference to a file, or a new prefix | 37 |
| Something still uses the definition | 26 |
| XSD does not allow it | 3 |
| Others, such as a second pattern, or a key inside | 88 |

### What is left

- **The real files are not yours.** They come from programs that are installed on this computer. One or two schemas of your integrations would help most.
- Order, choices, inheritance, namespaces and the rules of keys cannot be changed, as agreed in [section 7](#7-which-edits-are-possible).
- Very many changes at once in a large schema are not measured.
- Other files that use the same original, and that are not in the project, are not known. The page says so.
