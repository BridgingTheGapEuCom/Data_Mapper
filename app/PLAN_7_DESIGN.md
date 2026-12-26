# What only the original says

This document has three parts:

1. [Phase C, part 1](#1-phase-c-part-1-for-reading): what the Schema Editor shows now. It is built and approved.
2. [Phase C, part 2](#2-phase-c-part-2-which-of-it-can-be-changed): which of it could be changed. An approved assessment. Nothing is built.
3. [Shared definitions](#3-changing-a-shared-definition): three ways to change them. An approved assessment. Nothing is built.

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

The 89 are the upper limit, not a promise. How many really pass the checks is only known when it is built.

### Decided

The order is approved. Each step still needs its own approval before it is built.

| Step | What has to hold |
| --- | --- |
| **1. Change for all uses** | All IDs stay. Every place in UDM that changes is found and shown. The effects on mappings and integrations are shown, also where a reference stays valid. Uses that were not imported are shown, and have to be acknowledged if they may be affected. The planner of *Updated original* is used. Everything is one step for undo. If an effect is not certain, it is refused |
| **2. Specialize this use**, later | The definition and its fields get IDs of their own. Paths in BMDL are never changed without a word. It is refused while a mapping uses a path whose identity would change. A guided repair of mappings is a later decision |
| **Always** | What is not certain is refused |
