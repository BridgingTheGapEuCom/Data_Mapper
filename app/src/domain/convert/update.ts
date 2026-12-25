import type { Definition, UdmDocument } from '../formats';
import { decode, encode } from './bytes';
import { changesSince, companionOf, elementsOf, importedState, type Change, type Companion } from './companion';
import { readSchema } from './convert';
import { references } from './jsonDrafts';
import { hunks, type Hunk } from './jsonText';
import { Planner, type At, type Plan } from './jsonUpdate';
import { steps } from './read';
import { compareVersions, withIds } from './versions';

// The original with the changes of the architect: planned, written, and then read again. The result is only given if
// reading it gives the UDM of the architect, and if nothing else in it is different. Otherwise nothing is made.

/** The originals in the order of the companion file, with their places relative to each other. */
export interface UpdateRequest { doc: UdmDocument; companion: Companion; files: { path: string; bytes: Uint8Array }[] }
export interface Row extends Change { state: 'updated' | 'conflict' | 'unsupported'; /** Why it is not written. */ reasons: { text: string; file?: string; line?: number; also?: string[] }[]; /** What it brings with it. */ notes: string[] }
export interface UpdateAnswer { rows: Row[]; /** Only if everything can be written. */ files?: { path: string; bytes: Uint8Array; /** Missing if it stays as it is. */ hunks?: Hunk[] }[]; /** Why nothing can be written at all. */ problem?: string }

const DEFECT = 'The result was checked, and it is not what it should be. So it is not given out, and the original stays as it is. This is a defect of the application';
const yaml = (path: string) => /\.ya?ml$/i.test(path);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const idsOf = (all: Definition[]) => all.flatMap(d => [d.id, ...'object' in d.type ? d.type.object.elements.map(e => e.id) : []]);

export async function updateOriginal({ doc, companion, files }: UpdateRequest): Promise<UpdateAnswer> {
  const changes = changesSince(companion, doc).filter(c => !c.own), all = (state: Row['state'], text: string): Row[] => changes.map(c => ({ ...c, state, reasons: [{ text }], notes: [] }));
  if (!changes.length) return { rows: [], files };
  if (doc.source?.format !== 'json-schema') return { rows: all('unsupported', 'Writing changes into this format is not possible yet') };
  const stop = (problem: string): UpdateAnswer => ({ rows: all('unsupported', 'See above'), problem }), request = { files, main: files[0].path, used: [], version: companion.import.version, picked: companion.import.picked ?? {} };
  const first = await readSchema({ ...request, chosen: companion.import.chosen }), found = first.answer.conversion.result, { sources, owners } = first;
  if (!found || !sources || !owners) return stop('The original cannot be read any more');

  // ---- the same things in the import, in the imported state, and now ----
  const was = importedState(companion, elementsOf(doc.definitions)), [a, b] = [found, was].map(idsOf), name = new Map(a.map((id, i) => [id, b[i]])), files0 = [...sources.placed.keys()];
  const places = (ids: string[], links: Record<string, string[]>) => ids.map(id => links[id] ?? []), at = Object.fromEntries(Object.entries(companion.imported).flatMap(([id, d]) => [[id, d.at] as const, ...Object.entries(d.fields ?? {}).map(([k, f]) => [k, f.at] as const)]));
  if (a.length !== b.length || !equal(places(a, first.answer.links), places(b, at))) return stop('This version of the application reads the original in another way than the one that imported it. So it is not certain which place belongs to which field. Connect the schema with its original again');
  const id = (x: string) => name.get(x) ?? x, read = withIds(found, id), there = new Set(idsOf(doc.definitions));
  const { ids } = compareVersions(was, doc.definitions, Object.fromEntries(b.filter(x => there.has(x)).map(x => [x, x]))), back = new Map([...ids].map(([now, old]) => [old, now]));
  // Something new can have an ID that something else had.
  const now = withIds(doc.definitions, x => ids.get(x) ?? (b.includes(x) ? `new ${x}` : x));
  const links = Object.fromEntries(Object.entries(at).map(([k, all]) => [k, all.map((l): At => { const [, n, pointer] = /^(\d+)#([^]*)$/.exec(l)!; return { file: files0[Number(n)], pointer }; })]));
  // Something that is read differently now would be written with a wrong idea of what it was.
  const moved = compareVersions(was, read, Object.fromEntries(b.map(x => [x, x]))).different.filter(d => changes.some(c => (ids.get(c.id) ?? c.id) === d.id));
  if (moved.length) return stop(`This version of the application reads "${moved[0].at}" in another way than the one that imported it. Connect the schema with its original again`);

  // ---- the plan ----
  const planner = new Planner({ sources, owners: new Map([...owners].map(([k, v]) => { const [, own, items] = /^([^]*?)((?: item)*)$/.exec(k)!; return [id(own) + items, v]; })), links, was, now, picked: companion.import.picked ?? {}, text: file => yaml(file) ? undefined : decode(files[files0.indexOf(file)].bytes) });
  const plan = planner.run(), line = (p?: At) => p && sources.placed.get(p.file)?.parsed.line(p.pointer), rows = rowsOf(changes, plan, x => ids.get(x) ?? x, x => back.get(x) ?? x, line);
  if (rows.some(r => r.state !== 'updated')) return { rows };

  // ---- the result, and the checks ----
  const made = files.map((f, i) => { const w = plan.texts.get(files0[i]); return w ? { path: f.path, bytes: encode(w.text, f.bytes), hunks: hunks(decode(f.bytes), w), said: w.value } : { path: f.path, bytes: f.bytes }; });
  const wrong = (why: string): UpdateAnswer => ({ rows, problem: `${DEFECT} (${why}).` });
  if (!plan.texts.size) return wrong('nothing was written');
  const main = files0[0], key = (k: string) => k && plan.moved({ file: main, pointer: k }).pointer, picked = Object.fromEntries(Object.entries(companion.import.picked ?? {}).map(([k, v]) => { const i = k.indexOf('#'), m = plan.moved({ file: k.slice(0, i), pointer: k.slice(i + 1) }); return [`${m.file}#${m.pointer}`, v]; }));
  const gone = new Set(was.filter(d => d.name && !now.some(n => n.id === d.id)).map(d => links[d.id]?.[0]?.pointer)), chosen = [...companion.import.chosen.filter(k => !k || !gone.has(k)).map(key), ...plan.added];
  const second = await readSchema({ ...request, files: made, chosen, picked }), result = second.answer.conversion.result;
  // Outside of the planned places, each file is letter for letter the same. The copy is compared with the original itself.
  for (const [i, f] of files.entries()) { const w = plan.texts.get(files0[i]); if (w?.edits && !untouched(decode(f.bytes), decode(made[i].bytes), w.edits)) return wrong('a place that nobody wanted to change is different'); }
  // 1 and 2: each file says exactly what was planned. What was not planned is the same as before, because the plan is made from the original.
  for (const [i, m] of made.entries()) if (m.said !== undefined) { const got = second.sources?.placed.get(files0[i])?.parsed.value; if (!equal(got, m.said)) return wrong('the text does not say what was planned'); }
  if (!result) {
    // The file says what was planned, but nobody could use it: such as a minimum above the maximum.
    const n = second.answer.conversion.notes.find(n => n.outcome === 'blocking');
    return n ? { rows: rows.map(r => ({ ...r, state: 'conflict', reasons: [{ text: `With ${rows.length > 1 ? 'these changes' : 'this change'}, the original could not be imported any more: ${n.at ? `${n.at}: ` : ''}${n.text}` }] })) } : wrong('it cannot be read');
  }
  // 3: every reference that led somewhere still does.
  const lost = (s: typeof sources) => [...s.placed].flatMap(([file, { parsed }]) => references(parsed.value).filter(r => { try { s.target(file, r.at, r.reference); return false; } catch { return true; } })), before = lost(sources).length, after = lost(second.sources!);
  if (after.length > before) { const r = after[0]; return { rows: rows.map(x => x.gone ? { ...x, state: 'conflict', reasons: [{ text: `"${r.reference}" in the original still refers to something that would be gone`, file: main }] } : x), ...!rows.some(x => x.gone) && { problem: `${DEFECT} ("${r.reference}" leads to nothing).` } }; }
  // 5: imported again, it is the UDM of the architect, except for what the import has changed from the start.
  const against = (definitions: Definition[], links: Record<string, string[]>) => { const c = compareVersions(doc.definitions, definitions); return changesSince(companionOf(doc, companion.files, { links, definitions, import: companion.import }, c.ids), doc).filter(x => !x.own); };
  const from = (x: string) => back.get(x) ?? x, known = new Set(changes.map(c => c.id)), always = new Set(changesSince(companionOf(doc, companion.files, { links: first.answer.links, definitions: read.map(d => d), import: companion.import }, back), doc).filter(c => !c.own && !known.has(from(c.id))).map(c => `${c.id} ${c.text}`));
  // Some names were never in the original: the import makes them from the place. They are not a difference.
  const placed = new Map(was.filter(d => d.name && links[d.id]?.[0] && !['$defs', 'definitions'].includes(steps(links[d.id][0].pointer).at(-2)!) && links[d.id][0].pointer).map(d => { const m = plan.moved(links[d.id][0]); return [`${files0.indexOf(m.file)}#${m.pointer}`, now.find(n => n.id === d.id)?.name]; }));
  for (const d of result) { const name = d.name && placed.get(second.answer.links[d.id]?.[0] ?? ''); if (name) d.name = name; }
  const rest = against(result, second.answer.links).filter(c => !always.has(`${c.id} ${c.text}`));
  if (rest.length) return check(rows, rest);
  // What the import says about the result is what it said about the original. A new difference would be a loss that nobody planned.
  const said = (n: typeof first.answer.conversion.notes) => Map.groupBy(n.filter(x => x.significant), x => x.code), [old, next] = [first, second].map(x => said(x.answer.conversion.notes));
  for (const [code, list] of next) if (list.length > (old.get(code)?.length ?? 0) && !rows.some(r => r.text === 'was added') && code !== 'implied-type') { const n = list.find(l => !old.get(code)?.some(o => o.at === l.at)) ?? list[0]; return check(rows, [{ id: '', at: n.at, text: n.text }]); }
  return { rows, files: made.map(({ path, bytes, hunks }) => ({ path, bytes, ...hunks && { hunks } })) };
}

function untouched(before: string, after: string, edits: { from: number; to: number; text: string }[]): boolean {
  let old = 0, now = 0;
  for (const e of edits.toSorted((a, b) => a.from - b.from || a.to - b.to)) {
    if (e.from < old || before.slice(old, e.from) !== after.slice(now, now + e.from - old) || !after.startsWith(e.text, now + e.from - old)) return false;
    now += e.from - old + e.text.length; old = e.to;
  }
  return before.slice(old) === after.slice(now);
}

/** Something in the original stands behind this that the plan did not see. It is said at the change, not hidden. */
function check(rows: Row[], rest: Change[]): UpdateAnswer {
  const text = (c: Change) => `With this change, reading the original again gives something else: ${c.at} ${c.text}. So the original has a rule here that is not followed yet`;
  const hit = rows.some(r => rest.some(c => c.id === r.id));
  return { rows: rows.map(r => { const mine = rest.filter(c => c.id === r.id || !hit); return mine.length ? { ...r, state: 'unsupported', reasons: mine.slice(0, 3).map(c => ({ text: text(c) })) } : r; }) };
}

function rowsOf(changes: Change[], plan: Plan, old: (id: string) => string, now: (id: string) => string, line: (p?: At) => number | undefined): Row[] {
  const left = new Map(plan.reasons), rows = changes.map((c): Row => {
    const id = old(c.id), reasons = left.get(id) ?? left.get(c.id) ?? left.get(`new ${c.id}`) ?? [];
    for (const k of [id, c.id, `new ${c.id}`]) left.delete(k);
    return { ...c, state: reasons.some(r => r.kind === 'conflict') ? 'conflict' : reasons.length ? 'unsupported' : 'updated', reasons: reasons.map(r => ({ text: r.text, ...r.place && { file: r.place.file, line: line(r.place) }, ...r.also && { also: r.also } })), notes: plan.notes.get(id) ?? plan.notes.get(c.id) ?? [] };
  });
  // A reason can also belong to something that a change leads to.
  for (const [id, reasons] of left) rows.push({ id: now(id), at: steps(reasons[0].place?.pointer ?? '').filter(s => s !== 'properties').slice(-2).join(' / ') || 'The schema', text: 'has to be changed too', state: reasons.some(r => r.kind === 'conflict') ? 'conflict' : 'unsupported', reasons: reasons.map(r => ({ text: r.text, ...r.place && { file: r.place.file, line: line(r.place) }, ...r.also && { also: r.also } })), notes: [] });
  return rows;
}
