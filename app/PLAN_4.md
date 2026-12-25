# BTG Data Mapper — End-to-End Validation and Mapping Editor Completion

**Status:** Proposed development plan  
**Scope:** Integration between existing editors, workflow completeness, and advanced mapping authoring  
**Priority:** Next development milestone

## 1. Objective

BTG Data Mapper now has three primary editors:

- Integration Editor.
- Mapping Editor.
- Schema Editor.

The next goal is to ensure they form **one coherent application** and then complete the Mapping Editor's authoring capabilities.

The implementation should allow an integration architect to document complex data mappings visually, including transformations, conditions, collections, reusable mappings, and natural-language instructions.

The canonical UDM, BMDL, and integration formats remain authoritative.

**BTG Data Mapper is a documentation tool. It must not execute mappings or introduce runtime transformation semantics.**

Work incrementally. Do not start by implementing every missing feature simultaneously.

---

## 2. Checkpoint 0 — Application and workflow audit

**Do not change code during this checkpoint.**

Inspect the current repository and determine what has actually been implemented.

Do not rely exclusively on README files or previous implementation reports. Verify the behavior against the code, tests, and existing enterprise examples.

### 2.1 Review the three editors

For each editor, identify:

- Supported viewing capabilities.
- Supported editing capabilities.
- Unsupported operations.
- Known limitations.
- Existing tests.
- Functionality implemented in the model but not exposed through the GUI.

Produce a capability matrix with four classifications:

| Classification | Meaning |
|---|---|
| Complete | Implemented and tested |
| Partial | Implemented with meaningful limitations |
| Missing | Not implemented |
| Defective | Implemented but currently incorrect |

### 2.2 Verify integration between editors

Pay particular attention to the relationship between `integration.json`, BMDL, and UDM.

Confirm that:

1. The Integration Editor correctly references canonical systems, interfaces, calls, and message parts.
2. Mapping assignments resolve to the correct BMDL definitions.
3. Named mapping inputs resolve to the correct integration message origins.
4. Integration-context mapping views use those origins rather than displaying unrelated standalone input columns.
5. The same mapping reused in several integration contexts is displayed correctly in each.
6. Changes to a mapping are reflected in every relevant integration usage.
7. Changes to a UDM schema are reflected in its relevant mapping and integration views.
8. Navigation between editors preserves context where practical.
9. Checker findings remain consistent regardless of which editor displays the document.
10. Saving and reloading preserves all canonical relationships.

Distinguish between missing navigation features and actual model or reference-resolution defects.

### 2.3 Verify realistic end-to-end workflows

Use the repository's existing enterprise examples, including:

- Invoice integration.
- Customer integration using messaging, REST, and JDBC.
- Complex mappings with multiple named inputs and nested collections.

Do not invent integration rules or mappings that aren't present in the examples.

Assess whether an architect can:

1. Create or edit schemas.
2. Define participating systems and interfaces.
3. Create and organize integration calls.
4. Assign schemas to message parts.
5. Create or assign BMDL mappings.
6. Bind the mappings' named inputs.
7. Document transformations.
8. Inspect diagnostics.
9. Save changes.
10. Reopen the project and continue working.

Identify exactly where manual JSON editing remains necessary.

### 2.4 Audit accessibility

Review the existing keyboard interactions and automated accessibility tests.

Check:

- Schema tree navigation.
- Layer navigation.
- Mapping selection.
- Mapping creation.
- Operation cards.
- Properties panels.
- Dialogs and confirmations.
- Diagnostics.
- Keyboard focus restoration.
- Screen-reader labels and relationships.

The target remains WCAG 2.2 AA.

Identify where manual screen-reader testing is still needed.

### Checkpoint 0 deliverable

Produce a concise report containing:

- Current capability matrix.
- End-to-end workflow gaps.
- Defects and their severity.
- Architectural issues, if any.
- Recommended implementation order.
- Existing tests and coverage gaps.

**Stop after the assessment. Do not implement changes until the findings are reviewed.**

---

## 3. Checkpoint 1 — Correct integration and workflow defects

This checkpoint is conditional on the audit findings.

Address confirmed defects that prevent the three editors from working together correctly.

Prioritize:

- Incorrect schema or mapping references.
- Incorrect input provenance.
- Stale views after editing related documents.
- Lost integration context during navigation.
- Incorrect mapping assignment behavior.
- Data corruption or unexpected file modifications.
- Checker inconsistencies.

### Scope

Fix defects in the existing application.

Do not introduce unrelated features or redesign the GUI.

Preserve:

- Canonical file formats.
- Shared horizontal workspace.
- Existing layer visibility and connection modes.
- Mapping column.
- Contextual operation cards.
- Current visual styling.
- Undo/redo and saving behavior.

### Acceptance criteria

A change to a canonical document must be reflected correctly wherever that document is referenced.

An integration-context mapping must accurately represent the assigned mapping and its documented input origins.

No editor should maintain an inconsistent independent version of the same underlying integration data.

Add regression tests for every confirmed defect.

**Stop for review after Checkpoint 1 if substantive changes were needed.**

---

## 4. Checkpoint 2 — Mapping operation authoring design

Before coding advanced operation editors, review how the current expandable operation card can support them.

This checkpoint focuses on interaction design, not implementation.

### 4.1 Operations to support

Review the current canonical BMDL specification and determine the exact editing requirements for:

| Operation | Required authoring capability |
|---|---|
| `map` | Direct and structural field mappings |
| `transform` | Functions, expressions, and natural-language instructions supported by the format |
| `if` | Conditions, `then`, `elseIf`, and `else` branches |
| `forEach` | Collection iteration and nested operations |
| `let` | Named intermediate values |
| `use` | Reusable mapping invocation and input bindings |
| `notMapped` | Explicit omissions with mandatory reasons |
| `accepted` | Acknowledge specific compatibility warnings with mandatory reasons |

Also cover literal constants and documented fallback or exceptional behavior where supported by the canonical model.

Do not introduce new BMDL constructs.

### 4.2 Existing operation-card design

Preserve the agreed interaction:

**Connection or Mapping cell → Contextual card → Explicit expansion of the same card.**

Requirements:

- Compact by default.
- Expanded only when requested.
- Expansion may occupy the entire viewport.
- No replacement modal editor.
- No permanently docked operation inspector.
- Collapse returns to the previous position.
- Form state and selection are preserved.

The card must support keyboard navigation and assistive technologies.

### 4.3 Complex operations

The design must account for operations containing nested operations.

In particular:

- An `if` may contain several branches.
- A `forEach` may contain nested field mappings.
- A transformation may depend on several named inputs.
- A `let` defines an intermediate value, not a target field.
- A `use` invokes another mapping with input bindings.
- An operation may reference fields from several integration contexts.

Do not assume every operation can be edited as a single source-to-target connection.

### 4.4 Mapping-column representation

The existing Mapping column must remain the primary way to understand mapping logic without clicking every connection.

After editing an operation:

- Its displayed description must update.
- Relevant connections must update.
- Diagnostics must update.
- The canonical document must remain consistent.

For complex mappings, the Mapping column must remain faithful to the underlying BMDL operations.

Do not generate speculative interpretations or silently simplify semantics.

### Checkpoint 2 deliverable

Provide:

- Proposed operation-card layouts.
- User interactions for creating and editing each supported operation.
- Handling of nested operations.
- How operations appear in the Mapping column.
- Accessibility considerations.
- Any unresolved BMDL limitations.

Use simple wireframes or screenshots if helpful.

**Stop for design review before implementing advanced operation editors.**

---

## 5. Checkpoint 3 — Basic transformation authoring

Implement the simpler advanced mapping operations first.

### Scope

Support authoring of:

- Literal constants.
- Supported transformation functions.
- Documented expressions.
- Natural-language mapping instructions.
- Basic transformation parameters.

Use the actual BMDL function catalog and existing expression model.

Do not invent executable function behavior.

### Requirements

The architect should be able to:

1. Select a target field.
2. Create or choose a supported transformation.
3. Specify its source inputs and arguments.
4. Edit its description and implementation notes where supported.
5. Save the operation.
6. Inspect checker findings.
7. See the updated operation in the Mapping column.

Ensure transformations with several source inputs remain supported.

### Validation

Reuse the existing checker.

Do not reject saving merely because a mapping contains errors or warnings.

The editor may prevent an individual action that cannot be represented safely in the canonical format, but it should not impose stricter arbitrary validity requirements than the established documentation workflow.

### Acceptance criteria

Transformations can be created, edited, removed, undone, redone, saved, and reopened without manually modifying JSON.

The Mapping column and connection visualization remain accurate.

---

## 6. Checkpoint 4 — Conditions and collections

Implement visual editing of structural mapping operations.

### 6.1 Conditional mappings

Support:

- Creating an `if`.
- Editing its condition.
- Adding operations to `then`.
- Adding and removing `elseIf` branches.
- Editing `else`.
- Adding nested operations where supported.
- Removing or rearranging branches and operations.

Preserve existing conflict-checking rules.

Separate `if` operations must not silently be treated as mutually exclusive merely because their conditions appear related.

### 6.2 Collection mappings

Extend the existing `forEach` support to allow:

- Creating loops explicitly.
- Editing collection inputs.
- Managing iteration variables according to BMDL.
- Adding nested mapping operations.
- Editing existing loops.
- Removing loops safely.

Preserve the distinction between structural collection iteration and functions such as `filter`, `flatten`, or `group`.

### 6.3 Nested operation navigation

The operation card should make parent-child relationships understandable.

An architect must be able to navigate into nested operations and back to the parent without losing unsaved changes.

### Acceptance criteria

An architect can visually author and modify representative conditional and collection mappings using the existing canonical format.

The resulting mappings pass the same checker behavior as equivalent hand-authored BMDL.

---

## 7. Checkpoint 5 — Reuse, intermediate values, and documentation controls

Implement the remaining supported mapping authoring capabilities.

### 7.1 Named intermediate values

Support `let` creation and editing.

The GUI must clearly indicate that a `let` defines an intermediate value rather than populating a target field directly.

Allow users to inspect which subsequent operations depend on it.

### 7.2 Reusable mappings

Support creating and editing `use` operations.

The interface should expose:

- Referenced mapping.
- Required named input bindings.
- Target context where applicable.
- Relevant reference errors.
- Existing reuse relationships.

Do not introduce cross-document reuse unless supported by the canonical format.

### 7.3 Intentional omissions

Support `notMapped` with a mandatory reason.

The GUI must distinguish intentionally omitted fields from incomplete documentation.

### 7.4 Accepted warnings

Support the canonical `accepted` mechanism for compatibility warnings.

Requirements:

- Acceptance applies to a specific warning.
- A reason is mandatory.
- The original diagnostic remains inspectable.
- Acceptance must not suppress unrelated or future warnings.
- Unsupported integration-level warning acceptance must not be invented.

### Acceptance criteria

These operations can be created, edited, removed, saved, and reopened while retaining correct semantics and checker behavior.

---

## 8. Checkpoint 6 — End-to-end authoring validation

After the authoring features are implemented, perform a complete application-level validation.

The goal is to establish that architects can document realistic integrations without manually editing canonical JSON for supported workflows.

### Scenarios

Test at least:

**Scenario A — Simple REST integration**

A request from one system is transformed and sent to another system.

Include headers, parameters, payload mappings, and response mappings.

**Scenario B — Multi-input integration**

A mapping combines data from an incoming request and a service response.

Verify named input provenance and accurate connection visualization.

**Scenario C — Complex mapping**

Include nested collections, conditions, transformations, and intermediate values.

**Scenario D — Messaging integration**

Use existing JMS/REST/JDBC examples.

Preserve their documented communication semantics, including ACK/NACK where applicable.

### Quality checks

Verify:

- Canonical reference integrity.
- Checker behavior.
- Undo/redo.
- Saving and reloading.
- Preservation of unrelated file formatting.
- External file modification detection.
- Editor synchronization.
- Mapping-column accuracy.
- Connection geometry and protected schema regions.
- Keyboard accessibility.
- Light and dark themes.
- Usability at common viewport sizes.

Do not claim complete WCAG conformance based solely on automated checks. Include manual keyboard and screen-reader testing in the release criteria.

---

## 9. Future milestones — explicitly deferred

The following should be tracked separately rather than added to this implementation:

### Project and document creation

Creating new UDM, BMDL, and integration documents directly from the GUI.

### Schema import

Adapters for XSD, OpenAPI, and JSON Schema, with explicit reporting of unsupported or lost semantics.

### Example Payload Viewer

Structured JSON/XML inspection and correlation with UDM fields.

### Desktop application

Electron or another suitable desktop host using the shared Vue application and domain logic.

### Additional schema capabilities

Field reordering, advanced composition editing, and other currently unsupported UDM features.

### Publishing and lifecycle

Draft/published status, immutability rules, and version-management workflows.

Do not include these features in the current milestone unless an audited dependency makes a limited change essential.

---

## 10. Implementation and quality requirements

For every implementation checkpoint:

- Reuse the existing Vue 3, TypeScript, and Vite architecture.
- Keep canonical models independent of UI components.
- Reuse shared schema trees, horizontal workspace, and editing infrastructure.
- Preserve the existing visual design.
- Keep the Mapping column readable and accurate.
- Do not modify canonical formats without an explicit decision.
- Add meaningful automated tests.
- Use realistic repository examples.
- Keep the existing checker and CLI operational.
- Preserve keyboard accessibility.
- Avoid introducing unnecessary dependencies.
- Keep changes narrowly scoped to the checkpoint.

Provide a concise report after each checkpoint containing:

1. What was implemented or investigated.
2. Files and components changed.
3. Tests performed and their results.
4. Any limitations or unresolved questions.
5. Whether the checkpoint's acceptance criteria were met.

Do not begin the next major checkpoint automatically when a design review is required.

## 11. Final goal

The intended result is a visual documentation application in which an architect can:

- Define schemas.
- Describe integration participants and their calls.
- Assign message contracts.
- Create mappings between structures.
- Document transformations and conditions.
- Work with multiple named inputs.
- Reuse mapping definitions.
- Inspect completeness and diagnostics.
- Save and maintain the canonical project files.

The tool should make complex integration mappings understandable to developers **without requiring them to inspect every operation individually or read raw JSON**.

The Mapping column remains a key part of that experience.

The application should prioritize clarity, correctness, and maintainability over sophisticated visual effects.

## Immediate instruction

**Start with Checkpoint 0 only.**

Inspect the actual implementation, test the end-to-end workflows, and identify any defects or missing functionality.

Return the capability matrix and a prioritized recommendation.

Do not change code until we've reviewed that assessment.

