<script setup lang="ts">
// A question that needs an answer before something is changed or lost. The rest of the window stays usable.
import { onMounted, useTemplateRef } from 'vue';
import type { Question } from '../session';
const { question } = defineProps<{ question: Question }>();
const box = useTemplateRef('box'), before = document.activeElement as HTMLElement | null;
onMounted(() => box.value!.querySelector('button')!.focus());
function answer(a?: string) {
  question.done(a);
  if (before?.isConnected) before.focus({ preventScroll: true });
}
</script>
<template>
  <div ref="box" class="question" role="alertdialog" aria-label="Question" :aria-describedby="question.items?.length ? 'question question-items' : 'question'" @keydown.esc.stop="answer()">
    <p id="question">{{ question.text }}</p>
    <ul v-if="question.items?.length" id="question-items" tabindex="0" aria-label="What this affects"><li v-for="i in question.items" :key="i">{{ i }}</li></ul>
    <button class="bordered" @click="answer()">Cancel</button>
    <button v-for="a in question.answers" :key="a" class="bordered" @click="answer(a)">{{ a }}</button>
  </div>
</template>
<style scoped>
.question { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: none; padding: 5px var(--edge); background: var(--selected); border-bottom: 1px solid var(--line); }
p { margin-right: 8px; }
ul { order: 1; flex: 1 0 100%; max-height: 132px; overflow: auto; list-style-position: inside; }
</style>
