<script setup lang="ts">
// The inputs of a mapping that is there: add one, give one another name, or take it away.
import { nextTick, ref, useId, useTemplateRef } from 'vue';
import type { InputInfo } from '../../domain/inputEdit';
import { inputName } from '../integration/options';
import { useLocked } from '../session';
import type { Option } from '../properties/PropertyInput.vue';

export type InputChange = { add: string; name: string } | { rename: string; name: string } | { remove: string };
const { inputs, definitions, change } = defineProps<{ inputs: InputInfo[]; /** What an input can be. */ definitions: Option[]; /** Returns what is wrong, if it cannot be done. */ change: (c: InputChange) => Promise<string | undefined> }>();
const id = useId(), locked = useLocked(), root = useTemplateRef('root'), problem = ref(''), name = ref(''), value = ref(''), typed = ref(false);
/** The input that gets another name; an empty text is the new one. */
const editing = ref<string>();
const groups = () => [...Map.groupBy(definitions, o => o.group ?? '')];
async function focus(what: string) { await nextTick(); root.value?.querySelector<HTMLElement>(what)?.focus(); }
function start(i: string) { editing.value = i; name.value = i; value.value = problem.value = ''; typed.value = false; focus('form input, form select'); }
function stop() { editing.value = undefined; problem.value = ''; focus('.more'); }
function chosen() { if (!typed.value || !name.value) name.value = inputName(definitions.find(d => d.value === value.value)?.label); }
let busy = false;
async function run(c: InputChange) {
  if (busy) return;
  busy = true;
  problem.value = await change(c).finally(() => { busy = false; }) ?? '';
  if (!problem.value) stop();
}
</script>
<template>
  <div ref="root">
    <p class="muted">A mapping reads only its inputs. An integration says where each of them comes from.</p>
    <ul>
      <li v-for="i in inputs" :key="i.name">
        <form v-if="editing === i.name" @submit.prevent="run({ rename: i.name, name })" @keydown.esc.stop="stop">
          <label :for="`${id}-name`">New name</label><input :id="`${id}-name`" v-model="name" type="text" autocomplete="off" spellcheck="false" />
          <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
          <div class="buttons"><button class="bordered" type="submit">Rename input</button><button class="bordered" type="button" @click="stop">Cancel</button></div>
        </form>
        <template v-else>
          <strong>{{ i.name }}</strong> <span class="muted">{{ i.type }}</span>
          <p class="muted">{{ i.uses.length ? `Used by ${i.uses.length > 6 ? `${i.uses.slice(0, 6).join(', ')} and ${i.uses.length - 6} more` : i.uses.join(', ')}` : 'Not used yet' }}</p>
          <div v-if="!locked" class="buttons">
            <button class="bordered" :aria-label="`Rename ${i.name}`" @click="start(i.name)">Rename</button>
            <button v-if="!i.uses.length && inputs.length > 1" class="bordered" :aria-label="`Remove ${i.name}`" @click="run({ remove: i.name })">Remove</button>
          </div>
        </template>
      </li>
    </ul>
    <p v-if="problem && editing === undefined" class="wrong" role="alert">{{ problem }}</p>
    <form v-if="editing === ''" @submit.prevent="run({ add: value, name })" @keydown.esc.stop="stop">
      <label :for="`${id}-type`">Definition</label>
      <select :id="`${id}-type`" v-model="value" @change="chosen"><option value="" disabled>Choose what it reads</option><optgroup v-for="[group, list] in groups()" :key="group" :label="group"><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></optgroup></select>
      <label :for="`${id}-new`">Input name</label><input :id="`${id}-new`" v-model="name" type="text" autocomplete="off" spellcheck="false" @input="typed = true" />
      <p v-if="problem" class="wrong" role="alert">{{ problem }}</p>
      <div class="buttons"><button class="bordered" type="submit">Add input</button><button class="bordered" type="button" @click="stop">Cancel</button></div>
    </form>
    <button v-else-if="!locked" class="bordered more" @click="start('')">New input</button>
  </div>
</template>
<style scoped>
ul { display: grid; gap: 10px; margin: 12px 0; padding: 0; list-style: none; }
li { padding-left: 10px; border-left: 2px solid var(--line); }
form { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; }
label { color: var(--muted); padding-top: 4px; }
input, select { width: 100%; min-width: 0; }
.buttons { grid-column: 1 / -1; display: flex; gap: 8px; margin-top: 4px; }
.wrong { grid-column: 1 / -1; color: var(--error); }
</style>
