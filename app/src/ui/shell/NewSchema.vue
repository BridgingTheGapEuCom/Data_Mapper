<script setup lang="ts">
// A new schema file without definitions. Its path follows the name until the architect says something else.
import { computed, onMounted, reactive, ref, useTemplateRef } from 'vue';
import { newSchema, pathName } from '../../domain/create';
import { useSession } from '../session';

const { folder } = defineProps<{ folder: string }>();
const emit = defineEmits<{ done: []; cancel: [] }>();
const session = useSession(), first = useTemplateRef('first'), problem = ref(''), form = reactive({ name: '', path: undefined as string | undefined });
const path = computed({ get: () => form.path ?? [folder, 'schemas', `${pathName(form.name) || 'schema'}.udm.json`].filter(Boolean).join('/'), set: v => { form.path = v; } });
onMounted(() => first.value!.focus());
async function submit() {
  const c = newSchema(session.project.value!, { name: form.name, file: path.value.trim() });
  problem.value = 'refused' in c ? c.refused : '';
  if (!('refused' in c) && await session.create('schema', c.edit)) emit('done'); else first.value?.focus();
}
</script>
<template>
  <section class="new" aria-label="New schema">
    <header><h2>New schema</h2></header>
    <form @submit.prevent="submit" @keydown.esc="emit('cancel')">
      <label for="schema-name">Name</label><input id="schema-name" ref="first" v-model="form.name" type="text" autocomplete="off" spellcheck="false" :aria-describedby="problem ? 'schema-problem' : undefined" />
      <label for="schema-path">New file</label><input id="schema-path" v-model="path" type="text" autocomplete="off" spellcheck="false" aria-describedby="schema-note" />
      <p id="schema-note" class="note muted">The file will be {{ path }}, version 0.1. It is written when you save. Definitions are added afterwards.</p>
      <p v-if="problem" id="schema-problem" class="wrong" role="alert">{{ problem }}</p>
      <div class="buttons"><button class="bordered" type="submit">Create schema</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
    </form>
  </section>
</template>
