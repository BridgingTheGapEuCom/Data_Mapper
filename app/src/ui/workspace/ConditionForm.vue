<script setup lang="ts">
// The condition around a rule: the test of each branch. What the branches do is not changed here.
import { onMounted, reactive, ref, useId, useTemplateRef } from 'vue';
import { plain } from '../plain';
import type { ConditionAt, ConditionDraft } from '../../domain/conditionEdit';
import type { Operand } from '../../domain/formats';
import { operandText } from '../../domain/ruleEdit';
import TestEditor from './TestEditor.vue';

const { at, write } = defineProps<{ at: ConditionAt; /** Returns what is wrong, if it cannot be written. */ write: (draft: ConditionDraft) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: []; pick: [done: (o: Operand) => void] }>();
const id = useId(), root = useTemplateRef('root'), problem = ref(''), d = reactive<ConditionDraft>(structuredClone(at.draft));
const text = (o: Operand) => operandText(o, at.names);
onMounted(() => root.value!.querySelector('select')!.focus());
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
    <fieldset v-for="(_, i) in d.tests" :key="i">
      <legend>{{ i ? 'Otherwise when' : 'Only when' }}</legend>
      <TestEditor v-model="d.tests[i]" :readable="at.readable" :text @pick="emit('pick', $event)" />
    </fieldset>
    <p v-if="at.otherwise" class="muted">The rules under “otherwise” apply when no test is true.</p>
    <div class="line"><label :for="`${id}-about`">Description</label><input :id="`${id}-about`" v-model="d.description" type="text" autocomplete="off" placeholder="Optional, for the developer" /></div>
    <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
    <div class="buttons"><button class="bordered" type="submit">{{ at.condition ? 'Change condition' : 'Add condition' }}</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
  </form>
</template>
<style scoped>
.condition { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
legend { padding: 0; margin-bottom: 6px; font-weight: var(--strong); }
.line { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; }
label { color: var(--muted); padding-top: 4px; }
input { width: 100%; min-width: 0; }
.wrong { color: var(--error); }
.buttons { display: flex; gap: 8px; }
</style>
