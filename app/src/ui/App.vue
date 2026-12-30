<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import type { Platform } from '../platform/platform';
import Icon from './Icon.vue';
import ExportView from './convert/ExportView.vue';
import ImportView from './convert/ImportView.vue';
import ReadAgainView from './convert/ReadAgainView.vue';
import IntegrationView from './integration/IntegrationView.vue';
import PayloadView from './PayloadView.vue';
import SchemaView from './SchemaView.vue';
import SplitHandle from './SplitHandle.vue';
import { createSession, provideSession } from './session';
import ActivityBar from './shell/ActivityBar.vue';
import Explorer from './shell/Explorer.vue';
import Problems from './shell/Problems.vue';
import StatusBar from './shell/StatusBar.vue';
import TabBar from './shell/TabBar.vue';
import QuestionBar from './shell/QuestionBar.vue';
import ReadOnly from './shell/ReadOnly.vue';
import Welcome from './shell/Welcome.vue';
import WorkspaceView from './workspace/WorkspaceView.vue';

const { platform } = defineProps<{ platform: Platform }>();
const session = createSession(platform), { layout, docs, status, project, folder, question, told, nextUndo, nextRedo, unsaved } = session;
provideSession(session);

const dark = matchMedia('(prefers-color-scheme: dark)'), system = ref(dark.matches);
dark.addEventListener('change', () => { system.value = dark.matches; });
watchEffect(() => { document.documentElement.dataset.theme = layout.theme === 'system' ? (system.value ? 'dark' : 'light') : layout.theme; });
watchEffect(() => { const a = session.active.value; document.title = [a && session.titleOf(a), 'BTG Data Mapper'].filter(Boolean).join(' - '); });

onMounted(() => { if (session.startsWithExamples()) session.open('Opening the examples', platform.openExamples); });

// A document is built when it is first shown, and then stays in the page so that its scroll positions are kept.
const visited = ref(new Set<string>());
// Changing a file does not build its documents again.
watch([() => docs.active, folder], ([id], [, before]) => {
  if (folder.value !== before) visited.value = new Set();
  if (id) visited.value.add(id);
}, { immediate: true });
// A link in a document can lead to another one. The keyboard then goes on at the tab, unless the new document takes it.
watch(() => docs.active, async id => {
  if (!id || !document.activeElement?.closest('.document')) return;
  await nextTick();
  const now = document.activeElement;
  if (!now || now === document.body || now.closest('[inert]')) document.getElementById(`tab-${id}`)?.focus({ preventScroll: true });
});
const saving = () => { if (folder.value?.write && unsaved.value.length && !status.busy) session.saveAll(); };
/** The usual keys of every editor. In a text field, undo belongs to the text. */
function key(e: KeyboardEvent) {
  if (!project.value || e.altKey || !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase(), typing = (e.target as HTMLElement).matches?.('input:not([type="checkbox"], [type="radio"]), textarea');
  if (k === 's' && !e.shiftKey) {
    e.preventDefault();
    // A text that is still being typed becomes a change when its field is left.
    if (typing) { const field = e.target as HTMLElement; field.blur(); field.focus({ preventScroll: true }); }
    saving();
  }
  else if (typing || status.busy) return;
  else if (k === 'z' && !e.shiftKey) { e.preventDefault(); session.undo(); }
  else if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey)) { e.preventDefault(); session.redo(); }
}
// The browser asks before the page is left. Without a way to save, there is nothing that the question could help with.
const leaving = (e: BeforeUnloadEvent) => { if (folder.value?.write && unsaved.value.length) e.preventDefault(); };
onMounted(() => { addEventListener('keydown', key); addEventListener('beforeunload', leaving); });
onBeforeUnmount(() => { removeEventListener('keydown', key); removeEventListener('beforeunload', leaving); });

const views = { integration: IntegrationView, mapping: WorkspaceView, schema: SchemaView, payload: PayloadView, import: ImportView, compare: ImportView, connect: ImportView, again: ReadAgainView, export: ExportView };
</script>
<template>
  <div class="app">
    <header>
      <strong>BTG Data Mapper</strong>
      <template v-if="project">
        <span class="cut">{{ folder!.name }}</span>
        <button v-if="folder!.origin === 'folder'" :disabled="status.busy" @click="session.reload">Reload</button>
        <button :disabled="status.busy" @click="session.close">Close project</button>
        <span class="edit" role="group" aria-label="Changes">
          <button class="icon" :disabled="!nextUndo || status.busy" :aria-label="nextUndo ? `Undo ${nextUndo.step.label}` : 'Undo'" :title="nextUndo ? `Undo ${nextUndo.step.label} (Ctrl+Z)` : 'Nothing to undo'" @click="session.undo"><Icon name="undo" /></button>
          <button class="icon" :disabled="!nextRedo || status.busy" :aria-label="nextRedo ? `Redo ${nextRedo.step.label}` : 'Redo'" :title="nextRedo ? `Redo ${nextRedo.step.label} (Ctrl+Shift+Z)` : 'Nothing to redo'" @click="session.redo"><Icon name="redo" /></button>
          <button v-if="folder!.write" :disabled="!unsaved.length || status.busy" :title="unsaved.length ? `Save ${unsaved.join(', ')} (Ctrl+S)` : 'Everything is saved'" @click="saving">{{ unsaved.length > 1 ? `Save ${unsaved.length} files` : 'Save' }}</button>
        </span>
      </template>
      <label>Theme <select v-model="layout.theme"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    </header>
    <p v-if="status.problem" class="problem" role="alert">{{ status.problem }} <button class="icon" aria-label="Dismiss" @click="status.problem = ''"><Icon name="close" /></button></p>
    <QuestionBar v-if="question" :key="question.text" :question />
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
              <ReadOnly :doc="d" />
              <component :is="views[d.kind]" :doc="d" class="editor" />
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
    <p class="hidden" role="status">{{ told }}</p>
    <StatusBar />
  </div>
</template>
<style scoped>
.app { display: flex; flex-direction: column; height: 100%; }
header { display: flex; align-items: center; gap: 12px; height: var(--bar-height); flex: none; padding: 0 var(--edge); border-bottom: 1px solid var(--line); background: var(--chrome); white-space: nowrap; }
header > .cut { padding-left: 12px; border-left: 1px solid var(--line); }
header button, header label { color: var(--muted); }
header button:hover { color: var(--text); }
.edit { display: flex; align-items: center; gap: 2px; padding-left: 12px; border-left: 1px solid var(--line); }
header button:disabled { color: var(--disabled); }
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
.document { position: absolute; inset: 0; display: flex; flex-direction: column; }
.editor { flex: 1 1 0; min-height: 0; }
.away { visibility: hidden; }
.empty { padding: 24px; }
</style>
