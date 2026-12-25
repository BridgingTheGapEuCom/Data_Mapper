<script setup lang="ts">
// A value that a rule reads: a field or a named value, found by its name or picked in a schema, or a fixed value.
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue';
import type { Operand } from '../../domain/formats';
import type { Readable } from '../../domain/ruleEdit';
import LiteralInput from './LiteralInput.vue';

const { label, readable, fixed, text, start = 'field' } = defineProps<{ /** What is offered first when nothing is chosen. */ start?: 'field' | 'fixed'; label: string; readable: Readable[]; /** The type of a fixed value, when one is possible. */ fixed?: { builtin?: string; values?: unknown[] }; text: (o: Operand) => string }>();
const model = defineModel<Operand | undefined>({ required: true });
const emit = defineEmits<{ pick: [done: (o: Operand) => void] }>();
const MOST = 60, id = useId(), input = useTemplateRef('input'), list = useTemplateRef('list');
const isFixed = ref(model.value ? 'literal' in model.value : start === 'fixed');
const typed = ref<string>(), active = ref(0), open = ref(false);
const shown = computed(() => typed.value ?? (model.value && !('literal' in model.value) ? text(model.value) : ''));
const matches = computed(() => { const parts = (typed.value ?? '').toLowerCase().split(/[\s.]+/).filter(Boolean); return readable.filter(r => parts.every(p => r.label.toLowerCase().includes(p))); });
function show() { open.value = true; active.value = typed.value ? 0 : Math.max(0, matches.value.slice(0, MOST).findIndex(r => r.label === shown.value)); }
function close() { open.value = false; typed.value = undefined; }
function choose(r?: Readable) { if (r) model.value = r.operand; close(); }
async function move(by: number) {
  if (!open.value) show(); else active.value = Math.max(0, Math.min(Math.min(matches.value.length, MOST) - 1, active.value + by));
  await nextTick();
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function key(e: KeyboardEvent) {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
  else if (e.key === 'Enter' && open.value) { e.preventDefault(); choose(matches.value[active.value]); }
  // Escape closes the list first, and the form with the next one.
  else if (e.key === 'Escape' && open.value) { e.stopPropagation(); close(); }
}
function change(e: Event) { isFixed.value = (e.target as HTMLSelectElement).value === 'fixed'; model.value = undefined; }
defineExpose({ focus: () => input.value?.focus() });
</script>
<template>
  <label :for="id">{{ label }}</label>
  <div class="value">
    <div class="row">
      <select v-if="fixed" class="kind" :aria-label="`Sort of ${label.toLowerCase()}`" :value="isFixed ? 'fixed' : 'field'" @change="change"><option value="field">Field</option><option value="fixed">Fixed</option></select>
      <LiteralInput v-if="isFixed" :id="id" :key="`${fixed?.builtin} ${Boolean(fixed?.values)}`" :builtin="fixed?.builtin" :values="fixed?.values" :model-value="model?.literal" @update:model-value="model = $event === undefined ? undefined : { literal: $event }" />
      <template v-else>
        <input :id="id" ref="input" type="text" role="combobox" autocomplete="off" spellcheck="false" aria-autocomplete="list" :aria-expanded="open" :aria-controls="open ? `${id}-list` : undefined" :aria-activedescendant="open && matches.length ? `${id}-${active}` : undefined" placeholder="Write part of a name" :value="shown" :title="shown" @input="typed = ($event.target as HTMLInputElement).value; show()" @click="show" @keydown="key" @blur="close" />
        <button class="bordered" type="button" :aria-label="`Pick ${label.toLowerCase()} in a schema`" title="Choose the field in a schema" @click="emit('pick', o => { model = o; })">Pick</button>
      </template>
    </div>
    <div v-if="open && !isFixed" class="found">
      <ul v-if="matches.length" :id="`${id}-list`" ref="list" role="listbox" :aria-label="label" @mousedown.prevent>
        <li v-for="(r, i) in matches.slice(0, MOST)" :id="`${id}-${i}`" :key="r.key" role="option" :aria-selected="i === active" @click="choose(r)"><span>{{ r.label }}</span> <span class="muted">{{ r.detail }}</span></li>
      </ul>
      <p v-if="!matches.length" class="muted">Nothing with this name can be read here</p>
      <p v-else-if="matches.length > MOST" class="muted">{{ matches.length - MOST }} more. Write more of the name</p>
    </div>
  </div>
</template>
<style scoped>
label { color: var(--muted); padding-top: 4px; }
.value { min-width: 0; }
.row { display: flex; gap: 6px; align-items: flex-start; }
.row > input { flex: 1; min-width: 0; }
.kind { flex: none; width: 76px; }
.row button { flex: none; }
/* In the flow and not over it, so that it is never cut off by the card. */
.found { margin-top: 4px; border: 1px solid var(--control); border-radius: var(--radius); background: var(--bg); }
ul { max-height: 190px; margin: 0; padding: 2px; overflow: auto; list-style: none; }
li { padding: 3px 6px; border-radius: var(--radius); cursor: pointer; overflow-wrap: anywhere; }
li:hover { background: var(--hover); }
li[aria-selected="true"] { background: var(--selected); }
.found p { padding: 4px 8px; }
</style>
