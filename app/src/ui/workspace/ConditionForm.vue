<script setup lang="ts">
// The condition around a rule: the test of each case, and their order. A case moves and goes with its rules.
import { nextTick, onMounted, reactive, ref, useId, useTemplateRef } from 'vue';
import { plain } from '../plain';
import type { ConditionAt, ConditionDraft } from '../../domain/conditionEdit';
import type { Operand } from '../../domain/formats';
import { conditionText } from '../../domain/describe';
import { conditionOf } from '../../domain/tests';
import { operandText } from '../../domain/ruleEdit';
import Icon from '../Icon.vue';
import TestEditor from './TestEditor.vue';

const { at, write } = defineProps<{ at: ConditionAt; /** Returns what is wrong, if it cannot be written. */ write: (draft: ConditionDraft) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: []; pick: [done: (o: Operand) => void] }>();
const id = useId(), root = useTemplateRef('root'), problem = ref(''), d = reactive<ConditionDraft>(structuredClone(at.draft));
const text = (o: Operand) => operandText(o, at.names);
onMounted(() => root.value!.querySelector('select')!.focus());
const said = ref('');
/** The test of a case in words, or its number until it is complete. */
function nameOf(i: number) { try { return conditionText(conditionOf(d.cases[i].test), at.names, text); } catch { return `case ${i + 1}`; } }
const boxOf = (i: number) => root.value!.querySelectorAll<HTMLElement>('.case')[i];
/** The focus stays on the button, or goes to the other one when the case cannot go further. */
async function move(i: number, by: number) {
  const to = i + by, [c] = d.cases.splice(i, 1);
  d.cases.splice(to, 0, c);
  said.value = `Case ${to + 1} of ${d.cases.length}`;
  await nextTick();
  const [up, down] = boxOf(to).querySelectorAll<HTMLButtonElement>('.move');
  (by < 0 ? up.disabled ? down : up : down.disabled ? up : down).focus();
}
async function remove(i: number) {
  d.cases.splice(i, 1);
  said.value = `Case removed. ${d.cases.length} left`;
  await nextTick();
  const next = boxOf(Math.min(i, d.cases.length - 1));
  (next.querySelector<HTMLElement>('.remove') ?? next.querySelector<HTMLElement>('select'))!.focus();
}
const fills = (fields: string[]) => fields.length ? `Fills ${fields.join(', ')}` : 'Fills nothing';
let busy = false;
async function submit() {
  if (busy) return;
  busy = true;
  problem.value = await write(plain(d)).finally(() => { busy = false; }) ?? '';
}
</script>
<template>
  <form ref="root" class="condition" @submit.prevent="submit" @keydown.esc.stop="emit('cancel')">
    <p v-if="at.fields.length > 1 && at.condition">This condition decides about {{ at.fields.length }} fields: {{ at.fields.join(', ') }}.</p>
    <p v-if="d.cases.length > 1" class="muted">The first case that is true applies.</p>
    <div v-for="(c, i) in d.cases" :key="c.was" class="case" role="group" :aria-labelledby="`${id}-case-${c.was}`">
      <div class="head">
        <strong :id="`${id}-case-${c.was}`">{{ d.cases.length > 1 ? `${i + 1}. ` : '' }}{{ i ? 'Otherwise when' : 'Only when' }}</strong>
        <template v-if="d.cases.length > 1">
          <button class="icon move" type="button" :disabled="!i" :aria-label="`Move earlier: ${nameOf(i)}`" title="Move earlier" @click="move(i, -1)"><Icon name="up" /></button>
          <button class="icon move" type="button" :disabled="i === d.cases.length - 1" :aria-label="`Move later: ${nameOf(i)}`" title="Move later" @click="move(i, 1)"><Icon name="up" class="down" /></button>
          <button class="bordered remove" type="button" :aria-label="`Remove case: ${nameOf(i)}`" @click="remove(i)">Remove</button>
        </template>
      </div>
      <TestEditor v-model="c.test" :readable="at.readable" :text @pick="emit('pick', $event)" />
      <p v-if="at.condition && (at.fills.length > 1 || at.otherwise.length)" class="muted fills">{{ fills(at.fills[c.was]) }}</p>
    </div>
    <div v-if="at.otherwise.length" class="case"><strong>Otherwise</strong><p class="muted fills">{{ fills(at.otherwise) }}</p></div>
    <span class="hidden" role="status">{{ said }}</span>
    <div class="line"><label :for="`${id}-about`">Description</label><input :id="`${id}-about`" v-model="d.description" type="text" autocomplete="off" placeholder="Optional, for the developer" /></div>
    <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
    <div class="buttons"><button class="bordered" type="submit">{{ at.condition ? 'Change condition' : 'Add condition' }}</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
  </form>
</template>
<style scoped>
.condition { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.case { min-width: 0; }
.case + .case { padding-top: 10px; border-top: 1px solid var(--line); }
.head { display: flex; align-items: center; gap: 4px; min-height: var(--control-height); margin-bottom: 6px; }
.head strong { flex: 1; }
strong { font-weight: var(--strong); }
.down { transform: rotate(180deg); }
.fills { margin-top: 6px; }
.line { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; }
label { color: var(--muted); padding-top: 4px; }
input { width: 100%; min-width: 0; }
.wrong { color: var(--error); }
.buttons { display: flex; gap: 8px; }
</style>
