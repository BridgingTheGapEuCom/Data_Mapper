<script setup lang="ts">
// What the selected field or definition says. A field and the definitions behind its type are kept apart, because a
// definition can be shared with other fields.
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { isWhen, type Composition, type Definition, type ObjectType, type When } from '../../domain/formats';
import { inexactly } from '../../domain/convert/limits';
import { fileName } from '../../domain/project';
import { fieldsIn, inCases, valuesOf, valuesText, type InCase } from '../../domain/rules';
import { elementName, type Item, type SchemaModel, type Use } from '../../domain/schema';
import type { SchemaUser } from '../../domain/schemaUse';
import type { Change, SchemaEditor } from '../../domain/schemaEdit';
import DecisionList from '../convert/DecisionList.vue';
import { older } from '../../domain/convert/reread';
import { changesText, type Original, type Said } from '../convert/original';
import Icon from '../Icon.vue';
import PropertiesFrame from '../properties/PropertiesFrame.vue';
import OnlyOriginal from './OnlyOriginal.vue';
import { useLocked } from '../session';
import PropertyInput, { type Input, type Option } from '../properties/PropertyInput.vue';
import { baseOf, baseValue, roleOptions, typeOptions } from './typeOptions';

const { model, editor, selected, findings, names, path, copies, users, change, origin, said } = defineProps<{ model: SchemaModel; editor: SchemaEditor; selected?: string; findings: Finding[]; names: Map<string, string>; path: string; copies: string[]; /** What uses the selected field or definition outside of this schema. */ users: SchemaUser[]; /** Makes a change; returns what is wrong, if it cannot be made. */ change: (c: Change) => Promise<string | undefined>; /** The files that the schema was imported from. */ originals: { path: string; there: boolean }[]; /** What only the original says. */ said: Said; origin: Original }>();
/** "definition" shows a definition; "place" shows a field, or a definition that uses another one. */
const emit = defineEmits<{ definition: [id: string]; place: [id: string]; user: [user: SchemaUser]; remove: []; close: []; original: [path: string, line?: number]; export: []; newer: []; compare: []; connect: []; again: []; kind: [definition: string] }>();

interface Line { label: string; text: string; definition?: Definition; quiet?: boolean; input?: Input }
interface Section { title: string; note?: string; definition?: Definition; lines: Line[]; uses?: Use[]; /** The kinds of a value of several kinds. */ kinds?: { id: string; name: string; text: string }[]; /** The definition that can get one more. */ more?: string }

const item = computed(() => selected ? model.item(selected) : undefined);
const json = (v: unknown) => JSON.stringify(v);
const many = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;
const limits: Record<string, string> = { enum: 'Allowed values', pattern: 'Pattern', minLength: 'Minimum length', maxLength: 'Maximum length', minimum: 'Minimum', maximum: 'Maximum', exclusiveMinimum: 'More than', exclusiveMaximum: 'Less than', fractionDigits: 'Digits after the point', totalDigits: 'Digits in all', format: 'Format' };
/** Everything that the application does not know is still shown, as it is written in the file. */
const others = (o: object, known: string[]): Line[] => Object.entries(o).filter(([k]) => !known.includes(k)).map(([k, v]) => ({ label: `"${k}"`, text: json(v) }));

// ---- inputs ----

const text = (label: string, value: unknown, set: (v: string) => Change): Line => ({ label, text: '', input: { value: value === undefined ? '' : String(value), commit: v => change(set(v)) } });
const choice = (label: string, value: string, options: Option[], set: (v: string) => Change, hint?: string): Line => ({ label, text: '', input: { value, options, hint, commit: v => change(set(v)) } });
const isNumber = (b?: string) => b === 'integer' || b === 'decimal' || b === 'float';
/** Yes, No and, only when that is what the file says, nothing. */
function yesNo(label: string, value: unknown, none: { label: string; always?: boolean }, set: (v: boolean | undefined) => Change): Line {
  const now = value === undefined ? '' : json(value), known = now === 'true' || now === 'false' || (now === '' && none.always);
  return choice(label, now, [...none.always ? [{ value: '', label: none.label }] : [], ...known ? [] : [{ value: now, label: now ? `${now} (not valid)` : none.label }], { value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], v => set(v === '' ? undefined : v === 'true'));
}
/** A text that has to be a number. An empty one takes the property away. */
const tooLong = (v: string) => `${v} has too many digits. It would be saved as ${Number(v)}`;
function number(label: string, value: unknown, set: (v: number | undefined) => Change, whole = false): Line {
  return text(label, value === undefined ? undefined : typeof value === 'number' ? value : json(value), v => {
    const n = Number(v);
    if (v.trim() && (!Number.isFinite(n) || (whole && (!Number.isInteger(n) || n < 0)))) return { refused: whole ? 'This has to be a whole number, 0 or more' : 'This has to be a number' };
    if (v.trim() && inexactly(v.trim(), n)) return { refused: tooLong(v.trim()) };
    return set(v.trim() ? n : undefined);
  });
}
const baseWords = (x: Item) => { const b = editor.slot(x)?.base; return b && 'builtin' in b ? b.builtin : undefined; };
function typeLines(x: Item): Line[] {
  const slot = editor.slot(x);
  if (!slot) return [{ label: 'Type', text: x.element ? model.typeText(x.element.type) : model.typeText(x.definition.type) }];
  if (!x.element) {
    const t = x.definition.type;
    if (t && 'object' in t) return [{ label: 'Type', text: 'object' }];
    const list = 'items' in slot.at, simple = slot.base && 'builtin' in slot.base;
    return [...list ? [{ label: 'Type', text: 'list' }] : [], choice(list ? 'Items' : 'Type', baseValue(slot.base), typeOptions(model.doc, slot.base, list ? undefined : { object: !simple, reusable: !simple }), v => editor.setBase(x, baseOf(v)))];
  }
  return [
    choice('Type', baseValue(slot.base), typeOptions(model.doc, slot.base), v => editor.setBase(x, baseOf(v))),
    choice('List', String(Boolean(slot.list)), [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], v => editor.setList(x, v === 'true')),
  ];
}
/** The default, for a type that can have one. */
function defaultLines(x: Item): Line[] {
  const e = x.element!, base = baseWords(x), now = e.default, set = (v: unknown) => editor.setField(e.id, 'default', v), none = { value: '', label: 'None' };
  const simple = base && !editor.slot(x)?.list && ['string', 'integer', 'decimal', 'float', 'boolean', 'date', 'time', 'dateTime', 'binary'].includes(base);
  const usual = now === undefined || now === null || (base === 'boolean' ? typeof now === 'boolean' : isNumber(base) ? typeof now === 'number' : typeof now === 'string');
  if (!simple && now === undefined) return [];
  if (!simple || !usual) return [choice('Default', 'now', [none, { value: 'now', label: json(now) }], () => set(undefined))];
  const nothing = { value: 'null', label: 'null' };
  if (base === 'boolean') return [choice('Default', now === undefined ? '' : json(now), [none, { value: 'true', label: 'true' }, { value: 'false', label: 'false' }, ...e.nullable || now === null ? [nothing] : []], v => set(v === '' ? undefined : JSON.parse(v)))];
  // An empty text can be a default as well, so having one is a choice of its own.
  const kind = now === undefined ? asked.value === e.id ? 'value' : '' : now === null ? 'null' : 'value';
  const has: Line = { label: 'Default', text: '', input: { value: kind, options: [none, { value: 'value', label: 'A value' }, ...e.nullable || now === null ? [nothing] : []], commit: async v => {
    asked.value = v === 'value' ? e.id : undefined;
    return v === 'value' ? undefined : change(set(v === 'null' ? null : undefined));
  } } };
  if (kind !== 'value') return [has];
  return [has, isNumber(base) ? number('Default value', now, set) : { label: 'Default value', text: '', input: { value: typeof now === 'string' ? now : '', hint: now === undefined ? 'Not written yet. Type the value.' : now === '' ? 'An empty text' : undefined, commit: v => change(set(v)) } }];
}
const asked = ref<string>();
/** One example per line, if every example is a line of its own and of the right type. */
function exampleLine(x: Item): Line[] {
  const e = x.element!, base = baseWords(x), all = e.examples ?? [], label = 'Examples', set = (v: unknown[]) => editor.setField(e.id, 'examples', v.length ? v : undefined);
  const list = Boolean(editor.slot(x)?.list), numbers = isNumber(base), text = !list && ['string', 'date', 'time', 'dateTime', 'binary'].includes(base ?? '');
  if (Array.isArray(all) && (text || (numbers && !list)) && all.every(v => numbers ? typeof v === 'number' : typeof v === 'string' && v.trim() && !/[\r\n]/.test(v))) return [{ label, text: '', input: { value: all.join('\n'), lines: true, hint: 'One per line. No personal data', commit: async v => {
    const lines = v.split(/\r?\n/).filter(l => l.trim()), wrong = numbers ? lines.find(l => !Number.isFinite(Number(l)) || inexactly(l.trim(), Number(l))) : undefined;
    return wrong !== undefined ? Number.isFinite(Number(wrong)) ? tooLong(wrong.trim()) : `${wrong} is not a number` : change(set(numbers ? lines.map(Number) : lines));
  } } }];
  return e.examples === undefined ? [] : [choice(label, 'now', [{ value: '', label: 'None' }, { value: 'now', label: json(e.examples) }], () => editor.setField(e.id, 'examples', undefined))];
}
const accesses: Record<string, string> = { '': 'Requests and responses', readOnly: 'Only in responses (readOnly)', writeOnly: 'Only in requests (writeOnly)' };
function remarkLines(x: Item): Line[] {
  const e = x.element!, access = e.access ?? '';
  return [
    ...exampleLine(x),
    choice('Sent in', access, [...access in accesses ? [] : [{ value: access, label: `${access} (not known)` }], ...Object.entries(accesses).map(([value, label]) => ({ value, label }))], v => editor.setField(e.id, 'access', v || undefined)),
    choice('Deprecated', String(e.deprecated === true), [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], v => editor.setField(e.id, 'deprecated', v === 'true' ? true : undefined)),
  ];
}

type Limit = { kind: string; value: unknown };
/** The limits that fit a simple type, and all others that are there. */
function limitLines(builtin: string | undefined, now: Limit[], set: (kind: string, value: unknown) => Change): Line[] {
  // For a whole number, "more than 0" is "at least 1". So there is only one way to say it.
  const fit = builtin === 'string' ? ['enum', 'pattern', 'minLength', 'maxLength', 'format'] : builtin === 'integer' ? ['enum', 'minimum', 'maximum', 'totalDigits', 'format'] : isNumber(builtin) ? ['enum', 'minimum', 'exclusiveMinimum', 'maximum', 'exclusiveMaximum', ...builtin === 'decimal' ? ['fractionDigits', 'totalDigits'] : [], 'format'] : [];
  const kinds = [...fit, ...now.map(c => c.kind).filter(k => !fit.includes(k))];
  return kinds.map((kind): Line => {
    const value = now.find(c => c.kind === kind)?.value, label = limits[kind] ?? `"${kind}"`, there = now.some(c => c.kind === kind);
    if (kind === 'enum' && (!there || Array.isArray(value))) {
      const all = (value ?? []) as unknown[], numbers = isNumber(builtin);
      // One value per line works only if every value is a line of its own and of the right type.
      if (all.every(v => numbers ? typeof v === 'number' : typeof v === 'string' && v.trim() && !/[\r\n]/.test(v))) return { label, text: '', input: { value: all.join('\n'), lines: true, hint: 'One value per line', commit: async v => {
        const lines = v.split(/\r?\n/).filter(l => l.trim()), wrong = numbers ? lines.find(l => !Number.isFinite(Number(l)) || inexactly(l.trim(), Number(l))) : undefined;
        return wrong !== undefined ? Number.isFinite(Number(wrong)) ? tooLong(wrong.trim()) : `${wrong} is not a number` : change(set(kind, lines.length ? numbers ? lines.map(Number) : lines : undefined));
      } } };
    }
    if (kind === 'pattern' && (!there || typeof value === 'string')) return text(label, value, v => set(kind, v || undefined));
    if (kind === 'format' && (!there || typeof value === 'string')) { const l = text(label, value, v => set(kind, v.trim() || undefined)); l.input!.hint = 'A remark, such as uuid or email. Nothing checks if a value has this format'; return l; }
    if (kind === 'totalDigits') return number(label, value, v => v === 0 ? { refused: 'This has to be a whole number, 1 or more' } : set(kind, v), true);
    if (['minLength', 'maxLength', 'fractionDigits'].includes(kind)) return number(label, value, v => set(kind, v), true);
    if (['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'].includes(kind)) return number(label, value, v => set(kind, v));
    return { label, text: Array.isArray(value) ? value.map(v => typeof v === 'string' && v ? v : json(v)).join(', ') : json(value) };
  });
}

// ---- what is shown ----

const entryTitle: Record<string, string> = { entries: 'Dynamic entries', entryKey: 'Name of an entry', entryValue: 'Value of an entry', option: 'One of several kinds' };
const entryNote: Record<string, string> = {
  entries: 'Properties of the object whose names are not known before. In a mapping, they are used like a list: each entry has a name and a value. In a message, they are ordinary properties beside the fields.',
  entryKey: 'What the property is called. It is always a text, and can have limits such as a pattern.', entryValue: 'What each of these properties contains.',
  option: 'What the value can be. In a mapping, this is a step of its own: "params, if it is a list". The name is only for people. A message has just the value.',
};

/** Dynamic entries have no name, no role and no "required": there can be any number of them. */
function entryLines(x: Item): Line[] {
  const e = x.element!, owner = x.definition, entries = owner.type && 'object' in owner.type ? owner.type.object.entries : undefined, belongs = { label: 'Belongs to', text: model.nameOf(owner), definition: owner };
  if (e.role === 'entries') return [{ label: 'Name', text: `Any name, ${model.typeText(entries?.key.type)}` }, { label: 'Value', text: model.typeText(entries?.value.type) }, belongs, ...others(entries ?? {}, ['id', 'key', 'value'])];
  return [
    { label: 'Description', text: '', input: { value: e.description ?? '', lines: true, commit: v => change(editor.setField(e.id, 'description', v.trim() ? v : undefined)) } },
    ...e.role === 'entryKey' ? [{ label: 'Type', text: model.typeText(e.type) }] : [...typeLines(x), yesNo('Nullable', e.nullable, { label: 'Not stated' }, v => editor.setField(e.id, 'nullable', v))],
    yesNo('Sensitive', e.sensitive, { label: 'Not decided', always: true }, v => editor.setField(e.id, 'sensitive', v)),
    belongs,
    ...others(e, ['id', 'name', 'description', 'type', 'required', 'nullable', 'role', 'sensitive']),
  ];
}
/** A kind is only a name and a type. If the value can be missing or null is said once, at the field. */
function kindLines(x: Item): Line[] {
  const o = editor.option(x);
  return [
    text('Name', o?.name, v => v.trim() ? editor.setField(x.element!.id, 'name', v.trim()) : { refused: 'A kind needs a name' }),
    ...typeLines(x),
    { label: 'Belongs to', text: model.nameOf(x.definition), definition: x.definition },
    ...others(o ?? {}, ['id', 'name', 'type']),
  ];
}
function fieldLines(x: Item): Line[] {
  const e = x.element!, owner = x.definition;
  if (e.role === 'option') return kindLines(x);
  if (e.role in entryTitle) return entryLines(x);
  return [
    { ...text('Name', e.name, v => v.trim() ? editor.setField(e.id, 'name', v.trim()) : { refused: 'A field needs a name' }) },
    { label: 'Description', text: '', input: { value: e.description === undefined ? '' : String(e.description), lines: true, commit: v => change(editor.setField(e.id, 'description', v.trim() ? v : undefined)) } },
    ...typeLines(x),
    (l => { if (e.required !== true && rulesOf(owner).some(r => isWhen(r) && r.by !== e.id && fieldsIn(r).includes(e.id))) l.input!.hint = 'It depends on a value, see below'; return l; })(yesNo('Required', e.required, { label: 'Not stated' }, v => editor.setField(e.id, 'required', v))),
    yesNo('Nullable', e.nullable, { label: 'Not stated' }, v => editor.setField(e.id, 'nullable', v)),
    choice('Role', e.role ?? '', roleOptions(e.role), v => editor.setField(e.id, 'role', v)),
    yesNo('Sensitive', e.sensitive, { label: 'Not decided', always: true }, v => editor.setField(e.id, 'sensitive', v)),
    ...defaultLines(x),
    ...remarkLines(x),
    { label: 'Belongs to', text: model.nameOf(owner), definition: owner },
    ...others(e, ['id', 'name', 'description', 'type', 'required', 'nullable', 'role', 'sensitive', 'default', 'examples', 'deprecated', 'access']),
  ];
}
// ---- rules between the fields of an object ----

const rulesOf = (d: Definition): Composition[] => { const t = d.type, all = t && 'object' in t ? t.object.composition : undefined; return Array.isArray(all) ? all : []; };
/** What was chosen, but says nothing yet, so it is not in the file: another field that decides, with values that were typed. */
const deciding = ref<{ field: string; by: string; values: unknown[] }>();
const there: Option[] = [{ value: 'no', label: 'Not in this case' }, { value: 'optional', label: 'Optional' }, { value: 'required', label: 'Required' }];
/** When a field is there, by the value of another one. */
function caseSections(x: Item): Section[] {
  const e = x.element!, t = x.definition.type, fields = t && 'object' in t ? t.object.elements : undefined;
  if (!fields || !fields.includes(e)) return [];
  const all = rulesOf(x.definition).filter((r): r is When => isWhen(r)), mine = all.filter(r => r.by !== e.id && fieldsIn(r).includes(e.id)), waiting = deciding.value?.field === e.id && !mine.some(r => r.by === deciding.value!.by) ? deciding.value : undefined;
  const can = editor.deciders(e.id), nameOf = (id: string) => { const f = fields.find(f => f.id === id); return f ? elementName(f) : 'a field that is not here'; };
  const kinds = model.typesOf(e.type).flatMap(d => d.type && 'union' in d.type ? d.type.union.options : []);
  const one = (rule: When | undefined, by: string): Section => {
    const known = by && fields.some(f => f.id === by) ? editor.decider(by) : {}, own = deciding.value?.field === e.id && deciding.value.by === by ? deciding.value.values : [], values = valuesOf(rule, [...known.values ?? [], ...own]), now = inCases(rule, e.id, values), name = nameOf(by);
    // What is chosen here stays on the screen also when it says nothing, such as "optional" for every value.
    const write = async (each: InCase[], other: 'no' | 'optional', also: unknown[] = [], only = now.only) => { deciding.value = { field: e.id, by, values: [...own, ...also] }; return change(editor.setCases(e.id, by, values, each, other, only)); };
    const set = (i: number, c: Partial<InCase>) => write(now.each.map((x, n) => n === i ? { ...x, bare: undefined, ...c } : x), open ? now.other : 'optional');
    const open = !known.values, no = now.each.some(c => c.there === 'no') || now.other === 'no';
    return { title: 'Depends on a value', note: 'In which cases this field is used, or required, by the value of another field of the same object.', lines: [
      { label: 'Depends on', text: '', input: { value: by, options: [{ value: '', label: 'Nothing' }, ...[...can, ...by && !can.some(f => f.id === by) ? fields.filter(f => f.id === by) : []].map(f => ({ value: f.id, label: elementName(f) }))], commit: async v => {
        const wrong = rule ? await change(editor.dropCases(e.id, by)) : undefined;
        if (!wrong) deciding.value = v ? { field: e.id, by: v, values: [] } : undefined;
        return wrong;
      } } },
      ...by ? values.flatMap((v, i): Line[] => {
        const c = now.each[i], label = `If ${name} is ${valuesText([v])}`;
        return [
          { label, text: '', input: { value: c.there, options: there, commit: w => set(i, { there: w as InCase['there'] }) } },
          ...kinds.length && c.there !== 'no' ? [{ label: `${label}, what it is`, text: '', input: { value: c.as ?? '', options: [{ value: '', label: 'Any of its kinds' }, ...kinds.map(k => ({ value: k.id, label: k.name }))], commit: (w: string) => set(i, { as: w || undefined }) } }] : [],
        ];
      }) : [],
      // That a case does not have it says nothing about the message. Only this does.
      ...by && no ? [{ label: 'Outside of its cases', text: '', input: { value: String(now.only), hint: now.only ? undefined : 'The schema then says nothing about it', options: [{ value: 'false', label: 'Can be there' }, { value: 'true', label: 'Must not be there' }], commit: (w: string) => write(now.each, now.other, [], w === 'true') } }] : [],
      ...by && open ? [
        { label: 'If it is anything else', text: '', input: { value: no ? 'no' : 'optional', options: there.slice(0, 2), commit: (w: string) => write(w === 'no' ? now.each : now.each.map(c => c.there === 'no' ? { ...c, there: 'optional' } : { ...c, bare: undefined }), w as 'no' | 'optional') } },
        { label: 'Add a value', text: '', input: { value: '', hint: `One that ${name} can have`, commit: async (v: string) => {
          const n = Number(v), value = isNumber(known.builtin) ? n : v;
          if (!v.trim()) return undefined;
          if (isNumber(known.builtin) && (!Number.isFinite(n) || inexactly(v.trim(), n))) return 'This has to be a number';
          if (values.includes(value)) return 'This value is already here';
          deciding.value = { field: e.id, by, values: [...own, value] };
          return undefined;
        } } },
      ] : [],
    ] };
  };
  const decides = all.filter(r => r.by === e.id).map((r): Section => ({ title: 'Other fields depend on it', note: 'Select one of them to change this.', lines: caseLines(r, x.definition) }));
  return [...decides, ...mine.map(r => one(r, r.by)), ...waiting ? [one(undefined, waiting.by)] : !mine.length && can.length ? [one(undefined, '')] : []];
}
/** A rule by a value, one line for each case. */
function caseLines(r: When, d: Definition): Line[] {
  const fields = 'object' in d.type ? d.type.object.elements : [], name = (id: string) => { const f = fields.find(f => f.id === id); return f ? elementName(f) : 'a field that is not here'; };
  if (!Array.isArray(r.cases)) return [{ label: 'Rule', text: json(r) }];
  const only = r.only?.length ? [{ label: 'Must not be there in other cases', text: r.only.map(name).join(', ') }] : [];
  return [...r.cases.map(c => {
    const kind = (f: string, o: string) => model.typesOf(fields.find(x => x.id === f)?.type).flatMap(d => d.type && 'union' in d.type ? d.type.union.options : []).find(k => k.id === o)?.name ?? 'a kind that is not here';
    const all = [...(c.required ?? []).map(i => `${name(i)} is required`), ...(c.elements ?? []).filter(i => !c.required?.includes(i)).map(i => `${name(i)} is optional`), ...Object.entries(c.options ?? {}).map(([f, o]) => `${name(f)} is ${kind(f, o)}`)];
    return { label: `If ${name(r.by)} is ${valuesText(c.values ?? [])}`, text: all.join(', ') };
  }), ...only];
}
/** "At least one of", while it has less than two options and is not in the file. */
const atLeast = ref<{ definition: string; options: string[][] }>();
function atLeastSections(d: Definition): Section[] {
  const t = d.type, object: ObjectType | undefined = t && 'object' in t ? t.object : undefined;
  if (!object) return [];
  const rules = rulesOf(d).filter((r): r is Exclude<Composition, When> => r.kind === 'anyOf' && 'options' in r && Array.isArray(r.options)), new_ = atLeast.value?.definition === d.id && !rules.length ? atLeast.value.options : undefined;
  return [...rules.map(r => r.options), ...new_ ? [new_] : []].map((options, n): Section => {
    const names = (o: string[]) => o.map(id => { const f = object.elements.find(f => f.id === id); return f ? elementName(f) : 'a field that is not here'; }).join(' with ');
    const save = async (next: string[][]) => {
      const left = next.filter(o => o.length);
      if (left.length < 2 && !new_) return 'At least one of several needs two or more';
      atLeast.value = left.length < 2 ? { definition: d.id, options: left } : undefined;
      return left.length < 2 ? undefined : change(editor.setAtLeast(d.id, n, left));
    };
    return { title: 'Options', note: 'All fields of at least one option have to be there. More can be there too. Leave out a field that no option requires.', lines: object.elements.filter(e => options.some(o => o.includes(e.id)) || !e.required).map((e): Line => {
      const at = options.flatMap((o, i) => o.includes(e.id) ? [i] : []), label = elementName(e);
      if (at.length > 1) return { label, text: at.map(i => `Option ${i + 1}`).join(' and ') };
      return { label, text: '', input: { value: at.length ? String(at[0]) : '', options: [{ value: '', label: 'Not part of it' }, ...options.map((o, i) => ({ value: String(i), label: `Option ${i + 1}: ${names(o)}` })), ...at.length && options[at[0]].length === 1 ? [] : [{ value: 'new', label: 'An option of its own' }]], commit: v => {
        const next = options.map(o => o.filter(x => x !== e.id));
        if (v === 'new') next.push([e.id]); else if (v) next[Number(v)].push(e.id);
        return save(next);
      } } };
    }) };
  });
}
const choices: Record<string, string> = { types: 'Kinds that can never be mixed up', oneOf: 'Exactly one kind fits', anyOf: 'At least one kind fits' };
const kindsOf = (d: Definition, editable: boolean) => 'union' in d.type ? { kinds: d.type.union.options.map(o => ({ id: o.id, name: o.name, text: model.typeText(o.type) })), ...editable && { more: d.id } } : {};
/** Only a definition that belongs to what is selected can be changed here. A reusable one is changed on its own page. */
function definitionLines(d: Definition, editable: boolean, type = true): Line[] {
  const t = d.type, list = t && 'array' in t ? t.array : undefined, object = t && 'object' in t ? t.object : undefined, union = t && 'union' in t ? t.union : undefined;
  const rules = rulesOf(d);
  const elements = new Map(object?.elements.map(e => [e.id, elementName(e)]));
  const items = list && model.typesOf(list.items)[0], fixed = (label: string, v: unknown): Line => ({ label, ...v === undefined ? { text: 'None', quiet: true } : { text: json(v) } });
  // A field has a description of its own, so the one of its type is only shown if there is one.
  const about: Line[] = !d.name && d.description === undefined ? [] : editable ? [{ label: 'Description', text: '', input: { value: d.description ?? '', lines: true, commit: v => change(editor.setDescription(d.id, v.trim() ? v : undefined)) } }] : d.description === undefined ? [] : [{ label: 'Description', text: d.description }];
  return [
    ...about,
    ...type && editable ? typeLines({ definition: d, types: model.typesOf(t) }) : [{ label: 'Type', text: model.missing(t) ? 'Uses a definition that is not in this schema' : model.typeText(t) }],
    ...list ? [
      editable ? choice('Items can be null', String(list.nullableItems === true), [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], v => editor.setItems(d.id, 'nullableItems', v === 'true' ? true : undefined)) : { label: 'Items can be null', text: list.nullableItems === true ? 'Yes' : 'No' },
      editable ? choice('An item can be there twice', String(list.uniqueItems !== true), [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], v => editor.setItems(d.id, 'uniqueItems', v === 'false' ? true : undefined)) : { label: 'An item can be there twice', text: list.uniqueItems === true ? 'No' : 'Yes' },
      ...editable ? [number('Minimum items', list.minItems, v => editor.setItems(d.id, 'minItems', v), true), number('Maximum items', list.maxItems, v => editor.setItems(d.id, 'maxItems', v), true)] : [fixed('Minimum items', list.minItems), fixed('Maximum items', list.maxItems)],
      ...items ? [{ label: 'Definition', text: model.nameOf(items), definition: items }] : [],
      ...others(list, ['items', 'minItems', 'maxItems', 'nullableItems', 'uniqueItems']),
    ] : [],
    ...union ? [
      editable ? choice('Choice', union.kind, [...union.kind in choices ? [] : [{ value: union.kind, label: `${union.kind} (not known)` }], ...Object.entries(choices).map(([value, label]) => ({ value, label }))], v => editor.setKind(d.id, v)) : { label: 'Choice', text: choices[union.kind] ?? `${union.kind} (not known)` },
      ...others(union, ['kind', 'options']),
    ] : [],
    ...object ? [
      { label: 'Fields', text: String(object.elements.length) },
      ...rules.flatMap((c): Line[] => isWhen(c) ? caseLines(c, d) : c.kind === 'anyOf' && editable ? [] : [(c.kind === 'oneOf' || c.kind === 'anyOf') && Array.isArray(c.options)
        ? { label: c.kind === 'anyOf' ? 'At least one of' : c.required ? 'Exactly one of' : 'At most one of', text: c.options.map(o => [o].flat().map(id => elements.get(id) ?? 'a field that is not here').join(' + ')).join(' or ') }
        : { label: 'Rule', text: `${json(c)} (not supported)` }]),
      ...editable && object.elements.length > 1 && rules.filter(c => c.kind === 'anyOf').length < 2 ? [{ label: 'At least one of its fields', text: '', input: { value: String(rules.some(c => c.kind === 'anyOf') || atLeast.value?.definition === d.id), options: [{ value: 'false', label: 'No such rule' }, { value: 'true', label: 'Has to be there' }], commit: async (v: string) => {
        atLeast.value = v === 'true' ? { definition: d.id, options: [] } : undefined;
        return v === 'false' && rules.some(c => c.kind === 'anyOf') ? change(editor.setAtLeast(d.id, 0, [])) : undefined;
      } } }] : [],
      editable ? choice('Dynamic entries', String(Boolean(object.entries)), [{ value: 'false', label: 'Not described' }, { value: 'true', label: 'Yes, with a name and a value' }], v => editor.setEntries(d.id, v === 'true'), object.entries ? undefined : 'Properties whose names are not known before')
        : { label: 'Dynamic entries', ...object.entries ? { text: `any name → ${model.typeText(object.entries.value?.type)}` } : { text: 'Not described', quiet: true } },
      ...others(object, ['elements', 'composition', 'entries']),
    ] : [],
    ...editable ? limitLines(t && 'builtin' in t ? t.builtin : undefined, d.constraints ?? [], (kind, v) => editor.setConstraint({ definition: d.id }, kind, v))
      : (d.constraints ?? []).map(c => ({ label: limits[c.kind] ?? `"${c.kind}"`, text: c.kind === 'enum' && Array.isArray(c.value) ? c.value.map(v => typeof v === 'string' ? v || '""' : json(v)).join(', ') : typeof c.value === 'string' ? c.value : json(c.value) })),
    ...others(d, ['id', 'name', 'description', 'type', 'constraints']),
  ];
}
/** A simple type without a definition has no place for limits yet. */
function newLimits(x: Item): Section[] {
  const slot = editor.slot(x), base = slot?.base;
  if (!slot || slot.holder || 'definition' in slot.at || !base || !('builtin' in base)) return [];
  const name = x.element ? elementName(x.element) : model.nameOf(x.definition), lines = limitLines(base.builtin, [], (kind, value) => editor.setConstraint({ slot, name }, kind, value));
  return lines.length ? [{ title: slot.list || !x.element ? 'Limits of the items' : 'Limits', note: 'Limits are kept in a definition. The first one adds an anonymous definition for this place.', lines }] : [];
}

const sections = computed((): Section[] => {
  const x = item.value;
  if (!x) return [];
  const places = model.placesOf(x.definition.id).length, shared = (n: number) => `Used in ${many(n)}. A change here applies to all of them.`;
  if (!x.element) {
    const d = x.definition, name = d.name ? [text('Name', d.name, v => editor.setDefinitionName(d.id, v))] : [];
    return [{ title: 'Definition', note: d.name && places > 1 ? shared(places) : undefined, lines: [...name, ...definitionLines(d, true)], ...kindsOf(d, true), uses: model.placesOf(d.id) }, ...atLeastSections(d), ...newLimits(x)];
  }
  const about = (d: Definition, title: string): Section => d.name
    ? { title: `${title}: ${d.name}`, note: 'Reusable definition. Show it to change it.', definition: d, lines: definitionLines(d, false), ...kindsOf(d, false), uses: model.placesOf(d.id) }
    : { title, note: 'Anonymous definition, only for this place', definition: d, lines: definitionLines(d, true, false), ...kindsOf(d, true) };
  // What is behind a reusable definition is its own matter, and shown there.
  const until = x.types.findIndex(d => d.name), types = until < 0 ? x.types : x.types.slice(0, until + 1);
  // A list has a definition for itself and one for its items.
  return [
    { title: entryTitle[x.element.role] ?? 'Field', note: entryNote[x.element.role] ?? (x.definition.name && places > 1 ? `Part of ${x.definition.name}, which is used in ${many(places)}. A change here applies to all of them.` : undefined), lines: fieldLines(x) },
    ...caseSections(x),
    ...newLimits(x),
    ...types.flatMap((d, i) => [about(d, d.type && 'array' in d.type ? 'List' : i && 'array' in (x.types[i - 1].type ?? {}) ? 'List item' : 'Type'), ...d.name ? [] : atLeastSections(d)]),
  ];
});
/** Each mapping or integration once, with everything that it does with the field. */
const usedBy = computed(() => [...Map.groupBy(users, u => `${u.path}#${u.mapping}`).values()]);
const usedByText = computed(() => {
  const n = usedBy.value.filter(([u]) => u.mapping !== undefined).length, m = usedBy.value.length - n;
  return `Used by ${[...n ? [`${n} ${n === 1 ? 'mapping' : 'mappings'}`] : [], ...m ? [`${m} ${m === 1 ? 'integration' : 'integrations'}`] : []].join(' and ')}`;
});
const removal = computed(() => item.value && editor.removal(item.value));

// ---- promoting ----

const promoting = ref<string>(), newName = ref(''), promoteProblem = ref(''), promoteField = useTemplateRef<HTMLInputElement[]>('promoteField');
watch(() => selected, () => { promoting.value = undefined; asked.value = undefined; });
async function startPromoting(d: Definition) {
  // The name of the field is a good start, and visible before anything changes.
  const last = model.nameOf(d).split(' / ').findLast(n => !n.startsWith('(')) ?? '';
  newName.value = last.charAt(0).toUpperCase() + last.slice(1);
  promoting.value = d.id; promoteProblem.value = '';
  await nextTick();
  promoteField.value?.[0]?.select();
}
async function promote(d: Definition) {
  promoteProblem.value = await change(editor.setDefinitionName(d.id, newName.value)) ?? '';
  if (!promoteProblem.value) promoting.value = undefined;
}
const locked = useLocked();
const canPromote = (s: Section) => { if (locked.value) return undefined; const d = s.definition ?? (s.title === 'Definition' && item.value && !item.value.element ? item.value.definition : undefined); return d && !d.name ? d : undefined; };

const title = computed(() => { const x = item.value; return !x ? model.doc.name ?? 'Schema' : x.element ? elementName(x.element) : model.nameOf(x.definition); });
const kind = computed(() => { const x = item.value; return !x ? 'Schema' : x.element ? entryTitle[x.element.role] ?? 'Field' : x.definition.name ? 'Reusable definition' : 'Anonymous definition'; });
/** The findings of the field or definition itself, and of the definitions that are shown with it. */
const own = computed(() => { const x = item.value; return x ? findings.filter(f => [x.element?.id ?? x.definition.id, ...x.element ? x.types.map(d => d.id) : []].includes(f.at.id ?? '')) : findings.filter(f => !model.own(f.at.id ?? '')); });
const formats: Record<string, string> = { 'json-schema': 'JSON Schema', openapi: 'OpenAPI', xsd: 'XSD' };
const about = computed((): Line[] => {
  const d = model.doc, named = d.definitions.filter(x => x.name).length;
  return [
    text('Name', d.name, v => editor.setDocument('name', v)),
    text('Version', d.version, v => editor.setDocument('version', v)),
    { label: 'File', text: path },
    { label: 'Definitions', text: `${named} reusable, ${d.definitions.length - named} anonymous` },
    ...typeof d.source?.format === 'string' ? [{ label: 'Imported from', text: [typeof d.source.main === 'string' ? fileName(d.source.main) : '', formats[d.source.format] ?? d.source.format].filter(Boolean).join(', ') }] : [],
    ...others(d, ['id', 'version', 'name', 'definitions', 'udmVersion', 'source']),
  ];
});
</script>
<template>
  <PropertiesFrame :title :kind :findings="own" :names @close="emit('close')">
    <template v-if="item && selected?.includes('/')" #trail>{{ model.trail(selected) }}</template>
      <template v-if="!item">
        <dl><template v-for="l in about" :key="l.label"><PropertyInput v-if="l.input" :label="l.label" :input="l.input" /><template v-else><dt>{{ l.label }}</dt><dd :class="{ muted: l.quiet }">{{ l.text }}</dd></template></template></dl>
        <section v-if="originals.length" aria-label="Originals">
          <h3>{{ originals.length === 1 ? 'Original' : 'Originals' }}</h3>
          <p class="note muted">They stay the authority for everything that UDM cannot say.</p>
          <ul><li v-for="o in originals" :key="o.path"><button v-if="o.there" class="link" @click="emit('original', o.path)">{{ o.path }}</button><template v-else>{{ o.path }}, not found</template></li></ul>
          <template v-if="origin.state === 'connected'">
            <details v-if="origin.changes.length" class="since">
              <summary><Icon name="chevron" />{{ changesText(origin.changes) }}</summary>
              <ul><li v-for="(c, i) in origin.changes.slice(0, 200)" :key="i"><button v-if="!c.gone" class="link" @click="emit('place', c.id)">{{ c.at }}</button><template v-else>{{ c.at }}</template>: {{ c.text }}<span v-if="c.own" class="muted"> (only in UDM)</span></li><li v-if="origin.changes.length > 200" class="muted">and {{ (origin.changes.length - 200).toLocaleString('en') }} more</li></ul>
            </details>
            <p v-else>{{ changesText(origin.changes) }}</p>
            <DecisionList :companion="origin.companion" :path class="since" />
            <p class="note muted">{{ model.doc.source!.links }} says where each field comes from. This file, that one and the {{ originals.length === 1 ? 'original' : 'originals' }} belong together.</p>
          </template>
          <template v-else-if="origin.state === 'apart'"><p v-if="origin.problem" class="unlinked" role="status">{{ origin.problem.replace(/\.$/, '') }}.</p>
          <p v-else class="note muted">It is not known where each field comes from, so nothing can be said about changes since the import.</p></template>
        </section>
        <p v-if="origin.state === 'apart' && !locked" class="give"><button class="bordered" title="Find out where each field comes from in the file that this schema was made from. The schema stays as it is." @click="emit('connect')">Connect with the original</button></p>
        <p v-if="origin.state === 'connected' && !locked && older(origin.companion)" class="give"><button class="bordered" title="The application understands more of the original now than at the import. See what the schema would get. Your changes and all IDs stay." @click="emit('again')">Read the original again</button></p>
        <p v-if="originals.length && originals.every(o => o.there)" class="give"><button class="bordered" title="See what the import changed or lost, and what was changed since" @click="emit('compare')">Compare with the original</button></p>
        <p class="give"><button class="bordered" title="Make a new version from a newer file in another format. The IDs of what is the same stay." @click="emit('newer')">Import a newer version</button></p>
        <p class="give"><button class="bordered" title="Make a file in another format, without changing the project" @click="emit('export')">Export this schema</button></p>
        <p v-for="c in copies" :key="c" class="copy">The same version of this schema is also in <span class="path">{{ c }}</span>. A change to one file does not change the other.</p>
        <p class="muted">Select a field or a definition to see {{ locked ? '' : 'and change ' }}its properties.</p>
      </template>
      <section v-for="(s, i) in sections" :key="i" :aria-label="s.title">
        <h3>{{ s.title }}</h3>
        <p v-if="s.note" class="note muted">{{ s.note }}</p>
        <dl>
          <template v-for="l in s.lines" :key="l.label">
            <PropertyInput v-if="l.input" :label="l.label" :input="l.input" />
            <template v-else><dt>{{ l.label }}</dt>
            <dd :class="{ muted: l.quiet }"><button v-if="l.definition" class="link" :title="`Show the definition ${l.text}`" @click="emit('definition', l.definition.id)">{{ l.text }}</button><template v-else>{{ l.text }}</template></dd></template>
          </template>
        </dl>
        <details v-if="s.kinds" class="kinds" :open="s.kinds.length <= 12">
          <summary><Icon name="chevron" />{{ s.kinds.length }} kinds</summary>
          <ul><li v-for="k in s.kinds" :key="k.id"><button class="link" @click="emit('place', k.id)">{{ k.name }}</button><span v-if="k.text !== k.name" class="muted">{{ ' ' }}{{ k.text }}</span></li></ul>
        </details>
        <button v-if="s.more && !locked" class="bordered" title="Add one more kind that the value can be" @click="emit('kind', s.more)">Add a kind</button>{{ ' ' }}
        <template v-for="d in [canPromote(s)]" :key="d?.id">
          <form v-if="d && promoting === d.id" class="promote" @submit.prevent="promote(d)" @keydown.esc.stop="promoting = undefined">
            <label :for="`promote-${d.id}`">Name of the reusable definition</label>
            <input :id="`promote-${d.id}`" ref="promoteField" v-model="newName" type="text" autocomplete="off" spellcheck="false" :aria-invalid="!!promoteProblem || undefined" />
            <p v-if="promoteProblem" class="wrong" role="alert">{{ promoteProblem }}</p>
            <button class="bordered" type="submit">Promote</button> <button class="bordered" type="button" @click="promoting = undefined">Cancel</button>
          </form>
          <button v-else-if="d" class="bordered" title="Give it a name, so that other fields can use it too" @click="startPromoting(d)">Promote to reusable definition</button>{{ ' ' }}
        </template>
        <button v-if="s.definition" class="bordered" :aria-label="`Show definition: ${model.nameOf(s.definition)}`" @click="emit('definition', s.definition.id)">Show definition</button>
        <details v-if="s.uses?.length" :open="!item?.element">
          <summary><Icon name="chevron" />{{ item?.element || item?.definition.name ? `Used in ${s.uses.length} ${s.uses.length === 1 ? 'place' : 'places'}` : 'Belongs to' }}</summary>
          <ul><li v-for="(u, k) in s.uses" :key="k"><button class="link" @click="emit('place', u.element?.id ?? u.definition.id)">{{ model.nameOfUse(u) }}</button></li></ul>
        </details>
        <p v-else-if="s.uses" class="muted">No other definition uses it.</p>
      </section>
      <OnlyOriginal v-if="originals.length" :model :item :origin :said @definition="emit('definition', $event)" @place="emit('place', $event)" @original="(path, line) => emit('original', path, line)" @connect="emit('connect')" />
      <section v-if="item" aria-label="Used by">
        <details v-if="usedBy.length" open>
          <summary><Icon name="chevron" />{{ usedByText }}</summary>
          <ul class="users"><li v-for="[first, ...more] in usedBy" :key="`${first.path}#${first.mapping}`">{{ first.name }}
            <ul><li v-for="u in [first, ...more]" :key="u.text"><button class="link" @click="emit('user', u)">{{ u.text }}</button></li></ul>
          </li></ul>
        </details>
        <p v-else class="muted">No mapping or integration names it. A rule for a whole object is listed at that object.</p>
      </section>
      <div v-if="removal && !locked" class="foot">
        <button v-if="'edit' in removal" class="bordered" @click="emit('remove')">{{ removal.what }}</button>
        <p v-else class="muted">{{ removal.refused }}</p>
      </div>
  </PropertiesFrame>
</template>
<style scoped>
.promote { display: block; margin-bottom: 6px; }
.promote input { width: 100%; margin: 4px 0 6px; }
.promote .wrong { margin-bottom: 6px; }
.kinds { margin-bottom: 6px; }
.copy { margin-bottom: 8px; }
.path { overflow-wrap: anywhere; }
.give { margin: 10px 0; }
.unlinked { color: var(--warning); margin-bottom: 6px; }
.since { margin-bottom: 6px; }
</style>
