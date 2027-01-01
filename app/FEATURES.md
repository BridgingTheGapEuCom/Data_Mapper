# What the application can do

This describes the application as it is now, for the people who use it. The [README](./README.md) says how to start it, the [plan](./PLAN.md) says why it works this way and what comes next, and the [format description](../mapping_rules_format/bmdl-draft/README.md) explains UDM, BMDL and the integration file.

The application shows, checks and edits files. It never runs a mapping and never reads a payload to test one.

| Document | View | Edit |
| --- | --- | --- |
| Integration (`integration.json`) | Systems, calls, messages and what fills them | All of it |
| Mapping (`*.bmdl.json`) | Everything | Rules, conditions, named values and inputs |
| Schema (`*.udm.json`) | Everything | Fields, types, limits and definitions |
| Example payload (other `.json`, `.xml`) | As text | No |

## Opening a project

A project is a folder. The start screen offers:

| Choice | Can be saved | Browsers |
| --- | --- | --- |
| **Open folder** | Yes. The browser asks for permission at the first save | Chrome and Edge |
| **Reopen** the last folder | Yes | Chrome and Edge |
| **Import a read-only copy** | No | Browsers without folder access can use this |
| **Open the examples** | No | All |

- Examples and imported copies can be changed to try things out, but the changes cannot be saved.
- Nothing is uploaded. Files change only when you save.
- Hidden folders, `node_modules` and files other than `.json` and `.xml` are ignored. A file above 5 MB is listed but not shown.
- **Reload** reads an opened folder again.
- A file that is not valid is listed as "not valid" and shown as text.

### Files that are only for reading

A schema or a mapping file can have something that the application does not know: a mistake, or something from a newer version. A change could then break it, so the file is only for reading.

- A message above the document says why. **Show what is not known** lists each thing.
- Everything is still shown, and a schema can still be exported or get a newer version as a new file. What is not known is an error in the list of problems.
- The buttons and fields that change the file are not there. A change that would also touch this file, such as a new name for an input, is refused as a whole.
- To change the file here, take out what is not known in a text editor, and choose **Reload**.
- Functions of your own do not make a file read-only.

## Finding your way around

- **Project explorer:** the four buttons at the left list integrations, mappings, schemas and example payloads. Choosing the open one again closes the explorer.
- **Tabs:** several documents can be open. A dot marks one with unsaved changes. Closing a tab does not lose them.
- **Trees:** every tree has a filter, which also finds fields in closed objects, and buttons to open or close everything.
- **Theme:** light, dark, or the one of the system.
- **What is remembered:** open tabs, widths, open fields and views are kept in the browser, never in the project.

In the trees, `*` means required, `@` an XML attribute, `S` sensitive, and `1/n` one of several options. `decides` is a field whose value says which others are there; `for card` is a field that is described for this value, and not forbidden for others; `only card` is one that must not be there for others. With `*`, it is then also required. `* if card` is a field that is always described, and required then. `1+ of n` is one of several fields of which at least one is there.

## Creating integrations, mappings and schemas

| To make | Use | What you say |
| --- | --- | --- |
| An integration | **New integration** in the list of integrations | Its name, the system that starts it, and its folder |
| A mapping | **New mapping** in the list of mappings | Its name, its file, what it fills, and its inputs |
| A mapping for a message part | **Filled by**: A mapping, and then **New mapping** | Its name, its file, and the message parts that it reads. It is assigned to the part at once. |
| A schema | **New schema** in the list of schemas | Its name and its file. Definitions and fields are added in the Schema Editor. **Import** makes one [from another format](#importing-and-exporting-schemas). |

- New mapping and schema files are first suggested beside the integration that is open. Another path can be given.
- A mapping goes into a new file or into one that is there. It has no rules yet; they are made in the Mapping Editor.
- Files are written when you save. A file that is in the folder already is never replaced without a question.
- Undo takes a new file away until it is saved. The application never deletes a file from your folder.

## Exploring an integration

An integration has two views, and the selected call stays selected when you change between them.

- **Overview** shows the systems from left to right, starting with the one that starts the integration. Below each system are the calls that it receives, with the interface, the protocol, who calls it, and what is still open. Lines lead from a caller to its calls. The arrangement says nothing about the order of the calls.
- **Details** shows a column for every call, with its messages and fields.
- **Systems** opens a list of all systems, interfaces, messages and parts, also those that no call uses.
- **Properties** describes what is selected, with links to the interface, the caller and the calls made during a call.

## Editing an integration

This is done in the overview.

| To do this | Use |
| --- | --- |
| Add a system | **Systems**, then **Add system** |
| Add an interface | **Add interface**, with a system selected |
| Change a name, logical name, protocol, method or address | The Properties panel of the system or interface |
| Add a request, response or error | The buttons under Messages in the panel of the interface |
| Add a payload, headers or parameters | The buttons under Parts in the panel of the message |
| Add the status that says which answer came back | The button under Messages, once there is a response or error |
| Choose the schema of a payload, headers or parameters | **Schema** in the panel of the part |
| Add a call | **Add call** in the panel of the integration, an interface or another call |
| Change which interface a call uses, or who makes it | **Interface** and **Called by** in the panel of the call |
| Change which system starts the integration | **Started by** in **About this integration** |
| Say what fills a message part | **Filled by**, after choosing the part under **Message parts** in the panel of the call |
| Use another version of a schema or mapping file | **Schemas** and **Mapping files** in **About this integration**, when the project has another version |
| Remove something | The button at the end of the Properties panel |
| Change the name, version or description of the integration | **About this integration** |

- The words and properties follow the protocol. A messaging interface has a destination address and acknowledgements, and only an HTTP interface has a method.
- Another name does not break anything, because calls and mappings do not refer to names.
- What a call or mapping uses cannot be removed. The panel says where it is used and leads there.
- A part without a schema is a warning. All reusable definitions of the project can be chosen. A schema that the integration does not use yet is added to its list.
- Removing a call also removes the calls made during it. Another interface removes what the call assigned to the old one. The application first lists what is removed and which other assignments will have an error, and then asks.

### What fills a message part

| Filled by | What you add |
| --- | --- |
| A mapping | The mapping, and where each of its inputs comes from. An input can stay undecided, which is a warning. |
| Another part, passed on unchanged | The part that it comes from |
| Nothing, on purpose | The reason |
| Not specified yet | Nothing. If something has to fill the part, that is a warning. |

- Only messages that are available at that place can be chosen. A request can use what the caller received and the results of the caller's other calls. A response can use its own request and the calls made during it.
- The panel also shows which parts use this one, and what else the same mapping fills.
- **Open the mapping** leads to its rules. There, **Used in** leads back to every message part that it fills.
- **Show in Details** shows the part with its fields and connections.

## Exploring calls and mappings

The details of an integration show one column, or layer, for each call. A mapping shows one column for each input and one for the output.

- **Columns** can be resized and, under **Layers**, hidden. A message or a part can be opened in a column of its own.
- **Connections** are lines between the columns. A solid line carries a value; a dashed one is only read by a condition or a lookup. **All** shows every line, **Focus** only those of the selection, and **Hide** none.
- **The Mapping column** says in words how each field is filled, such as `← order.currency` or `for each order.lines as line`. It can be resized or hidden.
- **The operation card** opens from the Mapping column, from the arrow at a field, or from the button on a selected line. It says what an operation fills, what it reads and depends on, and what the checker found. Expanded, it also shows the operation as it is in the file.
- **Reveal related fields** scrolls the columns so that the connected fields are visible together. Nothing else scrolls several columns.
- **Show in schema** opens the schema of the selected field with that field selected. For a message part, it opens the definition. In a wide window it is only an icon.
- In the Schema Editor, **Used by** at the end of the properties lists the mappings and integrations that name the selected field or definition, and what each one does with it. A link opens the place. A rule for a whole object is listed at that object, and not at the fields inside it.

A condition is shown as one operation with its branches.

## Editing mappings

- **Connect two fields** by dragging one onto the other. Or select one, choose **Map to another field**, and click the second or press Enter on it. The order does not matter.
- **Two lists of objects** make a loop. Map the lists first, and then the fields inside them.
- **Write a rule** for a selected field that nothing fills. **Filled with** says how: a copy of a field, copies of several fields, another mapping, a fixed value, a function, a [calculation](#calculations), words, or left out on purpose with a reason. **Change this rule** in the card of a rule opens the same form.
- **Conditions** are described below.
- **Accept…** beside a warning in a card records why it is right. **No longer accept** takes that back.
- **Remove** an operation with the button in its card. The button says what goes with it.

In the form, write part of a name to find a value that can be read there, or choose **Pick** and click the field in a schema. Escape ends picking without closing the form. The file changes only when the rule is complete. When something else is opened in the meantime, a question asks whether the form can be discarded.

| Function | What it is for |
| --- | --- |
| `concat` | Joins texts |
| `default` | A fallback, with the cases in which it is used |
| `lookup` | Translates a value with a table |
| `formatDate` | Writes a date with a pattern |
| `toInteger`, `toString` | Change a text to a whole number, or a value to a text |
| `multiply` | Multiplies numbers |
| `itemAt` | Takes one item of a list by its position |
| `generate` | A unique ID, the current date or time, or a random number |

While you drag, a message says whether the fields can be connected, or why not. A mapping that would add an error is refused. One that only adds a warning is made, and the warning is shown. When a value can be read in several ways, the application asks which one you mean.

A mapping that is used in several places is changed only after a question that says in how many.

### Calculations

Choose **A calculation (FEEL)** when no function is enough. FEEL is the expression language of the DMN standard, for example `round half up(sum(amounts), 2)`.

- A calculation gives one simple value. It reads only the values that are added below it, by their names.
- For a list of objects, **Of each item** says which field is read from each item. `sum(amounts)` then adds them. A rule in words can use this too.
- Mistakes in the text and names that are not there are said when you add the rule. Nothing is calculated here.
- The current date and unique IDs come from the function `generate`, not from FEEL.
- The file then gets `bmdlVersion` 0.2, and 0.1 again when nothing in it needs 0.2 any more.

### Conditions

| To | Use |
| --- | --- |
| Fill a field only in some cases | **When** in the form of a new rule: **Only when…**, or a branch of a condition that is there |
| Put a condition around a rule | **Only when…** in its card |
| Say what happens otherwise | **Fill it in other cases** in the card, and then **When** |
| Move a rule to another case, or use it always | **When** in the form of the rule. A case in which the field is filled already is shown, but cannot be chosen. |
| Change the tests or the description | **Change the condition** in the card. It names the fields that the condition decides about. |
| Put the cases in another order | The arrows beside each case in the same form. The first case that is true applies. A case moves with its rules. |
| Remove one case | **Remove** beside it. Its rules go too, and a question names the fields that this affects. |
| Take the condition away | **Remove the condition…** in the card. A question asks whether its rules stay. |

A case that has no rules any more stays when others follow it, because it says when they apply.

In the expanded card, **Inside** leads from a rule to the loop around it, and **Back to the rule inside** returns.

A test compares two values, checks whether a field is there, or is written in words. **All of these** and **Any of these** combine tests, also inside each other. Removing the rule of one branch does not change when the others apply.

### Named values

**Named values** in the bar lists the values that a mapping or a loop names, what they are and what reads them. Rules read them by name, such as `billingAddress.street`.

| To | Use |
| --- | --- |
| Add one | **New named value** under the mapping, or under the loop that needs it |
| Take one item out of a list | The function `find`, with a test. Say what happens when nothing or more than one item matches. |
| Keep only some items of a list | The function `filter`, with a test |
| Make a list from a text | The function `split`, with a separator |
| Make one list of rows from lists inside each other | The function `flatten`. Each list can be inside an item of the one before it. |
| Add something to each of these rows | **New named value** under **Each row of…** |
| Put items with the same keys together | The function `group`. A group has its keys, and `items` with what belongs to it. |
| Loop over a named value | Select the target list, **Write a rule**, and then **A loop over a list** |
| Rename the item of a loop | **Change this rule** in the card of the loop. The rules inside follow. |
| Change or rename one | **Change**. A new name is also written in everything that reads it. |
| Remove one | **Remove**, which is there when nothing reads it |

The other functions, a fixed value, a calculation and a rule in words can have a name too. A value can read only those above it in the list.

### Several fields at once

Select an object, a list that has a loop, or the whole output, and choose **Fill several fields**.

| To | Use |
| --- | --- |
| Copy several fields of one object | **Copies of several fields**. Choose the object, and then say for each of its fields where it goes. |
| Accept a proposal | **Confirm…** beside a field that has a target with the same name. Nothing is copied without it. |
| Leave a field out | **Leave out on purpose**. A field that is not decided is reported by the checker. |
| Fill an object with a mapping that is there | **Another mapping**. It lists the mappings of the same file that make this object. Say what each of its inputs reads. |

### About a mapping

**About this mapping** in the bar opens a card with its name, description, inputs, schema versions and file. A text is written when you leave its field or press Enter; Escape takes it back.

| To | Use |
| --- | --- |
| Move the mapping to another version of a schema | **Schema versions**. A question names the errors that the version brings. Other mappings of the file keep their version. |
| Give the mapping file a name or a new version | **Mapping file**. Integrations that list the old version are named before. They are not changed, and have an error until the new version is chosen there. |
| Remove the mapping | **Remove this mapping**, when nothing uses it. Otherwise the card has a link to each use. Undo brings the mapping back and opens it. The file stays, also when it is empty. |

### Inputs

**About this mapping** also lists what the mapping reads, and what uses each input.

| To | Use |
| --- | --- |
| Add one | **New input**, with a definition and a name. Each integration that uses the mapping then has to say where it comes from. |
| Rename one | **Rename**. The new name is also written in the rules, the integrations and the mappings that reuse this one. |
| Remove one | **Remove**, which is there when nothing reads it |

When other places are affected, a question names them before anything changes.

## Exploring schemas

- **Structure** shows the whole schema, with references followed. The same definition can appear in several places.
- **Definitions** shows each definition once: first the reusable ones, with how often they are used, then the anonymous ones, named after the field that they belong to.
- **Properties** describes what is selected. It keeps a field apart from the definitions behind its type, and has links to them and to every place that uses them. Without a selection, or with **About this schema**, it describes the schema itself.

The selected field stays selected when you change the view. Properties that the application does not know are shown as they are written.

## Editing schemas

| To do this | Use |
| --- | --- |
| Change a name, description, type, role, default, or whether a field is required, nullable or sensitive | The Properties panel |
| Set allowed values, a pattern, a format, a length, a range, the digits of a number, the number of items, or that no item is there twice | The Properties panel |
| Say more about a field: examples, deprecated, or only in requests or responses (**Sent in**) | The Properties panel |
| Describe a reusable definition | Its page |
| Add a field | **Add field**. It goes into the selected object, or after the selected simple field |
| Add a reusable definition | **Add definition** |
| Make an anonymous definition reusable | **Promote to reusable definition**, and a name |
| Remove a field or definition | The button at the end of the Properties panel |
| Change the name or version of the schema | **About this schema** |

A text is applied with Enter or when you leave it, and Escape takes it back.

- Limits belong to a definition. The first limit of a plain field adds an anonymous definition for it.
- **More than** and **Less than** are for numbers that are not whole. For whole numbers, use the lowest and the highest value.
- A **Format**, such as `uuid`, is a remark. Nothing checks it.
- A reusable definition is changed on its own page, which says how many places use it. It cannot be removed while a field uses it.
- An anonymous definition is removed together with its field.
- Before something is removed that a mapping or integration uses, a question names them. The same goes for a new version. The mappings are never changed.

### Dynamic entries

Some objects have fields whose names nobody knows before, such as one label for each language. The trees show them as **(dynamic entries)** with the mark `{…}`, and below it **(name)** and **(value)**. The fields with a name stay beside them.

| To do this | Use |
| --- | --- |
| Describe them, or take the description out | **Dynamic entries** in the properties of the object |
| Change what each of them contains | The type of **(value)** |
| Limit the names, such as with a pattern | The limits of **(name)** |
| Map all of them | Map **(dynamic entries)** to a list or to other dynamic entries. This makes a loop. Then map **(name)** and **(value)** inside of it |
| Read the one with a known name | **Named values**, with `find` and a test of its **(name)**. Then map the **(value)** of the named value |

In a message and in an exported schema, they are ordinary fields of the object, not a list. XSD cannot say this, and an export to XSD reports it.


### Several kinds

Some values can be of several kinds, such as a text, an object or a list. The trees show each kind as a row of its own: **(as string)**, **(as Param)**, **(as list)**. The mark `1/n` means that exactly one fits, and `1+/n` that at least one fits.

| To do this | Do this |
| --- | --- |
| Make a value of several kinds | Choose the type **one of several kinds**. What was there stays as the first kind |
| Add a kind, or see all of them | **Add a kind** and the list of kinds in Properties |
| Rename, change or remove one | Select its row. Two kinds always stay |
| Say how many can fit | **Choice** in Properties |
| Let a list have null in it | **Items can be null** in the properties of the list |
| Map one kind | Map its row, or the fields in it, like any other field. Use a condition if the kinds need different rules |

A message has only the value. The name of a kind is for people.

### Fields that depend on a value

| To do this | Do this |
| --- | --- |
| Say in which cases a field is used | Select it, and choose the deciding field in **Depends on**. Then choose *Not in this case*, *Optional* or *Required* for each value |
| Forbid it in the other cases | **Outside of its cases**: *Must not be there*. Without this, it *can be there*, and the schema says nothing about it |
| Use a value that the schema does not list | **Add a value**, and **If it is anything else** |
| Say which kind a value has in a case | **If … is …, what it is**, for a value of several kinds |
| See all cases | Select the deciding field or the object |
| Say that at least one of several fields is there | Select the object, choose **At least one of its fields**, and give each field an option. All fields of an option have to be there together, so leave out what is only optional |

A rule is only in the file when it says something. A second rule for the same field, by another deciding field, comes only from an import or from the file; it is shown and can be changed.

In a mapping, the footer counts only fields as missing that are certainly required.

## Importing and exporting schemas

The rules are in the [design](./PLAN_5_DESIGN.md).

| Format | Import | Export |
| --- | --- | --- |
| JSON Schema | Drafts 4, 6, 7, 2019-09 and 2020-12, as JSON or YAML | Draft 2020-12 |
| OpenAPI | 2.0, 3.0 and 3.1, as JSON or YAML | 3.1, only the schemas, as JSON or YAML |
| XSD | 1.0, also in several files with namespaces | 1.0, one file with one namespace |

**Import**, beside **New schema**, opens a tab.

1. Choose a file and the files that it refers to, or their folder. A missing file is named. Nothing is downloaded. References can use a path, a name (`#address`) or an address (`$id`).
2. Choose what to take over. What it uses comes with it.
3. Look at the result and the report. Each entry leads to its field. If there are too many alternatives without a common field, choose one in the report.
4. **Import** adds the schema and its originals as one step, which undo takes back. **Save** writes them.

| The report says | Meaning |
| --- | --- |
| Preserved | The result says the same. This is only counted |
| Approximated | The result says something similar |
| Lost | The result cannot say it |
| Blocking | There is no result. The entry says why |

**What cannot be imported from JSON Schema**

| | Cases |
| --- | --- |
| **By design:** UDM cannot say it | A field that is a text or an object, depending on another field. A field that is simply of [several kinds](#several-kinds) is imported with all of them |
| **On purpose** | Files from the internet. Add them yourself |
| **Not built yet** | A `$schema` without a version (`http://json-schema.org/schema#`); allowed values that are objects or lists |

Examples are taken over. They can contain personal data, so the import says how many fields have some. Their values are shown only in the Properties of the Schema Editor.

If a difference changes which messages are valid, one box has to be ticked before the import or export.

The originals are kept unchanged, byte by byte, in the folder `originals` beside the schema. **About this schema** names and opens them. **Compare with the original** makes the report again, and shows how the schema differs from it.

### What was changed since the import

An import also writes a file `….source.json` beside the schema. It says where each field comes from, and what the import gave. **About this schema** lists the changes since then, also those made in a text editor. What the import only approximated is not a change.

- The schema, this file and the originals belong together. Move them together.
- If the file is missing, or if an original was changed, everything else still works. The reason is shown, and the checker has a warning.
- **Connect with the original** is there for a schema without this file, such as one from before. It makes the import again and compares. Fields with the same name in the same place are connected. For the others, **Comes from…** says it. The schema itself stays as it is.

### What only the original says

Some rules of an original have no place in UDM, such as "no other fields are allowed". The original keeps them. **Properties** shows them for the selected field or definition, in the section **Only in the original**. It is closed at first, and stays open or closed while you go from field to field.

- Each entry says what it is, what it means, and whether it decides which messages are valid.
- The link opens the original and marks the line.
- Nothing in this section can be changed.
- A word that is not part of the standard is named, but not explained. Nobody but its author knows what it means.
- Examples, defaults, comments and other values that can be data are not shown here. Only the original has them.
- If the original says something once for several places, the other places are named too.
- What belongs to a reusable definition is shown at the definition. A field that uses it has a link.
- **About this schema** has what is about the whole file, and what was said about fields that are gone.
- Without the original, or if it was changed, the section says that this is not known.

### Read the original again

The application understands more of a JSON Schema or OpenAPI file, or of an XSD, than earlier versions did. A schema that an earlier version imported stays as it is until you choose **Read the original again**, in **About this schema** or in the export. It opens a tab and changes nothing before **Apply**.

| Part of the preview | What it shows |
| --- | --- |
| **To decide** | You changed something, and the new reading says something else about it. Or a mapping uses something whose structure would change. No answer is chosen for you |
| **Mappings and integrations** | What the checker says about the schema and everything that uses it, only where it is different from before. No mapping is changed |
| **New reading** | New fields, types, limits, rules between fields, and remarks |
| **Removed** | Everything whose ID goes away, also definitions without a name |
| **Your changes that stay** | They are still changes since the import, and the export writes them |
| **Changes only from now on**, **No changes any more** | Where the schema and the original differ in another way than before |
| **Decisions about the original** | Which ones stay, and which ones do not count any more, with the reason |
| **Report** | What the import keeps and loses now, and what is new in it |

- What was there keeps its ID. If it is not certain that two things are the same, they are not taken for the same.
- Everything is one step, so one undo takes all of it back, also after saving.
- The links to the original go into a new file, such as `order-2.source.json`. The old file stays in the folder. If saving is interrupted, the schema still has the links that belong to it.
- It is not possible if an original is missing or was changed outside of the application. Then connect the schema with its original again, or import a newer version.
- You do not have to do it. An older import can be edited, mapped and exported as before.

### Exporting

**Export this schema**, in **About this schema**, opens a tab. **Save a copy** gives the result to the browser as a download. The project does not change.

| Way | Result |
| --- | --- |
| **Updated original**, for a schema with an original | The files that were imported, byte for byte, with everything that UDM cannot say. Several files are one `.zip`. For JSON Schema, your changes since the import are written into it, see below. For OpenAPI, this works for schemas, parameters and headers, see [below](#changes-in-an-openapi-file). For XSD, this works for an original with one file, also for its shared parts, see [below](#changes-in-an-xsd) |
| **Another format** | A new file, made only from UDM, with the same kind of report as an import |

**Updated original with changes** (JSON Schema, as JSON or YAML):

- **A new object** allows no other fields if the object around it allows none in the original (`additionalProperties: false`). The report says so. Objects that are there already stay as they are.
- Only the places that you changed are different. Everything else stays letter for letter: other keywords, spaces, references, and in YAML also comments and anchors. **Show** has "Only what changed" and each file.
- **Updated** lists what was written. Below it are things to look at, such as an `x-` keyword that still contains an old name.
- **Conflict** means that a rule of the original stands against the change, such as `multipleOf` 0.05 for a text. **Not possible** means that the change cannot be written. Both say why, and in which line.
- If one change cannot be written, no file is made. Take that change back, change it in the schema, or decide the conflict.
- A change inside of `oneOf` is only written if it is certain that messages of the other alternatives are not concerned. If not, it is a conflict or not possible. Removing all fields of an alternative removes the alternative.
- For [several kinds](#several-kinds), a kind is changed, added or removed in the list of alternatives or types. In a list of types, a kind has no name of its own.
- For [dynamic entries](#dynamic-entries), the rule for other names is changed. If the original has several different rules for names, they stay as they are, and only the fields with a name can be changed.
- A schema that was imported with an older version of the application is read as it was then. What was not known then cannot be written into its original. [Read the original again](#read-the-original-again) changes this.
- Before you can save it, the result is read again and compared with your schema. What only the original says is compared with the original.

**Deciding a conflict.** Below a conflict are the ways out that work for it. Each opens what it would do, and only **Apply** does it:

| Way out | What it does |
| --- | --- |
| **Take "…" out of the original** | This one rule goes |
| **Change … for everything that uses it** | The shared part changes, and all fields that come from it. See below |
| **Give this use a copy of its own** | Only this field changes. The shared definition stays |
| **Undo this change** | The field is as in the import again. Your other changes stay |

**Changing something for everything that uses it.** Before **Apply**, you see everything that this does:

- the lines of the original that change,
- every field and definition of the schema that changes too,
- the mappings and integrations that use one of them, and what the checker says that is new. They are never changed. *If it still fits is not certain* means that the checker finds nothing new, but cannot know what you mean,
- what uses the part in the original but is not in your schema, with its line.

Only the project that is open is looked at. Mappings and integrations in other folders are not known, and the preview says so.

If there is something of the last kind, or a new error or warning, you confirm it first. If the list changes, you confirm it again. If it is not certain what would change, the way out is not offered, and the conflict says why. **Undo** takes everything back in one step.

- A decision is saved in the file with the links, and stays after you open the project again. If you change the field again, the question comes again.
- **About this schema** and the report list the decisions. **Take back** removes one. Undo in the schema works too.
- If only **Undo this change** is there, nothing else is safe.
- **No problem** means that a change was tried without the refused ones, and can be written. **Not certain yet** means that this could not be tried.

#### Changes in an OpenAPI file

Changes of the named schemas (`components/schemas`, or `definitions` in 2.0), of the schemas inside of requests and responses, and of parameters and headers, are written into the file, for 2.0, 3.0 and 3.1, as JSON and YAML. All of the above is true here too. In addition:

- **To confirm** means that the change can be written, and that operations of the API use what changes. **Look at the operations and confirm** shows all of them: method, address, request or response, status, type of content, and line. No file is made before you have confirmed it.
- That every reference is right does not mean that callers still work. The application says that this is not known, and lists what can go wrong, for example *Calls without it can fail*. It never says that a change is compatible.
- A content can be there once for each type, such as JSON and XML. **Choose the types of the content and confirm** shows each of them with its line. For each other type, you say if it **changes too** or **stays as it is**. The type that was imported always changes. A type with other rules is never changed, and the report says so.
- A shared response or request changes for all operations that use it. A change of one content never changes the same content in another operation or for another status.
- A description, an example or the name of a schema needs no confirmation, except for the choice of types. The report lists the operations.
- Some names are only a text, for example in a discriminator, a link or a callback. They are changed together with the field if this is certain. If not, the change is refused, and the report says in which line the name is.
- Examples are not changed. The report says which ones show the old state.
- What a version cannot say is refused, for example null in 2.0.
- Parameters and headers can get another name, description, limit, default or simple type, and can become required or optional. A shared one changes for all operations that use it, and all of them are shown before.
- The name of a path parameter is never changed, because it is a part of the address. Parameters and headers cannot be added, taken out or moved to another place.
- A parameter cannot become a list or an object, or stop being one. The original says how it is written in the call (`style`, `explode`, `collectionFormat`), and UDM does not know this.

- An API can have several files. Each change is written into the file that describes the part. The report names each changed file with its path, its changed places, and the operations and mappings that are affected. All other files stay as they are, and all files come as one `.zip`.
- If a reference leads to a file that was not chosen, or to the internet, everything that the missing part could use cannot change. A missing schema could use every schema, but no parameter and no header. Descriptions and examples can always change. Nothing is downloaded.
- If several schemas come from the same original, each export has only the changes of its own schema, and says so. It also names other versions of the schema, and schemas from a file with the same name and another content. These are not compared. If two of them want to change the same place in different ways, no file is made until you take one change back.

This is an editor for the schemas in an OpenAPI file, not for the whole file. Paths, operations, security, servers, links, callbacks and `x-…` are never changed. Not every file and not every change works, and the application never says that an API is still compatible.

#### Changes in an XSD

Changes are written into an XSD, in one or several files. The layout, the comments, the prefixes and the encoding of each file stay.

- **Can be written:** descriptions; the name of a field; required or optional; one value or a list, and the number of entries; null; a simple type; limits, patterns and allowed values; defaults.
- **Shared parts** (types, groups, base types, global elements and attributes) change for everything that uses them, and only after you have confirmed it. The page shows every use with its line, also the ones that were not imported, the types made from it, the kinds of messages, the rules that compare its values, and the mappings and integrations. It also says what nobody can know, such as other files that use this original.
- A new name of a type, a global element or a global attribute is written into all references. It is always asked, because messages and other files can use the name.
- **Give this use a copy of its own** is there for a reference to a global element or attribute with a simple type. A shared type with fields cannot get a copy, because mappings would still lead to the old one.
- **Keys** (`xs:key`, `xs:keyref`, `xs:unique`): a new name is also written into their paths. If it is not certain what a path means, the change is refused. The field of a key cannot become optional, null, a list or another type, also if you would confirm it. Other effects on a key are asked.
- A new limit for a field with a named type gives the field a small type of its own. It can only be stricter than the named one.
- A default is only written if it is certain that it fits the type and its limits.
- If the original takes any name in a place, messages with the old name can still fit after a new name. The report says so.
- If a file is missing that could use the place, only descriptions can change.
- **Several files:** each change goes into the file that says it, and a new name goes into the references and keys of all files. The page names each file that would change before you confirm it. All others stay byte for byte. A file without a namespace that others include counts for each of their namespaces. This is asked, and the page names them. A type can only be used in a file that includes or imports it already.
- **New fields** go to the place that they have in the schema: the order counts in XML messages. The report says after and before which field it is, and in which line. If the place is not certain, for example in a choice or between the fields of a base type, the change is refused. The role has to be element or attribute.
- **Removed fields and definitions** are taken out of the file. A comment above stays. A field that a key needs, one of several alternatives, and a definition that something still uses cannot be taken out.
- New definitions are written at the end of a file that all of their users can use already. No reference to another file is added.
- **Not possible yet:** choices, the order of elements, restrictions, elements that take the place of others, and namespaces are only for reading.

**What cannot be written into an original JSON Schema**

| | Cases |
| --- | --- |
| **By design:** the formats cannot say it, or nobody can know what is meant | Which fields belong together ("one of several", "at least one of"), and which fields there are for which value. Only what a case requires, and a new field of one case, can be written; a definition that loses its name; another type for a field that differs between alternatives; a name that the application made up; `float` and attributes |
| **Not built yet** | Giving a name to something outside of the main file; moving a field to another object |
| **Blocked to be safe:** it may be harmless, but that cannot be shown | Some changes inside of `oneOf`, `anyOf` and conditions; names that fit a rule for names; a YAML anchor whose places have different changes; what would lose a comment |

**Updated original** and **Another format** never take the place of each other. For **Another format**:

- The report compares the new file with UDM. What the import changed or lost is in **Compare with the original**.
- **Start with** takes one definition and what it uses. Without it, all definitions are written.
- For XSD, the start becomes an element, and so does every object that no other definition uses. The others become types. **Namespace** is for all elements.
- Every XSD with fields needs the one confirmation: XSD needs an order of the elements and forbids other fields, and UDM says nothing about either.
- XSD always checks dates and times. In JSON Schema, `format` can be only a remark. So dates from a JSON Schema need the confirmation too.
- The last group of the report, **Not in this file, because UDM does not have it**, lists what only the original says, rules first. Each line leads to the field and to the original. It does not have to be confirmed.
- If the original is missing or not connected, this group says that it is not known.

### OpenAPI and interfaces

The operations are listed before the schemas, such as "POST /orders". An operation brings its parameters, headers and contents.

**Add the operations as interfaces of** also puts the chosen operations into a system of an integration, or into a new system. Each becomes an interface with its method, address, request, responses and errors, linked with the new schema. What the system has already stays as it is. Without a choice, no integration changes.

Only JSON and XML can be mapped. Forms, uploaded files, cookies, callbacks and security are not taken over, and the report says so.

### XSD

Choose the main file and the files that it includes or imports, or their folder. Elements, attributes and texts keep their roles, and `xs:choice` becomes "one of several".

UDM keeps neither the order of elements nor namespaces, so almost every XSD needs the one confirmation. The original file still has both.

### A newer version of a schema

**Import a newer version**, in **About this schema**, makes another version of the schema in a new file. What is the same keeps its ID, so a mapping can move to it.

| The comparison says | Meaning |
| --- | --- |
| Unchanged, Different | It has the same name in the same place, so it keeps its ID |
| Gone, New | Nothing with this name. **Is now…** connects something gone with something new, such as a renamed field |
| Unclear | There are several with this name. **Is now…** says which one it is |

- The application never guesses that something was renamed.
- "Used by" names the mappings and integrations. If they use something that is gone, this has to be confirmed.
- Mappings are not changed. They stay on their version until you choose the new one in **About this mapping**.

**Your own changes stay.** The application compares what the old file said, your schema, and the new file:

| What changed | What happens |
| --- | --- |
| Only the new file | The new file is taken |
| Only you | Your change stays, and is listed |
| Both, in different ways | You are asked. *Import* waits for all answers |
| You changed it, and the new file does not have it any more | You are asked whether it stays |
| You removed a field, and the new file changed it | You are asked whether it comes back |

- What stays is also a change of the new version, so **Updated original** can write it into the new file.
- This needs the links to the original, and a new file in the same format. Without them, the page says that your changes are not kept. Only "sensitive" stays then, and descriptions and examples that the new file does not have.

## Problems, undo and saving

- **Problems:** the status bar counts the errors, warnings and notes of the open document, and how far a mapping is. A click opens the list, which leads to the field or operation. Problems are also marked in the trees.
- **Limits:** if a text of up to 50 characters goes into a field for 35, this is a warning, which can be accepted with a reason. If it can never fit, it is an error. If the source has no limit, it is only a note. Patterns and formats are not compared.
- **Requests and responses:** a field that only responses have is a warning in a request.
- **Undo and redo** work on the files of the open document.
- **Save** writes all changed files. Errors never prevent it.
- **Only the affected lines change.** Everything else in the file stays as it was written.
- **Changes from outside:** if a file was changed by something else after it was opened, nothing is written until you choose your version or the one in the folder.
- **Unsaved changes:** closing or reloading the project asks first. For an opened folder, the browser also asks before the page is left.

## Keyboard

Everything can be done without a mouse.

| Keys | Where | What |
| --- | --- | --- |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y, Ctrl+S | Everywhere (Cmd on a Mac) | Undo, redo, save. In a text, undo belongs to the text |
| Arrows, Home, End, Page Up, Page Down | Trees | Move, and open or close an object |
| Letters | Trees | Go to the next row that starts with them |
| Enter or Space | Trees | Select |
| Arrows, Home, End | Tabs | Go to another document |
| Delete | Tabs | Close the document |
| Left and right arrow | Edge of a column or panel | Change the width |
| Escape | Questions, cards, mapping two fields | Cancel or close |

The application aims at WCAG 2.2 AA. Automatic checks run in both themes; nobody has tried it with a real screen reader yet.

## Not possible yet

- **Mappings:** functions of your own, and tests in words that collect a value from each item of a list. They are shown and kept, but have to be changed in the file. The type of the result of a calculation is not checked.
- **Schemas:** changing the order of fields, and changing `oneOf` rules or lists of lists.
- **Integrations:** removing an unused schema or mapping file from the lists of an integration.
- **Import and export:** the cases marked "not built yet" [above](#importing-and-exporting-schemas), changing anything in an OpenAPI file other than its schemas, parameters and headers, exporting the interfaces of an integration as OpenAPI, and an XSD with several namespaces.
- **Limits that no longer fit:** when a simple type changes, for example from text to number, its limits stay, and the checker does not report them.
- **Browsers:** tested in Chromium only, not in Firefox or Safari.
