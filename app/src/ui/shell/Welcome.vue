<script setup lang="ts">
import { onMounted, shallowRef } from 'vue';
import type { Platform } from '../../platform/platform';
import { useSession } from '../session';
const session = useSession(), { platform } = session;
const last = shallowRef<Awaited<ReturnType<Platform['lastFolder']>>>();
onMounted(async () => { last.value = await platform.lastFolder(); });
</script>
<template>
  <main>
    <h1>Open a project</h1>
    <p>A project is a folder with integrations, mappings and schemas. Nothing is uploaded, and files change only when you save.</p>
    <div class="actions">
      <button v-if="last" class="bordered" @click="session.open('Opening the folder', last.open)">Reopen "{{ last.name }}"</button>
      <button v-if="platform.openFolder" class="bordered" @click="session.open('Opening the folder', platform.openFolder)">Open folder</button>
      <button class="bordered" @click="session.open('Importing the folder', platform.importFolder)">Import a read-only copy</button>
      <button class="bordered" @click="session.open('Opening the examples', platform.openExamples)">Open the examples</button>
    </div>
    <p v-if="!platform.openFolder" class="muted">This browser cannot open folders directly. An imported copy has to be imported again to see later changes.</p>
  </main>
</template>
<style scoped>
main { padding: 40px; max-width: 640px; display: grid; gap: 14px; align-content: start; }
h1 { font-size: 18px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions button { min-height: 30px; padding: 0 12px; }
</style>
