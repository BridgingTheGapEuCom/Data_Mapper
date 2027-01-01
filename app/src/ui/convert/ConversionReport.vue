<script setup lang="ts">
// What a conversion preserves, changes, loses, or cannot do. An import and an export show it in the same way, and ask
// for the same confirmation.
import { computed, useId, watch } from 'vue';
import { grouped, onlyKept, toConfirm, type Conversion, type Note } from '../../domain/convert/report';
import Icon from '../Icon.vue';

const { conversion, linked, fixed, known, kept } = defineProps<{ conversion: Conversion<unknown>; /** If the place of a note can be shown. */ linked: (n: Note) => boolean; /** Only to look at: nothing has to be confirmed or chosen. */ fixed?: boolean; /** It is no news, so nothing has to be confirmed. */ known?: boolean; /** The original is kept beside the result. */ kept?: boolean }>();
defineEmits<{ go: [note: Note]; /** The key of the alternatives, and the chosen place or nothing. */ pick: [key: string, value: string] }>();
/** If the significant differences are confirmed, or there are none. */
const seen = defineModel<boolean>('seen', { required: true });

const MANY = 200, id = useId();
const titles = { blocking: ['Blocking', 'there is no result for this'], approximated: ['Approximated', 'the result does not say the same'], lost: ['Lost', 'the result cannot say this'] };
const groups = computed(() => grouped(conversion.notes)), heavy = computed(() => toConfirm(conversion, kept));
const tag = (n: Note) => !n.significant || n.outcome === 'blocking' ? '' : kept && onlyKept(n) ? '– only the original says it' : '– changes the meaning';
const summary = computed(() => [`${conversion.preserved.toLocaleString('en')} ${conversion.preserved === 1 ? 'fact' : 'facts'} preserved`, ...groups.value.map(g => `${g.count.toLocaleString('en')} ${g.outcome}`)].join(' · '));
// Another report needs another look.
watch(() => heavy.value.map(n => [n.code, n.at, n.text].join('\n')).join('\n'), () => { seen.value = false; });
const where = (n: Note) => n.external?.file !== undefined ? [n.external.file, ...n.external.line ? [`line ${n.external.line}`] : []].join(', ') : '';
</script>
<template>
  <section class="report" aria-label="Report">
    <h2>{{ summary }}</h2>
    <p v-if="!conversion.notes.length" class="muted">Nothing is changed or lost.</p>
    <details v-for="g in groups" :key="g.outcome" :open="g.outcome === 'blocking' || g.count <= 20 || undefined">
      <summary><Icon name="chevron" /><strong :class="g.outcome">{{ titles[g.outcome][0] }}: {{ g.count.toLocaleString('en') }}</strong><span class="muted">{{ titles[g.outcome][1] }}</span></summary>
      <ul>
        <li v-for="r in g.rules" :key="r.code + r.text">
          <template v-if="r.list.length === 1">
            <button v-if="linked(r.list[0])" class="link" @click="$emit('go', r.list[0])">{{ r.list[0].at }}</button><span v-else>{{ r.list[0].at }}</span>: {{ r.text }}
            <span v-if="tag(r.list[0])" class="tag">{{ tag(r.list[0]) }}</span> <span class="muted">{{ where(r.list[0]) }}</span> <select v-if="!fixed && r.list[0].alternatives" :aria-label="`What to take over for ${r.list[0].at}`" @change="$emit('pick', r.list[0].alternatives.key, ($event.target as HTMLSelectElement).value)"><option value="" :selected="r.list[0].alternatives.picked === undefined">{{ r.list[0].alternatives.picked === undefined ? 'Choose one' : 'All of them' }}</option><option v-for="(o, k) in r.list[0].alternatives.options" :key="k" :value="k" :selected="k === r.list[0].alternatives.picked">{{ o }}</option></select>
          </template>
          <details v-else>
            <summary><Icon name="chevron" /><span>{{ r.text }}</span> <span class="muted">{{ r.list.length.toLocaleString('en') }} places</span> <span v-if="tag(r.list[0])" class="tag">{{ tag(r.list[0]) }}</span></summary>
            <ul>
              <li v-for="(n, i) in r.list.slice(0, MANY)" :key="i"><button v-if="linked(n)" class="link" @click="$emit('go', n)">{{ n.at }}</button><span v-else>{{ n.at }}</span> <span class="muted">{{ where(n) }}</span> <select v-if="!fixed && n.alternatives" :aria-label="`What to take over for ${n.at}`" @change="$emit('pick', n.alternatives.key, ($event.target as HTMLSelectElement).value)"><option value="" :selected="n.alternatives.picked === undefined">{{ n.alternatives.picked === undefined ? 'Choose one' : 'All of them' }}</option><option v-for="(o, k) in n.alternatives.options" :key="k" :value="k" :selected="k === n.alternatives.picked">{{ o }}</option></select></li>
              <li v-if="r.list.length > MANY" class="muted">and {{ (r.list.length - MANY).toLocaleString('en') }} more</li>
            </ul>
          </details>
        </li>
      </ul>
    </details>
    <slot />
    <label v-if="!fixed && !known && heavy.length && !groups.some(g => g.outcome === 'blocking')" :for="id" class="seen"><input :id="id" v-model="seen" type="checkbox" /> I have seen the {{ heavy.length === 1 ? 'difference that changes' : `${heavy.length.toLocaleString('en')} differences that change` }} the meaning</label>
  </section>
</template>
<style scoped>
@import './report.css';
.report { overflow: auto; padding: 8px var(--edge); border-top: 1px solid var(--line); background: var(--panel); }
.blocking { color: var(--error); }
.approximated, .lost { color: var(--warning); }
.tag { color: var(--warning); white-space: nowrap; }
.seen { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-height); margin-top: 4px; }
</style>
