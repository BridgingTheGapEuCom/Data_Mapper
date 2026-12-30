<script setup lang="ts">
// The rule of one field: a copy, a fixed value, a function or words. The file changes only when all of it is there.
import { computed, nextTick, onMounted, reactive, ref, useId, useTemplateRef, watch } from 'vue';
import { plain } from '../plain';
import { fallbackCases, functions, generated } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { cases } from '../../domain/describe';
import type { Operand } from '../../domain/formats';
import { itemName } from '../../domain/edit';
import type { TestDraft } from '../../domain/tests';
import { inputLabels, nameProblem, operandText, ruleFunctions, valueFunctions, type Draft, type Reading, type RuleAt, type RuleKind } from '../../domain/ruleEdit';
import AboutValues from './AboutValues.vue';
import CopyPairs from './CopyPairs.vue';
import TestEditor from './TestEditor.vue';
import LiteralInput from './LiteralInput.vue';
import ValueInput from './ValueInput.vue';

const { at, write } = defineProps<{ at: RuleAt; /** Returns what is wrong, if it cannot be written. */ write: (draft: Draft) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: []; pick: [done: (o: Operand) => void, at?: Reading] }>();
const id = useId(), root = useTemplateRef('root'), first = useTemplateRef('first'), problem = ref('');
const d = reactive<Draft>(structuredClone(at.draft));
const text = (o: Operand) => operandText(o, at.names);
onMounted(() => (at.value ? root.value!.querySelector<HTMLElement>('.name')! : first.value!).focus());

const kinds: Record<RuleKind, string> = { copy: 'A copy of a field', fields: 'Copies of several fields', use: 'Another mapping', value: 'A fixed value', function: 'A function', expression: 'A calculation (FEEL)', words: 'In words', loop: 'A loop over a list', omit: 'Left out on purpose' };
const offered = computed(() => (Object.keys(kinds) as RuleKind[]).filter(k => at.value ? !['copy', 'fields', 'use', 'loop', 'omit'].includes(k) : at.several ? k === 'fields' || k === 'use' && at.reusable.length > 0 : !['fields', 'use'].includes(at.draft.kind) && ['fields', 'use'].includes(k) ? !at.operation && at.field.object && !at.field.list : k === at.draft.kind || at.draft.kind !== 'loop' && (k !== 'loop' || !at.operation && at.field.list && at.field.object) && (k !== 'omit' || !at.operation) && (k !== 'value' || !(at.field.list || at.field.object))));
const titles: Record<string, string> = { find: 'Find one item of a list (find)', filter: 'Keep some items of a list (filter)', split: 'Split a text into a list (split)', flatten: 'Make rows from lists inside each other (flatten)', group: 'Group the items of a list (group)', concat: 'Join texts (concat)', default: 'Use a fallback (default)', lookup: 'Translate with a table (lookup)', formatDate: 'Write a date as text (formatDate)', toInteger: 'Text to whole number (toInteger)', toString: 'Value to text (toString)', multiply: 'Multiply (multiply)', itemAt: 'Item of a list (itemAt)', generate: 'Generate a value (generate)' };
const info = computed(() => functions[d.function]);
const about: Record<string, string> = { uuid: 'Unique ID (uuid)', currentDateTime: 'Current date and time', currentDate: 'Current date', randomNumber: 'Random number' };
const whats = computed(() => [...new Set([...Object.keys(generated), ...typeof at.draft.options.what === 'string' ? [at.draft.options.what] : []])]);

const inputs = computed(() => Object.entries(info.value?.inputs ?? {}).flatMap(([name, { many, type }]) => (d.inputs[name] ?? []).map((_, i) => ({
  name, i, key: `${d.function} ${name} ${i}`, label: many ? `${inputLabels[name]} ${i + 1}` : name === 'index' ? 'Position' : inputLabels[name] ?? name, many: many && d.inputs[name].length > 1,
  fixed: name === 'items' || d.function === 'toString' ? undefined : name === 'fallback' ? { builtin: at.field.builtin, values: at.field.values } : { builtin: name === 'index' ? 'integer' : type },
}))));
/** Another function has its own inputs. A value stays when the new one reads one with the same name. */
function choose(name: string) {
  const old = d.inputs, start = d.kind === 'function' && d.function === '' ? d.source : undefined;
  d.function = name;
  d.inputs = Object.fromEntries(Object.entries(functions[name].inputs).map(([k, { many }], n) => [k, old[k] ?? (many ? [n ? undefined : start, undefined] : [n ? undefined : start])]));
  d.options = {};
  d.each = name === 'flatten' ? [{ as: '', keepEmpty: false }] : [];
  d.by = name === 'group' ? [{ name: '' }] : [];
  d.table = functions[name].options?.includes('table') ? [{ from: '', to: undefined }] : [];
}
async function more(list: unknown[], item: unknown, box: string) {
  list.push(item);
  await nextTick();
  [...root.value!.querySelectorAll<HTMLElement>(box)].at(-1)?.querySelector<HTMLElement>('input, select')?.focus();
}
async function less(list: unknown[], i: number, button: string) {
  list.splice(i, 1);
  await nextTick();
  root.value!.querySelector<HTMLElement>(button)?.focus();
}
const unhappy: Record<string, string> = { onNoMatch: 'If nothing matches', onInvalid: 'If it is invalid', onOutOfRange: 'If there is no such item', onMultiple: 'If several match' };
const answers = (o: string): Record<string, string> => ({ ...o === 'onMultiple' ? { first: 'Use the first one' } : { missing: 'Leave it empty' }, error: 'It is an error', ...o !== 'onMultiple' && d.function !== 'find' && { fixed: 'Use a fixed value' } });
const notes = computed(() => info.value?.options?.filter(o => unhappy[o]) ?? []);
const isLiteral = (v: unknown): v is { literal: unknown } => Boolean(v) && typeof v === 'object' && 'literal' in v!;
const answer = (o: string, v: unknown) => { const a = v === undefined ? '' : isLiteral(v) ? 'fixed' : String(v); return !a || Object.hasOwn(answers(o), a) ? a : 'other'; };
const setAnswer = (o: string, v: string) => { d.options[o] = v === '' ? undefined : v === 'fixed' ? { literal: '' } : v === 'other' ? at.draft.options[o] : v; };
const when = computed(() => [d.options.when ?? []].flat() as string[]);
const toggle = (c: string, on: boolean) => { d.options.when = on ? fallbackCases.filter(x => x === c || when.value.includes(x)) : when.value.filter(x => x !== c); };

/** What the test about the items of a list can read. */
const inside = computed(() => at.inside(d.inputs.items?.[0], d.as));
/** The objects that can be copied field by field. */
const objects = computed(() => at.readable.filter(r => r.detail === 'object'));
const copies = computed(() => at.copies(d.source));
const nameOf = (path: string[]) => path.map(x => at.names.get(x) ?? x).join('.');
/** Every field of the source has a row. Those that are not decided come after the others of a copy that is there. */
function fill(o: Operand | undefined, keep: boolean) {
  d.source = o;
  const old = keep ? d.pairs : [];
  d.pairs = [...old, ...copies.value.sources.filter(s => !old.some(p => p.source[0] === s.path[0])).map(s => ({ source: s.path }))];
}
if (d.kind === 'fields') fill(d.source, true);
const reused = computed(() => at.reusable.find(m => m.id === d.mapping));
/** What fits an input: the same definition, or everything when nothing has it. */
const fitting = (definition: string) => { const all = at.readable.filter(r => r.definition === definition); return all.length ? all : at.readable; };
const lists = (r: Reading) => r.readable.filter(x => x.items);
/** What each list of the rows can read: also one item of every list before it. */
const rows = computed(() => { let now: Reading = at; return d.each.map(x => { const here = now; if (x.as) now = at.inside(x.source, x.as, here); return here; }); });
/** An item gets a name after its list, until it has one. */
function chosen(x: { source?: Operand; as: string }, o: Operand | undefined, r: Reading = at) {
  x.source = o;
  if (o?.from && !x.as) x.as = itemName(text(o).split('.').at(-1)!, r.list.scope);
}
watch(() => d.kind, k => { if (k === 'fields') fill(objects.value.some(r => r.operand.from === d.source?.from && String(r.operand.path) === String(d.source?.path)) ? d.source : undefined, false); else if (k === 'loop') d.as = ''; else if (k === 'function') d.as ||= 'entry'; });
/** What reads the item follows its new name. A name that cannot be used is not taken over. */
function rename(box: HTMLInputElement, item: { as: string } = d) {
  const to = box.value.trim(), from = item.as;
  problem.value = to === from ? '' : nameProblem(to) ?? (Object.hasOwn(at.list.scope, to) || d.each.some(x => x.as === to) ? `The name "${to}" is already used here` : '');
  if (problem.value || to === from) { box.value = from; return; }
  const follow = (o?: Operand) => o?.from === from || o?.from?.startsWith(`${from}.`) ? { ...o, from: to + o.from!.slice(from.length) } : o;
  (function visit(t: TestDraft) { t.left = follow(t.left); t.right = follow(t.right); for (const a of t.about) a.value = follow(a.value); t.all.forEach(visit); })(d.where);
  if (from) for (const x of d.each) x.source = follow(x.source);
  if (from) for (const b of d.by) b.value = follow(b.value);
  item.as = to;
}

const branch = computed(() => at.cases.find(c => c.key === d.when));

let busy = false;
async function submit() {
  if (busy) return;
  busy = true;
  problem.value = await write(plain(d)).finally(() => { busy = false; }) ?? '';
}
</script>
<template>
  <form ref="root" class="rule" @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <template v-if="at.value"><label :for="`${id}-name`">Name</label><input :id="`${id}-name`" v-model="d.name" class="name" type="text" autocomplete="off" spellcheck="false" /></template>
    <label :for="`${id}-kind`">{{ at.value ? 'Made with' : 'Filled with' }}</label>
    <select :id="`${id}-kind`" ref="first" v-model="d.kind"><option v-for="k in offered" :key="k" :value="k">{{ kinds[k] }}</option></select>

    <ValueInput v-if="d.kind === 'copy'" v-model="d.source" label="Field" :readable="at.readable" :text @pick="emit('pick', $event)" />
    <template v-else-if="d.kind === 'fields'">
      <ValueInput :model-value="d.source" label="From" :readable="objects" :text @update:model-value="fill($event, false)" @pick="emit('pick', $event)" />
      <CopyPairs v-if="d.pairs.length" v-model="d.pairs" :sources="copies.sources" :targets="copies.targets" :name="nameOf" />
      <p v-else class="note muted">Choose the object whose fields are copied. For the items of a loop, that is often the item itself.</p>
    </template>
    <template v-else-if="d.kind === 'use'">
      <label :for="`${id}-mapping`">Mapping</label>
      <select :id="`${id}-mapping`" v-model="d.mapping" @change="d.bound = {}"><option value="" disabled>{{ at.reusable.length ? 'Choose a mapping' : 'No other mapping of this file makes this object' }}</option><option v-for="m in at.reusable" :key="m.id" :value="m.id">{{ m.name }}</option></select>
      <p v-if="reused" class="note muted">Say what each input of this mapping reads here.</p>
      <ValueInput v-for="i in reused?.inputs" :key="`${reused!.id} ${i.name}`" v-model="d.bound[i.name]" :label="i.name" :readable="fitting(i.definition)" :text @pick="emit('pick', $event)" />
    </template>
    <template v-else-if="d.kind === 'loop'">
      <ValueInput :model-value="d.source" label="List" :readable="lists(at)" :text @update:model-value="chosen(d, $event)" @pick="emit('pick', $event)" />
      <label :for="`${id}-item`">One item is</label><input :id="`${id}-item`" v-model="d.as" type="text" autocomplete="off" spellcheck="false" title="What the rules in the loop call one item" />
    </template>
    <template v-else-if="d.kind === 'value'">
      <label :for="`${id}-literal`">Fixed value</label>
      <LiteralInput :id="`${id}-literal`" v-model="d.literal" :builtin="at.field.builtin" :values="at.field.values" :nullable="at.field.nullable || at.draft.literal === null" />
    </template>
    <template v-else-if="d.kind === 'function'">
      <label :for="`${id}-function`">Function</label>
      <select :id="`${id}-function`" :value="d.function" @change="choose(($event.target as HTMLSelectElement).value)"><option value="" disabled>Choose a function</option><option v-for="f in at.value ? valueFunctions : ruleFunctions" :key="f" :value="f">{{ titles[f] }}</option></select>
      <template v-if="info">
        <div class="inputs">
          <div v-for="x in inputs" :key="x.key" class="line">
            <ValueInput v-model="d.inputs[x.name][x.i]" :label="x.label" :start="x.name === 'separator' ? 'fixed' : 'field'" :fixed="x.fixed" :readable="at.readable" :text @pick="emit('pick', $event)" />
            <button v-if="x.many" class="bordered less" type="button" :aria-label="`Remove ${x.label.toLowerCase()}`" @click="less(d.inputs[x.name], x.i, '.more')">Remove</button>
          </div>
          <button v-if="d.inputs.values" class="bordered more" type="button" @click="more(d.inputs.values, undefined, '.line')">Add value</button>
          <p v-if="'index' in info.inputs" class="muted">The first item has position 0.</p>
        </div>
        <template v-if="info.needs?.includes('each')">
          <fieldset v-for="(x, i) in d.each" :key="i" class="line">
            <legend class="hidden">List {{ i + 1 }}</legend>
            <ValueInput :model-value="x.source" :label="`List ${i + 1}`" :readable="lists(rows[i])" :text @update:model-value="chosen(x, $event, rows[i])" @pick="emit('pick', $event, rows[i])" />
            <label :for="`${id}-each-${i}`">One item is</label><input :id="`${id}-each-${i}`" type="text" autocomplete="off" spellcheck="false" :value="x.as" @change="rename($event.target as HTMLInputElement, x)" />
            <label v-if="i || x.keepEmpty" class="check wide"><input v-model="x.keepEmpty" type="checkbox" />Keep the row when this list is empty</label>
            <button v-if="d.each.length > 1" class="bordered less" type="button" :aria-label="`Remove list ${i + 1}`" @click="less(d.each, i, '.deeper')">Remove</button>
          </fieldset>
          <p class="note muted">Each list can be inside an item of the one before it. A row has one item of each list.</p>
          <button class="bordered deeper" type="button" @click="more(d.each, { as: '', keepEmpty: false }, 'fieldset.line')">Add list</button>
        </template>
        <template v-if="info.needs?.includes('as')">
          <label :for="`${id}-as`">One item is</label><input :id="`${id}-as`" type="text" autocomplete="off" spellcheck="false" :value="d.as" title="What one item of the list is called here" @change="rename($event.target as HTMLInputElement)" />
          <p v-if="!d.inputs.items[0]" class="note muted">{{ info.needs.includes('by') ? 'Choose the list first. Then add its keys.' : 'Choose the list first. Then write the test for its items.' }}</p>
          <fieldset v-else-if="info.needs.includes('by')"><legend>Together in a group when these are the same</legend><AboutValues v-model="d.by" one="Key" add="Add key" empty="A group needs at least one key." :readable="inside.readable" :text @pick="emit('pick', $event, inside)" /></fieldset>
          <fieldset v-else><legend>{{ d.function === 'find' ? 'Find the item where' : 'Keep the items where' }}</legend><TestEditor v-model="d.where" :readable="inside.readable" :text @pick="emit('pick', $event, inside)" /></fieldset>
        </template>
        <fieldset v-if="info.options?.includes('table')">
          <legend>Table</legend>
          <div v-for="(r, i) in d.table" :key="i" class="pair">
            <input v-model="r.from" type="text" autocomplete="off" spellcheck="false" :aria-label="`Value ${i + 1} to translate`" /><span aria-hidden="true">→</span>
            <input type="text" autocomplete="off" spellcheck="false" :aria-label="`Translation ${i + 1}`" :value="r.to === undefined ? '' : typeof r.to === 'string' ? r.to : JSON.stringify(r.to)" @input="r.to = ($event.target as HTMLInputElement).value" />
            <button class="bordered" type="button" :disabled="d.table.length === 1" :aria-label="`Remove pair ${i + 1}`" @click="less(d.table, i, '.another')">Remove</button>
          </div>
          <button class="bordered another" type="button" @click="more(d.table, { from: '', to: undefined }, '.pair')">Add pair</button>
        </fieldset>
        <template v-if="info.options?.includes('pattern')"><label :for="`${id}-pattern`">Pattern</label><input :id="`${id}-pattern`" type="text" autocomplete="off" spellcheck="false" placeholder="DD/MM/YYYY" :value="d.options.pattern" @input="d.options.pattern = ($event.target as HTMLInputElement).value || undefined" /></template>
        <template v-if="info.needs?.includes('what')"><label :for="`${id}-what`">Generates</label><select :id="`${id}-what`" v-model="d.options.what"><option :value="undefined" disabled>Choose what</option><option v-for="w in whats" :key="w" :value="w">{{ about[w] ?? w }}</option></select></template>
        <fieldset v-if="info.options?.includes('when')">
          <legend>Use the fallback when the value is</legend>
          <label v-for="c in fallbackCases" :key="c" class="check"><input type="checkbox" :checked="when.includes(c)" @change="toggle(c, ($event.target as HTMLInputElement).checked)" />{{ cases[c] }}</label>
        </fieldset>
        <template v-for="o in notes" :key="o">
          <label :for="`${id}-${o}`">{{ unhappy[o] }}</label>
          <div class="unhappy">
            <select :id="`${id}-${o}`" :value="answer(o, d.options[o])" @change="setAnswer(o, ($event.target as HTMLSelectElement).value)">
              <option value="">Not decided</option><option v-for="(name, k) in answers(o)" :key="k" :value="k">{{ name }}</option>
              <option v-if="answer(o, at.draft.options[o]) === 'other'" value="other">{{ typeof at.draft.options[o] === 'string' ? at.draft.options[o] : JSON.stringify(at.draft.options[o]) }}</option>
            </select>
            <LiteralInput v-if="isLiteral(d.options[o])" :id="`${id}-${o}-value`" :label="`${unhappy[o]}: fixed value`" :builtin="at.field.builtin" :values="at.field.values" :model-value="(d.options[o] as { literal: unknown }).literal" @update:model-value="d.options[o] = { literal: $event ?? '' }" />
          </div>
        </template>
      </template>
    </template>
    <template v-else-if="d.kind === 'words'">
      <label :for="`${id}-text`">Rule</label><textarea :id="`${id}-text`" v-model="d.text" rows="3" />
      <AboutValues v-model="d.about" :readable="at.readable" :text :inside="at" @pick="(done, from) => emit('pick', done, from)" />
    </template>
    <template v-else-if="d.kind === 'expression'">
      <label :for="`${id}-text`">Calculation</label><textarea :id="`${id}-text`" v-model="d.text" class="code" rows="3" spellcheck="false" autocapitalize="off" placeholder="quantity * price" :aria-describedby="`${id}-feel`" />
      <p :id="`${id}-feel`" class="note muted">Written in FEEL, for example <code>round half up(sum(amounts), 2)</code>. It gives one simple value and reads only the values below, by their names. It is checked, but never calculated here.</p>
      <AboutValues v-model="d.about" :readable="at.readable" :text :inside="at" feel empty="Add the values that the calculation reads." @pick="(done, from) => emit('pick', done, from)" />
    </template>
    <template v-else><label :for="`${id}-reason`">Reason</label><textarea :id="`${id}-reason`" v-model="d.reason" rows="2" /></template>

    <template v-if="d.kind !== 'omit' && !at.value && (!at.operation || at.cases.length)">
      <label :for="`${id}-when`">When</label>
      <select :id="`${id}-when`" v-model="d.when" :title="branch?.label"><option v-if="at.partly" value="" disabled>Choose the case</option><option v-else value="">Always</option><option v-if="!at.partly && !at.operation" value="new">Only when…</option><option v-for="c in at.cases" :key="c.key" :value="c.key" :disabled="c.taken">{{ c.label }}{{ c.taken ? ' (filled already)' : '' }}</option><option v-if="d.when && d.when !== 'new' && !branch" :value="d.when" disabled>A case that is not there any more</option></select>
      <p v-if="at.operation && d.when !== at.draft.when" class="note muted">The rule moves to this case.</p>
      <TestEditor v-if="d.when === 'new' || branch?.test" v-model="d.test" :readable="at.readable" :text @pick="emit('pick', $event)" />
      <p v-if="branch?.fewer" class="note">What is under “otherwise” now then applies in fewer cases: {{ branch.fewer.join(', ') }}.</p>
    </template>
    <template v-if="d.kind !== 'omit'"><label :for="`${id}-about`">Description</label><input :id="`${id}-about`" v-model="d.description" type="text" autocomplete="off" placeholder="Optional, for the developer" /></template>
    <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
    <div class="buttons"><button class="bordered" type="submit">{{ at.value ? at.value.was === undefined ? 'Add named value' : 'Change named value' : at.operation || at.draft.kind === 'omit' ? 'Change rule' : 'Add rule' }}</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
  </form>
</template>
<style scoped>
.rule, .line { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; align-items: start; }
.rule > *, .line > * { min-width: 0; }
label { color: var(--muted); padding-top: 4px; }
select, textarea, .rule > input, .line > input { width: 100%; }
textarea { resize: vertical; }
.code, code { font-family: var(--code); }
.inputs, fieldset, .wrong, .note, .buttons { grid-column: 1 / -1; }
.inputs { display: grid; gap: 8px; }
.inputs > button { justify-self: start; }
fieldset:not(.line) { grid-template-columns: minmax(0, 1fr); }
fieldset { display: grid; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0; margin-bottom: 4px; color: var(--muted); }
.pair { display: flex; align-items: center; gap: 6px; }
.pair input { flex: 1; min-width: 0; }
.another { justify-self: start; }
.deeper { grid-column: 1 / -1; justify-self: start; }
.wide { grid-column: 2; }
.less { grid-column: 2; justify-self: start; }
.check { display: flex; align-items: center; gap: 6px; padding: 0; color: inherit; }
.unhappy { display: grid; gap: 6px; }
.wrong { color: var(--error); }
.buttons { display: flex; gap: 8px; }
</style>
