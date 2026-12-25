<script setup lang="ts">
// The compact view: a lane for every system in the flow, and in it a card for every call that the system receives.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, useTemplateRef, watch } from 'vue';
import type { Finding } from '../../../../mapping_rules_format/bmdl-draft/check-core.mjs';
import type { IntegrationDocument } from '../../domain/formats';
import { callKey, findingsOf, openWork, worst, type IntegrationModel } from '../../domain/integration';
import { calledBy, callTitle, contractOf, overview, type PlacedCall } from '../../domain/workspace';

const { doc, model, findings, selected } = defineProps<{ doc: IntegrationDocument; model: IntegrationModel; findings: Finding[]; selected?: string }>();
const emit = defineEmits<{ select: [key: string] }>();

const flow = computed(() => overview(doc));
/** A call that is selected, or that uses what is selected. */
const chosen = computed(() => model.entity(selected));
/** The call that is selected, itself or through one of its parts. */
const selectedCall = computed(() => { const e = chosen.value; return e?.kind === 'call' || e?.kind === 'assignment' ? e.use.id : undefined; });
const uses = (c: PlacedCall) => { const e = chosen.value; return !!e && (e.kind === 'call' || e.kind === 'assignment' ? e.use.id === c.use.id : e.kind === 'system' ? e.system === c.use.system : e.face === c.use.face); };
const cards = computed(() => flow.value.calls.map(c => {
  const own = findingsOf(model.entity(callKey(c.use.id))!, findings);
  return { ...c, level: worst(own), open: openWork(own) };
}));

// ---- the lines from a caller to what it calls ----
const grid = useTemplateRef('grid'), size = ref({ width: 0, height: 0 }), lines = ref<{ id: string; path: string; strong: boolean }[]>([]);
/** Of this drawing only: an arrow of a document that is hidden would not be drawn. */
const arrow = `${useId()}-arrow`;
const TURN = 18, NAME = 17, GAP = 16;
function draw() {
  const el = grid.value;
  if (!el) return;
  const box = (id: string) => el.querySelector<HTMLElement>(`[data-call="${CSS.escape(id)}"]`), start = el.querySelector<HTMLElement>('.start');
  size.value = { width: el.offsetWidth, height: el.offsetHeight };
  const lane = (c?: PlacedCall['use']) => c ? flow.value.calls.find(x => x.use.id === c.id)!.lane : 0;
  lines.value = flow.value.calls.flatMap(({ use, lane: to }) => {
    const a = use.caller ? box(use.caller.id) : start, b = box(use.id);
    if (!a || !b) return [];
    const x = a.offsetLeft + a.offsetWidth, y = a.offsetTop + NAME, end = b.offsetLeft - 1, at = b.offsetTop + NAME, chosenId = selectedCall.value;
    // A call back to an earlier system goes between two rows, where no card is.
    const path = to > lane(use.caller) ? `M ${x} ${y} H ${x + TURN} V ${at} H ${end}` : `M ${x} ${y} H ${x + TURN} V ${b.offsetTop - GAP / 2} H ${end - TURN} V ${at} H ${end}`;
    return [{ id: use.id, path, strong: chosenId !== undefined && (chosenId === use.id || chosenId === use.caller?.id) }];
  });
}
const observer = new ResizeObserver(draw);
onMounted(() => { observer.observe(grid.value!); draw(); });
onBeforeUnmount(() => observer.disconnect());
watch([cards, chosen], () => nextTick(draw));
/** Brings a call, or the first one of a system, into view. */
defineExpose({ show(key: string) { const e = model.entity(key); grid.value?.querySelector(`[data-key="${CSS.escape(e?.kind === 'assignment' ? callKey(e.use.id) : key)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } });
</script>
<template>
  <div class="flow" role="region" aria-label="Systems and calls" tabindex="0">
    <div ref="grid" class="grid" :style="{ gridTemplateColumns: `repeat(${flow.lanes.length}, 184px)`, rowGap: `${GAP}px` }">
      <svg aria-hidden="true" :width="size.width" :height="size.height">
        <defs><marker :id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto" markerUnits="userSpaceOnUse"><path d="M1 1l6 3-6 3" fill="none" stroke="context-stroke" /></marker></defs>
        <path v-for="l in [...lines].sort((a, b) => Number(a.strong) - Number(b.strong))" :key="l.id" :data-line="l.id" :d="l.path" :class="{ strong: l.strong }" :marker-end="`url(#${arrow})`" />
      </svg>
      <section v-for="(l, i) in flow.lanes" :key="l.id" class="lane" :aria-label="l.title">
        <h2 :style="{ gridColumn: i + 1, gridRow: 1 }"><button v-if="l.system" class="system cut" :data-key="l.system.id" :class="{ on: selected === l.system.id }" :aria-pressed="selected === l.system.id" :title="`Show the properties of ${l.title}`" @click="emit('select', l.system.id)">{{ l.title }}</button><span v-else class="system wrong cut" :title="l.title">{{ l.title }}</span></h2>
        <p v-if="l.starts" class="card start" :style="{ gridColumn: 1, gridRow: 2 }"><strong>Starts the integration</strong><span v-if="!flow.calls.length" class="muted">It makes no calls yet</span></p>
        <button
          v-for="c in cards.filter(x => x.lane === i)" :key="c.use.id" class="card" :data-call="c.use.id" :data-key="callKey(c.use.id)" :style="{ gridColumn: i + 1, gridRow: c.row + 2 }"
          :class="{ on: selectedCall === c.use.id, uses: uses(c) }" :aria-pressed="selectedCall === c.use.id" @click="emit('select', callKey(c.use.id))"
        >
          <strong>{{ callTitle(c.use) }}</strong>
          <span v-if="contractOf({ ...c.use.face!, address: undefined })">{{ contractOf({ ...c.use.face!, address: undefined }) }}</span>
          <span v-if="c.use.face?.address">{{ c.use.face.address }}</span>
          <span class="muted">{{ calledBy(c.use) }}</span>
          <span v-if="c.open" class="open"><span v-if="c.level" class="level" :class="c.level" aria-hidden="true">{{ c.level === 'error' ? '✕' : '!' }}</span>{{ c.open }}</span>
        </button>
      </section>
    </div>
  </div>
</template>
<style scoped>
.flow { flex: 1 1 0; min-width: 220px; overflow: auto; background: var(--canvas); }
.grid { position: relative; display: grid; column-gap: 40px; align-items: start; width: max-content; padding: 0 28px 28px; }
.lane { display: contents; }
/* Behind the cards, which are solid. */
svg { position: absolute; inset: 0; pointer-events: none; }
svg > path { fill: none; stroke: var(--link); stroke-width: 1.4; stroke-linejoin: round; }
svg > path.strong { stroke: var(--accent); stroke-width: 2; }
h2 { position: sticky; top: 0; z-index: 2; margin: 0 -8px; padding: 8px 8px 0; background: var(--canvas); font-size: var(--text-title); }
.system { display: block; width: 100%; padding: 0 8px; text-align: left; font-weight: var(--strong); line-height: 28px; border-radius: 0; border-bottom: 1px solid var(--control); }
.system.on { background: var(--selected); }
.wrong { color: var(--error); }
.card { position: relative; z-index: 1; display: grid; gap: 2px; width: 100%; padding: 7px 10px 8px; text-align: left; overflow-wrap: anywhere; background: var(--raised); border: 1px solid var(--control); border-radius: var(--radius-large); }
button.card:hover { background: linear-gradient(var(--hover), var(--hover)) var(--raised); }
.card.uses { border-color: var(--accent); }
.card.on, button.card.on:hover { background: var(--selected); border-color: var(--accent); }
.start { background: var(--panel); border-style: dashed; }
.open { display: flex; gap: 6px; }
.level { flex: none; margin-left: 0; }
</style>
