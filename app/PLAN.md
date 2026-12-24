# GUI implementation plan

Updated after the review of the first plan. Phases 0 and 1 are built; the GUI is reviewed before phase 2 starts.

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
| Schema Editor | Designed separately. It will use the same schema tree. |

## From files to the screen

1. The platform reads the `.json` and `.xml` files of a folder.
2. `project.ts` finds the integrations, the mappings that belong to none, the schemas and the other files, and runs the checker.
3. `workspace.ts` makes the layers, messages and parts. A field is identified by call, part and the path of its element IDs.
4. `tree.ts` makes the visible rows of a tree. `lineage.ts` follows every source back to a field of an input, also through `let`, loops, `flatten`, `group` and `use`.

## Phases

| Phase | Content | State |
| --- | --- | --- |
| 0. Foundation | Shared checker, project loading, view model, lineage | Built |
| 1. Workspace | Shell, explorer, tabs, layers, messages, schema trees, own columns, resizing, themes | Built, to be reviewed |
| 2a. Understand | Connections, All / Focus / Hide, selection, read-only operation card, diagnostics | After the review |
| 2b. Edit | Mapping by dragging, by selection and by keyboard, undo and redo, saving | Later |

Lineage is built and tested, but nothing on the screen uses it before phase 2a.

## For phase 2b

- Before a file is overwritten, it is read again and compared with the text that was opened. If they differ, nothing is written and the user decides.
- A test opens and saves every example and expects no difference, and that an edit changes only its own lines.
- The folder is opened for reading only now. Saving asks for permission to write when it is first needed.

## Known limits

- `unchanged` parts have no field pairs, so they will be connected as a whole.
- Example payloads have no format of their own. Other `.json` and `.xml` files are listed and shown as text.
- Tested in Chromium. The import is tested there with folder access switched off, not in Firefox or Safari.
- Screen reader semantics are checked automatically; nobody has tried the application with a real screen reader yet.
