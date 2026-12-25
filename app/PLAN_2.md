# BTG Data Mapper — Integration Editor Implementation Plan

**Status:** Proposed implementation plan  
**Scope:** Systems, interfaces, integration calls, message parts, schema assignments, and mapping bindings  
**Priority:** Next major development milestone

---

## 1. Objective

Extend the existing BTG Data Mapper Integration Viewer into a fully functional **Integration Editor**.

The editor should allow integration architects to visually document and maintain:

- Systems participating in an integration.
- Interfaces exposed or consumed by those systems.
- Calls between interfaces.
- Request, response, and error messages.
- Message parts, including payloads, headers, path parameters, and query parameters where applicable.
- Schema assignments to message parts.
- Mapping definitions assigned to message parts.
- The provenance of inputs used by those mappings.
- Message parts that are unchanged, intentionally not mapped, or incomplete.

The aim is to eliminate the need to manually edit `integration.json` for ordinary integration documentation tasks.

**BTG Data Mapper remains a documentation tool. It does not execute integrations or mappings.**

Do not introduce runtime orchestration, execution semantics, transport adapters, or workflow-engine functionality.

## 2. Current application state

The application already provides:

- Vue 3, TypeScript, and Vite application.
- VS Code-style application shell.
- Project Explorer and document tabs.
- Shared horizontal, multi-layer workspace.
- Existing Integration Viewer.
- Mapping Editor with schema trees, connections, mapping descriptions, and basic editing.
- Schema Editor with structure and definitions views and editing capabilities.
- Contextual properties panels.
- Existing checker and diagnostics.
- Undo/redo.
- Canonical JSON editing and saving.
- External file modification detection.
- Browser filesystem abstraction.
- Light and dark themes.
- Keyboard navigation and accessibility infrastructure.

The existing Integration Viewer can display systems, calls, messages, and their mapping assignments, but cannot currently create or modify the integration structure through the GUI.

**Extend the existing application. Do not create a separate Integration Editor implementation or a competing document model.**

Before implementation, inspect the repository to confirm the actual capabilities and identify reusable components.

## 3. Architectural principles

### 3.1 Canonical data model

The existing `integration.json` format remains authoritative.

It contains two conceptually distinct areas:

**Systems**

Describes participating systems, interfaces, technical contracts, and their message schemas.

**Flow**

Describes the integration's calls, relationships, mapping assignments, and input provenance.

The GUI must preserve this separation.

An interface definition must not depend on a particular integration call or flow.

A call references an existing interface rather than duplicating its contract.

The same interface can be used by multiple calls.

Do not modify the canonical format solely to simplify GUI implementation.

If a genuine format limitation is discovered, document it and propose a solution before modifying the specification.

### 3.2 Distinct entities

The GUI must distinguish:

| Entity | Responsibility |
|---|---|
| System | Participating application or platform |
| Interface | Reusable technical contract exposed or consumed by a system |
| Call | Particular use of an interface within the integration |
| Message | Request, response, error, or other protocol-specific communication |
| Message part | Payload, headers, parameters, or another supported component |
| Schema assignment | Reference from a message part to a UDM structure |
| Mapping assignment | How a particular message part is populated |
| Input provenance | Origin of each named BMDL mapping input |

These concepts must not be conflated.

In particular:

- One system may expose several interfaces.
- One interface may be used by several calls.
- One call may contain several message parts.
- One message part may be populated by a mapping.
- A mapping may have several named inputs from different integration contexts.
- The same mapping definition may be referenced in multiple places.

### 3.3 Documentation, not execution

The editor must not introduce executable behavior.

The visual arrangement of calls must not imply runtime execution order.

The integration model may document nested calls and their dependencies, but simply rearranging columns must not change integration semantics.

Do not introduce execution conditions, parallel gateways, scheduling, retries, or other runtime constructs unless they already have a clearly defined place in the canonical model.

---

## 4. User interface design

We have already established the Integration Editor's visual direction.

**Preserve the horizontal, left-to-right organization of integration layers across the Integration and Mapping Editors.**

Do not create a separate top-to-bottom integration flowchart.

### 4.1 Shared application shell

Reuse:

- Application header.
- Activity bar.
- Project Explorer.
- Document tabs.
- Status bar.
- Existing theme and design tokens.
- Keyboard navigation conventions.

The Integration Editor should look and behave like another view of the existing application.

### 4.2 Shared horizontal workspace

Reuse the existing horizontal workspace infrastructure wherever possible.

It should continue supporting:

- Multiple integration layers.
- Resizable columns.
- Adjustable column spacing.
- Horizontal scrolling.
- Independent vertical scrolling where relevant.
- Layer hiding and visibility controls.
- Expanded message contexts.
- Persistent workspace preferences.

Do not duplicate the layout implementation merely because the Integration Editor displays different content.

The shared component should manage workspace layout, while each editor supplies its own layer content.

### 4.3 Two levels of detail

The Integration Editor should support two complementary presentation levels.

#### Compact view — integration overview

This is the default high-level presentation.

Show:

- Participating systems.
- Their interfaces.
- Calls using those interfaces.
- Protocol and operation information.
- Relationships between calls.
- Concise documentation and completeness indicators.

Avoid displaying complete schema trees or individual mapping operations.

The purpose is to let an architect quickly understand which systems communicate and what calls exist.

#### Expanded view — message details

The expanded view reveals the messages and message parts associated with calls.

Show applicable sections such as:

- Request.
- Response.
- Error.

Within them, show:

- Payload.
- Headers.
- Path parameters.
- Query parameters.
- Other protocol-specific message parts supported by the model.

For each message part, show:

- Assigned schema, if any.
- Assigned mapping, if any.
- Input provenance status.
- Whether the part is passed unchanged.
- Whether the part is intentionally not mapped.
- Incomplete or unresolved assignments.
- Relevant diagnostics.

Request, Response, and Error must appear as **expandable sections**, not mutually exclusive tabs.

This allows architects to inspect more than one message context simultaneously.

### 4.4 Consistent orientation

Compact and expanded views must preserve:

- Horizontal layer order.
- Layer identities.
- Workspace context.
- Selection where practical.
- Column widths and navigation state where appropriate.

Changing detail level must not rearrange the integration into a different orientation.

### 4.5 Properties panel

Use a collapsible and resizable properties panel, consistent with the Schema Editor.

The panel displays and edits the selected system, interface, call, message, or message part.

The available fields depend on the selected entity.

For example:

**System selected**

- System name.
- Description and other supported system metadata.
- Associated interfaces.

**Interface selected**

- Interface name.
- Protocol.
- Method or operation where applicable.
- Endpoint or address.
- Message contracts.
- Schema references.

**Call selected**

- Call name or identifier.
- Referenced interface.
- Parent or caller relationship where supported.
- Message-part assignments.
- Input provenance.
- Relevant diagnostics.

**Message part selected**

- Part type.
- Schema assignment.
- Mapping assignment.
- Unchanged/not-mapped status.
- Relevant input origins.
- Documentation and checker findings.

Only expose properties actually supported by the canonical model.

Do not silently invent new fields or persist presentation-only information as integration semantics.

---

## 5. Stage A — Systems and interfaces

**Goal:** Allow architects to define integration participants and their reusable technical contracts.

### A1. System management

Implement:

- Add system.
- Select system.
- Edit supported system properties.
- Remove system.
- Display associated interfaces.
- Navigate to an interface.

System removal must respect references from calls and interfaces.

Do not silently remove or rewrite dependent objects.

If removing a system would invalidate existing references, explain the impact and follow the canonical validation rules.

### A2. Interface management

Implement:

- Add interface to a system.
- Select interface.
- Edit supported interface properties.
- Remove interface.
- Choose protocol and other supported technical attributes.
- Navigate to the interface's message contracts.

The editor should support the interface types already represented by current examples, including REST, JMS, and JDBC where applicable.

Do not invent a universal set of properties that applies identically to every protocol.

Use conditional property controls where supported protocol semantics differ.

For example:

- HTTP methods apply to HTTP interfaces.
- Messaging destinations apply to messaging interfaces.
- Request/response concepts must reflect the actual transport.

### A3. Reference handling

Systems and interfaces should retain their stable canonical identifiers.

Renaming a system or interface should not arbitrarily regenerate identities.

Existing call references must remain valid.

Use the checker to identify invalid references.

### A4. User experience

Creation and editing should be direct.

Prefer contextual actions and the Properties panel over a series of modal dialogs.

Allow architects to inspect interfaces without leaving the integration workspace.

A newly created system or interface should be immediately visible and selectable.

### A5. Acceptance criteria

Stage A is complete when an architect can:

1. Open an existing integration.
2. Add a system.
3. Add an interface to that system.
4. Edit its supported technical contract properties.
5. Rename existing entities without breaking references.
6. Remove unused entities.
7. Save the changes to `integration.json`.
8. Reload the document and see the same structure.
9. Undo and redo the changes.
10. Inspect resulting checker findings.

No manual JSON editing should be required for these supported actions.

---

## 6. Stage B — Calls, messages, and schema assignments

**Goal:** Allow architects to construct and maintain the integration's call structure and associate message parts with UDM schemas.

### B1. Call management

Implement:

- Add call.
- Select call.
- Assign an existing interface.
- Edit the call's supported properties.
- Define or modify the caller/parent relationship where supported.
- Remove call.
- Navigate to related calls.

Preserve the existing nested call model.

The GUI must not assume that call list order determines runtime execution order.

A call may reference an interface also used elsewhere.

### B2. Call relationships

Show the documented relationships between calls in the horizontal workspace.

Keep them visually distinct from field-level BMDL mapping connections.

At this stage, focus on correctness and readability, rather than sophisticated graph routing.

Use the current canonical model to determine which relationships can be represented.

Do not invent call relationships based on column position.

### B3. Message sections

For each call, display the applicable message groupings.

These may include:

- Request.
- Response.
- Error.

The available groupings must reflect the referenced interface's contract and protocol.

Do not require every call to have all three.

Do not treat HTTP error responses, SOAP faults, and messaging acknowledgements as identical concepts.

### B4. Message parts

Implement navigation and supported editing for message parts.

The GUI should distinguish:

- Payload/body.
- Headers.
- Path parameters.
- Query parameters.
- Other existing protocol-specific parts.

Use the same terminology and hierarchy already established in the Mapping Editor.

### B5. Schema assignments

Allow architects to assign UDM schemas or appropriate definitions to message parts.

The selection workflow should:

- List available UDM documents.
- Show relevant document names and versions.
- Allow selecting an appropriate definition.
- Save canonical references using the existing reference model.
- Preserve stable IDs.
- Explain unresolved references.
- Avoid introducing unsupported inline schema definitions.

If a suitable schema does not yet exist, allow navigation to the Schema Editor.

Do not automatically invent a schema merely to complete an assignment.

### B6. Schema reference integrity

Preserve existing rules for:

- Document identity.
- Version.
- Relative location hints.
- Unresolved references.
- Ambiguous references.
- Mismatched document identity.

Reuse the shared reference resolver and checker.

### B7. Acceptance criteria

Stage B is complete when an architect can:

1. Add a call referencing an interface.
2. Edit the supported call relationship.
3. Inspect the call's request, response, and error contracts.
4. Assign or change UDM schema references.
5. Navigate to the corresponding schema.
6. Remove or modify an assignment.
7. See missing and invalid references through diagnostics.
8. Save and reload without losing the structure.
9. Undo/redo supported actions.
10. View the integration using the existing compact and expanded horizontal layouts.

The Mapping Editor must continue opening the same integration correctly after these changes.

---

## 7. Stage C — Mapping assignments and input provenance

**Goal:** Connect integration message parts to existing BMDL mappings.

This stage completes the relationship between the Integration Editor and Mapping Editor.

### C1. Mapping assignment

For a message part, allow the architect to choose its documented population state.

Use the existing canonical states, including:

- Assigned mapping.
- Passed unchanged.
- Intentionally not mapped, with a reason.
- Not yet specified.

These states must remain semantically distinct.

An unchanged message part must not be represented as if someone documented individual field mappings.

An intentionally omitted part must preserve its explanation.

### C2. Select mapping definitions

Allow a message part to reference an existing BMDL mapping definition.

The selector should expose relevant information such as:

- Mapping name.
- Mapping document.
- Document version.
- Named inputs.
- Output.
- Compatibility or reference issues where the checker can determine them.

Use the existing canonical reference syntax.

Do not duplicate the mapping definition inside `integration.json`.

### C3. Named input provenance

BMDL mappings may have several named inputs.

The Integration Editor must allow architects to specify where each input originates.

Possible origins depend on the existing integration model and call context.

Examples may include:

- The incoming request to the current integration context.
- A request from a parent call.
- A response from a documented child call.
- Another valid message part available within the call's documented context.

Do not assume that every message in the integration is a valid source.

Reuse the existing provenance and reference rules.

The GUI must distinguish:

- Valid provenance.
- Missing provenance.
- Invalid provenance.

An unknown origin can remain unresolved while the architect is documenting an integration, subject to existing checker behavior.

### C4. Multiple named inputs

A mapping may consume data originating from several systems or message parts.

The GUI must support this directly.

Do not reduce the workflow to selecting a single source and target.

Once an assignment is configured, the Mapping Editor should display the correct integration layers and origins.

### C5. Navigation between editors

Provide direct navigation from:

- Integration message part → assigned mapping.
- Mapping context → integration call and message part.
- Integration message part → assigned schema.

Preserve the relevant selection and integration context where practical.

Avoid opening a disconnected mapping view that loses its relation to the integration.

### C6. Reused mappings

A mapping definition can be referenced by multiple calls or message parts.

Stage C should correctly display those usages.

Do not introduce advanced mapping reuse management or automatic copying of mapping definitions.

The Integration Editor assigns references; editing the mapping's operations remains the Mapping Editor's responsibility.

### C7. Completeness and diagnostics

Use the existing checker to surface:

- Unassigned parts.
- Unresolved mapping references.
- Invalid schema bindings.
- Missing input provenance.
- Invalid provenance.
- Incompatible mapping input/output bindings.
- Other existing integration completeness findings.

Do not introduce a separate validation engine.

Do not invent warning acceptance at the integration level if it is not supported by the canonical model.

### C8. Acceptance criteria

Stage C is complete when an architect can:

1. Select an integration message part.
2. Assign an existing mapping.
3. Bind every named input to an appropriate available origin.
4. Leave unresolved input provenance where permitted.
5. Mark a part unchanged.
6. Mark a part intentionally not mapped, with a reason.
7. Remove or replace an assignment.
8. Navigate from the part to the relevant BMDL mapping.
9. See integration completeness findings.
10. Save, reload, and retain all canonical references.

The existing enterprise examples should remain correctly visualized and validated.

---

## 8. Shared component architecture

The Integration Editor must reuse suitable infrastructure from the existing Vue application.

Prioritize shared components for:

- Horizontal layer layout.
- Layer headers.
- Expandable message sections.
- Message-part representation.
- Entity selection.
- Resizable properties panels.
- Schema and mapping reference selectors.
- Diagnostics.
- Accessible trees.
- Undo/redo and saving.

Do not force unrelated concepts into one oversized generic component.

In particular, separate:

**Layout logic**

How layers are arranged, resized, hidden, and scrolled.

**Integration view model**

How systems, interfaces, calls, and message parts are presented.

**Editing actions**

How user changes modify canonical integration documents.

**Reference resolution**

How UDM and BMDL documents are located and validated.

The Integration and Mapping Editors should use the same presentation infrastructure where practical but retain separate domain responsibilities.

## 9. Data editing and persistence

Reuse the existing canonical JSON editing infrastructure.

Requirements:

- Stable IDs.
- Minimal modification of unrelated JSON.
- Preservation of formatting where practical.
- Valid reference updates.
- Undo and redo.
- Unsaved change indicators.
- External modification detection.
- Safe handling of invalid or incomplete documents.

Do not rewrite the entire integration document unnecessarily.

### Invalid work

The existing design allows incomplete or invalid documentation to be saved.

Preserve that behavior.

The checker should report structural and semantic problems, but should not prevent saving unfinished work.

For a specific editing action that cannot be represented safely or meaningfully, explain the limitation instead of silently constructing incorrect data.

### Document versions

Do not introduce a publishing workflow or automatic version-management rules.

The draft/published lifecycle remains outside the scope of this milestone.

Preserve existing document identity and version semantics.

---

## 10. Accessibility

Maintain the application's WCAG 2.2 AA target.

Every important Integration Editor action should be possible without a mouse.

Required capabilities include:

- Keyboard navigation among layers and entities.
- Accessible system and interface lists.
- Navigable call relationships.
- Accessible Request, Response, and Error sections.
- Keyboard-accessible reference selectors.
- Predictable focus when creating or removing entities.
- Visible focus indicators.
- Accessible diagnostics.
- Clear labels for technical contract fields.
- Alternatives to any drag-and-drop interaction.

Do not rely exclusively on visual connectors to communicate call relationships.

Screen readers should be able to identify a call, its referenced interface, its message parts, and the mappings assigned to them.

Automated accessibility checks should be supplemented by manual keyboard testing.

---

## 11. Testing strategy

Use the existing repository examples as primary fixtures.

In particular, test scenarios involving:

- Multiple nested calls.
- REST request/response messages.
- JMS messaging and ACK/NACK semantics.
- JDBC integration contracts.
- Multiple named mapping inputs.
- Shared interface definitions.
- Mapping reuse.
- Unchanged message parts.
- Missing schema and mapping references.
- Incomplete input provenance.

### Unit tests

Cover:

- Canonical editing actions.
- Stable identity preservation.
- Reference updates.
- Call relationship management.
- Schema assignments.
- Mapping assignments.
- Provenance bindings.
- Undo/redo.
- Serialization and saving.

### Component tests

Cover:

- System and interface editing.
- Call selection.
- Compact/expanded views.
- Message-part expansion.
- Properties panel.
- Reference selectors.
- Diagnostics.

### End-to-end tests

Use Playwright for important workflows.

At minimum:

1. Open an existing integration.
2. Add a system and interface.
3. Create a call referencing that interface.
4. Assign a schema to a message part.
5. Assign an existing mapping.
6. Bind the mapping's named inputs.
7. Save the integration.
8. Reload the project.
9. Verify the resulting structure.
10. Verify the checker results.

Also test that Integration Editor changes do not break the Mapping Editor's visualization of the same integration.

Keep all existing format, checker, schema, and mapping tests passing.

---

## 12. Implementation sequence and checkpoints

Do not implement every stage in one large change.

### Checkpoint 0 — Repository assessment

Before coding, provide a concise report describing:

- Existing Integration Viewer architecture.
- Relevant canonical integration model.
- Components that can be reused.
- Current editing infrastructure.
- Necessary view-model additions.
- Expected changes to the Vue component structure.
- Genuine technical blockers or unresolved format limitations.

Do not propose new formats or large abstractions without a demonstrated need.

### Checkpoint A — Systems and interfaces

Implement Stage A.

Provide a working Integration Editor where systems and interfaces can be managed.

Run relevant tests.

Report the implementation and any limitations.

Stop for a GUI review before proceeding.

### Checkpoint B — Calls and schemas

Implement Stage B after review.

Ensure the existing horizontal layout remains consistent.

Demonstrate call creation, message-part navigation, and schema assignment.

Run tests and provide a concise report.

Stop for review.

### Checkpoint C — Mapping assignments

Implement Stage C after review.

Demonstrate mapping selection, named input provenance, and completeness.

Verify navigation between Integration, Mapping, and Schema Editors.

Run the full relevant test suite.

Stop for review.

## 13. Out of scope

Do not implement the following as part of this milestone:

- New BMDL operation types.
- Specialized mapping transformation editors.
- New UDM constructs.
- Schema importers for XSD, OpenAPI, or JSON Schema.
- Runtime mapping execution.
- Workflow execution or orchestration engines.
- Deployment or runtime connectivity testing.
- Automated schema inference.
- Collaboration or multi-user editing.
- Publishing and approval workflows.
- Automatic document versioning.
- Electron packaging.
- Extensive new theming or visual redesign.
- A separate vertical integration flowchart.
- Advanced graph routing algorithms.
- Automatic cloning or refactoring of reused mappings.

Keep the scope focused on completing the Integration Editor using the existing canonical model.

---

## 14. Definition of done

The Integration Editor is functionally complete for this milestone when an architect can:

1. Create and maintain systems.
2. Define their interfaces.
3. Create integration calls referencing those interfaces.
4. Explore relevant Request, Response, and Error message contexts.
5. Assign UDM schemas to message parts.
6. Assign BMDL mappings to message parts.
7. Define named input provenance.
8. Mark parts unchanged or intentionally omitted.
9. Navigate between the Integration, Mapping, and Schema Editors.
10. Inspect diagnostics and completeness.
11. Undo, redo, save, and reopen their work.
12. Perform the essential workflows using a keyboard.

All of this must use the existing `integration.json`, `*.udm.json`, and `*.bmdl.json` models.

The result should feel like a natural extension of the existing Mapping Editor, not a separate application.

## 15. Final instruction

**Begin with Checkpoint 0 only.**

Inspect the repository and prepare a focused technical implementation plan grounded in the actual code and canonical model.

Highlight any mismatches between this proposal and the current integration format.

Do not silently change existing data contracts or introduce unsupported semantics.

Once the implementation plan is reviewed, proceed incrementally through Stages A, B, and C.

The overall design direction is already established: **a compact, horizontal, multi-layer Integration Editor with two levels of detail and contextual properties editing**.

Preserve that direction throughout implementation.
