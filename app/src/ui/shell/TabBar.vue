<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import Icon from '../Icon.vue';
import { useSession, type Doc } from '../session';
const session = useSession(), { docs } = session, bar = ref<HTMLElement>();
const current = () => bar.value?.querySelector<HTMLElement>('[aria-selected="true"]');
watch(() => docs.active, async () => { await nextTick(); current()?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });

const changed = (d: Doc) => session.pathsOf(d).some(p => session.unsaved.value.includes(p));
async function close(id: string) {
  session.closeDoc(id);
  await nextTick();
  current()?.focus();
}
async function key(e: KeyboardEvent, i: number) {
  const n = docs.tabs.length, next = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
  if (e.key === 'Delete') return close(docs.tabs[i].id);
  if (next === undefined) return;
  e.preventDefault();
  docs.active = docs.tabs[next].id;
  await nextTick();
  current()?.focus();
}
</script>
<template>
  <div class="tabs">
    <div ref="bar" role="tablist" aria-label="Open documents">
      <div
        v-for="(d, i) in docs.tabs" :id="`tab-${d.id}`" :key="d.id" role="tab" :tabindex="d.id === docs.active ? 0 : -1" :aria-selected="d.id === docs.active" aria-keyshortcuts="Delete"
        :aria-controls="d.id === docs.active ? `panel-${d.id}` : undefined" :title="d.path" @click="docs.active = d.id" @auxclick.middle="close(d.id)" @keydown="key($event, i)"
      >
        <Icon :name="d.kind === 'compare' ? 'payload' : d.kind === 'connect' || d.kind === 'again' ? 'import' : d.kind" /><span class="cut">{{ session.titleOf(d) }}</span><span v-if="changed(d)" class="changed" title="Not saved"><span class="hidden">, not saved</span></span>
        <span class="close" aria-hidden="true" title="Close (Delete)" @click.stop="close(d.id)"><Icon name="close" /></span>
      </div>
    </div>
    <button class="icon" :disabled="!docs.active" aria-label="Close this document" title="Close this document" @click="close(docs.active!)"><Icon name="close" /></button>
  </div>
</template>
<style scoped>
.tabs { display: flex; align-items: center; height: var(--bar-height); flex: none; background: var(--chrome); border-bottom: 1px solid var(--line); padding-right: 4px; }
[role='tablist'] { display: flex; flex: 1; min-width: 0; height: 100%; overflow: auto hidden; scrollbar-width: none; }
[role='tab'] { display: flex; align-items: center; gap: 6px; padding: 0 4px 0 10px; max-width: 240px; flex: none; border-right: 1px solid var(--line); cursor: default; color: var(--muted); }
[role='tab']:hover { background: var(--hover); }
[role='tab'][aria-selected='true'] { background: var(--bg); color: var(--text); font-weight: var(--medium); box-shadow: inset 0 2px var(--accent), 0 1px var(--bg); }
[aria-selected='true'] > svg { color: var(--accent); }
.changed { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: none; }
.close { display: inline-flex; padding: 4px; border-radius: var(--radius); }
.close:hover { background: var(--active); }
svg { flex: none; }
</style>
