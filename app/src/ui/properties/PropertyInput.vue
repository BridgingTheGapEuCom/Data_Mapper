<script setup lang="ts">
// One property that can be changed. A text becomes a change when the field is left or with Enter; Escape takes it back.
import { nextTick, ref, useId } from 'vue';
import { useLocked } from '../session';

export interface Option { value: string; label: string; group?: string }
/** With "options" it is a choice; otherwise a text, and with "lines" one value per line. */
export interface Input { value: string; options?: Option[]; lines?: boolean; hint?: string; /** Values to choose from; others can be typed. */ suggestions?: string[]; /** Returns what is wrong, if it cannot be written. */ commit: (value: string) => Promise<string | undefined> }

const { label, input } = defineProps<{ label: string; input: Input }>();
const id = useId(), problem = ref(''), locked = useLocked();
/** A text that was refused. It stays to be corrected, also when the field is drawn again. */
const refused = ref<string>();
const groups = () => [...Map.groupBy(input.options!, o => o.group ?? '')];

let busy = false;
async function commit(e: Event) {
  // Enter, and then leaving the field because of a question, is one change.
  if (busy) return;
  const el = e.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  if (el.value === input.value) { problem.value = ''; refused.value = undefined; return; }
  busy = true;
  const wrong = await input.commit(el.value).finally(() => { busy = false; });
  problem.value = wrong ?? '';
  refused.value = wrong && !input.options ? el.value : undefined;
  await nextTick();
  // What was not accepted stays to be corrected; what was cancelled goes back to what the file says.
  if (!wrong && el.isConnected) el.value = input.value;
}
function key(e: KeyboardEvent) {
  const el = e.target as HTMLInputElement;
  if (e.key === 'Escape' && el.value !== input.value) { e.stopPropagation(); el.value = input.value; problem.value = ''; refused.value = undefined; }
  if (e.key === 'Enter' && !input.lines) { e.preventDefault(); commit(e); }
}
const about = () => [problem.value && `${id}-problem`, input.hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
</script>
<template>
  <template v-if="locked"><dt>{{ label }}</dt><dd class="fixed" :class="{ muted: !input.value }">{{ (input.options?.find(o => o.value === input.value)?.label ?? input.value) || 'Not set' }}</dd></template>
  <template v-else>
  <dt><label :for="id">{{ label }}</label></dt>
  <dd>
    <select v-if="input.options" :id :value="input.value" :aria-describedby="about()" :aria-invalid="!!problem || undefined" @change="commit">
      <template v-for="[group, list] in groups()" :key="group">
        <optgroup v-if="group" :label="group"><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></optgroup>
        <template v-else><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></template>
      </template>
    </select>
    <textarea v-else-if="input.lines" :id :value="refused ?? input.value" :rows="Math.min(10, Math.max(2, input.value.split('\n').length))" :aria-describedby="about()" :aria-invalid="!!problem || undefined" @change="commit" @keydown="key" />
    <input v-else :id type="text" :list="input.suggestions && `${id}-list`" autocomplete="off" spellcheck="false" :value="refused ?? input.value" :aria-describedby="about()" :aria-invalid="!!problem || undefined" @change="commit" @keydown="key" />
    <datalist v-if="input.suggestions" :id="`${id}-list`"><option v-for="s in input.suggestions" :key="s" :value="s" /></datalist>
    <slot />
    <p v-if="input.hint" :id="`${id}-hint`" class="muted small">{{ input.hint }}</p>
    <p v-if="problem" :id="`${id}-problem`" class="wrong small" role="alert">{{ problem }}</p>
  </dd>
  </template>
</template>
<style scoped>
dt { display: flex; align-items: center; min-height: var(--control-height); color: var(--muted); overflow-wrap: anywhere; align-self: start; }
dd { margin: 0; min-width: 0; }
select, input, textarea { width: 100%; display: block; }
textarea { resize: vertical; }
[aria-invalid] { border-color: var(--error); }
.fixed { white-space: pre-line; overflow-wrap: anywhere; align-self: center; }
.small { font-size: var(--text-small); overflow-wrap: anywhere; }
.wrong { color: var(--error); }
</style>
