<script setup lang="ts">
// A new call: who makes it, and which interface it uses.
import { onMounted, reactive, ref, useId, useTemplateRef } from 'vue';
import type { Option } from '../properties/PropertyInput.vue';

const { caller = '', face = '', callers, interfaces, add } = defineProps<{ caller?: string; face?: string; callers: Option[]; interfaces: Option[]; /** Returns what is wrong, if it cannot be added. */ add: (caller: string, face: string) => Promise<string | undefined> }>();
const emit = defineEmits<{ cancel: [] }>();
const id = useId(), form = reactive({ caller, face }), problem = ref(''), root = useTemplateRef('root'), choice = useTemplateRef('choice');
// What is known already does not have to be chosen again.
onMounted(() => (face ? root.value!.querySelector('select') : choice.value)?.focus());
async function submit() {
  problem.value = await add(form.caller, form.face) ?? '';
  if (problem.value) choice.value?.focus();
}
const groups = () => [...Map.groupBy(interfaces, o => o.group ?? '')];
</script>
<template>
  <section ref="root" class="new" aria-label="New call">
    <header><h2>New call</h2><p class="muted cut">One use of an interface in this integration</p></header>
    <form @submit.prevent="submit" @keydown.esc="emit('cancel')">
      <label :for="`${id}-caller`">Called by</label>
      <select :id="`${id}-caller`" v-model="form.caller"><option v-for="o in callers" :key="o.value" :value="o.value">{{ o.label }}</option></select>
      <label :for="`${id}-face`">Interface</label>
      <select :id="`${id}-face`" ref="choice" v-model="form.face" :aria-invalid="!!problem || undefined" :aria-describedby="problem ? `${id}-problem` : undefined">
        <option value="" disabled>{{ interfaces.length ? 'Choose an interface' : 'No system offers an interface yet' }}</option>
        <optgroup v-for="[group, list] in groups()" :key="group" :label="group"><option v-for="o in list" :key="o.value" :value="o.value">{{ o.label }}</option></optgroup>
      </select>
      <p v-if="problem" :id="`${id}-problem`" class="wrong" role="alert">{{ problem }}</p>
      <div class="buttons"><button class="bordered" type="submit">Add this call</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
    </form>
  </section>
</template>
