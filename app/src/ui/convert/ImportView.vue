<script setup lang="ts">
// A schema from another format becomes a UDM file. Nothing is added to the project before the architect has seen what it
// will be, and what is changed or lost on the way.
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { importedSchema, pathName, usedIds } from '../../domain/create';
import type { ImportAnswer } from '../../domain/convert/convert';
import { isBlocked, type Note } from '../../domain/convert/report';
import { checkFiles, type SourceFile } from '../../domain/convert/sources';
import { fileName } from '../../domain/project';
import { SchemaModel } from '../../domain/schema';
import type { TreeNode } from '../../domain/tree';
import { useSession, type Doc } from '../session';
import TreePanel from '../tree/TreePanel.vue';
import ConversionReport from './ConversionReport.vue';
import { useWork } from './work';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), { platform } = session, first = useTemplateRef('first'), tree = useTemplateRef('tree');
const files = shallowRef<SourceFile[]>([]), main = ref(''), chosen = shallowRef<string[]>(), filter = ref(''), seen = ref(false), wrong = ref(''), refused = ref('');
const name = ref(''), ownPath = ref<string>(), path = computed({ get: () => ownPath.value ?? `schemas/${pathName(name.value) || 'schema'}.udm.json`, set: v => { ownPath.value = v; } });
const work = useWork<ImportAnswer>(first), { answer, busy, problem } = work;
onMounted(() => first.value?.focus());

async function choose(folder: boolean, more = false) {
  const list = await platform.chooseSchemas(folder);
  if (!list) return;
  wrong.value = '';
  const before = more ? files.value : [], twice = list.find(f => before.some(b => b.path === f.path));
  if (!list.length) { wrong.value = 'There are no schema files in this folder'; return; }
  if (twice) { wrong.value = `${twice.path} is there already. Files with the same name can only be told apart when their folder is chosen.`; return; }
  try {
    checkFiles([...before.map(f => ({ path: f.path, size: f.bytes.length })), ...list]);
    const read = await Promise.all(list.map(async f => ({ path: f.path, loose: f.loose, bytes: await f.bytes() })));
    if (!more) { chosen.value = undefined; ownPath.value = undefined; main.value = read.length === 1 ? read[0].path : ''; answer.value = undefined; }
    files.value = [...before, ...read];
  } catch (e) { wrong.value = (e as Error).message; }
}
watch(main, m => { chosen.value = undefined; name.value = fileName(m).replace(/(\.schema)?\.[^.]*$/, ''); });
function run(wait = 0) {
  refused.value = '';
  if (!main.value) return void work.clear();
  work.start(() => platform.convert.importSchema({ files: files.value, main: main.value, chosen: chosen.value, used: [...usedIds(session.project.value!)] }), wait);
}
watch([files, main], () => run());
watch(chosen, c => { if (c) run(200); });

const SHOWN = 300, choices = computed(() => answer.value?.choices ?? []), matching = computed(() => choices.value.filter(c => c.label.toLowerCase().includes(filter.value.trim().toLowerCase())));
const taken = computed(() => new Set(chosen.value ?? choices.value.map(c => c.key)));
const toggle = (key: string) => { chosen.value = choices.value.map(c => c.key).filter(k => taken.value.has(k) !== (k === key)); };
const missing = computed(() => answer.value?.needs.filter(n => !n.found) ?? []);

// ---- the result, in the tree of the Schema Editor ----
const model = computed(() => { const definitions = answer.value?.conversion.result; return definitions && new SchemaModel({ id: 'preview', version: '', definitions }); });
const roots = computed(() => model.value?.structure() ?? []), expanded = ref<string[]>([]), selected = ref<string>();
watch(roots, r => { if (!expanded.value.some(k => r.some(n => n.key === k))) expanded.value = r.length === 1 ? [r[0].key] : []; selected.value = undefined; });
const marks = computed(() => {
  const all = new Map<string, Set<string>>();
  for (const n of answer.value?.conversion.notes ?? []) if (n.udm) { const id = n.udm.element ?? n.udm.definition; all.set(id, (all.get(id) ?? new Set()).add(n.outcome)); }
  return all;
});
/** A field also has the marks of the definitions behind it that have no row of their own. */
const marksOf = (node: TreeNode) => { const item = model.value?.item(node.key); return item ? [...new Set([item.element?.id ?? item.definition.id, ...item.types.map(d => d.id)].flatMap(id => [...marks.value.get(id) ?? []]))].sort() : []; };
const info = (node: TreeNode) => ({ notes: marksOf(node) });
async function go(n: Note) {
  const key = model.value?.find(n.udm!.element ?? n.udm!.definition);
  if (!key) return;
  selected.value = key;
  await tree.value?.reveal(key, key.split('/').slice(1).map((_, i) => key.split('/').slice(0, i + 1).join('/')));
}

// ---- adding it to the project ----
/** Why it cannot be imported yet. It is beside the button. */
const reason = computed(() => {
  const a = answer.value;
  return !a || busy.value ? 'Not read yet' : isBlocked(a.conversion) ? 'It cannot be imported: see what is blocking' : a.conversion.notes.some(n => n.significant) && !seen.value ? 'Confirm the differences first' : '';
});
async function submit() {
  const a = answer.value;
  if (reason.value || !a?.conversion.result) return;
  const bytes = new Map(files.value.map(f => [f.path, f.bytes]));
  const c = importedSchema(session.project.value!, { name: name.value, file: path.value.trim(), format: a.format!.id, definitions: a.conversion.result, originals: a.originals.map(o => ({ path: o.path, bytes: bytes.get(o.file)! })) });
  refused.value = 'refused' in c ? c.refused : '';
  if (!('refused' in c) && await session.create('schema', c.edit)) { session.closeDoc(doc.id); await nextTick(); document.getElementById(`tab-${session.docs.active}`)?.focus(); }
}
</script>
<template>
  <div class="convert">
    <div class="bar"><h1 class="cut">{{ main ? `Import: ${fileName(main)}` : 'Import schema' }}</h1><span v-if="answer?.format" class="muted">{{ answer.format.label }}, only objects and simple types for now</span></div>
    <section class="files" aria-label="Files">
      <p v-if="!files.length">Choose a schema file and the files that it refers to, or the folder that contains them. Nothing is uploaded or downloaded.</p>
      <div class="line">
        <button ref="first" class="bordered" @click="choose(false)">{{ files.length ? 'Other files' : 'Choose files' }}</button>
        <button class="bordered" @click="choose(true)">{{ files.length ? 'Other folder' : 'Choose a folder' }}</button>
        <template v-if="files.length > 1"><label for="import-main">Main file</label><select id="import-main" v-model="main"><option value="" disabled>Choose the main file</option><option v-for="f in files" :key="f.path">{{ f.path }}</option></select></template>
        <span v-if="busy" class="muted" role="status">Reading…</span><button v-if="busy" class="bordered" @click="work.cancel()">Stop</button>
      </div>
      <p v-if="wrong" class="wrong" role="alert">{{ wrong }}</p>
      <p v-if="problem" role="alert"><span class="wrong">{{ problem }}</span> <button class="bordered" @click="run()">Try again</button></p>
      <template v-if="missing.length">
        <ul aria-label="Missing files"><li v-for="n in missing.slice(0, 20)" :key="n.from + n.reference"><strong>{{ n.reference }}</strong> is needed by {{ n.from }} and not there</li><li v-if="missing.length > 20">and {{ missing.length - 20 }} more</li></ul>
        <button class="bordered" @click="choose(false, true)">Add files</button>
      </template>
      <p v-if="answer?.unused.length && files.length <= 20" class="muted">Not used, and not kept: {{ answer.unused.join(', ') }}</p>
    </section>
    <template v-if="answer">
      <div class="area">
        <section class="choices" aria-label="Take over">
          <h2>Take over</h2>
          <div class="line"><input v-model="filter" type="search" placeholder="Filter" aria-label="Filter what to take over" /><button class="bordered" @click="chosen = choices.map(c => c.key)">All</button><button class="bordered" @click="chosen = []">None</button></div>
          <ul>
            <li v-for="c in matching.slice(0, SHOWN)" :key="c.key"><label><input type="checkbox" :checked="taken.has(c.key)" @change="toggle(c.key)" /><span class="cut" :title="c.label">{{ c.label }}</span></label></li>
            <li v-if="matching.length > SHOWN" class="muted">and {{ matching.length - SHOWN }} more. Use the filter to find them.</li>
          </ul>
        </section>
        <div class="preview">
          <TreePanel v-if="roots.length" ref="tree" v-model:expanded="expanded" :roots label="Result" :selected :info @select="selected = $event.key">
            <template #action="{ node }"><span v-for="m in marksOf(node)" :key="m" class="mark" :data-mark="m" aria-hidden="true" /></template>
          </TreePanel>
          <p v-else class="muted none">There is no result to show</p>
        </div>
      </div>
      <ConversionReport v-model:seen="seen" :conversion="answer.conversion" :linked="n => Boolean(n.udm && model)" @go="go" />
      <form class="foot" @submit.prevent="submit">
        <label for="import-name">Name</label><input id="import-name" v-model="name" type="text" autocomplete="off" spellcheck="false" />
        <label for="import-path">New file</label><input id="import-path" v-model="path" class="path" type="text" autocomplete="off" spellcheck="false" />
        <button class="bordered" type="submit" :disabled="Boolean(reason)" :aria-describedby="reason ? 'import-reason' : undefined">Import</button>
        <button class="bordered" type="button" @click="session.closeDoc(doc.id)">Cancel</button>
        <span v-if="reason" id="import-reason" class="muted">{{ reason }}</span>
        <p v-if="refused" class="wrong" role="alert">{{ refused }}</p>
        <p class="muted note">{{ answer.originals.length === 1 ? 'The original is' : `The ${answer.originals.length} originals are` }} kept unchanged beside the new file, and stay the authority for everything in the report. The files are written when you save.</p>
      </form>
    </template>
  </div>
</template>
<style scoped>
@import './convert.css';
.files { display: grid; gap: 6px; justify-items: start; padding: 8px var(--edge); border-bottom: 1px solid var(--line); max-height: 30%; overflow: auto; flex: none; }
.files ul { list-style: none; }
.choices { display: flex; flex-direction: column; gap: 6px; width: 260px; flex: none; padding: 8px 0 0 var(--edge); border-right: 1px solid var(--line); }
.choices .line { padding-right: var(--edge); flex-wrap: nowrap; }
.choices input[type='search'] { flex: 1; min-width: 0; }
.choices ul { overflow: auto; flex: 1; min-height: 0; list-style: none; padding-bottom: 6px; }
.choices label { display: flex; align-items: center; gap: 6px; min-height: var(--control-height); }
.preview { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.none { padding: var(--edge); }
/* Drawn by the style, because the row says the same in words. */
.mark::before { content: attr(data-mark); }
.mark { font-size: var(--text-small); color: var(--warning); padding-left: 8px; }
.path { width: min(420px, 40vw); }
.note { flex-basis: 100%; font-size: var(--text-small); }
</style>
