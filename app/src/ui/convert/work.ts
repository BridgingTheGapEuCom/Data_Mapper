import { nextTick, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import type { Job } from '../../platform/convert';

/** The latest of several conversions in the background. A new one takes the place of the one before. */
export function useWork<T>(first: Readonly<Ref<HTMLElement | null>>) {
  const answer = shallowRef<T>(), busy = ref(false), problem = ref('');
  let job: Job<T> | undefined, timer = 0;
  function stop() { clearTimeout(timer); job?.stop(); job = undefined; busy.value = false; }
  function start(make: () => Job<T>, wait = 0) {
    stop();
    busy.value = true; problem.value = '';
    timer = window.setTimeout(async () => {
      let mine: Job<T> | undefined;
      try { mine = job = make(); const a = await mine.done; if (job === mine) answer.value = a; }
      catch (e) { if (job === mine) { answer.value = undefined; problem.value = `This did not work: ${(e as Error).message}`; } }
      if (job === mine) busy.value = false;
    }, wait);
  }
  // A button such as "Stop" goes away when it has done its work. The focus must not go with it.
  watch([answer, busy], async () => {
    const before = document.activeElement;
    await nextTick();
    if (before && !before.isConnected) first.value?.focus({ preventScroll: true });
  });
  onBeforeUnmount(stop);
  return { answer, busy, problem, start, cancel: () => { stop(); answer.value = undefined; problem.value = 'Stopped'; }, clear: () => { stop(); answer.value = undefined; problem.value = ''; } };
}
