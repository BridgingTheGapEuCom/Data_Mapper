# GUI implementation plan

Updated after the review of the first plan. Phases 0 to 2b and the read-only Schema Editor (phase A) are built.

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
| A. Explore schemas | Structure and Definitions views, Properties panel, findings of the checker | Built, waiting for review |
| B. Edit schemas | Fields, definitions, types, constraints, promotion, undo and saving | Next |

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

Agreed for phase B:

- A constraint on a field with a plain type makes an anonymous definition for that field, and the panel says so. For a reusable definition, the panel says how many places change.
- Removing a field that a mapping uses is possible after a question that names the mappings. The mappings are not changed.
- Removing a field also removes the anonymous definitions that belong to it. "Promote to reusable definition" is an action of its own and only adds a name.
- `oneOf` is shown but not edited.

## Known limits

- New mapping files, new inputs and the entry for a field that is left out on purpose cannot be made in the GUI yet.
- The examples and imported copies can be changed to try things out, but not saved.
- `unchanged` parts have no field pairs, so they will be connected as a whole.
- Example payloads have no format of their own. Other `.json` and `.xml` files are listed and shown as text.
- Tested in Chromium. The import is tested there with folder access switched off, not in Firefox or Safari.
- Screen reader semantics are checked automatically; nobody has tried the application with a real screen reader yet.
