<script setup lang="ts">
import { computed, nextTick, reactive, ref, useTemplateRef, watch } from 'vue';
import { newMapping } from '../../domain/create';
import { fileName, folderOf, mappingsOf } from '../../domain/project';
import type { TreeNode } from '../../domain/tree';
import { docId, useSession, type Kind } from '../session';
import { definitionOptions, fileOptions, inputName, typedOf } from '../integration/options';
import NewMapping, { type MappingForm } from '../properties/NewMapping.vue';
import TreePanel from '../tree/TreePanel.vue';
import NewIntegration from './NewIntegration.vue';
import NewSchema from './NewSchema.vue';

const session = useSession();
const titles: Record<Kind, string> = { integration: 'Integrations', mapping: 'Mappings', schema: 'Schemas', payload: 'Example payloads' };
const kind = computed(() => session.layout.sidebar.list);
const endings: Record<Kind, RegExp | undefined> = { integration: /(^|\/)integration\.json$/, mapping: /\.bmdl\.json$/, schema: /\.udm\.json$/, payload: undefined };

const roots = computed((): TreeNode[] => {
  const p = session.project.value;
  if (!p) return [];
  const file = (label: string, path: string, detail?: string, mapping?: string, k = kind.value): TreeNode => ({ key: docId(k, path, mapping), kind: 'file', label, detail, notes: [path] });
  const grouped = (items: { group: string; name: string; node: TreeNode }[]): TreeNode[] => [...Map.groupBy(items, i => i.group)].map(([group, list]) => ({ key: `folder:${group}`, kind: 'group', label: list[0].name, detail: group, children: () => list.map(i => i.node) }));
  // A folder that is only called "schemas" says nothing; the one around it does.
  const place = (folder: string) => folder.split('/').filter(s => s !== 'schemas').at(-1) || 'Project folder';
  const broken = p.broken.filter(f => endings[kind.value]?.test(f)).map(f => file(fileName(f), f, 'not valid', undefined, 'payload'));
  const units = p.units;
  if (kind.value === 'integration') return [...units.flatMap(u => u.integration ? [file(u.integration.doc.name ?? u.integration.doc.id, u.integration.path, u.integration.doc.version)] : []), ...broken];
  if (kind.value === 'mapping') {
    // An integration and another one can list the same mapping file; it is shown once.
    const all = new Map(units.flatMap(mappingsOf).map(m => [`${m.path}#${m.mapping.id}`, m]));
    return [...grouped([...all.values()].map(m => ({ group: m.path, name: m.doc.name ?? fileName(m.path), node: file(m.mapping.name ?? m.mapping.id, m.path, m.doc.version, m.mapping.id) }))), ...broken];
  }
  if (kind.value === 'schema') return [...grouped(p.schemas.map(s => ({ group: folderOf(s.path), name: place(folderOf(s.path)), node: file(s.doc.name ?? s.doc.id, s.path, s.doc.version) }))), ...broken];
  return p.payloads.map(f => file(fileName(f), f, folderOf(f)));
});
const groups = () => roots.value.filter(r => r.children).map(r => r.key);
const expanded = reactive<Partial<Record<Kind, string[]>>>({});
const open = computed({ get: () => expanded[kind.value] ?? groups(), set: v => { expanded[kind.value] = v; } });

// ---- something new ----
const news: Partial<Record<Kind, string>> = { integration: 'New integration', mapping: 'New mapping', schema: 'New schema' };
/** New files are put beside the integration that is in front. */
const folder = computed(() => { const d = session.active.value; return d?.kind === 'integration' ? folderOf(d.path) : ''; });
const adding = ref(false), addButton = useTemplateRef('addButton');
watch(kind, () => { adding.value = false; });
async function cancel() { adding.value = false; await nextTick(); addButton.value?.focus(); }
const definitions = computed(() => definitionOptions(session.project.value?.schemas ?? [])), mappingFiles = computed(() => [...new Set(session.project.value?.units.flatMap(u => u.mappingFiles))]);
const suggest = (value: string) => inputName(definitions.value.find(o => o.value === value)?.label);
async function addMapping(form: MappingForm): Promise<string | undefined> {
  const c = newMapping(session.project.value!, { name: form.name, file: form.file, output: typedOf(form.output), inputs: form.inputs.map(i => ({ name: i.name, type: typedOf(i.value) })) });
  if ('refused' in c) return c.refused;
  if (await session.create('mapping', c.edit)) adding.value = false;
  return undefined;
}

function choose(node: TreeNode) {
  if (node.kind === 'group') return void (open.value = open.value.includes(node.key) ? open.value.filter(k => k !== node.key) : [...open.value, node.key]);
  const [k, path, mapping] = node.key.split(':');
  session.openDoc(k as Kind, path, mapping);
}
</script>
<template>
  <section id="sidebar" class="explorer" :aria-label="titles[kind]">
    <NewIntegration v-if="adding && kind === 'integration'" @done="adding = false" @cancel="cancel" />
    <NewMapping v-else-if="adding && kind === 'mapping'" :folder :files="fileOptions(mappingFiles)" :sources="definitions" :targets="definitions" :suggest :add="addMapping" @cancel="cancel" />
    <NewSchema v-else-if="adding && kind === 'schema'" :folder @done="adding = false" @cancel="cancel" />
    <h2 v-show="!adding">{{ titles[kind] }}<button v-if="news[kind]" ref="addButton" class="bordered" @click="adding = true">{{ news[kind] }}</button><button v-if="kind === 'schema'" class="bordered" title="Make a schema from a file in another format" @click="session.openDoc('import', '')">Import</button></h2>
    <TreePanel v-show="!adding" :key="kind" v-model:expanded="open" :roots :label="titles[kind]" noun="files" :selected="session.docs.active" @select="choose" />
  </section>
</template>
<style scoped>
.explorer { display: flex; flex-direction: column; height: 100%; background: var(--chrome); }
.explorer h2 button { font-weight: normal; }
.explorer h2 button:first-of-type { margin-left: auto; }
.explorer > h2 { display: flex; align-items: center; justify-content: space-between; gap: 8px; height: var(--bar-height); padding: 0 var(--edge); flex: none; }
</style>
