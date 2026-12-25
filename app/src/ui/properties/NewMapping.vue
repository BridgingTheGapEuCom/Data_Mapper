<script setup lang="ts">
// A new mapping without rules: its name, its file, what it reads and what it fills. The rules are made in its editor.
import { computed, nextTick, onMounted, reactive, ref, useId, useTemplateRef } from 'vue';
import { pathName } from '../../domain/create';
import type { Option } from './PropertyInput.vue';

export interface MappingForm { name: string; file: string; output: string; inputs: { name: string; value: string }[] }
const { folder, files, sources, targets, fills, suggest, add } = defineProps<{
  /** Where a new file is put, unless the architect says something else. */ folder: string; /** The mapping files that are there. */ files: Option[];
  /** What an input can be. */ sources: Option[]; /** What the mapping can fill, when that is not known already ("fills"). */ targets?: Option[]; fills?: string;
  /** A first name for an input. */ suggest: (value: string) => string;
  /** Returns what is wrong, if it cannot be added. */ add: (form: MappingForm) => Promise<string | undefined>;
}>();
const emit = defineEmits<{ cancel: [] }>();
const id = useId(), root = useTemplateRef('root'), first = useTemplateRef('first'), problem = ref('');
const form = reactive({ name: '', file: '', path: undefined as string | undefined, output: '', inputs: [{ name: '', value: '', named: false }] });
const path = computed({ get: () => form.path ?? [folder, 'mappings', `${pathName(form.name) || 'mapping'}.bmdl.json`].filter(Boolean).join('/'), set: v => { form.path = v; } });
const groups = (list: Option[]) => [...Map.groupBy(list, o => o.group ?? '')];
onMounted(() => first.value!.focus());
/** The name follows the choice until it is written by hand. */
function chosen(i: typeof form.inputs[number]) {
  if (i.named && i.name) return;
  const base = suggest(i.value), taken = form.inputs.filter(x => x !== i).map(x => x.name);
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}${n}`;
  Object.assign(i, { name, named: false });
}
async function more() {
  form.inputs.push({ name: '', value: '', named: false });
  await nextTick();
  root.value!.querySelector<HTMLElement>('fieldset:last-of-type select')?.focus();
}
async function less(i: number) {
  form.inputs.splice(i, 1);
  await nextTick();
  root.value!.querySelector<HTMLElement>('.more')?.focus();
}
async function submit() {
  problem.value = await add({ name: form.name, file: form.file || path.value.trim(), output: form.output, inputs: form.inputs.map(({ name, value }) => ({ name, value })) }) ?? '';
  if (problem.value) first.value?.focus();
}
</script>
<template>
  <section ref="root" class="new" aria-label="New mapping">
    <header><h2>New mapping</h2><p v-if="fills" class="muted cut" :title="fills">Fills {{ fills }}</p></header>
    <form @submit.prevent="submit" @keydown.esc="emit('cancel')">
      <label :for="`${id}-name`">Name</label><input :id="`${id}-name`" ref="first" v-model="form.name" type="text" autocomplete="off" spellcheck="false" :aria-describedby="problem ? `${id}-problem` : undefined" />
      <label :for="`${id}-file`">File</label>
      <select :id="`${id}-file`" v-model="form.file"><option value="">A new file</option><option v-for="f in files" :key="f.value" :value="f.value">{{ f.label }}</option></select>
      <template v-if="!form.file"><label :for="`${id}-path`">New file</label><input :id="`${id}-path`" v-model="path" type="text" autocomplete="off" spellcheck="false" :title="path" /></template>
      <template v-if="targets">
        <label :for="`${id}-output`">Fills</label>
        <select :id="`${id}-output`" v-model="form.output">
          <option value="" disabled>{{ targets.length ? 'Choose a definition' : 'The project has no schemas yet' }}</option>
          <optgroup v-for="[group, list] in groups(targets)" :key="group" :label="group"><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></optgroup>
        </select>
      </template>
      <fieldset v-for="(input, i) in form.inputs" :key="i">
        <legend>Input {{ i + 1 }}</legend>
        <label :for="`${id}-source-${i}`">{{ targets ? 'Definition' : 'Comes from' }}</label>
        <select :id="`${id}-source-${i}`" v-model="input.value" @change="chosen(input)">
          <option value="" disabled>{{ sources.length ? 'Choose what it reads' : 'Nothing is available here' }}</option>
          <optgroup v-for="[group, list] in groups(sources)" :key="group" :label="group"><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></optgroup>
        </select>
        <label :for="`${id}-input-${i}`">Name</label><input :id="`${id}-input-${i}`" v-model="input.name" type="text" autocomplete="off" spellcheck="false" @input="input.named = true" />
        <button v-if="form.inputs.length > 1" class="bordered" type="button" :aria-label="`Remove input ${i + 1}`" @click="less(i)">Remove</button>
      </fieldset>
      <div class="buttons"><button class="bordered more" type="button" @click="more">Add input</button></div>
      <p class="note muted">The rules are made in the mapping afterwards. Files are written when you save.</p>
      <p v-if="problem" :id="`${id}-problem`" class="wrong" role="alert">{{ problem }}</p>
      <div class="buttons"><button class="bordered" type="submit">Create mapping</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
    </form>
  </section>
</template>
<style scoped>
.new fieldset { grid-column: 1 / -1; display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 6px 10px; align-items: center; min-width: 0; margin: 4px 0 0; padding: 8px 0 0; border: 0; border-top: 1px solid var(--line); }
.new legend { float: left; grid-column: 1 / -1; padding: 0; font-weight: var(--strong); }
.new fieldset button { grid-column: 2; justify-self: start; }
.new input, .new select { min-width: 0; width: 100%; }
</style>
