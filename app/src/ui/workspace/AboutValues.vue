<script setup lang="ts">
// The values that a text is about, each with the name that the text uses for it.
import { nextTick, useId, useTemplateRef } from 'vue';
import type { Operand } from '../../domain/formats';
import type { Readable } from '../../domain/ruleEdit';
import ValueInput from './ValueInput.vue';

const { readable, text, one = 'Value', add = 'Add value', empty = 'Add the fields that the text is about, so that they stay visible as connections.' } = defineProps<{ /** What one of them is called. */ one?: string; add?: string; empty?: string; readable: Readable[]; text: (o: Operand) => string }>();
const about = defineModel<{ name: string; value?: Operand }[]>({ required: true });
const emit = defineEmits<{ pick: [done: (o: Operand) => void] }>();
const id = useId(), root = useTemplateRef('root');
/** The name follows the choice until it is written by hand. */
function named(a: { name: string; value?: Operand }, o: Operand | undefined) {
  const auto = (x?: Operand) => x?.from ? text(x).split('.').at(-1)! : '';
  if (!a.name || a.name === auto(a.value)) a.name = auto(o);
  a.value = o;
}
async function more() { about.value.push({ name: '' }); await nextTick(); [...root.value!.querySelectorAll('fieldset')].at(-1)?.querySelector<HTMLElement>('input, select')?.focus(); }
async function less(i: number) { about.value.splice(i, 1); await nextTick(); root.value!.querySelector<HTMLElement>('.more')?.focus(); }
</script>
<template>
  <div ref="root" class="about">
    <p v-if="!about.length" class="muted">{{ empty }}</p>
    <fieldset v-for="(a, i) in about" :key="i">
      <legend class="hidden">{{ one }} {{ i + 1 }}</legend>
      <ValueInput :model-value="a.value" :label="`${one} ${i + 1}`" :fixed="a.value && 'literal' in a.value ? {} : undefined" :readable :text @update:model-value="named(a, $event)" @pick="emit('pick', $event)" />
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
