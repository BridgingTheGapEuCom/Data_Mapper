<script setup lang="ts">
// What a conversion preserves, changes, loses, or cannot do. An import and an export show it in the same way, and ask
// for the same confirmation.
import { computed, useId, watch } from 'vue';
import { grouped, significant, type Conversion, type Note } from '../../domain/convert/report';
import Icon from '../Icon.vue';

const { conversion, linked } = defineProps<{ conversion: Conversion<unknown>; /** If the place of a note can be shown. */ linked: (n: Note) => boolean }>();
defineEmits<{ go: [note: Note] }>();
/** If the significant differences are confirmed, or there are none. */
const seen = defineModel<boolean>('seen', { required: true });

const MANY = 200, id = useId();
const titles = { blocking: ['Blocking', 'there is no result for this'], approximated: ['Approximated', 'the result does not say the same'], lost: ['Lost', 'the result cannot say this'] };
const groups = computed(() => grouped(conversion.notes)), heavy = computed(() => significant(conversion));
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
            <span v-if="r.significant && g.outcome !== 'blocking'" class="tag">– changes the meaning</span> <span class="muted">{{ where(r.list[0]) }}</span>
          </template>
          <details v-else>
            <summary><Icon name="chevron" /><span>{{ r.text }}</span> <span class="muted">{{ r.list.length.toLocaleString('en') }} places</span> <span v-if="r.significant && g.outcome !== 'blocking'" class="tag">– changes the meaning</span></summary>
            <ul>
              <li v-for="(n, i) in r.list.slice(0, MANY)" :key="i"><button v-if="linked(n)" class="link" @click="$emit('go', n)">{{ n.at }}</button><span v-else>{{ n.at }}</span> <span class="muted">{{ where(n) }}</span></li>
              <li v-if="r.list.length > MANY" class="muted">and {{ (r.list.length - MANY).toLocaleString('en') }} more</li>
            </ul>
          </details>
        </li>
      </ul>
    </details>
    <label v-if="heavy.length && !groups.some(g => g.outcome === 'blocking')" :for="id" class="seen"><input :id="id" v-model="seen" type="checkbox" /> I have seen the {{ heavy.length === 1 ? 'difference that changes' : `${heavy.length.toLocaleString('en')} differences that change` }} the meaning</label>
  </section>
</template>
<style scoped>
.report { overflow: auto; padding: 8px var(--edge); border-top: 1px solid var(--line); background: var(--panel); }
summary { display: flex; align-items: center; gap: 6px; min-height: var(--control-height); cursor: pointer; list-style: none; border-radius: var(--radius); }
summary::-webkit-details-marker { display: none; }
summary svg { width: 14px; height: 14px; flex: none; color: var(--muted); }
[open] > summary > svg { transform: rotate(90deg); }
ul { list-style: none; }
li { padding: 2px 0 2px 20px; overflow-wrap: anywhere; }
.blocking { color: var(--error); }
.approximated, .lost { color: var(--warning); }
.link { padding: 0; min-height: 0; text-align: left; color: var(--accent); text-decoration: underline; text-underline-offset: 2px; overflow-wrap: anywhere; }
.tag { color: var(--warning); white-space: nowrap; }
.seen { display: inline-flex; align-items: center; gap: 6px; min-height: var(--control-height); margin-top: 4px; }
</style>
