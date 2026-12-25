<script setup lang="ts">
// One test of a condition. A group contains tests, which are edited in the same way.
import { computed, nextTick, useId, useTemplateRef } from 'vue';
import type { Operand } from '../../domain/formats';
import type { Readable } from '../../domain/ruleEdit';
import { comparisons, emptyTest, isGroup, testNames, type TestDraft } from '../../domain/tests';
import AboutValues from './AboutValues.vue';
import ValueInput from './ValueInput.vue';

const { label = 'Test', readable, text } = defineProps<{ label?: string; readable: Readable[]; text: (o: Operand) => string }>();
const t = defineModel<TestDraft>({ required: true });
const emit = defineEmits<{ pick: [done: (o: Operand) => void] }>();
const id = useId(), root = useTemplateRef('root'), first = useTemplateRef('first');
/** What the other side is, so that a fixed value gets its type. */
const typeOf = (o?: Operand) => o?.from === undefined ? undefined : readable.find(r => r.key === [o.from, ...o.path ?? []].join('/'));
const right = computed(() => { const { builtin, values } = typeOf(t.value.left) ?? {}; return { builtin, values: ['equals', 'notEquals'].includes(t.value.test) ? values : undefined }; });
const left = computed(() => t.value.left && 'literal' in t.value.left ? { builtin: typeOf(t.value.right)?.builtin } : undefined);
/** A test that becomes a group is its first one, and a group that becomes a test keeps its first one, so that nothing is written twice. */
async function change(test: string) {
  const now = t.value;
  if (isGroup(test) && !isGroup(now.test)) t.value = { ...emptyTest(test), all: [now, emptyTest()] };
  else if (!isGroup(test) && isGroup(now.test)) t.value = { ...(isGroup(now.all[0]?.test ?? 'and') ? emptyTest() : now.all[0]), test };
  else now.test = test;
  await nextTick();
  first.value?.focus();
}
async function more() { t.value.all.push(emptyTest()); await nextTick(); [...root.value!.querySelectorAll<HTMLElement>(':scope > .group > .item')].at(-1)?.querySelector<HTMLElement>('select')?.focus(); }
async function less(i: number) { t.value.all.splice(i, 1); await nextTick(); root.value!.querySelector<HTMLElement>(':scope > .group > .more')?.focus(); }
const numbered = (i: number) => label === 'Test' ? `Test ${i + 1}` : `${label}.${i + 1}`;
</script>
<template>
  <div ref="root" class="test">
    <label :for="`${id}-test`">{{ label }}</label>
    <select :id="`${id}-test`" ref="first" :value="t.test" @change="change(($event.target as HTMLSelectElement).value)"><option v-for="(name, k) in testNames" :key="k" :value="k">{{ name }}</option></select>
    <div v-if="isGroup(t.test)" class="group">
      <div v-for="(x, i) in t.all" :key="i" class="item">
        <TestEditor :model-value="x" :label="numbered(i)" :readable :text @update:model-value="t.all[i] = $event" @pick="emit('pick', $event)" />
        <button v-if="t.all.length > 2" class="bordered less" type="button" :aria-label="`Remove ${numbered(i).toLowerCase()}`" @click="less(i)">Remove</button>
      </div>
      <button class="bordered more" type="button" :aria-label="`Add test to ${label.toLowerCase()}`" @click="more">Add test</button>
    </div>
    <template v-else-if="t.test === 'instruction'">
      <label :for="`${id}-text`">In words</label><textarea :id="`${id}-text`" v-model="t.text" rows="2" />
      <AboutValues v-model="t.about" :readable :text @pick="emit('pick', $event)" />
    </template>
    <template v-else>
      <ValueInput v-model="t.left" label="Field" :fixed="left" :readable :text @pick="emit('pick', $event)" />
      <ValueInput v-if="Object.hasOwn(comparisons, t.test)" v-model="t.right" label="Value" start="fixed" :fixed="right" :readable :text @pick="emit('pick', $event)" />
    </template>
  </div>
</template>
<style scoped>
.test { grid-column: 1 / -1; display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; align-items: start; min-width: 0; }
.test > * { min-width: 0; }
label { color: var(--muted); padding-top: 4px; }
select, textarea { width: 100%; }
textarea { resize: vertical; }
.group { grid-column: 1 / -1; display: grid; gap: 12px; padding-left: 10px; border-left: 2px solid var(--line); }
.item { display: grid; gap: 8px; min-width: 0; }
.less, .more { justify-self: start; }
</style>
