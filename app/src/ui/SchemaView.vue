<script setup lang="ts">
import { computed } from 'vue';
import { Schemas } from '../domain/project';
import { fields, shape, type TreeNode } from '../domain/tree';
import { useSession, type Doc } from './session';
import TreePanel from './tree/TreePanel.vue';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), view = session.view(doc.id);
const schema = computed(() => session.project.value?.schemas.find(s => s.path === doc.path)?.doc);
// Definitions without a name are shown where they are used.
const roots = computed((): TreeNode[] => {
  if (!schema.value) return [];
  const schemas = Schemas.of(schema.value);
  return schema.value.definitions.filter(d => d.name).map(d => {
    const s = shape(d.type, schemas);
    return { key: d.id, kind: 'definition', label: d.name!, detail: s.label, inside: [d.id], ...s.object?.elements.length && { children: () => fields(d.type, schemas, d.id, [], [d.id]) } };
  });
});
view.expanded.schema ??= roots.value.length === 1 ? [roots.value[0].key] : [];
</script>
<template>
  <div class="schema">
    <div class="bar"><h1 class="cut">{{ session.titleOf(doc) }}</h1><span class="muted">Schema {{ schema?.version }}</span></div>
    <TreePanel v-model:expanded="view.expanded.schema" class="tree-area" :roots :label="session.titleOf(doc)" :selected="view.selected && 'key' in view.selected ? view.selected.key : undefined" @select="view.selected = { column: 'schema', key: $event.key }" />
  </div>
</template>
<style scoped>
.schema { display: flex; flex-direction: column; height: 100%; }
.bar { display: flex; align-items: center; gap: 10px; padding: 0 var(--edge); height: var(--bar-height); flex: none; border-bottom: 1px solid var(--line); }
.tree-area { max-width: 720px; width: 100%; border-right: 1px solid var(--line); }
</style>
