<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useSession, type Doc } from './session';
const { doc } = defineProps<{ doc: Doc }>();
const session = useSession();
const file = computed(() => session.project.value?.files.get(doc.path));
const broken = computed(() => session.project.value?.broken.includes(doc.path));
/** The line that somebody wanted to see, with what is before and after it. */
const line = ref<number>(), mark = useTemplateRef<HTMLElement>('mark'), region = useTemplateRef<HTMLElement>('region');
const parts = computed(() => {
  const text = file.value?.text, n = line.value;
  if (text === undefined || n === undefined) return undefined;
  const lines = text.split('\n'), before = lines.slice(0, n - 1).join('\n');
  return n > lines.length ? undefined : [n > 1 ? `${before}\n` : '', lines[n - 1] || ' ', n < lines.length ? `\n${lines.slice(n).join('\n')}` : ''];
});
watch(() => session.wantedLine.value, async w => {
  if (w?.path !== doc.path) return;
  line.value = w.line; session.wantedLine.value = undefined;
  await nextTick();
  mark.value?.scrollIntoView({ block: 'center', inline: 'nearest' });
  region.value?.focus({ preventScroll: true });
}, { immediate: true, flush: 'post' });
</script>
<template>
  <div class="payload">
    <h1 class="hidden">{{ session.titleOf(doc) }}</h1>
    <p v-if="broken" role="alert" class="broken">This file is not valid: it is not JSON, or its structure is not the one this kind of file has. It is shown as text.</p>
    <p v-if="parts" class="at" role="status">Line {{ line!.toLocaleString('en') }} is marked.</p>
    <pre v-if="file?.text !== undefined" ref="region" tabindex="0" role="region" :aria-label="`Content of ${doc.path}`"><template v-if="parts">{{ parts[0] }}<mark ref="mark">{{ parts[1] }}</mark>{{ parts[2] }}</template><template v-else>{{ file.text }}</template></pre>
    <p v-else class="muted note">This file is too large to show.{{ line === undefined ? '' : ` What you want to see is in line ${line.toLocaleString('en')}.` }}</p>
  </div>
</template>
<style scoped>
.payload { display: flex; flex-direction: column; height: 100%; }
pre { flex: 1; min-height: 0; margin: 0; padding: 10px 14px; overflow: auto; font: var(--text-small)/1.5 var(--code); }
.broken { padding: 8px 14px; color: var(--error); border-bottom: 1px solid var(--line); }
.note { padding: 14px; }
.at { padding: 6px 14px; font-size: var(--text-small); border-bottom: 1px solid var(--line); }
mark { background: var(--selected); color: inherit; outline: 1px solid var(--accent); }
</style>
