<script setup lang="ts">
import { computed } from 'vue';
import { useSession, type Doc } from './session';
const { doc } = defineProps<{ doc: Doc }>();
const session = useSession();
const file = computed(() => session.project.value?.files.get(doc.path));
const broken = computed(() => session.project.value?.broken.includes(doc.path));
</script>
<template>
  <div class="payload">
    <h1 class="hidden">{{ session.titleOf(doc) }}</h1>
    <p v-if="broken" role="alert" class="broken">This file is not valid: it is not JSON, or its structure is not the one this kind of file has. It is shown as text.</p>
    <pre v-if="file?.text !== undefined" tabindex="0" role="region" :aria-label="`Content of ${doc.path}`">{{ file.text }}</pre>
    <p v-else class="muted note">This file is too large to show.</p>
  </div>
</template>
<style scoped>
.payload { display: flex; flex-direction: column; height: 100%; }
pre { flex: 1; min-height: 0; margin: 0; padding: 10px 14px; overflow: auto; font: 12px/1.5 ui-monospace, Consolas, monospace; }
.broken { padding: 8px 14px; color: var(--error); border-bottom: 1px solid var(--line); }
.note { padding: 14px; }
</style>
