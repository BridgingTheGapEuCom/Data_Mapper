<script setup lang="ts">
// A new field or definition. Everything that will be written is visible before it is added.
import { onMounted, reactive, ref, useTemplateRef } from 'vue';
import type { UdmDocument } from '../../domain/formats';
import type { NewDefinition, NewField } from '../../domain/schemaEdit';
import { baseOf, roleOptions, typeOptions } from './typeOptions';

const { doc, field, add } = defineProps<{ doc: UdmDocument; /** Where a new field goes; without it, this is a new definition. */ field?: { into: string; role: string; note?: string }; /** Returns what is wrong, if it cannot be added. */ add: (item: NewField | NewDefinition) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: [] }>();
const first = useTemplateRef('first'), problem = ref('');
const form = reactive({ name: '', type: field ? 'builtin:string' : 'object', list: false, required: 'false', nullable: 'false', role: field?.role ?? '' });
onMounted(() => first.value!.focus());
const types = () => typeOptions(doc, { builtin: 'string' }, { object: true, reusable: Boolean(field) || form.list });
async function submit() {
  problem.value = await add({ name: form.name, base: baseOf(form.type), list: form.list, ...field && { required: form.required === 'true', nullable: form.nullable === 'true', role: form.role } } as NewField) ?? '';
  if (problem.value) first.value?.focus();
}
/** A definition that is only another name for a definition is not offered. */
function listed() { if (!field && !form.list && form.type.startsWith('definition:')) form.type = 'object'; }
const groups = () => [...Map.groupBy(types(), o => o.group ?? '')];
</script>
<template>
  <section class="new" :aria-label="field ? 'New field' : 'New definition'">
    <header><h2>{{ field ? 'New field' : 'New reusable definition' }}</h2><p class="muted cut">{{ field ? `In ${field.into}` : 'Fields can use it as their type' }}</p></header>
    <form @submit.prevent="submit" @keydown.esc="emit('cancel')">
      <p v-if="field?.note" class="note">{{ field.note }}</p>
      <label for="new-name">Name</label><input id="new-name" ref="first" v-model="form.name" type="text" autocomplete="off" spellcheck="false" :aria-invalid="!!problem || undefined" :aria-describedby="problem ? 'new-problem' : undefined" />
      <p v-if="problem" id="new-problem" class="wrong" role="alert">{{ problem }}</p>
      <label for="new-type">Type</label>
      <select id="new-type" v-model="form.type"><optgroup v-for="[group, list] in groups()" :key="group" :label="group"><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></optgroup></select>
      <span /><label class="check"><input v-model="form.list" type="checkbox" @change="listed" /> A list of this type</label>
      <template v-if="field">
        <label for="new-required">Required</label><select id="new-required" v-model="form.required"><option value="true">Yes</option><option value="false">No</option></select>
        <label for="new-nullable">Nullable</label><select id="new-nullable" v-model="form.nullable"><option value="true">Yes</option><option value="false">No</option></select>
        <label for="new-role">Role</label><select id="new-role" v-model="form.role"><option v-for="o in roleOptions(field.role)" :key="o.value" :value="o.value">{{ o.label }}</option></select>
      </template>
      <div class="buttons"><button class="bordered" type="submit">{{ field ? 'Add this field' : 'Add this definition' }}</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
    </form>
  </section>
</template>
<style scoped>
.new { display: flex; flex-direction: column; height: 100%; background: var(--panel); }
header { padding: 6px var(--edge); border-bottom: 1px solid var(--line); }
h2 { font-size: var(--text-title); }
header p { font-size: var(--text-small); }
form { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 6px 10px; align-items: center; align-content: start; flex: 1; overflow: auto; padding: 10px var(--edge); }
label { color: var(--muted); }
.check { display: flex; align-items: center; gap: 6px; color: var(--text); min-height: var(--control-height); }
.note, .wrong, .buttons { grid-column: 1 / -1; }
.wrong { color: var(--error); }
.buttons { display: flex; gap: 8px; margin-top: 6px; }
</style>
