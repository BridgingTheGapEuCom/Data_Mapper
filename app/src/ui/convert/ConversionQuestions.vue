<script setup lang="ts">
// What only the architect can decide when a schema and a file are brought together. Nothing is chosen beforehand.
import { computed, useId } from 'vue';
import type { Ask, Choice } from '../../domain/convert/reread';
import type { SchemaUser } from '../../domain/schemaUse';

const { asks, source, used = new Map(), users = () => [] } = defineProps<{
  asks: Ask[]; /** What the schema is brought together with. */ source: 'new reading' | 'new file';
  used?: Map<string, SchemaUser[]>; users?: (id: string) => SchemaUser[];
}>();
const emit = defineEmits<{ choose: [ask: Ask, choice: Choice]; user: [user: SchemaUser] }>();
const id = useId(), open = computed(() => asks.filter(a => !a.chosen).length);
const why = (a: Ask) => a.why === 'both' ? `You changed it, and the ${source} is different too` : a.why === 'used' ? 'Mappings or integrations use it, and its structure would change' : a.why === 'gone' && source === 'new file' ? 'If it only has another name or place now, choose "Is now…" in the list below' : '';
const values = (a: Ask) => a.why === 'both' || a.why === 'used';
</script>
<template>
  <section v-if="asks.length" aria-label="To decide">
    <h3>To decide: {{ (asks.length - open).toLocaleString('en') }} of {{ asks.length.toLocaleString('en') }} answered</h3>
    <fieldset v-for="(a, i) in asks" :key="a.key" class="question">
      <legend><strong>{{ a.at }}</strong>: {{ a.text }}</legend>
      <p v-if="why(a)" class="muted">{{ why(a) }}.<template v-if="a.before !== undefined"> Before: {{ a.before }}</template></p>
      <label><input type="radio" :name="`${id}-${i}`" :checked="a.chosen === 'mine'" @change="emit('choose', a, 'mine')" /> <span>{{ values(a) ? `Keep what the schema says: ${a.mine}` : a.mine }}</span></label>
      <label><input type="radio" :name="`${id}-${i}`" :checked="a.chosen === 'next'" @change="emit('choose', a, 'next')" /> <span>{{ values(a) ? `Take the ${source}: ${a.next}` : a.next }}</span></label>
      <ul v-if="used.has(a.id)" :aria-label="`What uses ${a.at}`"><li v-for="(u, k) in users(a.id).slice(0, 10)" :key="k"><button class="link" @click="emit('user', u)">{{ u.name }}</button> {{ u.text }}</li></ul>
    </fieldset>
  </section>
</template>
<style scoped>
@import './report.css';
section { margin: 8px 0; }
h3 { font-size: inherit; margin: 6px 0; }
.question { border: 1px solid var(--line); border-radius: var(--radius); padding: 6px 10px; margin: 6px 0; }
.question legend { padding: 0 4px; overflow-wrap: anywhere; }
.question p { overflow-wrap: anywhere; }
.question label { display: flex; align-items: baseline; gap: 6px; padding: 4px 0; overflow-wrap: anywhere; }
</style>
