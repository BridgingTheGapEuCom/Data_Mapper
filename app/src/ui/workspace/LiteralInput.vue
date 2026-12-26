<script setup lang="ts">
// A fixed value of a certain type. What does not fit the type is kept as it was typed; the checker then warns.
import { ref } from 'vue';
import { inexactly } from '../../domain/convert/limits';

const { id, builtin, values, nullable } = defineProps<{ id: string; builtin?: string; /** The only values that are allowed. */ values?: unknown[]; nullable?: boolean; label?: string }>();
const model = defineModel<unknown>({ required: true });
const show = (v: unknown) => v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v);
const text = ref(show(model.value)), numeric = ['integer', 'decimal', 'float'].includes(builtin ?? '');
const choices = values ?? (builtin === 'boolean' ? [true, false] : undefined);
// A value of a file that is not one of the choices is offered too, so that it is not lost.
const all = choices && model.value !== undefined && model.value !== null && !choices.includes(model.value) ? [...choices, model.value] : choices;
const hint: Record<string, string> = { date: '2026-12-24', time: '10:30:00', dateTime: '2026-12-24T10:30:00Z' };
function type(v: string) {
  text.value = v;
  model.value = !numeric ? v : !v.trim() ? undefined : Number.isFinite(Number(v)) && !inexactly(v.trim(), Number(v)) ? Number(v) : v;
}
</script>
<template>
  <div class="literal">
    <select v-if="all" :id :aria-label="label" :disabled="model === null" :value="all.indexOf(model)" @change="model = all[Number(($event.target as HTMLSelectElement).value)]">
      <option value="-1" disabled>Choose a value</option><option v-for="(v, i) in all" :key="i" :value="i">{{ show(v) }}</option>
    </select>
    <input v-else :id type="text" autocomplete="off" spellcheck="false" :aria-label="label" :inputmode="numeric ? 'decimal' : undefined" :placeholder="hint[builtin ?? '']" :disabled="model === null" :value="text" @input="type(($event.target as HTMLInputElement).value)" />
    <label v-if="nullable"><input type="checkbox" :checked="model === null" @change="model = ($event.target as HTMLInputElement).checked ? null : undefined; text = ''" />No value (null)</label>
  </div>
</template>
<style scoped>
.literal { display: flex; flex: 1; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
.literal > input, select { flex: 1 1 120px; min-width: 0; width: 100%; }
label { display: flex; align-items: center; gap: 6px; }
</style>
