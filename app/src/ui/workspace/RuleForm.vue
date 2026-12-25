<script setup lang="ts">
// The rule of one field: a copy, a fixed value, a function or words. The file changes only when all of it is there.
import { computed, nextTick, onMounted, reactive, ref, toRaw, useId, useTemplateRef } from 'vue';
import { fallbackCases, functions, generated } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { cases } from '../../domain/describe';
import type { Operand } from '../../domain/formats';
import { inputLabels, operandText, ruleFunctions, type Draft, type RuleAt, type RuleKind } from '../../domain/ruleEdit';
import LiteralInput from './LiteralInput.vue';
import ValueInput from './ValueInput.vue';

const { at, write } = defineProps<{ at: RuleAt; /** Returns what is wrong, if it cannot be written. */ write: (draft: Draft) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: []; pick: [done: (o: Operand) => void] }>();
const id = useId(), root = useTemplateRef('root'), first = useTemplateRef('first'), problem = ref('');
const d = reactive<Draft>(structuredClone(at.draft));
const text = (o: Operand) => operandText(o, at.names);
onMounted(() => first.value!.focus());

const kinds: Record<RuleKind, string> = { copy: 'A copy of a field', value: 'A fixed value', function: 'A function', words: 'In words', omit: 'Left out on purpose' };
const offered = computed(() => (Object.keys(kinds) as RuleKind[]).filter(k => k === at.draft.kind || (k !== 'omit' || !at.operation) && (k !== 'value' || !(at.field.list || at.field.object))));
const titles: Record<string, string> = { concat: 'Join texts (concat)', default: 'Use a fallback (default)', lookup: 'Translate with a table (lookup)', formatDate: 'Write a date as text (formatDate)', toInteger: 'Text to whole number (toInteger)', toString: 'Value to text (toString)', multiply: 'Multiply (multiply)', itemAt: 'Item of a list (itemAt)', generate: 'Generate a value (generate)' };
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
/** A name for a value of a rule in words. It follows the choice until it is written by hand. */
function named(a: Draft['about'][number], o: Operand | undefined) {
  const auto = (x?: Operand) => x?.from ? text(x).split('.').at(-1)! : '';
  if (!a.name || a.name === auto(a.value)) a.name = auto(o);
  a.value = o;
}
const unhappy: Record<string, string> = { onNoMatch: 'If nothing matches', onInvalid: 'If it is invalid', onOutOfRange: 'If there is no such item' };
const notes = computed(() => info.value?.options?.filter(o => unhappy[o]) ?? []);
const isLiteral = (v: unknown): v is { literal: unknown } => Boolean(v) && typeof v === 'object' && 'literal' in v!;
const answer = (v: unknown) => v === undefined ? '' : isLiteral(v) ? 'fixed' : v === 'missing' || v === 'error' ? v : 'other';
const setAnswer = (o: string, v: string) => { d.options[o] = v === '' ? undefined : v === 'fixed' ? { literal: '' } : v === 'other' ? at.draft.options[o] : v; };
const when = computed(() => [d.options.when ?? []].flat() as string[]);
const toggle = (c: string, on: boolean) => { d.options.when = on ? fallbackCases.filter(x => x === c || when.value.includes(x)) : when.value.filter(x => x !== c); };

let busy = false;
async function submit() {
  if (busy) return;
  busy = true;
  problem.value = await write(structuredClone(plain(d))).finally(() => { busy = false; }) ?? '';
}
/** Without the proxies that watch the form. */
const plain = (x: Draft): Draft => { const go = (v: unknown): unknown => { v = toRaw(v); return Array.isArray(v) ? v.map(go) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, y]) => [k, go(y)])) : v; }; return go(x) as Draft; };
</script>
<template>
  <form ref="root" class="rule" @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <label :for="`${id}-kind`">Filled with</label>
    <select :id="`${id}-kind`" ref="first" v-model="d.kind"><option v-for="k in offered" :key="k" :value="k">{{ kinds[k] }}</option></select>

    <ValueInput v-if="d.kind === 'copy'" v-model="d.source" label="Field" :readable="at.readable" :text @pick="emit('pick', $event)" />
    <template v-else-if="d.kind === 'value'">
      <label :for="`${id}-literal`">Fixed value</label>
      <LiteralInput :id="`${id}-literal`" v-model="d.literal" :builtin="at.field.builtin" :values="at.field.values" :nullable="at.field.nullable || at.draft.literal === null" />
    </template>
    <template v-else-if="d.kind === 'function'">
      <label :for="`${id}-function`">Function</label>
      <select :id="`${id}-function`" :value="d.function" @change="choose(($event.target as HTMLSelectElement).value)"><option value="" disabled>Choose a function</option><option v-for="f in ruleFunctions" :key="f" :value="f">{{ titles[f] }}</option></select>
      <template v-if="info">
        <div class="inputs">
          <div v-for="x in inputs" :key="x.key" class="line">
            <ValueInput v-model="d.inputs[x.name][x.i]" :label="x.label" :fixed="x.fixed" :readable="at.readable" :text @pick="emit('pick', $event)" />
            <button v-if="x.many" class="bordered less" type="button" :aria-label="`Remove ${x.label.toLowerCase()}`" @click="less(d.inputs[x.name], x.i, '.more')">Remove</button>
          </div>
          <button v-if="d.inputs.values" class="bordered more" type="button" @click="more(d.inputs.values, undefined, '.line')">Add value</button>
          <p v-if="'index' in info.inputs" class="muted">The first item has position 0.</p>
        </div>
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
            <select :id="`${id}-${o}`" :value="answer(d.options[o])" @change="setAnswer(o, ($event.target as HTMLSelectElement).value)">
              <option value="">Not decided</option><option value="missing">Leave it empty</option><option value="error">It is an error</option><option value="fixed">Use a fixed value</option>
              <option v-if="answer(at.draft.options[o]) === 'other'" value="other">{{ typeof at.draft.options[o] === 'string' ? at.draft.options[o] : JSON.stringify(at.draft.options[o]) }}</option>
            </select>
            <LiteralInput v-if="isLiteral(d.options[o])" :id="`${id}-${o}-value`" :label="`${unhappy[o]}: fixed value`" :builtin="at.field.builtin" :values="at.field.values" :model-value="(d.options[o] as { literal: unknown }).literal" @update:model-value="d.options[o] = { literal: $event ?? '' }" />
          </div>
        </template>
      </template>
    </template>
    <template v-else-if="d.kind === 'words'">
      <label :for="`${id}-text`">Rule</label><textarea :id="`${id}-text`" v-model="d.text" rows="3" />
      <div class="inputs">
        <p v-if="!d.about.length" class="muted">Add the fields that the text is about, so that they stay visible as connections.</p>
        <fieldset v-for="(a, i) in d.about" :key="i" class="line">
          <legend class="hidden">Value {{ i + 1 }}</legend>
          <ValueInput :model-value="a.value" :label="`Value ${i + 1}`" :fixed="a.value && 'literal' in a.value ? {} : undefined" :readable="at.readable" :text @update:model-value="named(a, $event)" @pick="emit('pick', $event)" />
          <label :for="`${id}-about-${i}`">Its name</label><input :id="`${id}-about-${i}`" v-model="a.name" type="text" autocomplete="off" spellcheck="false" />
          <button class="bordered less" type="button" :aria-label="`Remove value ${i + 1}`" @click="less(d.about, i, '.more')">Remove</button>
        </fieldset>
        <button class="bordered more" type="button" @click="more(d.about, { name: '' }, '.line')">Add value</button>
      </div>
    </template>
    <template v-else><label :for="`${id}-reason`">Reason</label><textarea :id="`${id}-reason`" v-model="d.reason" rows="2" /></template>

    <template v-if="d.kind !== 'omit'"><label :for="`${id}-about`">Description</label><input :id="`${id}-about`" v-model="d.description" type="text" autocomplete="off" placeholder="Optional, for the developer" /></template>
    <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
    <div class="buttons"><button class="bordered" type="submit">{{ at.operation || at.draft.kind === 'omit' ? 'Change rule' : 'Add rule' }}</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
  </form>
</template>
<style scoped>
.rule, .line { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; align-items: start; }
.rule > *, .line > * { min-width: 0; }
label { color: var(--muted); padding-top: 4px; }
select, textarea, .rule > input, .line > input { width: 100%; }
textarea { resize: vertical; }
.inputs, fieldset, .wrong, .buttons { grid-column: 1 / -1; }
.inputs { display: grid; gap: 8px; }
.inputs > button { justify-self: start; }
fieldset:not(.line) { grid-template-columns: minmax(0, 1fr); }
fieldset { display: grid; gap: 6px; min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0; margin-bottom: 4px; color: var(--muted); }
.pair { display: flex; align-items: center; gap: 6px; }
.pair input { flex: 1; min-width: 0; }
.another { justify-self: start; }
.less { grid-column: 2; justify-self: start; }
.check { display: flex; align-items: center; gap: 6px; padding: 0; color: inherit; }
.unhappy { display: grid; gap: 6px; }
.wrong { color: var(--error); }
.buttons { display: flex; gap: 8px; }
</style>
