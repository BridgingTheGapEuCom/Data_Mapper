<script setup lang="ts">
// A schema as a copy for somebody else: its original, or a new file in any format. The project does not change. One of
// the two never takes the place of the other: what is not possible is said.
import { computed, ref, useTemplateRef, onMounted, watch } from 'vue';
import { readable } from '../../domain/convert/bytes';
import { zip } from '../../domain/convert/zip';
import { pathName } from '../../domain/create';
import { adapters as all } from '../../domain/convert/convert';
import { namespaceOf } from '../../domain/convert/xsd';
import type { FormatId } from '../../domain/convert/adapter';
import { isBlocked, type Conversion } from '../../domain/convert/report';
import { fileName, folderOf, linksOf, originalsOf } from '../../domain/project';
import { useSession, type Doc } from '../session';
import Icon from '../Icon.vue';
import ConversionReport from './ConversionReport.vue';
import { changesText, useOriginal } from './original';
import { useWork } from './work';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), { platform } = session, first = useTemplateRef('first'), chosen = useTemplateRef('chosen');
const schema = computed(() => session.project.value?.schemas.find(s => s.path === doc.path)), named = computed(() => schema.value?.doc.definitions.filter(d => d.name) ?? []);
// JSON Schema is the first one, because it needs no other decision.
const adapters = all.toReversed();
const original = computed(() => schema.value && originalsOf(schema.value)[0]);
const format = ref<FormatId>(adapters[0].id), start = ref(''), seen = ref(false), yaml = ref(false);
const namespace = ref(schema.value?.doc.source?.format === 'xsd' ? namespaceOf(session.project.value?.files.get(original.value ?? '')?.text ?? '') : '');
/** The original with the changes of UDM, or a file that is made only from UDM. */
const originals = computed(() => schema.value ? originalsOf(schema.value) : []), way = ref<'original' | 'other'>(originals.value.length && linksOf(schema.value!) ? 'original' : 'other'), updating = computed(() => way.value === 'original' && originals.value.length > 0);
const work = useWork<Conversion<string>>(first), { answer, busy, problem } = work;
onMounted(() => (updating.value ? chosen.value : first.value)?.focus());
watch(named, all => { if (!all.some(d => d.id === start.value)) start.value = ''; });
const away = computed(() => session.active.value?.id !== doc.id);
let made = '';
function run() { const s = schema.value; if (s) work.start(() => platform.convert.exportSchema({ format: format.value, doc: s.doc, start: start.value || undefined, namespace: namespace.value, yaml: yaml.value })); }
// Only while it is in front, and only when something is different. The text decides, because every change reads the project again.
watch([() => session.project.value?.files.get(doc.path)?.text, format, start, namespace, yaml, away, updating], () => {
  const now = [session.project.value?.files.get(doc.path)?.text, format.value, start.value, format.value === 'xsd' && namespace.value, format.value === 'openapi' && yaml.value].join('\n');
  if (away.value || updating.value || now === made) return;
  made = now;
  run();
}, { immediate: true });

const LINES = 5000, text = computed(() => answer.value?.result);
const shown = computed(() => { const all = text.value?.split('\n') ?? []; return { text: all.length > LINES ? all.slice(0, LINES).join('\n') : text.value, more: Math.max(0, all.length - LINES) }; });
// ---- the original ----
const link = useOriginal(session, () => updating.value && !away.value ? doc.path : undefined), shownFile = ref(0);
/** The files with their places relative to each other, so that the references between them work. */
const files = computed(() => {
  if (link.value.state !== 'connected') return [];
  const all = link.value.files.map(f => ({ ...f, way: folderOf(f.path).split('/') })), same = all.map(f => f.way).reduce((a, b) => { const n = a.findIndex((s, i) => s !== b[i]); return n < 0 ? a : a.slice(0, n); });
  return all.map(f => ({ path: f.path.split('/').slice(same.length).join('/'), bytes: f.bytes }));
});
/** What would have to be written into the original. What only UDM has does not. */
const waiting = computed(() => link.value.state === 'connected' ? link.value.changes.filter(c => !c.own) : []), onlyUdm = computed(() => link.value.state === 'connected' ? link.value.changes.length - waiting.value.length : 0);
const ready = computed(() => link.value.state === 'connected' && !waiting.value.length);
const file = computed(() => { const f = files.value[shownFile.value] ?? files.value[0], all = f ? readable(f.bytes).split('\n') : []; return f && { text: all.slice(0, LINES).join('\n'), more: Math.max(0, all.length - LINES) }; });
const why = computed(() => link.value.state === 'reading' ? 'Not ready yet' : link.value.state === 'apart' ? 'It is not connected with its original' : waiting.value.length ? 'Writing changes into the original is not possible yet' : '');
const originalLabel = computed(() => { const of = adapters.find(a => a.id === schema.value?.doc.source?.format)?.label ?? 'original', n = originals.value.length; return `Updated original: ${of}, ${n} ${n === 1 ? 'file' : 'files'}`; });
const originalTarget = computed(() => { const d = schema.value?.doc; return files.value.length === 1 ? files.value[0].path : `${pathName(d?.name ?? '') || 'schema'}-${d?.version}.zip`; });
function saveOriginal() {
  if (why.value) return;
  platform.download(originalTarget.value, files.value.length === 1 ? files.value[0].bytes : zip(files.value));
  session.told.value = `${originalTarget.value} was given to the browser as a download`;
}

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
      <fieldset v-if="originals.length" class="ways">
        <legend class="hidden">What to export</legend>
        <label><input ref="chosen" v-model="way" type="radio" :name="`way-${doc.id}`" value="original" /> {{ originalLabel }}</label>
        <label><input v-model="way" type="radio" :name="`way-${doc.id}`" value="other" /> Another format</label>
      </fieldset>
      <template v-if="updating">
        <div v-if="files.length > 1 && ready" class="line"><label for="export-file">Show</label><select id="export-file" v-model.number="shownFile"><option v-for="(f, i) in files" :key="f.path" :value="i">{{ f.path }}</option></select></div>
        <p>All of the original, with everything that UDM cannot say.</p>
      </template>
      <template v-else>
      <div class="line">
        <label for="export-format">Format</label><select id="export-format" ref="first" v-model="format"><option v-for="a in adapters" :key="a.id" :value="a.id">{{ a.label }}{{ originals.length && a.id === schema?.doc.source?.format ? ', made new from UDM' : '' }}</option></select>
        <label for="export-start">Start with</label><select id="export-start" v-model="start"><option value="">All definitions</option><option v-for="d in named" :key="d.id" :value="d.id">{{ d.name }}</option></select>
        <template v-if="format === 'openapi'"><label for="export-yaml">Written as</label><select id="export-yaml" v-model="yaml"><option :value="false">JSON</option><option :value="true">YAML</option></select></template>
        <span v-if="format === 'xsd'" class="pair"><label for="export-namespace">Namespace</label><input id="export-namespace" v-model="namespace" type="text" spellcheck="false" autocomplete="off" aria-describedby="export-about"></span>
        <span v-if="busy" class="muted" role="status">Converting…</span><button v-if="busy" class="bordered" @click="work.cancel()">Stop</button>
      </div>
      <p v-if="format === 'xsd'" id="export-about">All elements get this one namespace. Without one, they have none.</p>
      <p v-if="format === 'openapi'">The file has only the schemas. It describes no interface.</p>
      <p v-if="original">This schema was imported from {{ fileName(original) }}. That file stays the authority. The export does not contain what the import lost, and the file is not used.</p>
      <p v-if="problem" role="alert"><span class="wrong">{{ problem }}</span> <button class="bordered" @click="run">Try again</button></p>
      </template>
    </section>
    <template v-if="updating">
      <div class="area text">
        <pre v-if="file && ready" tabindex="0" role="region" aria-label="Exported schema">{{ file.text }}</pre>
        <p v-else class="muted none">{{ link.state === 'reading' ? 'Reading…' : 'There is no result to show' }}</p>
        <p v-if="file && ready && file.more" class="muted more">{{ file.more.toLocaleString('en') }} more lines are not shown. The saved file is complete.</p>
      </div>
      <section v-if="link.state !== 'reading'" class="told" aria-label="Report">
        <template v-if="link.state === 'connected'">
          <h2>{{ ready ? 'Nothing is changed' : changesText(waiting) }}</h2>
          <p v-if="ready">{{ files.length === 1 ? 'The file is the original' : 'The files are the originals' }}, byte for byte.</p>
          <template v-else>
            <p class="warn">The application cannot write changes into the original yet. Nothing else is made instead. To export the schema with its changes, choose "Another format".</p>
            <details :open="waiting.length <= 20 || undefined"><summary><Icon name="chevron" /><strong>Waiting: {{ waiting.length.toLocaleString('en') }}</strong></summary>
              <ul><li v-for="(c, i) in waiting.slice(0, 200)" :key="i"><button v-if="!c.gone" class="link" @click="session.openDefinition(doc.path, c.id)">{{ c.at }}</button><template v-else>{{ c.at }}</template>: {{ c.text }}</li><li v-if="waiting.length > 200" class="muted">and {{ (waiting.length - 200).toLocaleString('en') }} more</li></ul>
            </details>
          </template>
          <p v-if="onlyUdm" class="muted">{{ onlyUdm.toLocaleString('en') }} {{ onlyUdm === 1 ? 'change is' : 'changes are' }} only in UDM, such as "sensitive". No other format has {{ onlyUdm === 1 ? 'it' : 'them' }}, so the file does not contain {{ onlyUdm === 1 ? 'it' : 'them' }}.</p>
        </template>
        <template v-else>
          <h2>Not connected with the original</h2>
          <p :class="{ warn: link.problem }">{{ link.problem?.replace(/\.$/, '') ?? 'It is not known where each field comes from, because the import did not write it down' }}.</p>
          <button class="bordered" @click="session.openDoc('connect', doc.path)">Connect with the original</button>
        </template>
      </section>
      <div class="foot">
        <button class="bordered" :disabled="Boolean(why)" :aria-describedby="why ? 'original-reason' : undefined" @click="saveOriginal">Save a copy</button>
        <span v-if="why" id="original-reason" class="muted">{{ why }}</span><span v-else class="muted">{{ originalTarget }}. The project does not change.</span>
      </div>
    </template>
    <template v-else-if="answer">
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
@import './report.css';
.ways { display: flex; flex-wrap: wrap; gap: 4px 20px; border: 0; padding: 0; margin: 0; }
.ways label { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-height); }
.told { overflow: auto; flex: 0 1 auto; min-height: 80px; max-height: 45%; padding: 8px var(--edge); border-top: 1px solid var(--line); background: var(--panel); }
.warn { color: var(--warning); }
.options { display: grid; gap: 6px; padding: 8px var(--edge); border-bottom: 1px solid var(--line); flex: none; }
.pair { display: flex; align-items: center; gap: 8px; }
.pair input { width: 320px; min-width: 0; }
.text { flex-direction: column; }
pre { flex: 1; min-height: 0; margin: 0; padding: 10px 14px; overflow: auto; font: var(--text-small)/1.5 var(--code); }
.none, .more { padding: var(--edge); }
</style>
