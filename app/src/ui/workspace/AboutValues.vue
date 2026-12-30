<script setup lang="ts">
// The values that a text is about, each with the name that the text uses for it.
import { nextTick, useId, useTemplateRef } from 'vue';
import type { Operand } from '../../domain/formats';
import { feelName } from '../../../../mapping_rules_format/bmdl-draft/feel.mjs';
import { itemName } from '../../domain/edit';
import type { Readable, Reading, RuleAt } from '../../domain/ruleEdit';
import ValueInput from './ValueInput.vue';

const { inside, feel, readable, text, one = 'Value', add = 'Add value', empty = 'Add the fields that the text is about, so that they stay visible as connections.' } = defineProps<{ /** What one of them is called. */ one?: string; add?: string; empty?: string; readable: Readable[]; text: (o: Operand) => string; /** A value can then also be one field of each item of a list. */ inside?: RuleAt; /** The names have to be names of FEEL. */ feel?: boolean }>();
const about = defineModel<{ name: string; value?: Operand }[]>({ required: true });
const emit = defineEmits<{ pick: [done: (o: Operand) => void, at?: Reading] }>();
const id = useId(), root = useTemplateRef('root');
/** The name follows the choice until it is written by hand. */
function named(a: { name: string; value?: Operand }, o: Operand | undefined) {
  const auto = (x?: Operand) => { const name = x?.from ? text(x.collect ?? x).split('.').at(-1)! : ''; return feel ? feelName(name) : name; };
  if (!a.name || a.name === auto(a.value)) a.name = auto(o);
  a.value = o;
}
/** The list of a value, without what is read from its items. */
const whole = (o?: Operand) => o?.collect ? { from: o.from, ...o.path && { path: o.path } } : o;
const same = (a?: Operand, b?: Operand) => JSON.stringify([a?.from, a?.path ?? []]) === JSON.stringify([b?.from, b?.path ?? []]);
/** For a list of objects or rows: what can be read from one item. A list of simple values is read as it is. */
function item(a: { value?: Operand }) {
  const list = a.value && readable.find(r => r.items && same(r.operand, a.value));
  if (!inside || !list) return undefined;
  const as = a.value!.as ?? itemName(text(whole(a.value)!).split('.').at(-1)!, inside.list.scope), at = inside.inside(whole(a.value), as), own = at.readable.filter(r => r.operand.from === as || r.operand.from?.startsWith(`${as}.`));
  return a.value!.collect || own.length > 1 ? { as, at, own } : undefined;
}
const collect = (a: { name: string; value?: Operand }, as: string, o?: Operand) => named(a, o ? { ...whole(a.value), as, collect: o } : whole(a.value));
async function more() { about.value.push({ name: '' }); await nextTick(); [...root.value!.querySelectorAll('fieldset')].at(-1)?.querySelector<HTMLElement>('input, select')?.focus(); }
async function less(i: number) { about.value.splice(i, 1); await nextTick(); root.value!.querySelector<HTMLElement>('.more')?.focus(); }
</script>
<template>
  <div ref="root" class="about">
    <p v-if="!about.length" class="muted">{{ empty }}</p>
    <fieldset v-for="(a, i) in about" :key="i">
      <legend class="hidden">{{ one }} {{ i + 1 }}</legend>
      <ValueInput :model-value="whole(a.value)" :label="`${one} ${i + 1}`" :fixed="a.value && 'literal' in a.value ? {} : undefined" :readable :text @update:model-value="named(a, $event)" @pick="emit('pick', $event)" />
      <template v-for="x in [item(a)]" :key="x?.as">
        <ValueInput v-if="x" :model-value="a.value!.collect" label="Of each item" :readable="x.own" :text @update:model-value="collect(a, x.as, $event)" @pick="emit('pick', $event, x.at)" />
      </template>
      <label :for="`${id}-${i}`">Its name</label><input :id="`${id}-${i}`" v-model="a.name" type="text" autocomplete="off" spellcheck="false" />
      <button class="bordered less" type="button" :aria-label="`Remove ${one.toLowerCase()} ${i + 1}`" @click="less(i)">Remove</button>
    </fieldset>
    <button class="bordered more" type="button" @click="more">{{ add }}</button>
  </div>
</template>
<style scoped>
.about { grid-column: 1 / -1; display: grid; gap: 8px; min-width: 0; }
fieldset { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; min-width: 0; margin: 0; padding: 0; border: 0; }
label { color: var(--muted); padding-top: 4px; }
input { width: 100%; min-width: 0; }
.less { grid-column: 2; justify-self: start; }
.more { justify-self: start; }
</style>
