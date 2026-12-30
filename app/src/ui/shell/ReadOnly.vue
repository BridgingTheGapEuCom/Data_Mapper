<script setup lang="ts">
// Why a document is only for reading: its file has something that the application does not know.
import { computed } from 'vue';
import { unknownOf } from '../../domain/project';
import { useSession, type Doc } from '../session';
import Icon from '../Icon.vue';

const { doc } = defineProps<{ doc: Doc }>();
const session = useSession(), MOST = 50;
/** For an integration, also the mapping files that it uses. */
const files = computed(() => {
  const p = session.project.value, paths = new Set([doc.path, ...session.pathsOf(doc)]), names = session.namesOf(doc);
  return !p ? [] : [...paths].flatMap(path => {
    const all = unknownOf(p, path);
    const place = (u: typeof all[number]) => names.get(u.id ?? '') ?? names.get(u.mapping ?? '');
    return all.length ? [{ path, all: all.map(u => { const at = place(u), text = `${at ? `${at}: ` : ''}${u.text}`; return text.charAt(0).toUpperCase() + text.slice(1); }) }] : [];
  });
});
const count = computed(() => files.value.reduce((n, f) => n + f.all.length, 0));
</script>
<template>
  <section v-if="files.length" class="only" aria-label="Only for reading">
    <p v-for="f in files" :key="f.path"><strong>{{ f.path }} is only for reading.</strong> It has something that this application does not know. A change here could break it.</p>
    <details>
      <summary><Icon name="chevron" />Show what is not known ({{ count }})</summary>
      <ul tabindex="0" aria-label="What is not known"><template v-for="f in files" :key="f.path"><li v-for="(t, i) in f.all.slice(0, MOST)" :key="i">{{ t }}</li><li v-if="f.all.length > MOST" class="muted">and {{ (f.all.length - MOST).toLocaleString('en') }} more</li></template></ul>
    </details>
  </section>
</template>
<style scoped>
.only { flex: none; padding: 5px var(--edge); background: var(--selected); border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
summary { display: flex; align-items: center; gap: 2px; width: fit-content; min-height: var(--control-height); cursor: pointer; list-style: none; border-radius: var(--radius); }
summary::-webkit-details-marker { display: none; }
summary svg { width: 14px; height: 14px; color: var(--muted); }
[open] > summary svg { transform: rotate(90deg); }
ul { max-height: 132px; overflow: auto; list-style-position: inside; }
</style>
