# Manual test with a screen reader

Automatic checks find missing names, wrong roles and low contrast. They cannot tell whether the application makes sense when it is only heard. This test is for that. It takes about 30 minutes. **Status: not done yet.**

Use Orca with Chromium on Linux, or NVDA with Chrome or Edge on Windows. Do not use the mouse, and look at the screen only to compare. The files are the example in `mapping_rules_format/bmdl-draft/invoice-integration`. Work on a copy of the folder, because task 3 saves.

The texts below are the names that the application gives to the screen reader. The order and the extra words depend on the screen reader.

## 1. Find the way

| Step | Should be heard | Result |
| --- | --- | --- |
| Open the folder and move through the landmarks | A navigation "Project", the main area and the footer with the number of errors and warnings | |
| Choose "Mappings" in the navigation, then "Create invoice: body" in the tree | The name, its level, and that it is selected | |
| Go to the tabs | "Open documents", and which tab is selected | |

## 2. Understand a mapping

| Step | Should be heard | Result |
| --- | --- | --- |
| Go to the tree of the output and open "invoice" and "customer" with the arrow keys | "invoice, object, required", and that it is open or closed | |
| Go to "firstName" | "firstName, string, ← customer.data.firstName, required, filled by 1 operation, has a warning" | |
| Go to "addresses" | The loop in words: "for each billingAddresses as address, where …" | |
| Open the mapping of "firstName" with Tab and Enter | The dialog "Copy", then what it fills, where it comes from, and the warning | |
| Close it with Escape | The focus is on "firstName" again | |

Is the arrow "←" read in a way that can be understood, or is it left out?

## 3. Write a rule

| Step | Should be heard | Result |
| --- | --- | --- |
| Remove the mapping of "lastName" in its card | That it is not mapped any more | |
| Choose "Write a rule", and type "last" in "Field" | How many choices there are or which one is active, while the arrow keys move | |
| Send the form without a field | The message what is missing, without searching for it | |
| Choose the field and add the rule | Where the focus is afterwards | |
| Undo with Ctrl+Z, redo, and save with Ctrl+S | What was undone, and that the file is saved | |

## 4. Integration and schema

| Step | Should be heard | Result |
| --- | --- | --- |
| Open the integration and go through the calls | For each call its name, protocol, address, caller, and "1 part to finish" | |
| Open a call and go through its properties | Headings for each group, and the name of every input | |
| In a mapping, choose "Show in schema" for a field | That another tab is open, and which field is selected | |
| Follow a link under "Used by" | That the mapping is open again, at the field | |

## What to write down

For each problem: the step, what was heard, what was expected, and whether the task could still be done. A task that cannot be finished is an error to fix before a release. The rest is decided one by one.
