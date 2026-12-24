<script setup lang="ts">
// The text of a mapping after an icon for the sort of operation. The icon says nothing that the text does not say.
import type { Cell, Sign } from '../../domain/cells';
import Icon from '../Icon.vue';
const { cell } = defineProps<{ cell: Cell }>();
/** The icon takes the place of an arrow or an equals sign, which stays in the text for screen readers. */
const lead = (text: string) => /^[←=↑] /.exec(text)?.[0].length ?? 0;
const tones: Partial<Record<Sign, string>> = { function: 'function', branch: 'structure', loop: 'structure', reuse: 'structure', mapping: 'structure' };
</script>
<template>
  <span class="sign" :class="cell.sign && tones[cell.sign]"><Icon v-if="cell.sign" :name="cell.sign" /></span>
  <span class="cut"><span class="hidden">{{ cell.text.slice(0, lead(cell.text)) }}</span>{{ cell.text.slice(lead(cell.text), cell.aside) }}<span v-if="cell.aside" class="muted">{{ cell.text.slice(cell.aside) }}</span></span>
</template>
<style scoped>
.sign { display: inline-flex; flex: none; width: 14px; color: var(--muted); }
svg { width: 14px; height: 14px; }
.function { color: var(--function); }
.structure { color: var(--structure); }
</style>
