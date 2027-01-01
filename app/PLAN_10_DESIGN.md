# Newer versions, and what another format leaves out

**Phase F of the source-preserving work. Status: approved, with all recommendations.** F1 to F4 are complete, see sections [10](#10-what-f1-has), [11](#11-what-f2-has), [12](#12-what-f3-has) and [13](#13-what-f4-has). The numbers in section 3 come from a trial before anything was built.

The rules for a newer version are approved already, see [the table in PLAN_5_DESIGN.md](./PLAN_5_DESIGN.md#a-newer-version) and decision 6 there. This document says how to build them, and what is still open.

**Contents**

1. [The problem](#1-the-problem)
2. [The idea](#2-the-idea)
3. [What the trial has shown](#3-what-the-trial-has-shown)
4. [What the architect sees](#4-what-the-architect-sees)
5. [When it is not possible](#5-when-it-is-not-possible)
6. [The report for another format](#6-the-report-for-another-format)
7. [Checkpoints](#7-checkpoints)
8. [To decide](#8-to-decide)
9. [Not part of it](#9-not-part-of-it)
10. [What F1 has](#10-what-f1-has)
11. [What F2 has](#11-what-f2-has)
12. [What F3 has](#12-what-f3-has)
13. [What F4 has](#13-what-f4-has)

## 1. The problem

You import a schema and change it: a better description, a limit, a field that the source forgot. Then the source publishes a newer file, and you choose **Import a newer version**.

Today, the new version has only what the new file says. Your changes are gone, except "sensitive", and descriptions where the new file has none. The comparison shows the differences, but it does not say which of them were **your** changes.

## 2. The idea

Three states are compared, fact by fact:

| State | Where it comes from |
| --- | --- |
| **Before** | What the old file said at its import. It is stored beside the schema |
| **Mine** | The schema now, with your changes |
| **New** | What the new file says |

| What is found | What happens |
| --- | --- |
| Only the new file is different | The new fact is taken |
| Only you changed it | Your change stays, and is listed |
| Both say the same | Nothing to do |
| Both are different | You decide |
| The new file does not have something that you changed | You decide |

*Read the original again* does this already for one file that is read in two ways. Its merge can be used for two files, so there is no second one. What is different for a new file:

| | Read the original again | A newer version |
| --- | --- | --- |
| The same thing is found by | Its name, and its place in the original | Its name, and your answers to **Is now…**. Places in two files say nothing |
| Something is gone that you did not change | Asked | Removed, and listed |
| The structure of something changes that a mapping uses | Asked | Listed and confirmed once. Mappings stay on their version, so nothing breaks |
| The result | Replaces the schema | A new file, with its own links. The old version stays |

No format changes: UDM, BMDL and the file with the links stay as they are.

## 3. What the trial has shown

The merge ran with real schemas in 440 steps from one version to the next, the same as in [PLAN_7_DESIGN.md](./PLAN_7_DESIGN.md#what-the-count-has-shown). In 107 of the steps, a file could not be imported. In 299 of the other 333, up to 10 changes were made at random places before the new file came.

| | Today | With the merge |
| --- | --- | --- |
| Changes that are still there, of 2,416 | 151 | 2,410, also where the answer is still open |
| Questions | None, and nothing is said | 82, in 49 of the 299 steps |
| Lost without a word | 2,265 | 6 |

| More | Result |
| --- | --- |
| Without any change by hand | No question. In 324 of 333, the result is exactly the new file |
| *Updated original* for the new file, where no question was open | 220 tried. 1,573 changes can be written, 95 are a conflict with a rule of the new file, and 26 are not possible |
| Time for one merge | About 0.02 seconds |

**Two defects of the trial have to be solved in F1:** the 6 lost changes, which are in parts whose structure is another one in the new file, and the 9 results that are not exactly the new file.

**Limits of the trial.** It has only JSON Schemas, and only changes at random places. Real changes are fewer, and can be at the places that also change in the source. Then there are more questions.

## 4. What the architect sees

The page **Import a newer version** stays as it is, with two new groups above the others:

```text
│ Compared with Orders API 1.0                    118 unchanged    │
│ ▾ To decide: 1 of 2 answered                                     │
│     Order / quantity   largest value                             │
│       ( ) Mine: 80     ( ) New file: 60        (before: 100)     │
│ ▾ Your changes that stay: 3                                      │
│     Order / note       has another description                   │
│     Order / channel    was added by you                          │
│     Order / fax        was removed by you, the new file has it   │
│ ▸ Gone: 2   ▸ New: 1   ▸ Different: 1                            │
│ Version [1.1]     [Import]   Answer 1 question first             │
```

- **No answer is chosen beforehand**, and *Import* waits until all are given.
- **Is now…** works as today. If you connect two fields, everything is compared again.
- Your changes that stay are also changes of the new version. So *Updated original* writes them into the new file, or says why not.
- A decision about a conflict with the old original is not carried over. If it is still needed, the export asks again.

**One rule of today changes.** Now, a description in the new file always replaces yours. Then, yours stays if the source did not change its own, and you are asked if both changed.

## 5. When it is not possible

| Case | What happens |
| --- | --- |
| The schema has no links to its original, or they are damaged | As today. The page says that your changes are not kept, and offers **Connect with the original** first |
| The schema was made by hand | As today, with the same sentence |
| The new file has another format, such as XSD in place of JSON Schema | As today, with the same sentence. The roles of fields differ, so nearly everything would be a question |
| An original was imported in an older way of reading | Works. The state "before" is stored, so nothing is read again. Of a long description, only a checksum is stored. That is enough to see if it was changed. What only the new reading finds looks like something new in the file |
| The merge gives something that does not fit together | The check of *Read the original again* finds it, and nothing is imported |

## 6. The report for another format

If a JSON Schema is exported as XSD, the report compares the new file with UDM. What UDM itself does not have, such as "no other fields", is missing without a word there. There is only a link to another page.

The report gets one more group, **Not in this file, because UDM does not have it**. It has the facts that **Only in the original** shows in *Properties* already, with rules first and remarks last. Nothing new is calculated. If the original is missing, the group says that this is not known.

It does not have to be confirmed, because the import was confirmed already.

## 7. Checkpoints

| | Contents | Done when |
| --- | --- | --- |
| **F1** | The merge for two files, without a page. Both defects of the trial | Each row of the approved table has a test, for JSON Schema, OpenAPI and XSD. The trial loses nothing without a question, and without changes the result is exactly the new file. *Read the original again* gives the same results as before |
| **F2** | The page: questions, changes that stay, the sentences of [section 5](#5-when-it-is-not-possible), undo, save, open again | The whole way in the browser, with the keyboard, in both themes |
| **F3** | The group in the report for another format | For all three formats, and with a missing original |
| **F4** | Validation: real versions of all formats, large files, all tests again | Numbers as in phases D and E. Independent validators find no valid file that became invalid |

Each one ends with a report and a review. F1 has the most risk.

For OpenAPI and XSD, few real versions are on this computer. So F4 may need files from you, or your permission to download public ones.

## 8. Decided

All recommendations are approved.

| | Question | Decision |
| --- | --- | --- |
| 1 | Use the merge of *Read the original again*, and no second one? | Yes |
| 2 | Is something that is gone, and that you did not change, removed without a question? | Yes, but listed. If a mapping uses it, it is part of the one confirmation, as today |
| 3 | Changes of structure that mappings use: no question, only the confirmation? | Yes. Mappings stay on their version |
| 4 | Another format: no merge, and the page says so? | Yes |
| 5 | A description of yours stays if the source did not change its own? | Yes, as in the approved table |
| 6 | The group in the report for another format without a confirmation? | Yes |
| 7 | One button "Keep all of mine" for all questions? | Not at first. The trial had fewer than 2 questions in each step that had any |

## 9. Not part of it

- Moving mappings to the new version. This exists, and stays a step of its own.
- Guessing that something was renamed.
- Merging two schemas that were both changed by hand, or that come from different sources.
- Changing namespaces. It needs a design of its own.
- New formats, such as WSDL or Avro.

## 10. What F1 has

The merge for a newer file is in `src/domain/convert/newerVersion.ts`. It uses the merge of *Read the original again* in `reread.ts`. *Import a newer version* uses it since F2. No format has changed.

### How it decides

| Case | What happens |
| --- | --- |
| Each row of the approved table | As approved |
| You added a field, and the new file has one with the same name | They are connected. If they say the same, nothing is asked. If not, each difference is a question |
| You removed a field, and the new file changed it | A question |
| The new file replaces a whole object, and you changed something inside | A question. The trial lost these changes |
| You connect a field that is in another object now | It goes there with its ID and your changes |
| An object without a name gets one in the new file | It is still the same, and your changes in it stay |
| A definition that is gone is used by something that you added | It stays, and is named |

A reusable **definition** that you removed stays removed, and is listed. It is not a question if the new file changed it.

### How it was tested

| Check | Result |
| --- | --- |
| Tests | 60 new ones. 14 cases run for JSON Schema, OpenAPI and XSD each, up to the export into the new file |
| Faults that were put into the merge on purpose | 12 of 12 are noticed, 2 of them only after two more tests were added |
| Real JSON Schemas, 333 steps, without changes | The result is the new file in all 333. Nothing is asked |
| The same, with 2,414 changes in 299 steps | All are still there. 130 questions in 69 steps. All questions can be answered in both ways |
| *Updated original* for the new file, where nothing was asked | 202 tried: 1,462 changes can be written, 95 are in conflict with the new file, and 21 are not possible |
| Real XSDs, 36 steps of 13 schemas | The result is the new file in all 36. With 359 changes, all are still there, with 8 questions |
| *Read the original again*, 548 schemas with changes, before and now | The same, except for one repair in 2 schemas |

There are more questions than in the first trial, because a field that you removed is asked about if the new file changed it.

**The repair:** a default of `null` stayed in the schema, although the new reading does not have it.

### What is left

- OpenAPI has the tests, but no real files were tried. This is a part of F4.
- Real changes can be at other places than the random ones, so the number of questions can be different.

## 11. What F2 has

**Import a newer version** now keeps what you changed by hand. No format has changed.

| Part of the page | What it does |
| --- | --- |
| **To decide** | One question for each conflict, with what the old file said. Nothing is chosen beforehand, and *Import* waits for all answers |
| **Your changes that stay** | They are also changes of the new version, so *Updated original* can write them into the new file |
| **No changes any more** | The new version says the same as the new file |
| **You added them, and the new file has them too** | They are connected |
| **Still there, because something refers to them** | The new file does not have them |
| **Not in the new file, but changed by you** | The same things are asked about above. **Is now…** connects one with a field of the new file, and its question goes away |
| The sentence "Your changes are not kept" | For a schema without usable links, with the button **Connect with the original**, and for a file in another format |

- **If the schema is changed in its own tab** while the page is open, everything is compared again. An answer does not count for a question that has changed.
- **Take over** starts with what the last import took. Before, only the names were compared, so a definition that you had renamed was missed.
- The page for *Read the original again* has the same questions in the same form.
- **Undo** takes the new version away. As for every import, there is no *Redo* for a new file. The answers have to be given again.

The browser tests do the whole way: change, save, newer file, answers with the keyboard, import, undo, save, open again, and export into the new file. They also check JSON Schema, OpenAPI and XSD, and accessibility in both themes.

**A mistake in the browser tests was found and corrected.** A server from an earlier run was still there, so the browser tests from 31 December, 08:16 to F1 had tested an older build. Now they do not start if there is such a server. All of them were run again with the current build.

## 12. What F3 has

The report of **Export → Another format** has a last group, **Not in this file, because UDM does not have it**. It is built in `src/domain/convert/notInFile.ts` from the same facts as **Only in the original** in *Properties*. No format has changed.

- **Rules come first**, then what may be a rule, and remarks last. The same rule in several places is one line that opens.
- Each line leads to the field, and to the line in the original.
- **Nothing has to be confirmed** for it.
- **Only what is in the file counts.** If the export starts with one definition, the rest is only counted in a sentence.
- It is also there if the format is the one of the original, but made new from UDM. *Updated original* does not have the group, because that file has everything.

| Case | What the group says |
| --- | --- |
| An original is missing or was changed, or the schema is not connected | "Not known", with the reason, and the button **Connect with the original**. The file can still be saved |
| Nothing was found | It says so |
| The schema was made by hand | There is no such group |
| The original was read in an older way | It says so, and offers *Read the original again* |

**Two facts are left out, because the new file does have them:** "no other fields" in an XSD, which never allows others, and the namespace, if the same one was given for the new XSD.

The domain tests have all nine combinations of an original and a new file in JSON Schema, OpenAPI and XSD. The browser tests do the same, and also check a missing original, missing links, the keyboard and both themes.

## 13. What F4 has

Real versions of public schemas that were on this computer already. Nothing was downloaded. A step is one version and the next one that was found.

| | JSON Schema | OpenAPI | XSD |
| --- | ---: | ---: | ---: |
| Different steps | 440 | 104 | 47 |
| Could be imported, and were compared | 333 | 89 | 36 |
| Without changes: exactly the new file, and no question | 333 | 89 | 36 |
| Changes by hand, 1 or 10 at a time | 3,907 | 1,651 | 499 |
| Lost without a question | 0 | 0 | 0 |
| Changed files written into the new original | 1,248 | 316 | 97 |
| The new original was valid for an independent validator | 1,168 | 280 | 97 |
| Of these, invalid after the change | 0 | 0 | 0 |

Some OpenAPI steps were tried twice, with other changes. The changes were random. Where a question came up, it was answered with "mine".

- **The validators** are the official descriptions of JSON Schema and OpenAPI, and Java and `xmllint` for XSD.
- **For 80 JSON Schemas and 36 OpenAPI files nothing can be said,** because the validator refuses the new original too. For the JSON Schemas, the validator got the draft if the file does not name a known one, and the `$id` of the file was left out.
- **Not every change can be written.** The others were stopped with a conflict, as not possible, or with something to confirm. This is as in phases D and E.

### What was found and corrected

| Problem | Now |
| --- | --- |
| You keep a definition that the new file does not have. It needs another one, through an object without a name. The merge stopped with "This is a defect of the application" | What is needed stays too. Each field of the two schemas with this problem was changed in 6 ways, with both answers: 164 of 4,912 tries failed before, none now |
| A simple type lost its limits in the new file. An empty definition without a name was left | The field has the simple type itself, as in the new file |
| The group *Not in this file* said that a rule for the names of all fields is missing, but the new JSON Schema or OpenAPI file had it | It is said only if the file does not have it |

The group was made for 524 real originals in all three formats. It took at most 23 ms.

### Large files

Measured outside the browser, with 20 changes:

| File | Fields | Import | Merge |
| --- | ---: | ---: | ---: |
| OpenAPI, 3.0 MB | 6,641 | 0.4 s | 1.0 s |
| OpenAPI, 0.5 MB | 3,509 | 0.2 s | 0.3 s |
| OpenAPI, 0.5 MB | 1,618 | 0.2 s | 0.2 s |

**The page waits during a merge,** also after each answer. For the largest file this is about a second.

**Slowest is *Updated original* for a large YAML file with several changes.** With 6 changes in 0.4 MB, one check took 8 seconds, and less after each conflict was decided. With one change it took 0.7 seconds. This part is from phase D and was not changed.
