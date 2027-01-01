# What only the original says

This document has four parts:

1. [Phase C, part 1](#1-phase-c-part-1-for-reading): what the Schema Editor shows now. It is built and approved.
2. [Phase C, part 2](#2-phase-c-part-2-which-of-it-can-be-changed): which of it could be changed. An approved assessment. Nothing is built.
3. [Shared definitions](#3-changing-a-shared-definition): three ways to change them. An approved assessment. Nothing is built.
4. [Change for all uses](#4-change-for-all-uses): everything that a change of a shared part does is shown before. [Step 1](#step-1-as-it-is-built) is built and approved. [Step 2](#step-2-which-of-the-21-could-work) will not be built.

All numbers are from the 153 real schemas that were used for [the coverage of UDM](./PLAN_6_DESIGN.md). 149 of them can be imported.

## 1. Phase C, part 1: for reading

**Properties** has one more section, **Only in the original**, for a schema that was imported. It is below everything that UDM can say, and nothing in it can be changed.

| Part of an entry | Example |
| --- | --- |
| What it is, with its value if the value is a rule | **Multiple of: 0.25** |
| What it means, in plain words | A number has to be a multiple of this one |
| If it matters for a message | *Decides*, *may decide* or *does not decide which messages are valid* |
| How it relates to UDM | *Not in UDM*, or *UDM says something similar, but not the same* |
| What else it holds for | The original says this once for several places. Also for: … |
| Where it is | Written as `multipleOf` in order.json, line 15. The link opens the original and marks the line |

### How it works

- **There is no new list.** The original is read again in the background, in the way that made the schema. What the report of the import says is then sorted by field and definition. So the section and the report cannot disagree.
- **Nothing is stored.** UDM, BMDL, the file with the links and the exports are the same as before.
- It is found once for each original, not for each field and not after each change. The largest schema, with about 5,300 entries, needs 0.6 s, and the window can be used meanwhile.
- The report of the import got two additions inside the application: the word that a note is about, and each place of "no other fields" and of the order in XSD. Before, these two were only counted once for each file.

### What is said when it is not certain

| Case | What is shown |
| --- | --- |
| A word that is not part of the standard | That its meaning is not known, and that it *may* be a rule. Nothing is guessed from its name |
| A value that can be data: examples, defaults, constants, comments, values of unknown words | Only that it is there. The value is in the original, behind the link |
| The same place describes several parts of UDM | All of them are named |
| It is in a reusable part of the original | It can also be used where this schema does not show it |
| The original is missing or was changed, or the schema is not connected | That it is *not known*, never that there is nothing |
| A field that was added after the import | The original does not have it |
| A field that was removed | What was said about it is in **About this schema** |
| An older import | It is shown as it was read then. Some of it may have a place in UDM now |

### Limits

- What the import does not look at is not in the section either. An example is an operation of OpenAPI that was not chosen.
- "Also for" names parts of this schema. Other uses in the original are only mentioned as possible, and not listed.
- **About this schema** shows at most 50 entries. **Compare with the original** has all.
- There is no sign in the tree. A field has to be selected. A sign is in [the backlog](./PLAN_6_DESIGN.md#18-limits-and-backlog).
- A file of more than 5 MB is not shown as text. Then only the number of the line is given.

## 2. Phase C, part 2: which of it can be changed

### What the schemas really have

| Rule | Places | Files | Could UDM say it now? |
| --- | --- | --- | --- |
| `additionalProperties: false` | 2,785 | 72 | No |
| "At least one of" for a value, where UDM is less exact | 217 | 17 | In part |
| `if`, `then`, `else` | 11 | 4 | In part |
| `unevaluatedProperties: false` | 9 | 3 | No |
| `propertyNames` | 6 | 3 | Only for dynamic entries |
| `minProperties`, `maxProperties` | 8 | 3 | No |
| `not` | 1 | 1 | No |
| `multipleOf` that is not 1, 0.1, 0.01 … | **0** | **0** | No |

Two results are not what the [first design](./PLAN_5_DESIGN.md#phase-c-the-design) expected:

- **`multipleOf` is not needed for these schemas.** UDM has digits after the point since checkpoint 4, and no file has another step. Real cases, such as steps of 0.25, exist, but they are rare.
- **`uniqueItems` and `format` are done.** They are in UDM.

### The candidates

| Candidate | Recommendation |
| --- | --- |
| `additionalProperties`: `false` or not said | **Yes, first.** It is the only one with a real need |
| `multipleOf` that is not decimal | **Later, only if somebody needs it.** It is small and safe |
| `minProperties`, `maxProperties` | **Later.** Simple numbers, but only 8 places |
| `unevaluatedProperties: false` | **Only for reading.** What it forbids depends on all parts around it |
| `propertyNames`, `contains`, `dependentRequired` | **Only for reading.** Each needs an editor of its own |
| `not`, `if`, alternatives | **Only for reading.** A small change can turn the meaning around |
| `x-` and unknown words | **Only for reading.** The application does not know what a change would do |
| Titles, comments, `$id`, `$schema` | **Only for reading.** An address is used by references |

### `additionalProperties`

**What an edit means.** One choice at an object: *Fields that are not described are* **allowed** or **not allowed**. "Allowed" takes the word out. "Not allowed" writes `false`.

| Question | Answer |
| --- | --- |
| Which objects | Only those with one place in the original, and without `allOf`, `anyOf`, `oneOf` or a reference beside it. 13 of 2,561 closed objects in the JSON files have one beside it |
| What if it is part of a combination | 281 closed objects are inside one. There, "not allowed" can be what tells the alternatives apart. The check of the export decides, as for other changes. If it is not certain, it is a conflict |
| Dynamic entries | They *are* the rule for other fields. The choice is not offered. It would contradict UDM |
| Fields that are added later | No conflict. A new field is described, so it is allowed |
| "Not allowed" for an object that was open | It can make old messages invalid. This has to be said before it is applied |
| Several uses | It belongs to the definition, and holds for all its uses. 165 closed objects are in a definition that is used more than once. If the schema has a copy, see [part 3](#3-changing-a-shared-definition) |
| In the export | A new kind of planned change: set or take out one word at a known place. The planner already takes this word out for dynamic entries |

### `multipleOf`

| Question | Answer |
| --- | --- |
| What an edit means | A number above 0, or nothing |
| Conflict with digits | UDM can say "2 digits", and the original 0.25. Both hold. If digits are changed, today's conflict stays: "the original has another step for this number" |
| 0.01, 0.1, 1 | Not here. They are digits in UDM. Two ways to say the same would drift apart |
| Conflict with the type | Only for a number. If the type changes, today's conflict stays |
| Several rules in `allOf` | 2 and 3 together mean 6. Then it is only for reading |
| Exact numbers | It has to be written as typed. A number that JavaScript cannot hold is refused |

### What all of them need

| Part | State |
| --- | --- |
| A place to store the change | The list `changes` in the file with the links. It is empty today, and an application of today **ignores** what is in it for an export. So the file needs a new version, and this needs a decision |
| Undo, save, open again | Can be used as they are |
| Planned change, minimal edit, conflicts, decisions | Can be used as they are |
| "What only the original says did not change" | Needs an exception for exactly the places in `changes`, and nothing more |
| A new check | Each place in `changes` says exactly the wanted value afterwards |
| *Read the original again* and new versions | *Read the original again* refuses a schema with `changes` today. It has to compare them |
| OpenAPI and XSD | For reading, until changes can be written into these formats |

### Decided

| | Decision |
| --- | --- |
| `additionalProperties` | The strongest candidate |
| `multipleOf` that is not decimal | Deferred |
| The file with the links | A change needs a new version of it, so that an older application cannot leave the change out without a word |
| Start | **Not yet.** First it has to be counted how many real edits would benefit |

**What has to be counted first.** A rule that is there often is not a rule that is changed often. The 2,785 places only show the first. Needed are:

| Number | How it can be found |
| --- | --- |
| How often people change this rule | The history of public schemas: how many versions add it, take it out, or leave it |
| How many of these edits would be allowed | The same edits, with the limits [above](#additionalproperties): one place, no combination, no dynamic entries, not shared |
| How many would pass the checks of the export | A trial of the allowed ones |

### What the count has shown

Counted on 1 January 2027, with what was on this computer: 262 public JSON Schemas of 38 packages and projects, in 440 steps from one version to the next. Nothing was downloaded. Some steps overlap, so an edit can be counted twice.

| Edit | Times | Steps with it | Packages |
| --- | --- | --- | --- |
| Description | 1,797 | 157 | 24 |
| A field is added | 1,635 | 230 | 26 |
| Type | 652 | 71 | 15 |
| A field is removed | 527 | 69 | 19 |
| Default | 270 | 61 | 10 |
| List of values | 231 | 74 | 13 |
| **Other fields: allowed or not allowed** | **11** | **6** | **4** |

| Question | Answer |
| --- | --- |
| How often is the rule changed? | 9 different changes, although 3,018 of the 5,574 compared objects were closed. 6 open an object, 3 close one |
| How many would be allowed? | 3 of the 9. The others are shared, or have a combination beside them |
| How many would pass the export? | Not fully known, because the feature is not built. For all 3, the import gives the same UDM before and after |
| Can the count be trusted? | 159 changes were made on purpose, and it found all of them. An object that was moved or renamed is not matched. Most schemas are settings of programs, not messages between systems |

**The rule matters when an object is new.** 709 new objects with fields were found. In schemas where most objects are closed, 574 of 624 new ones are closed too. Most of them come from 3 packages.

Until now, *Updated original* wrote each new object open, also if all others were closed, and did not say so.

**Decided:** the choice for objects that are there is not built. Instead, a new object is closed if the object around it is closed, and the export says so. This needs no new version of the file with the links.

### New objects, as it is built

It holds for JSON Schema and OpenAPI.

| Case | What is written |
| --- | --- |
| The object around it has `additionalProperties: false` or `unevaluatedProperties: false` | The new object gets `additionalProperties: false`, and the report says so |
| The object around it allows other fields | Nothing, as before |
| Names with a pattern, such as `x-…`, are allowed beside it | It counts as closed. The pattern is not copied |
| New objects inside of new ones, in lists, or in place of another type | The same rule |
| A new definition | Closed only if all objects that use it are closed. Otherwise it stays open, and the report does not mention it |
| The new object has dynamic entries | They are the rule for other fields, as before |

Objects that are in the original already are never changed by this.

| Check | Result |
| --- | --- |
| New objects at 733 places in 203 real schemas | 597 written, 252 of them closed. The others were refused or had to be confirmed, for the same reasons as before |
| Compared with the version before | The only difference is the new rule, and only where the object around is closed |

### The recommendations that were made for part 2

| | Question | Recommendation |
| --- | --- | --- |
| 1 | Only `additionalProperties` first? | Yes |
| 2 | Is the new version of the file with the links acceptable? | Yes. Without it, an older application would leave a change out without a word |
| 3 | Is it changed only at the definition, never at one use? | Yes |

## 3. Changing a shared definition

### The situation

"Shared" means two different things:

| Case | Example | Today |
| --- | --- | --- |
| **A. UDM shares it too** | `customer` and `payer` use the definition *Customer* | A change of *Customer* changes both. The editor says how many places use it. The export writes it once |
| **B. Only the original shares it** | `price` has a rule of its own beside the reference, so UDM has a copy of *Money* | A change of the copy is a conflict, because the original has only one place |

In case A, the open question is how to change **one** use. In case B, it is how to change **all** of them, or one.

### What happens today

2,336 trial changes in the JSON Schema files: the name, the type, "required" and the description of up to 8 fields in each file.

| Result | Changes |
| --- | --- |
| Written | 1,851 |
| Refused because the place is shared (case B) | 368 |
| Refused for another reason, or nothing to write | 117 |

The *Updated original* already offers ways out, and tries each one before it is offered. For the 368:

| Offered | Changes |
| --- | --- |
| **Change for everything that uses it** | 185, of which 32 have the next one too |
| **Give this use a copy of its own** | 35, of which 32 have the one above too |
| Only **Undo this change** | 180 |

So 188 of 368 can be decided today. 173 of the other 180 were looked at one by one:

| Why nothing else is offered | Changes | Can a better tool help? |
| --- | --- | --- |
| The original then reads differently in more parts of UDM than the change covers | 89 | **Yes.** The parts are known. They have to be shown and changed too |
| Alternatives or conditions could get another meaning | 83 | **No.** It is right to refuse |
| Something else | 1 | No |

### The three ways

| | **(a) Change it for all uses** | **(b) Only for this use** | **(c) Refuse** |
| --- | --- | --- | --- |
| What happens to the original | One place changes | This use gets a definition of its own. The other one stays byte for byte | Nothing |
| Good for | A correction | One message that is different | Everything that is not certain |
| Danger | Other messages change too, also some that were not imported | Two definitions that drift apart | The original has to be changed by hand |
| IDs in UDM | All stay | The field keeps its ID. The new definition and its fields get **new** IDs | All stay |
| Mappings | They stay valid by their IDs. What a field means can change | A path *through* this field leads to IDs that it does not have any more | Not affected |
| Exists today | Yes, case B. In case A, it is the normal edit | For the original in case B. **Not in case A** | Yes |

### IDs and mappings

A mapping names a field by the IDs on the way to it, such as `customer` and then *name of Customer*.

- **(a)** keeps every ID, so no path breaks. But a mapping of `payer` can get another type or limit. **Used by** has to be asked for every use, not only for the selected one.
- **(b)** makes a new *name*. A mapping of `customer / name` then leads to nothing. A mapping of `payer / name` is not affected.
- The new ID must not be the old one. IDs are used once in a schema, and a mapping could otherwise mean two things.
- **Mappings are not changed by themselves.** The paths that would break are listed before. The schema change is refused, or done with these errors visible. A repair is a step of its own that the architect starts. It is certain here, because each new field has exactly one old one.
- Only the paths through this use are touched. This has to be found by the whole path, not by the last ID.

### References across files

| Case | (a) | (b) |
| --- | --- | --- |
| The definition is in another original of this schema | The other file changes. It has to be named in the list of what changes | The copy goes into the file **with the use**. References inside of it have to be written again from there |
| The other file belongs to another imported schema too | Each schema has its own copy of the originals. The other schema does not change, and this has to be said | The same |
| The definition contains itself | One place, no problem | A copy would still refer to the old one inside. **Refuse** |
| `$dynamicRef`, `$recursiveRef`, an anchor or `$id` inside | Only if nothing refers to it by name | **Refuse.** Names would be there twice |
| A YAML alias | The alias stands for the same text everywhere. Conflict, as today | The use gets its own text. Possible, if the alias is only there |
| An address on the internet | **Refuse.** It is not in the project | The same |

### When to refuse

- A use is inside an alternative or a condition, and it is not certain that the meaning stays.
- Something that was not imported uses the place, and nobody has confirmed it. It has to be shown by its name and line.
- The original cannot be read again to exactly the wanted UDM.
- A use cannot be found for certain.

There is no switch for "do it anyway".

### Recommendation

| Order | Step | Why |
| --- | --- | --- |
| **1** | **Complete (a) for case B.** Show every part of UDM that changes too, and change all of them as one step | It builds on what is there, no ID changes, and up to 89 of the 180 refused changes could become possible |
| **2** | **(b) in the Schema Editor for case A:** *Make a definition for this use only*. First without a repair of mappings: refused while a mapping goes through this field | It is new for the editor, but the planner can already write a new definition |
| **3** | A repair of the mapping paths, started by the architect | Only useful after step 2 |

(c) stays the answer whenever one of the checks is not certain. All steps use the planner, the decisions and the checks of *Updated original*. There is no second way to write a file.

The 89 are the upper limit, not a promise. A later trial found 21 that are likely, see [the proposal](#what-it-brings).

### Decided

The order is approved. Each step still needs its own approval before it is built.

| Step | What has to hold |
| --- | --- |
| **1. Change for all uses** | All IDs stay. Every place in UDM that changes is found and shown. The effects on mappings and integrations are shown, also where a reference stays valid. Uses that were not imported are shown, and have to be acknowledged if they may be affected. The planner of *Updated original* is used. Everything is one step for undo. If an effect is not certain, it is refused |
| **2. Specialize this use**, later | The definition and its fields get IDs of their own. Paths in BMDL are never changed without a word. It is refused while a mapping uses a path whose identity would change. A guided repair of mappings is a later decision |
| **Always** | What is not certain is refused |

## 4. Change for all uses

**Step 1 is built and approved.** Step 2 [will not be built](#step-2-which-of-the-21-could-work) as it was planned. The first parts below are the proposal as it was approved. [Step 1 as it is built](#step-1-as-it-is-built) says what is there now, and where it is different.

### The goal

A change is refused because the original has one place for several parts of UDM. The architect sees **everything** that would change, and can then make the change for all of them in one step.

### What it brings

[Part 3](#what-happens-today) named up to 89 refused changes that could become possible. The list has 90, with one that did not fit any group. Each of them was tried: the change was made once at the shared place, the original was read again, and the result was compared with the schema.

| Result | Changes | With this proposal |
| --- | --- | --- |
| Exactly the known places changed, and only in what was asked for | **21**, for 16 fields in 8 files | Can be offered, if all checks of the export pass |
| Something else in the schema changed too | 49 | Refused, with a better reason |
| Other parts of UDM belong to the place afterwards | 20 | Refused, with a better reason |

The 21 are 11 descriptions, 5 times "required", 4 names and 1 type. One of them changes 90 places.

**So the real gain in possible changes is 21, not 89.** 209 instead of 188 of the 368 refused changes would then have a way out. Two typical reasons for the others:

| Example | Why it stays refused |
| --- | --- |
| `kind` is described in version 2.0 and in version 2.1 of an object, and UDM has one field for both | A new name in one version makes two fields out of one |
| A field only refers to a reusable definition, and gets a description | The original then has a rule beside the reference, and UDM would get a copy of the definition |

**The larger gain is safety.** 185 of the 368 can be changed for all uses already today. The architect then sees the other parts of the schema, but not which mappings and integrations are affected, and does not have to confirm uses that were not imported. 65 of the 185 have such a use.

The trial did not run the checks of the export, so 21 is an upper limit too.

### What is in it

| In | Not in |
| --- | --- |
| JSON Schema, as JSON and YAML | OpenAPI and XSD |
| Changes that are refused today because the place is shared: name, type, limits, "required", null, description, default and the other values of a field | Adding and removing fields, if it is not possible today |
| Finding all affected parts by reading the original again | A change of several alternatives at once |
| The effects on mappings and integrations | Changing a mapping |
| Confirming uses that were not imported | *Specialize this use* |
| One step for undo | A definition that UDM shares too. There, a normal change already holds for all uses |

UDM, BMDL, the file with the links and the ways of reading do not change.

### What the architect sees

It stays where conflicts are decided today: in **Export**, **Updated original**, at the change that is refused. There is no new window.

```text
Order / price: the maximum was 900, is 500                       Conflict
  The same place of the original is used in 2 other places too.

  ( ) Change it for everything that uses it
      Changes in this schema (3)
        Order / price        maximum 900 -> 500
        Order / tip          maximum 900 -> 500
        Refund / amount      maximum 900 -> 500
      Mappings and integrations (2)
        Order to invoice     reads Order / tip          still valid
        Refund to ledger     reads Refund / amount      new warning: ...
      Used in the original, but not imported (1)
        Discount, order.json, line 48
        [ ] I have seen that this changes too
      In the original: order.json, line 15   (before and after)
  ( ) Undo this change
```

- **Change for all** can only be used after the confirmation, if something that was not imported is affected.
- *Still valid* is shown too. The mapping works, but the field means something else now.
- With more than 20 entries, a list shows the first ones and the number of the others, and can be opened. The numbers are always those of the whole list.
- If it is refused, the text says which part would change in another way, instead of only "reading the original again gives something else".
- Everything works with the keyboard. A state is never shown only by a colour.

### How the effects are found

| Step | What happens | What it uses |
| --- | --- | --- |
| 1 | The change is planned for the shared place, and written into a copy in memory | The planner of *Updated original* |
| 2 | The copy is read, in the way that made the schema | The import |
| 3 | Everything that is different is compared with the schema, by its place in the original | The links that are there |
| 4 | It is accepted **only if** each difference is at a part that comes from this place, and only in the property that was changed. No part appears or goes | **New** |
| 5 | The other parts get the same change. Their IDs stay | Extends what is there for fields that belong together |
| 6 | The checker runs for the project before and after. All mappings and integrations that name an affected part are listed, also without a new finding. A mapping that copies a whole object names only the object, so the objects around an affected part count too | What the Schema Editor uses before a removal |
| 7 | Uses that were not imported are listed with their name and line | What the conflict names today, complete and with the line |
| 8 | All checks of the export run for the result | *Updated original* |

**Step 4 must not be left out.** The change of the other parts comes from reading the result. So the check "reading it again gives this schema" alone would always be true for them, and would prove nothing.

A part that the architect has changed in another way already is a conflict. Nothing is overwritten.

**What is stored:** the changed schema, and the decision "for all", as today. The original never changes, so the uses that were confirmed stay the same. The confirmation needs no place of its own.

### When it is refused

- A part appears, goes, or changes in another property.
- An alternative or a condition could get another meaning.
- Another part has a change of its own that does not fit.
- A use cannot be found for certain, or the definition contains itself in a way that is not followed.
- The original is missing, or was changed.
- It takes too long to be certain. Then this is said, and nothing is offered.

### Tests

| Case | Expected |
| --- | --- |
| Two and more copies of one definition | One change in the original, all copies changed, all IDs the same |
| The place is in another file | This file is named and changed, and no other |
| A use that was not imported | Not possible without the confirmation |
| A mapping reads a copy that was not selected | It is listed, also if it stays valid |
| A new type or limit makes a mapping wrong | The new finding is shown before |
| A field that two versions of an object describe | Refused, with the part that would appear |
| A description beside a reference | Refused, with the reason |
| The definition is used inside "exactly one of" | Refused if the meaning is not certain |
| Another copy was changed already: the same, or differently | The same is accepted. Different is a conflict |
| Undo, redo, save, open again | One step for the schema and the decision. The export is then the same |
| *Take back* the decision | The conflict is there again |
| Schemas of the readings 1 to 5 | Work as before, or are refused. Never another reading |
| 90 places | The complete number is shown, and the window can be used |
| The 188 changes that have a way out today | None of them is lost |
| Random changes with the independent validator | No message gets another result, other than the change says |

### Done when

1. All affected parts are found. In the random test, there is never a difference that was not shown before.
2. No ID changes, and no BMDL file is written.
3. Every mapping and integration that names an affected part, or copies an object with it, is listed.
4. A use that was not imported is never changed without the confirmation.
5. Nothing outside the planned place changes in the original, byte for byte.
6. One undo brings back exactly the state from before.
7. In the 2,336 trial changes: every one that is written or can be decided today still is, and the number of new ones is reported. There is no minimum. If it is less than 21, each missing one has a reason.
8. All tests that exist pass, and the results for the 153 schemas are the same.
9. Keyboard, both themes, and the automatic accessibility checks.

### Order

| Step | Content |
| --- | --- |
| **1**, built | The effects on mappings and integrations, and the confirmation, for the changes that are possible today |
| **2**, will not be built | Finding the parts by reading the result (steps 1 to 5 above), and better reasons |
| **3** | Trial with the 153 schemas, random test, documents. Stop for review |

Step 1 is useful without step 2. If only one is wanted, it should be step 1.

### Step 1 as it is built

*Change "…" for everything that uses it* is still in **Export**, **Updated original**, at the conflict. It opens a preview now. Nothing is chosen in it, and nothing changes before **Apply**.

| Part of the preview | What it shows |
| --- | --- |
| **In the original** | The shared part, with file and line, and the lines before and after. The link opens the original there |
| **Changes in this schema** | Every field and definition that changes, with what changes. Also what comes from the same part and stays as it is in the schema, and what has a changed part inside |
| **Mappings and integrations** | Each one that names a changed part, has one inside an object, or reuses such a mapping. Then what the checker says that it did not say without the change |
| **Not known** | A mapping or integration that cannot be read, or lists the schema with a version or a place where it is not |
| **Used in the original, but not in this schema** | Each use with its name, file and line, also if it comes over something else |

**References and meaning are two things.** That the IDs stay is certain, so references lead to the same parts. The preview never says that a mapping is "still valid", as the proposal did. It says *new problem*, or *nothing new from the checker. If it still fits is not certain*.

**What has to be confirmed.** There is one box for the uses that this schema does not show, and one for new errors and warnings. Each says what and how many. If anything in the preview changes, both boxes are empty again.

**When it is refused.** The change is not offered if

- a reference could also mean this part, and nobody can say it: one that depends on the way to it (`$dynamicRef`), or one to an address outside with the name of this file;
- another place has to change too, and that is not possible;
- there was no time to follow everything.

The reason is at the conflict. There is no box to go on anyway.

**Several places are one answer.** Sometimes a second place of the original has to change for the same field. Before, each was a question of its own. Now all of them are followed to the end, shown together, and decided together.

**IDs.** The random tests found a mistake that was there before: a field that followed got its type as a copy, and the inner definitions of the type got new IDs. Now they keep the ones that they had.

**What is stored** is the same as before. UDM, BMDL, the file with the links and the ways of reading did not change.

### The 185 changes

| | Changes | Of these, with a use that was not imported |
| --- | --- | --- |
| Offered before | 185 | 65 |
| **Still offered**, with everything shown | **134** | **62** |
| **Not offered any more** | **51** | 3 |

**No way that worked was taken away.** For each of the 51, every combination of answers was tried with the version before, 6,379 in all, and with the version of today. None was left out, and none ran out of time.

| | Changes | What the search found |
| --- | --- | --- |
| No answer gives a file | 31 | Only *Undo* is left, before and today |
| Only one way gives a file: *only here* at every place | 20 | It is still offered. The files are the same as before, byte for byte |
| A file with *for everything* at any of the places | **0** | So the offer could only lead to a question without an answer |

All 51 are proven. There is none that was only held back because it was not certain. The first report said that nothing but *Undo* was left for all 51. For 20 of them this was wrong: *only here* works.

If the application itself is not certain, it says so at the conflict: that it is not certain what the change would reach, or that there was no time to try everything. It then does not say that the change is impossible.

The forms of these schemas are tests now: two versions of one object, the same where no copy can be made, and the same with a use that was not imported. Each with a name, a description and a type.

3 other changes are offered now that were not before. They are the same kind of change. The mistake with the IDs had stopped them.

In the 2,336 trial changes, the same 1,851 are written as before.

### Limits of step 1

- If a part is used by another field of this schema **and** by something that was not imported, the change for all is not offered. This was so before.
- The mappings are listed by what they name. A mapping that is in another folder than the open one is not known. The preview says this each time.
- The checker compares types and structure. It does not know what a field means, and not all limits.
- A change that no conflict stops is not in this preview, such as one in a definition that UDM shares too.
- `$dynamicRef` in a part that was not imported is only looked at when there is a conflict.

### Step 2: which of the 21 could work

Each of the 21 was changed for all of its parts, with the decision for each of them, and then exported with all checks of today.

| Result | Changes | Which |
| --- | --- | --- |
| **All checks pass** | **11**, in 4 files | contentmapper 7, metaModel 2 (names), modules 1 (required), debugProtocol 1 (a description, 110 fields) |
| Refused | 10 | 8 descriptions, and 2 times "required" that all alternatives need. For 9, reading it again gives something else. For 1, a further place would have to change |

- The 7 in contentmapper need no search for more parts. They only need that one decision counts for all fields that follow. This is the first limit above.
- The other 4 need a part of step 2.
- The 10 are rightly refused. The preview would not change that.

**Decided: step 2 is not built as it was planned.** It would search for parts by reading the result, which is the most difficult piece, for 4 of 2,336 trial changes.

A smaller step is in [the backlog](./PLAN_6_DESIGN.md#18-limits-and-backlog): one decision counts for all fields that follow. It uses the preview as it is, and brings 7. It needs its own approval.
