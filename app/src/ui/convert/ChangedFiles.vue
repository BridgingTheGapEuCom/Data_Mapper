<script setup lang="ts">
// The files of an original, one after the other: what is written in each one and where, and who is affected by it.
import { computed } from 'vue';
import { around } from '../../domain/convert/decide';
import { operationsOf } from '../../domain/convert/openapiPlaces';
import type { Row, UpdateAnswer } from '../../domain/convert/update';
import { usedIn, type SchemaUser } from '../../domain/schemaUse';
import { useSession } from '../session';
import Icon from '../Icon.vue';
import ApiUses from './ApiUses.vue';

const { path, files, rows } = defineProps<{ path: string; files: NonNullable<UpdateAnswer['planned']>; rows: Row[]; ready: boolean; place: (file: string) => string | undefined }>();
const emit = defineEmits<{ show: [file: string, line?: number] }>(), session = useSession(), MANY = 100;
const HOW = { change: 'changed', name: 'has another name', reference: 'refers to the new name', new: 'new', gone: 'taken out' };
const count = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const doc = computed(() => session.project.value?.schemas.find(s => s.path === path)?.doc), used = computed(() => session.project.value ? usedIn(session.project.value, path) : new Map<string, SchemaUser[]>());
const changed = computed(() => files.filter(f => f.hunks).map(f => {
  const places = f.places ?? [], ids = new Set(places.flatMap(p => p.ids)), all = [...ids, ...doc.value ? around(doc.value, ids) : []];
  const uses = [...new Map(rows.filter(r => ids.has(r.id)).flatMap(r => r.uses ?? []).map(u => [JSON.stringify(u), u])).values()], users = [...new Map(all.flatMap(id => used.value.get(id) ?? []).map(u => [`${u.path} ${u.mapping ?? ''}`, u])).values()];
  return { path: f.path, places, uses, users };
}));
const same = computed(() => files.filter(f => !f.hunks));
</script>
<template>
  <section class="files" aria-label="Files">
    <p>{{ ready ? 'Files' : 'What would be written' }}: {{ changed.length.toLocaleString('en') }} changed{{ same.length ? `, and ${same.length.toLocaleString('en')} ${same.length === 1 ? 'stays' : 'stay'} as ${same.length === 1 ? 'it is' : 'they are'}, byte for byte` : '' }}.</p>
    <details v-for="f in changed" :key="f.path" :open="changed.length <= 5 || undefined"><summary><Icon name="chevron" /><strong>{{ f.path }}</strong><span class="muted">{{ count(f.places.length, 'place') }}</span></summary>
      <ul :aria-label="`Places in ${f.path}`"><li v-for="(p, i) in f.places.slice(0, MANY)" :key="i">{{ p.name }}: {{ HOW[p.how] }}<template v-if="p.line">, {{ p.how === 'new' ? 'next to ' : '' }}<button class="link" @click="emit('show', f.path, p.line)">line {{ p.line }}</button></template></li><li v-if="f.places.length > MANY" class="muted">and {{ (f.places.length - MANY).toLocaleString('en') }} more</li></ul>
      <details v-if="f.uses.length" class="inner"><summary><Icon name="chevron" />{{ count(operationsOf(f.uses), 'operation') }} of the API affected</summary><ApiUses :uses="f.uses" :place="place" @show="(file, line) => emit('show', file, line)" /></details>
      <details v-if="f.users.length" class="inner"><summary><Icon name="chevron" />{{ count(f.users.length, 'mapping or integration', 'mappings and integrations') }} affected</summary><ul><li v-for="u in f.users.slice(0, MANY)" :key="`${u.path} ${u.mapping}`"><button class="link" @click="session.showUser(u)">{{ u.name }}</button> <span class="muted">{{ u.mapping === undefined ? 'integration' : 'mapping' }}</span></li><li v-if="f.users.length > MANY" class="muted">and {{ (f.users.length - MANY).toLocaleString('en') }} more</li></ul></details>
      <p v-else class="muted inner">No mapping or integration of this project uses these parts.</p>
    </details>
    <details v-if="same.length"><summary><Icon name="chevron" />{{ count(same.length, 'file') }} without a change</summary><ul><li v-for="f in same.slice(0, MANY)" :key="f.path">{{ f.path }}</li><li v-if="same.length > MANY" class="muted">and {{ (same.length - MANY).toLocaleString('en') }} more</li></ul></details>
  </section>
</template>
<style scoped>
@import './report.css';
.files { margin-bottom: 8px; }
.inner { margin-left: 16px; }
</style>
