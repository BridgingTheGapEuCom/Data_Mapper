import type { ExportRequest, ImportAnswer, ImportRequest } from '../domain/convert/convert';
import { LIMITS, type Conversion } from '../domain/convert/report';
import type { OriginalFacts } from '../domain/convert/onlyOriginal';
import type { RereadAnswer, RereadRequest } from '../domain/convert/reread';
import type { UpdateAnswer, UpdateRequest } from '../domain/convert/update';
import type { Request } from './convert.worker';

/** Work in the background. When it is stopped, "done" is never answered. */
export interface Job<T> { done: Promise<T>; stop: () => void }

function run<T>(request: Request): Job<T> {
  const worker = new Worker(new URL('./convert.worker.ts', import.meta.url), { type: 'module' });
  let timer = 0;
  const stop = () => { clearTimeout(timer); worker.terminate(); };
  const done = new Promise<T>((resolve, reject) => {
    timer = window.setTimeout(() => { stop(); reject(new Error(`it took more than ${LIMITS.seconds} seconds and was stopped`)); }, LIMITS.seconds * 1000);
    worker.onmessage = ({ data }: MessageEvent<{ answer: T } | { failed: string }>) => { stop(); if ('failed' in data) reject(new Error(data.failed)); else resolve(data.answer); };
    worker.onerror = e => { stop(); reject(new Error(e.message || 'it could not be started')); };
  });
  worker.postMessage(request);
  return { done, stop };
}
export const convert = {
  importSchema: (r: ImportRequest) => run<ImportAnswer>({ import: r }),
  updateOriginal: (r: UpdateRequest) => run<UpdateAnswer>({ update: r }),
  readAgain: (r: RereadRequest) => run<RereadAnswer>({ again: r }),
  /** What only the originals say, for each field and definition. */
  originalFacts: (r: UpdateRequest) => run<OriginalFacts>({ facts: r }),
  exportSchema: (r: ExportRequest) => run<Conversion<string>>({ export: r }),
};
