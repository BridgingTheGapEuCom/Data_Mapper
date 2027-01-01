<script setup lang="ts">
// How a schema differs from another version of it, or from its original. Only what is certain is connected; for the rest,
// the architect says what it is now.
import { computed, nextTick, ref, useTemplateRef } from 'vue';
import type { Comparison, Thing } from '../../domain/convert/versions';
import type { SchemaUser } from '../../domain/schemaUse';
import Icon from '../Icon.vue';

const { comparison, title, used, users, decided, fixed, connecting, lost = [] } = defineProps<{
  comparison: Comparison; title: string;
  /** How many mappings and integrations use an ID, and which ones. */ used: Map<string, SchemaUser[]>; users: (id: string) => SchemaUser[];
  /** What was decided, in words. */ decided: { id: string; was: string; now: string }[];
  /** Only to look at. */ fixed?: boolean;
  /** Not in the new version, but changed by hand. Whether it stays is asked above. */ lost?: Thing[];
  /** The other side is the original that the schema was made from, and not something new. */ connecting?: boolean;
}>();
const emit = defineEmits<{ decide: [id: string, now: string | undefined]; user: [user: SchemaUser] }>();

const MANY = 200, FEW = 30, root = useTemplateRef('root'), asked = ref<string>(), filter = ref(''), opened = ref<string>();
/** A field whose whole definition is gone goes with it, unless something uses it. */
const gone = computed(() => comparison.gone.filter(t => !t.inside || used.has(t.id))), rest = computed(() => comparison.gone.length - gone.value.length);
const groups = computed(() => [
  { key: 'unclear', title: 'Unclear', text: 'there are several with this name', list: comparison.unclear as Thing[], ask: true, more: 0 },
  { key: 'lost', title: 'Not in the new file, but changed by you', text: 'decide above, or say what it is now', list: lost, ask: true, more: 0 },
  { key: 'gone', title: connecting ? 'Only in the schema' : fixed ? 'Only in the original' : 'Gone', text: connecting ? 'counts as added after the import' : fixed ? '' : 'not in the new version', list: gone.value as Thing[], ask: true, more: rest.value },
  { key: 'different', title: 'Different', text: connecting ? 'counts as changed after the import' : '', list: comparison.different as (Thing & { text?: string; moved?: boolean })[], ask: false, more: 0 },
  { key: 'added', title: connecting ? 'Only in the original' : fixed ? 'Only in the schema' : 'New', text: connecting ? 'counts as removed after the import' : '', list: comparison.added as Thing[], ask: false, more: 0 },
].filter(g => g.list.length || g.more));
const summary = computed(() => [`${comparison.unchanged.toLocaleString('en')} unchanged`, ...groups.value.filter(g => g.list.length).map(g => `${g.list.length.toLocaleString('en')} ${g.title.toLowerCase()}`)].join(' · '));
const options = computed(() => { const of = [...comparison.unclear, ...comparison.gone, ...lost].find(t => t.id === asked.value), f = filter.value.trim().toLowerCase(); return of ? comparison.free.filter(t => t.kind === of.kind && t.at.toLowerCase().includes(f)) : []; });
const possible = (t: Thing) => comparison.free.some(x => x.kind === t.kind);
const long = computed(() => { const of = [...comparison.unclear, ...comparison.gone, ...lost].find(t => t.id === asked.value); return comparison.free.filter(t => t.kind === of?.kind).length > FEW; });
const focus = async (selector: string) => { await nextTick(); root.value?.querySelector<HTMLElement>(selector)?.focus(); };
function ask(t: Thing) { asked.value = t.id; filter.value = ''; void focus('.ask input, .ask select'); }
function stop() { const id = asked.value; asked.value = undefined; void focus(`[data-ask="${CSS.escape(id ?? '')}"]`); }
function decide(id: string, now: string | undefined) { if (now === '') return; asked.value = undefined; emit('decide', id, now); void focus(now ? `[data-back="${CSS.escape(id)}"]` : `[data-ask="${CSS.escape(id)}"], summary`); }
const word = computed(() => connecting ? 'comes from' : 'is now');
const usedText = (n: number) => `used by ${n}`;
</script>
<template>
  <section ref="root" class="changes" :aria-label="title">
    <h2>{{ title }}</h2>
    <p>{{ summary }}</p>
    <slot />
    <details v-if="decided.length" open>
      <summary><Icon name="chevron" /><strong>Decided: {{ decided.length }}</strong><span v-if="!connecting" class="muted">keeps the ID that mappings use</span></summary>
      <ul><li v-for="d in decided" :key="d.id">{{ d.was }} <span class="muted">{{ word }}</span> {{ d.now }} <button class="bordered" :data-back="d.id" :aria-label="`Take back: ${d.was} ${word} ${d.now}`" @click="decide(d.id, undefined)">Take back</button></li></ul>
    </details>
    <details v-for="g in groups" :key="g.key" :open="g.key === 'unclear' || g.list.length <= 20 || undefined">
      <summary><Icon name="chevron" /><strong :class="{ warn: g.ask && !fixed }">{{ g.title }}: {{ g.list.length.toLocaleString('en') }}</strong><span class="muted">{{ g.text }}</span></summary>
      <ul>
        <li v-for="t in g.list.slice(0, MANY)" :key="t.id">
          {{ t.at }}<template v-if="'text' in t">: {{ t.text }}</template>
          <template v-if="g.key !== 'added' && !fixed && !connecting">
            {{ ' ' }}<button v-if="used.get(t.id)" class="link" :aria-expanded="opened === t.id" :aria-label="`${t.at}, ${usedText(used.get(t.id)!.length)}`" @click="opened = opened === t.id ? undefined : t.id">{{ usedText(used.get(t.id)!.length) }}</button><span v-else class="muted">– no mapping names it</span>
          </template>
          <template v-if="g.ask && !fixed">
            {{ ' ' }}<span v-if="asked === t.id" class="ask" @keydown.esc.stop="stop">
              <input v-if="long" v-model="filter" type="search" placeholder="Filter" :aria-label="`Filter what ${t.at} is now`" />
              <select :aria-label="connecting ? `What ${t.at} comes from` : `What ${t.at} is now`" @change="decide(t.id, ($event.target as HTMLSelectElement).value)"><option value="">{{ connecting ? 'Choose what it comes from' : 'Choose what it is now' }}</option><option v-for="o in options.slice(0, 500)" :key="o.id" :value="o.id">{{ o.at }}</option></select>
              <span v-if="options.length > 500" class="muted">and {{ (options.length - 500).toLocaleString('en') }} more. Use the filter.</span>
              <button class="bordered" @click="stop">Cancel</button>
            </span>
            <button v-else-if="possible(t)" class="bordered" :data-ask="t.id" :aria-label="`${t.at} ${word}…`" @click="ask(t)">{{ connecting ? 'Comes from…' : 'Is now…' }}</button>
          </template>
          <ul v-if="opened === t.id" :aria-label="`What uses ${t.at}`"><li v-for="(u, i) in users(t.id)" :key="i"><button class="link" @click="emit('user', u)">{{ u.name }}</button> {{ u.text }}</li></ul>
        </li>
        <li v-if="g.list.length > MANY" class="muted">and {{ (g.list.length - MANY).toLocaleString('en') }} more</li>
        <li v-if="g.more" class="muted">{{ g.more.toLocaleString('en') }} {{ g.more === 1 ? 'field' : 'fields' }} of definitions that are gone{{ fixed ? '' : ', which no mapping names' }}</li>
      </ul>
    </details>
  </section>
</template>
<style scoped>
@import './report.css';
.changes { padding: 8px var(--edge); }
.warn { color: var(--warning); }
.ask { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.ask select { max-width: 360px; }
</style>
