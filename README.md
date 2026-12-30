# BridgingTheGap Data Mapper

A visual tool for integration architects. It describes how data moves between systems: what the messages look like, how each field is filled, and which system calls which. Developers use the result to build the integration in the technology of their choice.

The tool describes and checks mappings. It never runs them.

**Status:** in development. The file formats are drafts at version 0.1.

## The files

A project is a folder with JSON files that can be kept in version control:

| File | Describes |
| --- | --- |
| `*.udm.json` | **UDM:** the structure of the data |
| `*.bmdl.json` | **BMDL:** how one structure is filled from others |
| `integration.json` | The systems, their calls, and which mapping fills which message |

## Try it

You need [Node.js](https://nodejs.org) 22.12 or newer.

```bash
cd app
npm install
npm run dev
```

Open the address that it prints and choose **Open the examples**. To save changes to a project of your own, use Chrome or Edge.

The checker also works without the application:

```bash
cd mapping_rules_format/bmdl-draft
node check.mjs order-to-invoice
```

## Where to find what

| Document | Content |
| --- | --- |
| [What the application can do](app/FEATURES.md) | Its features and present limits, for users |
| [Application README](app/README.md) | How to start, test and find your way in the code |
| [Implementation plan](app/PLAN.md) | Decisions, what is built, and how it works |
| [RFC: UDM and BMDL](mapping_rules_format/RFC_UDM_BMDL.md) | The two formats as a proposal for review, with open questions |
| [Format description](mapping_rules_format/bmdl-draft/README.md) | UDM, BMDL and the integration file, with examples and the rules of the checker |
| [Complex example](mapping_rules_format/complex_example/README.md) | A mapping between two XML schemas |

The other documents in `mapping_rules_format` are earlier proposals that led to the present format.
