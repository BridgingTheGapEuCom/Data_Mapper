<script setup lang="ts">
// A new integration file. Its folder follows the name until the architect says something else.
import { computed, onMounted, reactive, ref, useTemplateRef } from 'vue';
import { foldersOf, integrationPath, newIntegration, pathName } from '../../domain/create';
import { useSession } from '../session';

const emit = defineEmits<{ done: []; cancel: [] }>();
const session = useSession(), first = useTemplateRef('first'), problem = ref(''), form = reactive({ name: '', folder: undefined as string | undefined, system: '' });
const folder = computed({ get: () => form.folder ?? pathName(form.name), set: v => { form.folder = v; } }), folders = computed(() => foldersOf(session.project.value!));
onMounted(() => first.value!.focus());
async function submit() {
  const c = newIntegration(session.project.value!, { ...form, folder: folder.value });
  problem.value = 'refused' in c ? c.refused : '';
  if (!('refused' in c) && await session.create('integration', c.edit)) emit('done'); else first.value?.focus();
}
</script>
<template>
  <section class="new" aria-label="New integration">
    <header><h2>New integration</h2></header>
    <form @submit.prevent="submit" @keydown.esc="emit('cancel')">
      <label for="integration-name">Name</label><input id="integration-name" ref="first" v-model="form.name" type="text" autocomplete="off" spellcheck="false" :aria-describedby="problem ? 'integration-problem' : undefined" />
      <label for="integration-system">Started by</label><input id="integration-system" v-model="form.system" type="text" autocomplete="off" spellcheck="false" placeholder="Name of a system" />
      <label for="integration-folder">Folder</label><input id="integration-folder" v-model="folder" type="text" list="integration-folders" autocomplete="off" spellcheck="false" aria-describedby="integration-path" />
      <datalist id="integration-folders"><option v-for="f in folders" :key="f" :value="f" /></datalist>
      <p id="integration-path" class="note muted">The file will be {{ integrationPath(folder) }}, version 0.1. It is written when you save.</p>
      <p v-if="problem" id="integration-problem" class="wrong" role="alert">{{ problem }}</p>
      <div class="buttons"><button class="bordered" type="submit">Create integration</button><button class="bordered" type="button" @click="emit('cancel')">Cancel</button></div>
    </form>
  </section>
</template>
