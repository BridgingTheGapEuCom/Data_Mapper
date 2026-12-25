<script setup lang="ts">
// A schema in another format, as a copy for somebody else. The project does not change.
import { computed, ref, useTemplateRef, onMounted, watch } from 'vue';
import { pathName } from '../../domain/create';
import { adapters as all } from '../../domain/convert/convert';
import { namespaceOf } from '../../domain/convert/xsd';
import type { FormatId } from '../../domain/convert/adapter';
import { isBlocked, type Conversion } from '../../domain/convert/report';
import { fileName, originalsOf } from '../../domain/project';
import { useSession, type Doc } from '../session';
import ConversionReport from './ConversionReport.vue';
import { useWork } from './work';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), { platform } = session, first = useTemplateRef('first');
const schema = computed(() => session.project.value?.schemas.find(s => s.path === doc.path)), named = computed(() => schema.value?.doc.definitions.filter(d => d.name) ?? []);
// JSON Schema is the first one, because it needs no other decision.
const adapters = all.toReversed();
const original = computed(() => schema.value && originalsOf(schema.value)[0]);
const format = ref<FormatId>(adapters[0].id), start = ref(''), seen = ref(false), yaml = ref(false);
const namespace = ref(schema.value?.doc.source?.format === 'xsd' ? namespaceOf(session.project.value?.files.get(original.value ?? '')?.text ?? '') : '');
const work = useWork<Conversion<string>>(first), { answer, busy, problem } = work;
onMounted(() => first.value?.focus());
watch(named, all => { if (!all.some(d => d.id === start.value)) start.value = ''; });
const away = computed(() => session.active.value?.id !== doc.id);
let made = '';
function run() { const s = schema.value; if (s) work.start(() => platform.convert.exportSchema({ format: format.value, doc: s.doc, start: start.value || undefined, namespace: namespace.value, yaml: yaml.value })); }
// Only while it is in front, and only when something is different. The text decides, because every change reads the project again.
watch([() => session.project.value?.files.get(doc.path)?.text, format, start, namespace, yaml, away], () => {
  const now = [session.project.value?.files.get(doc.path)?.text, format.value, start.value, format.value === 'xsd' && namespace.value, format.value === 'openapi' && yaml.value].join('\n');
  if (away.value || now === made) return;
  made = now;
  run();
}, { immediate: true });

const LINES = 5000, text = computed(() => answer.value?.result);
const shown = computed(() => { const all = text.value?.split('\n') ?? []; return { text: all.length > LINES ? all.slice(0, LINES).join('\n') : text.value, more: Math.max(0, all.length - LINES) }; });
const reason = computed(() => !answer.value || busy.value ? 'Not ready yet' : isBlocked(answer.value) ? 'It cannot be exported: see what is blocking' : answer.value.notes.some(n => n.significant) && !seen.value ? 'Confirm the differences first' : '');
const target = computed(() => { const d = schema.value?.doc; return d && `${pathName(d.name ?? '') || 'schema'}-${d.version}.generated.${format.value === 'openapi' && yaml.value ? 'openapi.yaml' : adapters.find(a => a.id === format.value)!.ending}`; });
function save() {
  if (reason.value || text.value === undefined) return;
  platform.download(target.value!, text.value);
  session.told.value = `${target.value} was given to the browser as a download`;
}
</script>
<template>
  <div class="convert">
    <div class="bar">
      <h1 class="cut">{{ session.titleOf(doc) }}</h1><span class="muted">Schema {{ schema?.doc.version }}</span>
    </div>
    <section class="options" aria-label="What to export">
      <div class="line">
        <label for="export-format">Format</label><select id="export-format" ref="first" v-model="format"><option v-for="a in adapters" :key="a.id" :value="a.id">{{ a.label }}</option></select>
        <label for="export-start">Start with</label><select id="export-start" v-model="start"><option value="">All definitions</option><option v-for="d in named" :key="d.id" :value="d.id">{{ d.name }}</option></select>
        <template v-if="format === 'openapi'"><label for="export-yaml">Written as</label><select id="export-yaml" v-model="yaml"><option :value="false">JSON</option><option :value="true">YAML</option></select></template>
        <span v-if="format === 'xsd'" class="pair"><label for="export-namespace">Namespace</label><input id="export-namespace" v-model="namespace" type="text" spellcheck="false" autocomplete="off" aria-describedby="export-about"></span>
        <span v-if="busy" class="muted" role="status">Converting…</span><button v-if="busy" class="bordered" @click="work.cancel()">Stop</button>
      </div>
      <p v-if="format === 'xsd'" id="export-about">All elements get this one namespace. Without one, they have none.</p>
      <p v-if="format === 'openapi'">The file has only the schemas. It describes no interface.</p>
      <p v-if="original">This schema was imported from {{ fileName(original) }}. That file stays the authority. The export does not contain what the import lost.</p>
      <p v-if="problem" role="alert"><span class="wrong">{{ problem }}</span> <button class="bordered" @click="run">Try again</button></p>
    </section>
    <template v-if="answer">
      <div class="area text">
        <pre v-if="text !== undefined" tabindex="0" role="region" aria-label="Exported schema">{{ shown.text }}</pre>
        <p v-else class="muted none">There is no result to show</p>
        <p v-if="shown.more" class="muted more">{{ shown.more.toLocaleString('en') }} more lines are not shown. The saved file is complete.</p>
      </div>
      <ConversionReport v-model:seen="seen" :conversion="answer" :linked="n => Boolean(n.udm)" @go="session.openDefinition(doc.path, $event.udm!.element ?? $event.udm!.definition)" />
      <div class="foot">
        <button class="bordered" :disabled="Boolean(reason)" :aria-describedby="reason ? 'export-reason' : undefined" @click="save">Save a copy</button>
        <span v-if="reason" id="export-reason" class="muted">{{ reason }}</span><span v-else class="muted">{{ target }}. The project does not change.</span>
      </div>
    </template>
  </div>
</template>
<style scoped>
@import './convert.css';
.options { display: grid; gap: 6px; padding: 8px var(--edge); border-bottom: 1px solid var(--line); flex: none; }
.pair { display: flex; align-items: center; gap: 8px; }
.pair input { width: 320px; min-width: 0; }
.text { flex-direction: column; }
pre { flex: 1; min-height: 0; margin: 0; padding: 10px 14px; overflow: auto; font: var(--text-small)/1.5 var(--code); }
.none, .more { padding: var(--edge); }
</style>
