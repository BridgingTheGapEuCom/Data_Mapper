<script setup lang="ts">
import { onMounted, ref, watch, watchEffect } from 'vue';
import type { Platform } from '../platform/platform';
import Icon from './Icon.vue';
import PayloadView from './PayloadView.vue';
import SchemaView from './SchemaView.vue';
import SplitHandle from './SplitHandle.vue';
import { createSession, provideSession } from './session';
import ActivityBar from './shell/ActivityBar.vue';
import Explorer from './shell/Explorer.vue';
import Problems from './shell/Problems.vue';
import StatusBar from './shell/StatusBar.vue';
import TabBar from './shell/TabBar.vue';
import Welcome from './shell/Welcome.vue';
import WorkspaceView from './workspace/WorkspaceView.vue';

const { platform } = defineProps<{ platform: Platform }>();
const session = createSession(platform), { layout, docs, status, project, folder } = session;
provideSession(session);

const dark = matchMedia('(prefers-color-scheme: dark)'), system = ref(dark.matches);
dark.addEventListener('change', () => { system.value = dark.matches; });
watchEffect(() => { document.documentElement.dataset.theme = layout.theme === 'system' ? (system.value ? 'dark' : 'light') : layout.theme; });
watchEffect(() => { const a = session.active.value; document.title = [a && session.titleOf(a), 'BTG Data Mapper'].filter(Boolean).join(' - '); });

onMounted(() => { if (session.startsWithExamples()) session.open('Opening the examples', platform.openExamples); });

// A document is built when it is first shown, and then stays in the page so that its scroll positions are kept.
const visited = ref(new Set<string>());
watch([() => docs.active, project], ([id], [, before]) => {
  if (project.value !== before) visited.value = new Set();
  if (id) visited.value.add(id);
}, { immediate: true });
const views = { integration: WorkspaceView, mapping: WorkspaceView, schema: SchemaView, payload: PayloadView };
</script>
<template>
  <div class="app">
    <header>
      <strong>BTG Data Mapper</strong>
      <template v-if="project">
        <span class="cut">{{ folder!.name }}</span>
        <button v-if="folder!.origin === 'folder'" :disabled="status.busy" @click="session.reload">Reload</button>
        <button @click="session.close">Close project</button>
      </template>
      <label>Theme <select v-model="layout.theme"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    </header>
    <p v-if="status.problem" class="problem" role="alert">{{ status.problem }} <button class="icon" aria-label="Dismiss" @click="status.problem = ''"><Icon name="close" /></button></p>
    <Welcome v-if="!project" class="fill" />
    <div v-else class="body">
      <ActivityBar />
      <template v-if="layout.sidebar.open">
        <aside aria-label="Project explorer">
          <div class="sidebar" :style="{ width: `${layout.sidebar.width}px` }"><Explorer /></div>
          <SplitHandle v-model="layout.sidebar.width" label="Width of the project explorer" :min="180" :max="600" />
        </aside>
      </template>
      <main>
        <TabBar v-if="docs.tabs.length" />
        <div class="documents">
          <template v-for="d in docs.tabs" :key="d.id">
            <div v-if="visited.has(d.id)" :id="`panel-${d.id}`" class="document" role="tabpanel" :aria-labelledby="`tab-${d.id}`" :class="{ away: d.id !== docs.active }" :inert="d.id !== docs.active">
              <component :is="views[d.kind]" :doc="d" />
            </div>
          </template>
          <div v-if="!docs.tabs.length" class="empty">
            <h1>{{ folder!.name }}</h1>
            <p class="muted">Choose an integration, mapping or schema in the project explorer.</p>
          </div>
        </div>
        <Problems v-if="layout.problems && docs.active" />
      </main>
    </div>
    <StatusBar />
  </div>
</template>
<style scoped>
.app { display: flex; flex-direction: column; height: 100%; }
header { display: flex; align-items: center; gap: 12px; height: var(--bar-height); flex: none; padding: 0 var(--edge); border-bottom: 1px solid var(--line); background: var(--chrome); white-space: nowrap; }
header > .cut { padding-left: 12px; border-left: 1px solid var(--line); }
header button, header label { color: var(--muted); }
header button:hover { color: var(--text); }
header select { color: var(--text); }
header label { margin-left: auto; display: flex; align-items: center; gap: 6px; }
.problem { display: flex; align-items: center; justify-content: space-between; padding: 4px var(--edge); color: var(--error); border-bottom: 1px solid var(--line); }
.fill { flex: 1; min-height: 0; overflow: auto; }
.body { display: flex; flex: 1; min-height: 0; }
aside { display: flex; flex: none; background: var(--chrome); }
/* The line is beside the editor, so that the handle does not look like a gap. */
aside :deep(.handle) { border-left: 0; border-right: 1px solid var(--line); }
.sidebar { flex: none; min-width: 0; }
main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.documents { position: relative; flex: 1; min-height: 0; }
.document { position: absolute; inset: 0; }
.away { visibility: hidden; }
.empty { padding: 24px; }
</style>
