<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { columns, firstExpanded, type Column } from '../../domain/workspace';
import type { TreeNode } from '../../domain/tree';
import { useSession, type Doc } from '../session';
import SplitHandle from '../SplitHandle.vue';
import LayerColumn from './LayerColumn.vue';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), view = session.view(doc.id), box = ref<HTMLElement>();
const WIDTH = 300, MIN = 220;

const workspace = computed(() => session.workspaceOf(doc) ?? { layers: [] });
const shown = computed(() => columns(workspace.value, view.opened, view.hidden));
watch(shown, list => { for (const c of list) view.expanded[c.id] ??= firstExpanded(c.roots); }, { immediate: true });

const heading = computed(() => {
  const m = session.mappingOf(doc);
  return m ? { kind: 'Mapping definition', version: m.doc.version, about: m.mapping.description } : { kind: 'Integration', version: session.unitOf(doc)?.integration?.doc.version, about: session.unitOf(doc)?.integration?.doc.description };
});
const select = (c: Column, n: TreeNode) => { view.selected = { column: c.id, key: n.key }; };
async function toggle(key: string) {
  const open = !view.opened.includes(key), layer = shown.value.find(c => c.view === key)?.layer;
  view.opened = open ? [...view.opened, key] : view.opened.filter(k => k !== key);
  // Focus would be lost with a closed column, so it goes to the layer that the column came from.
  await nextTick();
  const column = [...box.value!.querySelectorAll<HTMLElement>('[data-column]')].find(e => e.dataset.column === (open ? `view:${key}` : layer));
  if (open) column?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  else if (document.activeElement === document.body) (column ?? box.value!).querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
}
const toggleLayer = (id: string) => { view.hidden = view.hidden.includes(id) ? view.hidden.filter(x => x !== id) : [...view.hidden, id]; };
</script>
<template>
  <div class="workspace">
    <div class="bar">
      <h1 class="cut">{{ session.titleOf(doc) }}</h1>
      <span class="muted">{{ heading.kind }} {{ heading.version }}</span>
      <span class="muted cut about" :title="heading.about">{{ heading.about }}</span>
      <details @keydown.esc="($event.currentTarget as HTMLDetailsElement).open = false">
        <summary>Layers<template v-if="view.hidden.length"> ({{ view.hidden.length }} hidden)</template></summary>
        <fieldset>
          <legend class="hidden">Visible layers</legend>
          <label v-for="l in workspace.layers" :key="l.id"><input type="checkbox" :checked="!view.hidden.includes(l.id)" @change="toggleLayer(l.id)" /> {{ l.title }} <span class="muted">{{ l.contexts[0]?.title }}</span></label>
        </fieldset>
      </details>
    </div>
    <div ref="box" class="columns">
      <template v-for="c in shown" :key="c.id">
        <div class="column" :data-column="c.id" :style="{ width: `${view.widths[c.id] ?? WIDTH}px` }">
          <LayerColumn v-model:expanded="view.expanded[c.id]" :column="c" :opened="view.opened" :selected="view.selected?.column === c.id ? view.selected.key : undefined" @select="select(c, $event)" @toggle="toggle" />
        </div>
        <div class="gutter"><SplitHandle :model-value="view.widths[c.id] ?? WIDTH" :label="`Width of ${c.title}${c.subtitle ? `, ${c.subtitle}` : ''}`" :min="MIN" @update:model-value="view.widths[c.id] = $event" /></div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.workspace { display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; align-items: center; gap: 10px; padding: 0 10px; height: 34px; flex: none; border-bottom: 1px solid var(--line); }
.bar > * { white-space: nowrap; }
.about { flex: 1; }
details { position: relative; }
summary { cursor: pointer; padding: 3px 6px; border-radius: 4px; }
summary:hover { background: var(--hover); }
fieldset { position: absolute; right: 0; top: 100%; z-index: 5; display: grid; gap: 2px; margin: 4px 0 0; padding: 8px 12px; background: var(--raised); border: 1px solid var(--control); border-radius: 6px; box-shadow: 0 4px 16px #0003; }
label { display: flex; align-items: center; gap: 6px; min-height: 26px; }
.columns { display: flex; flex: 1; min-height: 0; overflow: auto hidden; background: var(--panel); }
.column { flex: none; height: 100%; }
.gutter { flex: none; width: 48px; display: flex; }
</style>
