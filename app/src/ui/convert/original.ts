import { computed, onBeforeUnmount, shallowRef, toRaw, watch, type Ref } from 'vue';
import { changesSince, readCompanion, type Change, type Companion } from '../../domain/convert/companion';
import { sameBytes, type Neighbour } from '../../domain/convert/together';
import type { OriginalFacts } from '../../domain/convert/onlyOriginal';
import { sha256 } from '../../domain/convert/sha256';
import { contentOf, fileName, folderOf, linksOf, originalsOf, type ProjectFile } from '../../domain/project';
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
  // Only asked for where the changes are shown: comparing a large schema takes time, and it changes with each edit.
  const changes = computed(() => { const c = companion.value, s = schema.value; return !c || !s || 'problem' in c ? [] : changesSince(c, s.doc); });
  return computed((): Original => {
    const c = companion.value, x = checked.value;
    if (!c || !schema.value) return { state: 'apart' };
    if ('problem' in c) return { state: 'apart', problem: c.problem };
    if (!x) return { state: 'reading' };
    if ('problem' in x) return { state: 'apart', problem: x.problem };
    return { state: 'connected', ...x, get changes() { return changes.value; } };
  });
}
/** Files with their places relative to each other, so that the references between them work. */
export function relative(files: { path: string; bytes: Uint8Array }[]): { path: string; bytes: Uint8Array }[] {
  if (!files.length) return [];
  const all = files.map(f => ({ ...f, way: folderOf(f.path).split('/') })), same = all.map(f => f.way).reduce((a, b) => { const n = a.findIndex((s, i) => s !== b[i]); return n < 0 ? a : a.slice(0, n); });
  return all.map(f => ({ path: f.path.split('/').slice(same.length).join('/'), bytes: f.bytes }));
}
/** The other schemas of the project that were imported from one of these files, or from one with the same name. */
export async function neighbours(session: Session, path: string, mine: { path: string; bytes: Uint8Array }[]): Promise<Neighbour[]> {
  const out: Neighbour[] = [], project = session.project.value, called = new Set(mine.map(f => fileName(f.path).toLowerCase()));
  for (const s of project?.schemas ?? []) {
    const all = originalsOf(s);
    if (s.path === path || !all.length) continue;
    const got = await Promise.all(all.map(async p => { try { const b = await bytesOf(session, p); return b && { path: p, bytes: b }; } catch { return undefined; } })), files = got.filter(f => f !== undefined);
    if (!files.some(f => called.has(fileName(f.path).toLowerCase()) || mine.some(m => sameBytes(m.bytes, f.bytes)))) continue;
    const [at] = linksOf(s) ?? [], c = at === undefined ? undefined : readCompanion(project!.source.parse(at), s.doc), usable = c && !('problem' in c) && files.length === all.length && files.every((f, i) => sha256(f.bytes) === c.files[i]?.sha256);
    out.push({ path: s.path, name: s.doc.name ?? fileName(s.path), doc: toRaw(s.doc), files: relative(files), ...usable && { companion: toRaw(c as Companion) } });
  }
  return out;
}
/** When this is different, another schema or one of its files is. */
export const othersState = (session: Session, path: string) => session.project.value?.schemas.filter(s => s.path !== path && originalsOf(s).length).flatMap(s => [s.path, ...linksOf(s) ?? [], ...originalsOf(s)].map(p => idOf(session.project.value!.files.get(p)))).join() ?? '';
export interface Said { facts?: OriginalFacts; problem?: string }
/** What only the original says. It only depends on the original and the links, so it is found once and not after each change. */
const said = new WeakMap<Companion, OriginalFacts>();
export function useOnlyOriginal(session: Session, path: string, original: Readonly<Ref<Original>>) {
  const found = shallowRef<Said>({});
  let job: ReturnType<Session['platform']['convert']['originalFacts']> | undefined;
  const stop = () => { job?.stop(); job = undefined; };
  watch(() => original.value.state === 'connected' ? original.value.companion : undefined, async companion => {
    stop();
    const known = companion && said.get(companion);
    found.value = { facts: known, problem: known?.problem };
    const o = original.value, doc = session.project.value?.schemas.find(s => s.path === path)?.doc;
    if (!companion || found.value.facts || o.state !== 'connected' || !doc) return;
    let mine: typeof job;
    try {
      mine = job = session.platform.convert.originalFacts({ doc: toRaw(doc), companion: toRaw(companion), files: o.files });
      const facts = await mine.done;
      said.set(companion, facts);
      if (job === mine) found.value = { facts, problem: facts.problem };
    } catch (e) { if (job === mine) found.value = { problem: `It could not be read: ${(e as Error).message}` }; }
  }, { immediate: true });
  onBeforeUnmount(stop);
  return found;
}
const ids = new WeakMap<object, number>();
let count = 0;
/** Whether something is still the same object, as a value that can be compared. */
const idOf = (x: unknown): string => typeof x !== 'object' || x === null ? String(x) : String(ids.get(x) ?? ids.set(x, ++count).get(x));
/** What the changes come to, in words. Those that only UDM has do not concern the original. */
export const changesText = (all: Change[]) => all.length ? `${all.length.toLocaleString('en')} ${all.length === 1 ? 'change' : 'changes'} since the import` : 'No changes since the import';
