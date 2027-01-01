<script setup lang="ts">
// What becomes of the changes that were made by hand when a newer file is imported.
import { computed } from 'vue';
import type { NewerVersion } from '../../domain/convert/newerVersion';
import Icon from '../Icon.vue';

const { merge } = defineProps<{ merge: NewerVersion }>();
const MANY = 200, groups = computed(() => {
  const say = (all: NewerVersion['kept']) => all.map(c => ({ at: c.at, text: c.text }));
  return [
    { title: 'Your changes that stay', about: 'they are also changes of the new version', list: say(merge.kept) },
    { title: 'No changes any more', about: 'the new version says the same as the new file', list: say(merge.settled) },
    { title: 'You added them, and the new file has them too', about: '', list: merge.twins.map(t => ({ at: t.at, text: '' })) },
    { title: 'Still there, because something refers to them', about: 'the new file does not have them', list: merge.stay.map(at => ({ at, text: '' })) },
  ].filter(g => g.list.length);
});
</script>
<template>
  <p v-if="!groups.length && !merge.asks.length">Nothing was changed by hand since the import.</p>
  <details v-for="g in groups" :key="g.title" :open="g.list.length <= 20 || undefined">
    <summary><Icon name="chevron" /><strong>{{ g.title }}: {{ g.list.length.toLocaleString('en') }}</strong><span class="muted">{{ g.about }}</span></summary>
    <ul><li v-for="(x, i) in g.list.slice(0, MANY)" :key="i">{{ x.at }}<template v-if="x.text">: {{ x.text }}</template></li><li v-if="g.list.length > MANY" class="muted">and {{ (g.list.length - MANY).toLocaleString('en') }} more</li></ul>
  </details>
</template>
<style scoped>
@import './report.css';
</style>
