# GUI implementation plan

Updated after the review of the first plan. Phases 0 to 2b and the Schema Editor (phases A and B) are built. The Integration Editor follows its own [plan](./PLAN_2.md), in stages A to C.

## Decisions

| Topic | Decision |
| --- | --- |
| Stack | Vue 3, TypeScript, Vite. No Pinia yet: one session object is enough. No UI component library. |
| Deployment | Browser now, desktop (probably Electron) later. No backend. File access is behind one interface, `src/platform/platform.ts`. |
| Files | File System Access API, with a read-only import for other browsers. The canonical formats do not change. |
| Checker | One set of rules, `check-core.mjs`, shared by the command and the GUI. Findings also say where they belong (`at`). |
| Concepts | An integration workspace, a mapping definition and an operation are different things. A layer holds one or more contexts; the first arrangement gives each call its own layer, and nothing else depends on that. |
| Creating mappings | Simple for the first version. No workflows for creating mapping files or managing reuse. |
| Reused mappings | Never changed silently: the GUI says where else a mapping is used. |
| Connections | A straightforward version in the gutters first, refined after seeing it with the examples. |
| Saving | Changes only the affected part of a file, with an established JSON editing library. Data integrity comes before formatting. |
| Schema Editor | Another view in the same application, with the same schema tree. First read-only (A), then editing (B). |
| Schema rules | Missing rules are added to the checker, never only to the GUI. |
| Systems and calls | A system is there once; every use of one of its interfaces is a call of its own. The overview groups calls by system. Details and the Mapping Editor keep one layer per call. |
| Unused systems | Listed under Systems, never added to the flow. |
| Integration format | Unchanged. Calls have no name, so the interface, the system and the caller tell them apart. |
| Changing a schema | In place. The architect changes the version; the GUI warns that mappings on the old version no longer find it. |

## From files to the screen

1. The platform reads the `.json` and `.xml` files of a folder.
2. `project.ts` finds the integrations, the mappings that belong to none, the schemas and the other files, and runs the checker.
3. `workspace.ts` makes the layers, messages and parts. A field is identified by call, part and the path of its element IDs.
4. `tree.ts` makes the visible rows of a tree. `lineage.ts` follows every source back to a field of an input, also through `let`, loops, `flatten`, `group` and `use`.

## Phases

| Phase | Content | State |
| --- | --- | --- |
| 0. Foundation | Shared checker, project loading, view model, lineage | Built |
| 1. Workspace | Shell, explorer, tabs, layers, messages, schema trees, own columns, resizing, themes | Built |
| 2a. Understand | Connections, All / Focus / Hide, selection, read-only operation card, diagnostics | Built |
| 2b. Edit | Mapping by dragging, by selection and by keyboard, undo and redo, saving | Built |
| A. Explore schemas | Structure and Definitions views, Properties panel, findings of the checker | Built |
| B. Edit schemas | Fields, definitions, types, constraints, promotion, undo and saving | Built |
| Integration Editor, stage A | Overview, systems, interfaces, message contracts, Properties panel | Built |
| Integration Editor, stage B | Calls, their relationships, and schema assignments | Built |
| Integration Editor, stage C | Mapping assignments and the origin of their inputs | Built |
| New files | Creating integrations, mappings and schemas | Built |
| 2c. Write rules | Functions, conditions, named values and reuse; see its [plan](./PLAN_3.md) | Built |
| Validation, checkpoint 1 | Defects found by the audit of [plan 4](./PLAN_4.md) | Fixed |
| Editor completion, step 1 | About a mapping; see the [design](./PLAN_4_DESIGN.md) | Built |
| Editor completion, step 2 | The cases of a condition, and the way from a rule to its loop | Built |
| Editor completion, step 3 | The links between mappings, integrations and schemas | Built |
| Editor completion, step 4 | The four scenarios from start to end | Tested; the [test with a screen reader](./SCREEN_READER_TEST.md) is still to be done by a person |
| Import and export, phase 1 | The shared foundation; see the [design](./PLAN_5_DESIGN.md) | Built |
| Import and export, phase 2 | JSON Schema in both directions, and newer versions of a schema with stable IDs | Built |
| Import and export, phase 2.1 | References to names and addresses inside a file, in every draft | Built |
| Import and export, phase 3 | Import of OpenAPI 2.0, 3.0 and 3.1, with interfaces for an integration | Built |
| Import and export, phase 4 | Import of XSD, in one or several files | Built |
| Import and export, phase 5 | Export of OpenAPI 3.1 and XSD | Built |
| Import and export, part 2 | **Updated original:** an imported schema is exported in its own format, by small changes in the text of the original. See [part 2 of the design](./PLAN_5_DESIGN.md#part-2-keeping-the-original) | Built for JSON Schema, as JSON or YAML |
| Part 2, phase A | Companion file, imported state, links, finding changes, export without changes | Built and approved, see [what it has](./PLAN_5_DESIGN.md#what-phase-a-has) |
| Part 2, phase B | JSON Schema: changes in UDM are written into the original, decided, or refused with a reason | Built and approved, see [what it has](./PLAN_5_DESIGN.md#what-phase-b-has) |
| Part 2, phase C, part 1 | What only the original says, in Properties, for reading | Done, see [what it has](./PLAN_7_DESIGN.md#1-phase-c-part-1-for-reading) |
| Part 2, phase C, part 2 | A few of these values can be changed | Done in a smaller form. The real edits are [counted](./PLAN_7_DESIGN.md#what-the-count-has-shown): the rule is almost never changed, so there is no choice for it. A new object is closed if the object around it is, see [how it is built](./PLAN_7_DESIGN.md#new-objects-as-it-is-built) |
| Shared definitions, *Change for all uses*, step 1 | Everything that it does is shown before, and has to be confirmed where needed | Done, see [what it has](./PLAN_7_DESIGN.md#step-1-as-it-is-built) |
| Shared definitions, the rest | One decision for several fields, or a change for one use | Not started, in [the backlog](./PLAN_6_DESIGN.md#18-limits-and-backlog). Step 2 of *Change for all uses* will not be built, see [why](./PLAN_7_DESIGN.md#step-2-which-of-the-21-could-work) and [the three ways](./PLAN_7_DESIGN.md#3-changing-a-shared-definition) |
| UDM coverage, checkpoint 0 | What UDM cannot say, measured with 153 real schemas, and what to add | Done, see [the assessment](./PLAN_6_DESIGN.md) |
| UDM coverage, checkpoint 1 | Repairs of the converters and the checker, without a change of UDM | Done, see [what it has](./PLAN_6_DESIGN.md#11-what-checkpoint-1-has) |
| UDM coverage, checkpoint 2 | Objects with free names: UDM 0.2, checker, both editors, import, export and *Updated original* | Done, see [what it has](./PLAN_6_DESIGN.md#12-what-checkpoint-2-has) |
| UDM coverage, checkpoint 3 | Values of several kinds, and null in a list: UDM 0.2, checker, both editors, import, export and *Updated original* | Done, see [what it has](./PLAN_6_DESIGN.md#13-what-checkpoint-3-has) |
| UDM coverage, checkpoint 4 | Small facts, such as formats, digits, "more than" and examples, in all layers. The checker compares the limits of both sides of a mapping | Done, see [what it has](./PLAN_6_DESIGN.md#14-what-checkpoint-4-has) |
| UDM coverage, checkpoint 5 | Fields that depend on the value of another one, and "at least one of", in all layers | Done, see [what it has](./PLAN_6_DESIGN.md#15-what-checkpoint-5-has) |
| UDM coverage, checkpoint 6 | *Read the original again* for older imports, and versions compared with all new parts | Done, see [what it has](./PLAN_6_DESIGN.md#16-what-checkpoint-6-has) |
| UDM coverage, checkpoint 7 | Validation: real schemas, meaning, workflows, recovery, speed, older projects | Done, see [what it found](./PLAN_6_DESIGN.md#17-what-checkpoint-7-found). With it, checkpoints 0 to 7 are complete. What is left is in [the backlog](./PLAN_6_DESIGN.md#18-limits-and-backlog) |
| Part 2, phase D | Changes of the schemas, parameters and headers in the original of an OpenAPI file | **Done.** D1 to D6 are complete, see [the design and the results](./PLAN_8_DESIGN.md). It is no editor for whole OpenAPI files, see [what it is not](./PLAN_8_DESIGN.md#22-what-phase-d-is-and-what-it-is-not). What is left is in [the backlog](./PLAN_8_DESIGN.md#the-backlog) |
| Part 2, phase E | Changes in the original of an XSD | Complete, see the [design](./PLAN_9_DESIGN.md). E1, the foundation, is complete. E2, simple changes in one place of one file, is complete. E3, shared parts, is complete. E4, several files, is complete. E5, new and removed fields, is complete. E6, validation and speed, is complete |
| Part 2, phase F | Newer versions and other formats | [Design](./PLAN_10_DESIGN.md) approved. Complete: a newer version keeps the changes made by hand, and the report for another format says what only the original has. Checked with real versions of all three formats |

How phase 2a works, to be judged with the examples:

- A line takes the direct way and is drawn only between the columns. Columns are solid and above the lines, so that no line covers a field or takes a click from it, however many there are. A line goes behind a column at the border between two rows and comes out at the same height. Only a dot is an end.
- Lines across the columns, a lane below them, and continuation arrows were tried on `complex_example` and rejected: they cover fields, make long detours, or look like ends.
- Columns that nobody resized share the free width of the window, from 300 to 420 px. The space between them starts at 56 px.
- A selected operation has a small button where its lines meet the target, and is named in the bar. Both open its card. A selection that fills more than 8 fields has no such buttons.
- "Reveal related fields" is the only thing that scrolls several columns. When not all fields of a column fit, those that carry the value come first.
- The space between two columns can be widened with the handle at its right edge.
- A selected field shows the lines that start or end at it. What else an operation reads is shown when the operation is selected.
- Solid lines carry a value; dashed lines are fields that a condition or a lookup reads.
- A closed object stands for its fields. A triangle marks an end that is scrolled away. Without a selection, a line is not drawn when both ends are scrolled away.
- A part that is passed on unchanged is one line for the whole part.
- Lines explain relationships; the Mapping column explains the logic. `cells.ts` makes its text from the operations, with the names that the mapping uses, and evaluates nothing. It is shown where a mapping fills a layer, can be shown where data is only passed on, and is not there for pure inputs.
- An operation is described once, at its own target: a loop or a reused mapping at its list or object. Fields inside a whole copy say only `↑ filled with …`. All branches of a condition are in one text. Named values follow after `where`.
- The boundary between fields and mapping changes only their shares; the edge of the layer changes the Mapping column. Tab goes from a row to its cell.
- All colours, text sizes and bar heights are tokens in `style.css`, with values of their own for each theme. Surfaces go from the canvas behind the columns to the cards. An icon before a mapping text shows the sort of operation; it never says more than the text.
- Lines are not for assistive technology. Every row says what fills and reads it, and its button (also in the column header) opens the same card.

How phase 2b works, to be judged with the examples:

- Two fields are connected by dragging one onto the other, or with "Map to another field" and a click or Enter on the second one. Their order does not matter: the mapping says which one is an input.
- Two lists of objects make a loop. Other fields make a copy. Everything else, such as functions, conditions and values in words, is still written in the file.
- The source is read through the nearest name in scope: the item of a loop, a named value, or the input itself. When several are possible, the user chooses.
- `edit.ts` decides nothing about validity by itself: a mapping that would add an error of the checker is refused, with the reason. One that adds only a warning is made, and the warning is shown.
- A change replaces only the text of its own operation. Everything else in the file keeps its bytes, also line ends and indentation.
- A mapping that is used in several places is changed only after a question that says in how many.
- Undo and redo work on the files of the document in front. Changes stay in memory until they are saved.
- Saving reads the file again and compares it, byte by byte, with what was opened. If it differs, nothing is written and the user decides. The permission to write is asked for when it is first needed.

How phase A works:

- `schema.ts` works everything out from the UDM document. There is no second model of a schema.
- The Structure view follows references, so a field can be there several times; its key is the path of IDs that leads to it. It starts with the definitions that no other definition uses. Those that only use each other are added, so that nothing is left out.
- The Definitions view has each definition once, with only its own fields. An anonymous one is called after the field that it belongs to.
- The Properties panel keeps a field apart from the definitions behind its type, because those can be shared. For a list there are two: the list with its limits, and its items. Constraints belong to a definition, never to a field.
- Properties that the application does not know are shown as they are written.
- A schema is checked by itself, without the files around it. A problem of a definition is also marked at the fields that use it.

How phase B works:

- `schemaEdit.ts` makes every change as a new text of the file, and `json.ts` changes only the affected part of it. Mapping changes use the same helpers. Properties that the application does not know stay where they are.
- The checker says what is wrong with a schema; the GUI corrects nothing and never prevents saving. A change is refused only when it cannot be written, such as a text for a number, or when it would leave fields that point to a removed definition.
- A field or an anonymous definition is changed in the panel. A reusable definition is changed on its own page, where the panel says in how many places it is used.
- The first limit of a simple type makes an anonymous definition for that place, and the panel says so. Taking the last limit away keeps the definition.
- Another simple type keeps the limits. A list that is switched on or off keeps what is in it.
- An anonymous definition is removed together with its field. When a mapping or an integration mentions something that would disappear, a question names it first; neither of them is changed. The same goes for a new version of the schema.
- "Promote to reusable definition" only adds a name.
- In a new field, required, nullable and role are visible before it is added. The role is the one that the fields around it have.
- `oneOf` is shown but not changed.

How stage A of the Integration Editor works:

- `workspace.ts` makes both levels from the same list of calls. In the overview, a call is in the row of its caller, or in a row of its own when the caller makes several, so that no line passes another call. The rows and lanes say nothing about the order of the calls.
- `integration.ts` has what an integration contains, and `integrationEdit.ts` every change to it. The helpers for changes are shared with the Schema Editor in `change.ts`, and the frame of the Properties panel in `ui/properties/`.
- The flow never changes along with the systems. What it still uses cannot be removed, and the panel lists where that is. A new name keeps the ID, so that all references stay valid.
- Properties depend on the protocol: a method only for HTTP, parameters only for an HTTP request. What the file already has is always shown.
- A part without a schema is a warning, and a wrong schema an error. Findings about a contract say which interface and part they are about, and lead to the overview; those about an assignment lead to the details.

How stage B works:

- A new call needs a caller and an interface. It is added after the other calls of its caller, which says nothing about when it is made.
- A call that moves to another caller takes the calls made during it along. A call cannot be made during itself, so those places are not offered.
- Another interface has other parts, so the assignments of the call are removed. Nothing is carried over by guessing which parts belong together.
- Removing a call, or changing its interface or caller, asks first when something goes along or when another assignment gets an error. The question names each of them. Those other assignments are never changed. The errors come from the checker, before the change is made.
- A schema that is not in the list of the integration is added to it with the assignment. An entry is never removed from the list on its own.
- An integration uses one version of a schema, so the version is chosen once, for all parts. Another version is not offered for a single part.

How stage C works:

- What fills a part belongs to the call, and the contract belongs to the system. They have separate panels that lead to each other.
- The four states are the ones of the file: a mapping, passed on unchanged, left out with a reason, or nothing yet. A state is written only when the rest of it is known, so that the file never has half an entry.
- `originsOf` in the checker says which messages a part can come from. The checker and the lists in the GUI use the same function. An origin that is not available any more is still shown, and marked.
- An origin is never filled in by the application, also when only one would fit. Another mapping keeps an origin only for an input with the same name and the same definition.
- Whatever else a change takes away, such as an origin or a reason, is named in a question first. So are errors that it causes at other places. Errors and warnings of the part itself are shown in its panel.
- A mapping file that is not in the list of the integration is added with the assignment, like a schema.
- A finding about an assignment is shown in the level that is open.
- A mapping definition lists the message parts that it fills and leads back to them. Its rules are changed only in the Mapping Editor.

How new files work:

- `create.ts` makes the text of a new integration or mapping. It contains what the architect said and nothing else: an integration has its starting system, a mapping has no rules, and a schema has no definitions. Every new file starts with version 0.1.
- A new file is in memory until it is saved, like every change. Saving makes the folders that are missing. A file that is in the folder already is never replaced without a question.
- Undo takes a new file away as long as it was not saved. The application never deletes a file from the folder.
- A mapping can be made for a message part. Then it gets the schema of that part as its output and the chosen message parts as its inputs, and is assigned. The two files change in one step and are undone together.
- The path must work on every system, and must not be one that is left out when a folder is read.

How phase 2c works, stage A:

- `ruleEdit.ts` reads a rule into a draft, which the form changes, and writes the draft back. The file changes only when the draft is complete. Only what differs is written: every rule of the examples goes through the form without changing a byte.
- The form is in the operation card. A rule that is there keeps its ID, its description, its accepted warnings and what the application does not know, also when it becomes another sort of rule. Only the notes of the old function go.
- The functions and their inputs are a table in the checker, which the form uses too. The checker also says what can be read at a place (`scopes`), with the types, so the form has no rules of its own about that.
- A rule that would add an error is not written, and the form gives the reason. A warning is shown after writing.
- "Pick" puts the card out of the way until a field is chosen. A field that cannot be read there is refused, and the choice goes on.
- Filling a field that was left out on purpose takes that entry away in the same step.
- A mapping that the integration beside it does not list is checked like one without an integration.

How phase 2c works, stage B:

- A condition is made for one rule. A new rule says when it applies: always, with a condition of its own, or in a branch of one that is there. Other fields join a condition in the same way. The application never merges conditions.
- A field that is filled in some cases can only be filled in the cases that are left. A new branch before "otherwise" names the fields that are then filled in fewer cases.
- The form of a condition has the tests of all its branches and names the fields that it decides about. The rules in the branches move and go with their branch, and are not changed otherwise. `tests.ts` turns a test into a draft and back; one that the editor does not know is not opened.
- Removing the rule of one branch never changes when the other branches apply. A branch in the middle therefore stays, without operations. The last rule takes the condition with it.
- Removing a condition asks what happens to its rules, and names the fields. They can stay only when there is one branch, because the rules of several branches cannot all apply always.

How phase 2c works, stage C:

- **Named values** in the bar opens the card with every named value of the mapping and of its loops. In an integration, it has the values of every mapping that fills a part.
- A named value uses the form of a rule, with a name and without a field. `valueEdit.ts` reads and writes it. It can use every function of a rule, and also `find`, `filter` and `split`.
- A value can read only the values before it, so a new one is written last. The form does not offer the later ones.
- The test of `find` and `filter` is the test editor of conditions. It can also read the item of the list. When a field is picked in a schema, the item is meant and not another value that leads to the same field.
- `readers.ts` follows every name to the place that gives it, also through rows and groups: `pick.order` reads the name "order" of the rows behind "pick". A new name is written in exactly the places that read it, so another name that is spelled the same stays.
- The rows of `flatten` can have values of their own. They have a section in the list, after the mapping or loop that they belong to.
- A loop is a rule of a list of objects. It can go over every list that can be read there, also the groups of a named value. The rules inside stay when it changes.
- A value that something reads cannot be removed; the list says what reads it.
- An optional input of a function, such as the separator, has to be filled in for a new rule. A rule in a file that leaves it out keeps it that way.

How phase 2c works, stage D:

- A copy of several fields and a reused mapping are two more kinds of rule in the same form. **Fill several fields** in the bar opens it for an object, for the items of a loop, or for the whole output, also when some of the fields are filled already.
- Every field of the copied object has a row. A target with an equal name is only proposed: nothing is written for it until it is confirmed. A field without a decision is not written either, and the checker says that it is not in the copy.
- Equal names are compared without case, spaces and signs. A list is only proposed for a list, and an object only for the same definition.
- A mapping can be reused when it is in the same file and makes the definition that the field needs. The checker refuses one that leads back to itself.
- **About this mapping** in the bar lists the inputs of a mapping. `inputEdit.ts` changes them, together with the integrations and the mappings that say where an input comes from. The question names those places, and all files are one step for undo.
- An input that something reads cannot be removed; the list says what reads it. A mapping keeps at least one input.
- Every rule of the examples that has a form is written back without changing a byte. A test does this for all of them.

How forms stay safe (checkpoint 1 of plan 4):

- The file can change while a form is open, by undo or in another tab. The form then offers what is there now. The case that was chosen under **When** is found by its tests and not by its position; when it is gone, the rule is not written until another case is chosen.
- A condition that changed after its form was opened is not written. The form says so.
- Something typed or chosen in a form is only discarded after a question.
- In a narrow window, the bar has a second row for the selection. It is there all the time, so that the columns do not move.

About a mapping (step 1 of the design for plan 4):

- `mappingEdit.ts` changes the name, the description, the schema versions and the file of a mapping, and removes it. Nothing that uses the mapping is changed. The question names what will have an error.
- A schema version is chosen for one mapping. When the version that it lists is not in the project any more, the card says so and offers those that are.
- Removing a mapping closes its document. Undo then works without a document in front, as long as this was the latest change, and opens the mapping again.

The cases of a condition (step 2 of the design for plan 4):

- A rule that moves is added to its new case first, and then taken out of the old one in the same way as when it is removed. It keeps its ID and everything that the application does not know.
- The form of a condition knows each case by the place that it had when the form was opened. Only cases with another place are written again; the others keep their bytes.
- A case with a property that the application does not know keeps its place, because the property would otherwise stay behind.

The links between mappings and schemas (step 3 of the design for plan 4):

- `schemaUse.ts` finds what uses a field or a definition: rules, tests, fields that are left out, the inputs and the output of a mapping, and message parts. It uses the same relationships as the lines, and nothing is stored.
- Only the exact version of the schema that a mapping or integration uses counts.
- The rules of a reused mapping are listed where they are written, and not in every mapping that uses it.
- The bar of the workspace has two rows below 1290 px, because its buttons do not fit into one.

The four scenarios (step 4 of the design for plan 4):

- `tests/ui/scenarios.spec.ts` starts with only the schemas of an example. It writes the integration and its mappings with the forms, saves, and compares them with the files that were written by hand. The names, tests, loops and values have to be the same; the IDs and the order of fields that are left out may differ.
- `tests/ui/author.ts` types any mapping or integration of the examples. It stops with what the form says when something cannot be written.
- The schemas themselves are not written again there. The Schema Editor has its own tests.

## Known limits

- Fields cannot be put in another order. Lists of lists and `oneOf` rules between fields are shown, but only changed in the file.
- Functions of one's own, and tests in words with `collect`, are shown and kept, but only changed in the file.
- A schema or a mapping file with something that the application does not know is only for reading.
- A form that is open is lost when its card or its tab is closed. Opening something else asks first.
- An entry in the lists of schemas and mapping files cannot be removed there. An interface cannot be moved to another system, and messages cannot be put in another order.
- The lanes of the overview have a fixed width.
- The examples and imported copies can be changed to try things out, but not saved.
- `unchanged` parts have no field pairs, so they will be connected as a whole.
- Example payloads have no format of their own. Other `.json` and `.xml` files are listed and shown as text.
- Tested in Chromium. The import is tested there with folder access switched off, not in Firefox or Safari.
- Screen reader semantics are checked automatically; nobody has tried the application with a real screen reader yet.
