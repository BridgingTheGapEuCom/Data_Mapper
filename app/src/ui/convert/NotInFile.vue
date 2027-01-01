<script setup lang="ts">
// What a new file does not say although the original does, because UDM does not have it. It is only for reading: the
// import said it before, and it was confirmed there.
import { computed } from 'vue';
import { notInFile, type MissingPlace } from '../../domain/convert/notInFile';
import type { FormatId } from '../../domain/convert/adapter';
import type { Effect } from '../../domain/convert/onlyOriginal';
import { older } from '../../domain/convert/reread';
import type { UdmDocument } from '../../domain/formats';
import { fileName } from '../../domain/project';
import Icon from '../Icon.vue';
import type { Original, Said } from './original';

const { doc, origin, said, format, start, namespace } = defineProps<{ doc: UdmDocument; origin: Original; said: Said; format: FormatId; start?: string; namespace?: string }>();
const emit = defineEmits<{ go: [id: string]; original: [path: string, line?: number]; connect: []; again: [] }>();

const MANY = 200, FEW = 20, TITLE = 'Not in this file, because UDM does not have it';
const missing = computed(() => said.facts && !said.problem ? notInFile(said.facts, doc, { format, start, namespace }) : undefined);
const total = computed(() => { const c = missing.value?.count; return c ? c.rule + c.maybe + c.none : 0; });
const count = (n: number, one: string, many = `${one}s`) => n ? [`${n.toLocaleString('en')} ${n === 1 ? one : many}`] : [];
const summary = computed(() => { const c = missing.value?.count; return c ? [...count(c.rule, 'rule'), ...count(c.maybe, 'that may be a rule', 'that may be rules'), ...count(c.none, 'remark')].join(', ') : ''; });
const effects: Record<Effect, string> = { rule: 'decides which messages are valid', maybe: 'may decide which messages are valid', none: '' };
const pathOf = (p: MissingPlace) => origin.state === 'connected' ? origin.files[p.file]?.path : undefined;
const lineOf = (p: MissingPlace) => `${fileName(pathOf(p)!)}${p.line ? `, line ${p.line}` : ''}`;
</script>
<template>
  <section class="missing" aria-label="Not in this file">
    <p v-if="origin.state === 'reading' || (origin.state === 'connected' && !said.facts && !said.problem)" class="muted" role="status">Looking at what only the original says…</p>
    <template v-else-if="origin.state === 'apart' || said.problem">
      <p><strong class="warn">{{ TITLE }}: not known.</strong> {{ (origin.state === 'apart' ? origin.problem : said.problem)?.replace(/\.$/, '') ?? 'The schema is not connected with its original' }}. The original can have rules that are not in this file.</p>
      <button v-if="origin.state === 'apart'" class="bordered" @click="emit('connect')">Connect with the original</button>
    </template>
    <template v-else-if="missing">
      <details v-if="total" :open="total <= FEW || undefined">
        <summary><Icon name="chevron" /><strong :class="{ warn: missing.count.rule || missing.count.maybe }">{{ TITLE }}: {{ total.toLocaleString('en') }}</strong><span class="muted">{{ summary }}</span></summary>
        <p class="muted about">Only the original says it. The report of the import said it already, so it does not have to be confirmed again.</p>
        <ul>
          <li v-for="(r, i) in missing.rules.slice(0, MANY)" :key="i">
            <template v-if="r.places.length === 1">
              <template v-if="r.places[0].id"><button class="link" @click="emit('go', r.places[0].id)">{{ r.places[0].at }}</button><span v-if="r.places[0].more" class="muted"> and {{ r.places[0].more.toLocaleString('en') }} more</span>: </template><strong>{{ r.title }}<template v-if="r.value !== undefined">: {{ r.value }}</template></strong>. {{ r.text }}<template v-if="r.similar"> UDM only has something similar.</template>{{ ' ' }}
              <span v-if="effects[r.effect]" class="warn">– {{ effects[r.effect] }}</span> <button v-if="pathOf(r.places[0])" class="link" :aria-label="`Show ${r.title} in ${lineOf(r.places[0])}`" @click="emit('original', pathOf(r.places[0])!, r.places[0].line)">{{ lineOf(r.places[0]) }}</button>
            </template>
            <details v-else>
              <summary><Icon name="chevron" /><span><strong>{{ r.title }}<template v-if="r.value !== undefined">: {{ r.value }}</template></strong>. {{ r.text }}<template v-if="r.similar"> UDM only has something similar.</template> <span class="muted">{{ r.places.length.toLocaleString('en') }} places</span> <span v-if="effects[r.effect]" class="warn">– {{ effects[r.effect] }}</span></span></summary>
              <ul>
                <li v-for="(p, k) in r.places.slice(0, MANY)" :key="k"><template v-if="p.id"><button class="link" @click="emit('go', p.id)">{{ p.at }}</button><span v-if="p.more" class="muted"> and {{ p.more.toLocaleString('en') }} more</span>, </template><button v-if="pathOf(p)" class="link" :aria-label="`Show ${r.title} in ${lineOf(p)}`" @click="emit('original', pathOf(p)!, p.line)">{{ lineOf(p) }}</button></li>
                <li v-if="r.places.length > MANY" class="muted">and {{ (r.places.length - MANY).toLocaleString('en') }} more</li>
              </ul>
            </details>
          </li>
          <li v-if="missing.rules.length > MANY" class="muted">and {{ (missing.rules.length - MANY).toLocaleString('en') }} more</li>
        </ul>
      </details>
      <p v-else class="muted">Nothing was found in the original that is missing here because of UDM.</p>
      <p v-if="missing.elsewhere" class="muted">{{ missing.elsewhere.toLocaleString('en') }} more {{ missing.elsewhere === 1 ? 'is' : 'are' }} only about something that is not in this file.</p>
      <p v-if="origin.state === 'connected' && older(origin.companion) && total" class="muted">The original was read in an older way, and some of this may have a place in UDM now. <button class="link" @click="emit('again')">Read the original again</button></p>
    </template>
  </section>
</template>
<style scoped>
@import './report.css';
.missing { border-top: 1px solid var(--line); margin-top: 6px; padding-top: 6px; }
.warn { color: var(--warning); }
.about { padding-left: 20px; }
</style>
