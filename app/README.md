# BTG Data Mapper GUI

A visual workspace for the [UDM, BMDL and integration files](../mapping_rules_format/bmdl-draft/README.md). It shows, checks and edits them; it never runs a mapping. [What the application can do](./FEATURES.md) describes its features. The [plan](./PLAN.md) says what is built and what comes next.

```bash
npm install
npm run dev        # then open the address it prints, and choose "Open the examples"
npm test           # domain tests, against the examples in this repository
npm run test:ui    # browser and accessibility tests; uses the installed Chromium
npm run build      # type check and production build
```

Chrome and Edge can open a project folder and save changes to its integrations, mappings and schemas. Other browsers can import a read-only copy.

| Folder | Content | May use |
| --- | --- | --- |
| `src/domain/` | Project files, checker, workspace layers, schema trees, lineage, connections, descriptions of operations, the Mapping column, changes to mapping files, the views of a schema and an integration, and changes to them. `convert/` has the import and export of schemas | Only itself, the checker, `jsonc-parser` and `yaml` |
| `src/platform/` | Opening folders, and conversions in the background. `platform.ts` is the interface; `browser.ts` implements it | Domain types |
| `src/ui/` | Vue components, and `session.ts` with the open documents and how they are shown | All of the above |

A test keeps Vue, browser and platform code out of `src/domain/`. A desktop version needs its own implementation of `platform.ts` and nothing else.

How documents are shown (tabs, widths, open fields, columns, theme) is kept in the browser and never in the project files.
