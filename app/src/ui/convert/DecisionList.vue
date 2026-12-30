<script setup lang="ts">
// How conflicts with the original were decided. Each decision can be taken back. One that was made for another state of
// a field is still shown, but does not count.
import { computed } from 'vue';
import type { Companion } from '../../domain/convert/companion';
import { isDecision, optionText, placeIn, validDecisions, withoutDecision } from '../../domain/convert/decide';
import { linksOf } from '../../domain/project';
import { docId, useLocked, useSession } from '../session';
import Icon from '../Icon.vue';

const { companion, path } = defineProps<{ companion: Companion; path: string }>();
const emit = defineEmits<{ back: [] }>();
const locked = useLocked(), session = useSession(), schema = computed(() => session.project.value?.schemas.find(s => s.path === path));
const all = computed(() => { const s = schema.value; if (!s) return []; const valid = new Set(validDecisions(companion, s.doc)); return companion.decisions.filter(isDecision).map(d => ({ d, at: placeIn(s.doc, d.on) ?? 'A field that is gone', text: optionText(d), counts: valid.has(d) })); });
async function back(n: number) {
  const s = schema.value, x = all.value[n], [at] = s ? linksOf(s) ?? [] : [];
  if (!s || at === undefined || !await session.applyFile({ id: docId('schema', path), kind: 'schema', path }, { path, text: session.project.value!.files.get(path)!.text!, label: `decision about ${x.at}`, also: [{ path: at, text: withoutDecision(companion, x.d) }] })) return;
  session.told.value = `The decision about ${x.at} was taken back`;
  emit('back');
}
</script>
<template>
  <details v-if="all.length" class="decisions" open>
    <summary><Icon name="chevron" />{{ all.length.toLocaleString('en') }} {{ all.length === 1 ? 'decision' : 'decisions' }} about the original</summary>
    <ul><li v-for="(x, i) in all" :key="i">{{ x.at }}: {{ x.text }}<span v-if="!x.counts" class="muted"> (it was made for another state of this field, so it does not count now)</span> <button v-if="!locked" class="link" :aria-label="`Take back the decision about ${x.at}`" @click="back(i)">Take back</button></li></ul>
  </details>
</template>
<style scoped>
@import './report.css';
</style>
