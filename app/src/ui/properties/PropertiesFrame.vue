<script setup lang="ts">
// The panel beside an editor: what is selected, what the checker says about it, and then its properties.
// The styles of the content are in style.css, because the editors fill it.
import { useTemplateRef } from 'vue';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import { findingText } from '../../domain/describe';
import Icon from '../Icon.vue';

defineProps<{ title: string; kind: string; findings: Finding[]; names: Map<string, string> }>();
const emit = defineEmits<{ close: [] }>();
const body = useTemplateRef('body'), words = { error: 'Error', warning: 'Warning', accepted: 'Accepted', info: 'Note' };
defineExpose({ body });
</script>
<template>
  <section class="properties" aria-label="Properties">
    <header>
      <div class="name"><h2 class="cut" :title>{{ title }}</h2><p class="muted cut">{{ kind }}</p></div>
      <button class="icon" aria-label="Close the properties" title="Close" @click="emit('close')"><Icon name="close" /></button>
    </header>
    <div ref="body" class="body" tabindex="0" role="group" :aria-label="`Properties of ${title}`">
      <p v-if="$slots.trail" class="trail muted"><slot name="trail" /></p>
      <ul v-if="findings.length" class="findings"><li v-for="f in findings" :key="f.message"><strong :class="f.severity">{{ words[f.severity] }}:</strong> {{ findingText(f, names) }}</li></ul>
      <slot />
    </div>
  </section>
</template>
<style scoped>
.properties { display: flex; flex-direction: column; height: 100%; min-width: 0; background: var(--panel); }
header { display: flex; align-items: center; gap: 8px; flex: none; padding: 6px 6px 6px var(--edge); border-bottom: 1px solid var(--line); }
.name { flex: 1; min-width: 0; }
h2 { font-size: var(--text-title); }
.name p { font-size: var(--text-small); }
.body { flex: 1; min-height: 0; overflow: auto; padding: 8px var(--edge) 16px; }
.trail { overflow-wrap: anywhere; font-size: var(--text-small); margin-bottom: 8px; }
.findings { margin-bottom: 10px; }
.findings li { padding: 2px 0; }
strong.error { color: var(--error); }
strong.warning { color: var(--warning); }
</style>
