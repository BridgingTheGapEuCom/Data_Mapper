import { computed, shallowRef, watch } from 'vue';
import { changesSince, readCompanion, type Change, type Companion } from '../../domain/convert/companion';
import { sha256 } from '../../domain/convert/sha256';
import { contentOf, linksOf, originalsOf, type ProjectFile } from '../../domain/project';
import type { Session } from '../session';

/** What a schema has to do with its original. */
export type Original =
  /** It has none, or it is not known where its fields come from. */ | { state: 'apart'; /** Why the links that it has cannot be used. */ problem?: string }
  | { state: 'reading' }
  | { state: 'connected'; companion: Companion; changes: Change[]; files: { path: string; bytes: Uint8Array }[] };

/** A file as it is in the folder, or as it will be written. Its text would not say how it was written. */
export async function bytesOf(session: Session, path: string): Promise<Uint8Array | undefined> {
  const f = session.project.value?.files.get(path), folder = session.folder.value;
  if (!f) return undefined;
  if (f.bytes) return f.bytes;
  const there = await folder?.bytes(path), text = contentOf(f);
  // A file of this session that is only a text is what will be written.
  return there ?? (typeof text === 'string' ? new TextEncoder().encode(text) : undefined);
}

/** A checksum is made once for each file that was read. */
const read = new WeakMap<ProjectFile, Promise<{ bytes: Uint8Array; sum: string } | undefined>>();
export function useOriginal(session: Session, path: () => string | undefined) {
  const checked = shallowRef<{ companion: Companion; files: { path: string; bytes: Uint8Array }[] } | { problem: string }>(), schema = computed(() => { const at = path(); return at === undefined ? undefined : session.project.value?.schemas.find(s => s.path === at); });
  /** The file with the links. It stays the same object while only the schema is changed. */
  const links = computed(() => { const s = schema.value, [at] = s ? linksOf(s) ?? [] : []; return at === undefined ? undefined : { at, value: session.project.value!.source.parse(at) }; });
  const companion = computed(() => links.value && schema.value ? readCompanion(links.value.value, schema.value.doc) : undefined);
  const wanted = computed(() => { const c = companion.value, s = schema.value; return c && s && !('problem' in c) ? { c, all: originalsOf(s) } : undefined; });
  let turn = 0;
  // Every change of the schema reads the project again, but these files stay the same objects.
  watch(() => [idOf(links.value?.value), ...wanted.value?.all.flatMap(p => [p, idOf(session.project.value!.files.get(p))]) ?? []].join('\n'), async () => {
    const mine = ++turn, w = wanted.value;
    checked.value = undefined;
    if (!w) return;
    const files: { path: string; bytes: Uint8Array }[] = [];
    for (const [i, p] of w.all.entries()) {
      const f = session.project.value?.files.get(p);
      let got: { bytes: Uint8Array; sum: string } | undefined;
      try {
        const job = f && (read.get(f) ?? bytesOf(session, p).then(bytes => bytes && { bytes, sum: sha256(bytes) }));
        if (f && job) read.set(f, job);
        got = await job;
      } catch { if (f) read.delete(f); }
      if (mine !== turn) return;
      if (!got) { checked.value = { problem: `The original ${p} is not there, or cannot be read` }; return; }
      if (got.sum !== w.c.files[i].sha256) { checked.value = { problem: `The original ${p} was changed after the import, so the links would lead to wrong places` }; return; }
      files.push({ path: p, bytes: got.bytes });
    }
    checked.value = { companion: w.c, files };
  }, { immediate: true });
  return computed((): Original => {
    const c = companion.value, x = checked.value;
    if (!c || !schema.value) return { state: 'apart' };
    if ('problem' in c) return { state: 'apart', problem: c.problem };
    if (!x) return { state: 'reading' };
    if ('problem' in x) return { state: 'apart', problem: x.problem };
    return { state: 'connected', ...x, changes: changesSince(c, schema.value.doc) };
  });
}
const ids = new WeakMap<object, number>();
let count = 0;
/** Whether something is still the same object, as a value that can be compared. */
const idOf = (x: unknown): string => typeof x !== 'object' || x === null ? String(x) : String(ids.get(x) ?? ids.set(x, ++count).get(x));
/** What the changes come to, in words. Those that only UDM has do not concern the original. */
export const changesText = (all: Change[]) => all.length ? `${all.length.toLocaleString('en')} ${all.length === 1 ? 'change' : 'changes'} since the import` : 'No changes since the import';
