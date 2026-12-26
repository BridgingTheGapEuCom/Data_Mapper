<script setup lang="ts">
// The operations of an API that use a part of its schemas: which ones, in which message, and in which line. The list is always complete.
import { computed, useId } from 'vue';
import type { Used } from '../../domain/convert/update';

const { uses, place } = defineProps<{ uses: Used[]; /** The path of an original in the project. */ place: (file: string) => string | undefined }>();
const emit = defineEmits<{ show: [file: string, line?: number] }>(), id = useId();
const PART: Record<string, string> = { path: 'path parameter', query: 'query parameter', header: 'header', cookie: 'cookie', form: 'form field' };
const what = (u: Used) => [PART[u.part] ? `${PART[u.part]} ${u.name}` : u.part === 'request' ? 'request' : `response ${u.status}`, ...!PART[u.part] && u.name !== undefined ? [`header ${u.name}`] : [], ...u.media ? [u.media] : [], ...u.types && u.types.length > 1 ? [`one schema for ${u.types.join(', ')}`] : [], ...u.over ? [`over "${u.over}"`] : []].join(', ');
const groups = computed(() => [{ title: 'In requests', all: uses.filter(u => u.part !== 'response' && u.part !== 'response header') }, { title: 'In responses', all: uses.filter(u => u.part === 'response' || u.part === 'response header') }].filter(g => g.all.length));
const count = (n: number) => n.toLocaleString('en');
</script>
<template>
  <div class="uses">
    <template v-for="(g, n) in groups" :key="g.title">
      <p class="title" :id="`${id}-${n}`">{{ g.title }}: {{ count(g.all.length) }}</p>
      <ul class="all" tabindex="0" :aria-labelledby="`${id}-${n}`"><li v-for="(u, i) in g.all" :key="i"><template v-if="u.inside">{{ u.inside }}: </template><strong>{{ u.method }} {{ u.address }}</strong>, {{ what(u) }}, <button v-if="place(u.at.file) !== undefined" class="link" @click="emit('show', u.at.file, u.line)">{{ u.line === undefined ? u.at.file : `line ${u.line}` }}</button><template v-else>{{ u.at.file }}</template><span v-if="!u.chosen" class="muted">: was not imported</span></li></ul>
    </template>
  </div>
</template>
<style scoped>
.title { font-weight: 600; margin: 4px 0 2px; }
.all { max-height: 240px; overflow: auto; margin: 0; }
.link { padding: 0; min-height: 0; color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
</style>
