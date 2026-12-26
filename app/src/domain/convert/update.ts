import type { Definition, UdmDocument } from '../formats';
import { leftOf } from '../rules';
import { decode, encode } from './bytes';
import type { FormatId } from './adapter';
import { changesSince, companionOf, elementsOf, idsOf, importedState, placesIn, UNMARKED, type Change, type Companion, type Decision } from './companion';
import { readSchema } from './convert';
import { around, mediaOf, mirrored, placeIn, resolved, stateOf as stateNow, undone, validDecisions, type Step } from './decide';
import { references, SCHEMA_MAPS, visit } from './jsonDrafts';
import { effects } from './jsonEffects';
import { copyable, kept, plain as same } from './jsonKept';
import { shapeOf, type Usage } from './jsonReach';
import { hunks, JsonText, type Hunk, type Text } from './jsonText';
import { nearest, Planner, type At, type Choice, type Plan, type Reason, type Way } from './jsonUpdate';
import { tighter } from './limits';
import { isObject, step, steps, valueAt } from './read';
import { refusals } from './openapiRefuse';
import { ApiNames, callers, type Callers, type Side } from './openapiNames';
import { ApiPlaces, useText, wireText, writtenAlike, type ApiUse } from './openapiPlaces';
import type { Sources } from './sources';
import { spreads, type Twin } from './openapiParts';
import { aroundApi, JSON_SCHEMA, WRITES } from './surround';
import { compared, type Beside, type Neighbour } from './together';
import { compareVersions, withIds } from './versions';

// The original with the changes of the architect: planned, written, and then read again. The result is only given if
// (1) nothing outside of the planned places is different, (2) everything that only the original knows is still there,
// (3) no other alternative or condition gets another meaning, and (4) reading it gives the UDM of the architect.
// These checks do not know the plan. That a file can be read, or that UDM is right, is not taken as a proof of the rest.

type File = { path: string; bytes: Uint8Array };
/** The originals in the order of the companion file, with their places relative to each other. */
export interface UpdateRequest {
  doc: UdmDocument; companion: Companion; files: File[];
  /** Other schemas of the project. They can come from the same files, and want to change them too. */ others?: Neighbour[];
  /** Only this change is asked about, with this answer for each other type of its content. By the place of the content. */ scope?: { id: string; media: Record<string, 'for-all' | 'only-here'> };
}
/** What can be decided. It was tried, and its result has passed all checks. */
export interface Option {
  choice: Choice | 'undo'; rule: string; about: string; mirror?: 'fields' | 'all'; twins?: Twin[];
  /** For "for-all": what changes in the original, and what else gets it. */ impact?: Impact;
  /** "for-all" can need more than one place of the original. These are decided with it. */ then?: Step[];
  /** What it brings with it, in words. */ notes: string[]; /** What changes in UDM too. */ follow: { id: string; at: string; text: string }[]; /** What is different in the original, with only this change. */ pieces: ({ path: string } & Hunk)[]; more: number; /** All files that would be different. */ files: string[];
}
interface Answered { got: Outcome; /** The next question, and what it can be answered with. */ further?: { text: string; ways: Way[] }; step: Step; now: { alone: UdmDocument; doc: UdmDocument; companion: Companion } }
const doubt = (unsure: string[]): Why[] => unsure.slice(0, 3).map(text => ({ text: `It cannot be changed for everything that uses it, because it is not certain what that is: ${text}` }));
/** So many places of the original are followed for one answer. */
const MOST = 20;
export interface Impact {
  /** The parts of the original that change, for everything that uses them. */ source: { file: string; line?: number }[];
  /** They come from the same part too, but UDM says nothing else about them afterwards. */ stay: { id: string; at: string }[];
  /** What UDM does not show, and that changes too. It has to be acknowledged. */ usages: Usage[];
  /** The operations of the API that get the change, and what is certain for their callers. Never that they are compatible. */ api?: { uses: Used[]; unsure: string[]; callers: Callers };
  /** Whose schema it is. */ owner?: { kind: 'schema' | 'part' | 'operation' | 'address'; name?: string };
  /** The content is written once for each of its types. The first one is the one that UDM has. For the others, it has to be said. */ media?: { of: Occurs; others: (Occurs & { about: string; choice: 'for-all' | 'only-here' })[] };
}
export interface Occurs { media: string; file: string; line?: number; uses: Used[] }
/** "chosen": the import took this operation. */
export type Used = ApiUse & { chosen: boolean };
interface Why { text: string; file?: string; line?: number; also?: string[] }
export interface Row extends Change { state: 'updated' | /** It can be written after somebody has agreed to what it does to the API. */ 'confirm' | 'conflict' | 'unsupported'; /** The operations that use it. */ uses?: Used[]; /** Why it is not written. */ reasons: Why[]; /** What it brings with it. */ notes: string[]; options?: Option[] }
export interface UpdateAnswer {
  rows: Row[];
  /** Only if everything can be written. */ files?: (File & { /** Missing if it stays as it is. */ hunks?: Hunk[]; /** What is different in it, and for which changes. */ places?: Changed[] })[];
  /** Other schemas that come from the same files. */ others?: Beside[];
  /** What would have been written, if another schema stands against it. */ planned?: { path: string; hunks?: Hunk[]; places?: Changed[] }[];
  /** Why nothing can be written at all. */ problem?: string;
  /** How many rules, remarks and extensions that only the original has were compared, and are the same. */ facts?: number;
  /** There was no time to try everything that could be decided. */ unfinished?: boolean;
  /** It is not known whether what is not refused can be written. */ unchecked?: boolean;
}
/** A declaration in a file that is written again. "ids" are the fields and definitions that wanted it. */
export interface Changed { name: string; line?: number; how: 'change' | 'name' | 'reference' | 'new'; ids: string[] }
interface Outcome extends UpdateAnswer { reasons: Map<string, Reason[]> }

const DEFECT = 'The result was checked, and it is not what it should be. So it is not given out, and the original stays as it is. This is a defect of the application';
const yaml = (path: string) => /\.ya?ml$/i.test(path);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const placeOf = (at: string, files: string[]): At => { const [, n, pointer] = /^(\d+)#([^]*)$/.exec(at)!; return { file: files[Number(n)], pointer }; };

export async function updateOriginal(request: UpdateRequest): Promise<UpdateAnswer> {
  const { files, others } = request, twice = files.find((f, i) => files.findIndex(x => x.path.toLowerCase() === f.path.toLowerCase()) < i);
  if (twice) return { rows: [], problem: `Two of the files would be written as "${twice.path}"` };
  const answer = await own(request);
  if (!others?.length || request.scope) return answer;
  const beside: Beside[] = [];
  // Another version of this schema is no other wish: it is this one at another time. It is only named.
  for (const o of others) { const x = await compared({ was: files, now: answer.files }, o, o.doc.id === request.doc.id, async () => { const { doc, files, companion } = o; try { return companion && (await attempt({ doc, files, companion }, validDecisions(companion, doc))).files; } catch { return undefined; } }); if (x) beside.push(x); }
  // One of two different wishes for the same place would be lost, and nobody has chosen between them.
  if (beside.some(x => x.conflicts.length)) { answer.planned = answer.files?.map(({ path, hunks, places }) => ({ path, hunks, places })); delete answer.files; }
  return { ...answer, ...beside.length && { others: beside } };
}
async function own(request: UpdateRequest): Promise<UpdateAnswer> {
  const { doc, companion } = request, first = await attempt(request, validDecisions(companion, doc)), { reasons, ...answer } = first, refused = () => answer.rows.filter(r => r.state !== 'updated');
  if (!refused().length || answer.problem || !WRITES.has(doc.source?.format as FormatId)) return answer;
  // Each way out is tried by itself: with only this one change, and with everything that is checked for an export.
  const started = performance.now(), late = () => performance.now() - started > 10_000, all = new Set(answer.rows.filter(r => r.id).map(r => r.id)), changed = new Set(changesSince(companion, doc).filter(c => !c.own).map(c => c.id));
  // Most checks need a result, and there is none while something is refused. So the others are carried out without it:
  // only then is it certain that nothing stands against them.
  for (let n = -1; n !== refused().length && answer.rows.length > refused().length;) {
    n = refused().length;
    const others = late() || refused().some(r => !changed.has(r.id)) ? undefined : undone(doc, companion, new Set(refused().map(r => r.id))), got = others && await attempt({ ...request, doc: others }, validDecisions(companion, others));
    if (!got || got.problem) { answer.unchecked = true; break; }
    const found = new Map(got.rows.filter(r => r.state !== 'updated').map(r => [r.id, r]));
    if (!got.files && ![...found.keys()].some(id => answer.rows.some(r => r.id === id && r.state === 'updated'))) { answer.unchecked = true; break; }
    answer.rows = answer.rows.map(r => r.state === 'updated' ? found.get(r.id) ?? r : r);
    got.reasons.forEach((v, k) => { if (!reasons.has(k)) reasons.set(k, v); });
  }
  for (const row of refused().filter(r => !request.scope || r.id === request.scope.id)) {
    if (late()) { answer.unfinished = true; break; }
    if (!changed.has(row.id)) continue;
    const options: Option[] = [], rest = new Set([...all].filter(id => id !== row.id && changed.has(id))), without = (ids: Set<string>) => ids.size ? undone(doc, companion, ids) : doc;
    // What this change refers to can be new itself. Then it stays, because one is nothing without the other.
    let alone = without(rest);
    if (!alone) { for (const r of answer.rows) if (r.text === 'was added' && doc.definitions.some(d => d.id === r.id)) rest.delete(r.id); alone = without(rest); }
    const said = row.reasons.length;
    let last = '';
    for (const question of reasons.get(row.id)?.flatMap(r => r.ways ?? []) ?? []) {
      if (!alone || late()) continue;
      // Without knowing everything that changes, nobody could agree to it.
      if (question.shared?.unsure.length) { row.reasons = [...row.reasons, ...doubt(question.shared.unsure)]; continue; }
      const own = validDecisions(companion, doc).filter(d => d.on === row.id && !rest.has(d.on)), files = first.names ?? [];
      let failed = '';
      const aboutOf = (way: Way) => `${request.files.findIndex((_, i) => files[i] === way.place.file)}#${way.place.pointer}`;
      /** One answer, tried. It works, or it leads to the next question, or it is nothing. */
      const answered = async (way: Way, now: { alone: UdmDocument; doc: UdmDocument; companion: Companion }): Promise<Answered | undefined> => {
        const about = aboutOf(way);
        for (const mirror of way.choice === 'for-all' && way.rule !== 'media' ? way.shared?.twins ? [undefined, 'all'] as const : [undefined, 'fields', 'all'] as const : [undefined]) {
          const twins = mirror && way.shared?.twins;
          const done = resolved(now.alone, now.companion, row.id, { choice: way.choice, rule: way.rule, about, mirror, twins });
          // Both states have to be possible: the one with all other changes gets the same ones.
          const whole = mirror && mirrored(now.doc, companion, row.id, mirror === 'all', twins);
          if (!done || (mirror && (!whole || whole.ids.some(id => changed.has(id) && !(twins && stateNow(whole.doc, id) === stateNow(now.doc, id)))))) continue;
          const got = await attempt({ ...request, doc: done.doc, companion: done.companion }, done.companion.decisions as Decision[]), next = got.rows.filter(r => r.state !== 'updated'), open = got.reasons.get(row.id);
          // There can be another question behind this one.
          const further = !got.files && next.length === 1 && next[0].id === row.id && !got.problem && open?.length && open.every(r => r.ways?.length && !r.ways.some(w => w.rule === way.rule && equal(w.place, way.place))) ? { text: next[0].reasons[0].text, ways: open.flatMap(r => r.ways!) } : undefined;
          failed = next[0]?.reasons.at(-1)?.text ?? '';
          if (got.files || further) return { got, further, step: { choice: way.choice, rule: way.rule, about, ...mirror && { mirror }, ...twins && { twins } }, now: { alone: done.doc, doc: whole ? whole.doc : now.doc, companion: done.companion } };
        }
        return undefined;
      };
      // Without a question about the API, the types of the content are the first question.
      let way = question.rule === 'media' ? { ...question, choice: request.scope?.media[aboutOf(question)] ?? question.choice } : question;
      let at = await answered(way, { alone, doc, companion: { ...companion, decisions: own } });
      if (!at && way.rule === 'media' && !request.scope) { way = { ...way, choice: 'only-here' }; at = await answered(way, { alone, doc, companion: { ...companion, decisions: own } }); }
      if (!at) { last = failed; continue; }
      const { step } = at, then: Step[] = [], parts = [way], further = at.further?.text;
      // "For everything" is one answer, also when several places of the original have to change for it. All of them are
      // followed to the end, because nobody could agree to consequences that are not known yet.
      if (way.choice === 'for-all' || way.rule === 'media') {
        let unsure: string[] = [];
        while (at?.further && !late() && then.length < MOST) {
          let next: Way | undefined = at.further.ways.find(w => w.choice === 'for-all');
          if (next?.shared?.unsure.length) { unsure = next.shared.unsure; break; }
          const was = at.further.text;
          failed = '';
          const fresh = next && !parts.some(p => p.rule === next!.rule && equal(p.place, next!.place)), asked = next?.rule === 'media' ? { ...next, choice: request.scope?.media[aboutOf(next)] ?? next.choice } : next;
          let on: Answered | undefined = fresh ? await answered(asked!, at.now) : undefined;
          next = asked;
          // It may still be possible for the one type that UDM has.
          if (!on && fresh && next!.rule === 'media' && !request.scope) { next = { ...next!, choice: 'only-here' }; on = await answered(next, at.now); }
          if (!on) { row.reasons = [...row.reasons, { text: next?.rule === 'media' ? `This is not possible for ${mediaOf(aboutOf(next))}: ${failed || was}` : `To change it for everything that uses it, another place has to change too, and this is not possible: ${failed || was}` }]; at = undefined; break; }
          then.push(on.step); parts.push(next!); at = on;
        }
        if (unsure.length) { row.reasons = [...row.reasons, ...doubt(unsure)]; continue; }
        if (!at) continue;
        if (at.further) { if (late()) answer.unfinished = true; else row.reasons = [...row.reasons, { text: `To change it for everything that uses it, more than ${MOST} places of the original would have to be decided` }]; continue; }
      }
      const { got } = at, follow = got.rows.filter(r => r.id !== row.id).map(({ id, at, text }) => ({ id, at, text })), pieces = got.files?.flatMap(f => f.hunks?.map(h => ({ path: f.path, ...h })) ?? []) ?? [];
      const types = parts.filter(p => p.shared?.scope), occurs = (o: { media: string; at: At; line?: number; uses: ApiUse[] }): Occurs => ({ media: o.media, file: o.at.file, line: o.line, uses: used(o.uses, companion) }), uses = got.rows.find(r => r.id === row.id)?.uses ?? [];
      const shared = parts.filter(p => p.choice === 'for-all').flatMap(p => p.shared ? [{ ...p.shared, file: p.place.file }] : []), moved = new Set([row.id, ...follow.map(f => f.id)]), holds = around(doc, moved);
      const impact: Impact | undefined = way.choice !== 'for-all' && way.rule !== 'media' ? undefined : {
        source: shared.map(({ file, line }) => ({ file, line })), usages: [...new Map(shared.flatMap(x => x.usages).map(u => [`${u.file}#${u.pointer}`, u])).values()],
        owner: parts[0].shared?.owner, ...types.length && { media: { of: occurs(types[0].shared!.scope!.of), others: types.map(p => ({ ...occurs(p.shared!.scope!), about: aboutOf(p), choice: p.choice as 'for-all' | 'only-here' })) } },
        ...shared.some(x => x.api) && { api: { uses: used([...shared.flatMap(x => x.api?.uses ?? []), ...uses], companion), unsure: [...new Set(shared.flatMap(x => x.api?.unsure ?? []))], callers: callersOf(doc, companion, [row.id, ...follow.map(f => f.id)]) } },
        stay: [...new Set(shared.flatMap(x => x.values))].filter(id => !moved.has(id) && !holds.has(id)).flatMap(id => { const at = placeIn(doc, id); return at === undefined ? [] : [{ id, at }]; }),
      };
      options.push({ ...step, ...then.length && { then }, ...impact && { impact }, follow, pieces: pieces.slice(0, 20), more: Math.max(0, pieces.length - 20), files: got.files?.filter(f => f.hunks).map(f => f.path) ?? [], notes: [...got.rows.find(r => r.id === row.id)?.notes ?? [], ...!then.length && further !== undefined ? [`Another decision is needed after this one: ${further}`] : []] });
    }
    // Only what can really be written is asked. Otherwise somebody would agree to it for nothing.
    if (row.state === 'confirm' && !options.some(o => o.impact)) {
      if (late()) answer.unfinished = true;
      else { row.state = 'unsupported'; if (row.reasons.length === said) row.reasons = [...row.reasons, { text: alone ? `Even if this is confirmed, it cannot be written${last ? `: ${last}` : ''}` : 'It cannot be tried without the other changes of this schema. Decide about them first, or take them back' }]; }
    }
    if (undone(doc, companion, new Set([row.id]))) options.push({ choice: 'undo', rule: '', about: '', notes: [], follow: [], pieces: [], more: 0, files: [] });
    if (options.length) row.options = options;
  }
  return answer;
}

/** The originals, read in the way that made the schema. It is certain which place belongs to which field, or it is a problem. */
const no = (problem: string): { problem: string } => ({ problem });
export async function asImported({ doc, companion, files }: UpdateRequest) {
  const request = { main: files[0].path, used: [], version: companion.import.version, picked: companion.import.picked ?? {}, reading: companion.import.reading ?? UNMARKED };
  const read = async (files: File[], chosen = companion.import.chosen, picked = request.picked): Promise<Stage | undefined> => { const { answer, sources, owners } = await readSchema({ ...request, files, chosen, picked }); return sources && owners && answer.conversion.result ? { files, sources, owners, answer } : undefined; };
  // The reading got better since some schemas were imported. Such a schema is read as it was then, and the file with the
  // links says how. The oldest ones do not say it: it was one of the first two ways, and only one gives the imported state.
  let was = importedState(companion, elementsOf(doc.definitions), doc.definitions), b = idsOf(was), distance = (s?: Stage) => {
    const all = s?.answer.conversion.result, a = all ? idsOf(all) : [], own = new Map(a.map((id, i) => [id, b[i]]));
    return !all || a.length !== b.length ? Infinity : compareVersions(was, withIds(all, id => own.get(id) ?? id), Object.fromEntries(b.map(x => [x, x]))).different.length;
  };
  let start = await read(files);
  const far = companion.import.reading === undefined ? distance(start) : 0;
  if (far) { request.reading = 1; const before = await read(files); if (distance(before) < far) start = before; else request.reading = UNMARKED; }
  if (!start) return no('The original cannot be read any more');
  const found = start.answer.conversion.result!, a = idsOf(found), name = new Map(a.map((id, i) => [id, b[i]]));
  const places = (ids: string[], links: Record<string, string[]>) => ids.map(id => links[id] ?? []), at = placesIn(companion);
  if (a.length !== b.length || !equal(places(a, start.answer.links), places(b, at))) return no('The links do not fit the original. Either their file is damaged, or this version of the application reads the original in another way than the one that imported it. So it is not certain which place belongs to which field. Connect the schema with its original again');
  const id = (x: string) => name.get(x) ?? x, imported = withIds(found, id);
  // Long texts are only a checksum in the file with the links. The original still has them.
  was = importedState(companion, elementsOf(imported), imported);
  return { request, start, read, a, b, id, imported, was };
}

/** The files as they are after a local copy, or after the change. */
interface Stage { files: File[]; sources: Sources; owners: NonNullable<Awaited<ReturnType<typeof readSchema>>['owners']>; answer: Awaited<ReturnType<typeof readSchema>>['answer'] }

async function attempt({ doc, companion, files }: UpdateRequest, decisions: Decision[]): Promise<Outcome & { names?: string[] }> {
  const none = new Map<string, Reason[]>(), changes = changesSince(companion, doc).filter(c => !c.own), all = (state: Row['state'], text: string): Row[] => changes.map(c => ({ ...c, state, reasons: [{ text }], notes: [] }));
  if (!changes.length) {
    // Also without a change, the links have to be the ones of the import. If a field is missing in them that the
    // architect took out, there would seem to be no change, and it would be exported as if nothing had been done.
    const as = await asImported({ doc, companion, files });
    return 'problem' in as ? { rows: [], problem: as.problem, reasons: none } : { rows: [], files, reasons: none };
  }
  const format = doc.source?.format as FormatId, isApi = format === 'openapi';
  if (!WRITES.has(format)) return { rows: all('unsupported', 'Writing changes into this format is not possible yet'), reasons: none };
  const stop = (problem: string): Outcome => ({ rows: all('unsupported', 'See above'), problem, reasons: none }), as = await asImported({ doc, companion, files });
  if ('problem' in as) return stop(as.problem);
  const { request, start, read, a, b, id, imported, was } = as;
  if (isApi) {
    // What cannot be planned for certain is said first. The other changes are then tried without it.
    const no = refusals(changes, { sources: start.sources, links: Object.fromEntries(a.map((x, i) => [b[i], (start.answer.links[x] ?? []).map(l => placeOf(l, [...start.sources.placed.keys()]))])), was, now: doc.definitions }, new ApiPlaces(start.sources)), by = new Map(no.map(r => [r.id, r]));
    if (no.length) return { rows: changes.map(c => by.get(c.id) ?? { ...c, state: 'updated', reasons: [], notes: [] }), reasons: none, names: [...start.sources.placed.keys()] };
  }
  const YamlText = files.some(f => yaml(f.path)) ? (await import('./yamlText')).YamlText : undefined;
  const names = [...start.sources.placed.keys()];
  const editor = (s: Stage) => (file: string, text?: string, value?: unknown): Text => new (yaml(file) ? YamlText! : JsonText)(text ?? decode(s.files[names.indexOf(file)].bytes), value ?? s.sources.placed.get(file)!.parsed.value);

  // ---- the same things in the import, in the imported state, and now ----
  const there = new Set(idsOf(doc.definitions));
  const { ids } = compareVersions(was, doc.definitions, Object.fromEntries(b.filter(x => there.has(x)).map(x => [x, x]))), back = new Map([...ids].map(([now, old]) => [old, now]));
  // Something new can have an ID that something else had.
  const now = withIds(doc.definitions, x => ids.get(x) ?? (b.includes(x) ? `new ${x}` : x)), old = (x: string) => ids.get(x) ?? x;
  // Something that is read differently now would be written with a wrong idea of what it was.
  const moved = compareVersions(was, imported, Object.fromEntries(b.map(x => [x, x]))).different.filter(d => changes.some(c => old(c.id) === d.id));
  if (moved.length) return stop(`This version of the application reads "${moved[0].at}" in another way than the one that imported it. Connect the schema with its original again`);

  // ---- a copy for one use, before anything else ----
  let base = start;
  const copies: { ids: string; text: string }[] = [];
  for (const d of decisions.filter(d => d.choice === 'only-here' && d.rule !== 'media')) {
    const copy = copied(base, placeOf(d.about, names), editor(base)), next = copy && await read(base.files.map((f, i) => i === names.indexOf(copy.file) ? { path: f.path, bytes: encode(copy.text, f.bytes) } : f));
    // The copy says the same. So UDM is the same, and everything else in the files too.
    if (!copy || !next || !equal(next.answer.conversion.result, base.answer.conversion.result) || !equal(valueAt(next.sources.placed.get(copy.file)!.parsed.value, copy.at), copy.value)) continue;
    copies.push({ ids: old(d.on), text: `"${copy.from}" is copied to this use of it. Later changes of "${copy.from}" do not come here any more` });
    base = next;
  }
  const { sources } = base, api = isApi ? new ApiPlaces(sources) : undefined, surround = api && aroundApi(api, new ApiNames(sources, api)), maps = surround?.maps ?? SCHEMA_MAPS, links = Object.fromEntries(a.map(x => base.answer.links[x] ?? []).map((all, i) => [b[i], all.map(l => placeOf(l, names))]));
  const owners = new Map([...base.owners].map(([k, v]) => { const [, own, items] = /^([^]*?)((?: item)*)$/.exec(k)!; return [id(own) + items, v]; }));
  const decided = new Map(decisions.map(d => [`${old(d.on)} ${d.about} ${d.rule}`, d.choice as Choice])), planned = (now: Definition[]) => new Planner({ sources, surround, owners, links, was, now, picked: request.picked, reading: request.reading, open: editor(base), decided: (on, p, rule) => decided.get(`${on} ${names.indexOf(p.file)}#${p.pointer} ${rule}`) }).run();

  // ---- the plan ----
  const plan = planned(now), line = (p?: At) => p && sources.placed.get(p.file)?.parsed.line(p.pointer);
  for (const c of copies) plan.notes.set(c.ids, [...plan.notes.get(c.ids) ?? [], c.text]);
  const rowsNow = () => rowsOf(changes, plan, old, x => back.get(x) ?? x, line).map(r => { const uses = plan.uses.get(old(r.id)) ?? plan.uses.get(`new ${r.id}`); return uses?.length ? { ...r, uses: used(uses, companion) } : r; }), reasons = () => new Map([...plan.reasons].map(([k, v]) => [back.get(k) ?? k.replace(/^new /, ''), v.map(r => r.ways ? { ...r, ways: r.ways.map(w => w.shared ? { ...w, shared: { ...w.shared, values: w.shared.values.map(x => back.get(x) ?? x), ...w.shared.twins && { twins: w.shared.twins.map(t => ({ ...t, id: back.get(t.id) ?? t.id })) } } } : w) } : r)]));
  let rows = rowsNow();
  const changedIn = (file: string): Changed[] => [...Map.groupBy(plan.written.filter(w => w.at.file === file), w => `${w.how} ${w.at.pointer}`).values()].map(all => ({ name: api?.called(all[0].at) ?? (surround ?? JSON_SCHEMA).called(file, steps(all[0].at.pointer)), line: line(all[0].at), how: all[0].how, ids: [...new Set(all.flatMap(w => w.ids))].map(x => back.get(x) ?? x.replace(/^new /, '')) })).sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  const answer = (more: Partial<Outcome> = {}): Outcome & { names: string[] } => ({ rows, reasons: reasons(), names, ...more });
  if (rows.some(r => r.state !== 'updated')) return answer();

  // ---- the result, and the checks ----
  const written = (plan: Plan) => base.files.map((f, i) => { const w = plan.texts.get(names[i]); return w ? { path: f.path, bytes: encode(w.text, f.bytes) } : f; }), made = written(plan);
  const wrong = (why: string) => answer({ problem: `${DEFECT} (${why}).` });
  if (!plan.texts.size) return wrong('nothing was written');
  const main = names[0], keys = (plan: Plan) => {
    const key = (k: string) => k && plan.moved({ file: main, pointer: k }).pointer, gone = new Set(was.filter(d => d.name && !now.some(n => n.id === d.id)).map(d => links[d.id]?.[0]?.pointer));
    return [[...companion.import.chosen.filter(k => !k || !gone.has(k)).map(key), ...plan.added], Object.fromEntries(Object.entries(request.picked).map(([k, v]) => { const i = k.indexOf('#'), m = plan.moved({ file: k.slice(0, i), pointer: k.slice(i + 1) }); return [`${m.file}#${m.pointer}`, v]; }))] as [string[], Record<string, number>];
  };
  // Outside of the planned places, each file is letter for letter the same. The copy is compared with the original itself.
  for (const [i, f] of base.files.entries()) { const w = plan.texts.get(names[i]); if (w?.edits && !untouched(decode(f.bytes), decode(made[i].bytes), w.edits)) return wrong('a place that nobody wanted to change is different'); }
  const [chosen, picked] = keys(plan), again = await readSchema({ ...request, files: made, chosen, picked }), result = again.answer.conversion.result;
  // A file that nothing refers to any more is not read again. Unchanged, it is given out as it was. With a change, nobody could check it.
  const alone = new Set(again.sources ? names.filter(n => !again.sources!.placed.has(n)) : []), unread = [...alone].find(n => plan.texts.has(n));
  if (unread) {
    const where = new Set(Object.entries(links).filter(([, all]) => all[0]?.file === unread).map(([id]) => back.get(id) ?? id)), rowsThere = rows.filter(x => where.has(x.id));
    rows = rows.map(x => !rowsThere.length || rowsThere.includes(x) ? { ...x, state: 'unsupported', reasons: [{ text: `Nothing in the original refers to ${unread} any more. So this change in it could not be checked` }] } : x);
    return answer();
  }
  // Each file says exactly what was planned.
  for (const [i] of made.entries()) { const w = plan.texts.get(names[i]); if (w && again.sources && same(again.sources.placed.get(names[i])?.parsed.value) !== same(w.value)) return wrong('the text does not say what was planned'); }
  if (!result || !again.sources) {
    // The file says what was planned, but nobody could use it: such as a minimum above the maximum.
    const n = again.answer.conversion.notes.find(n => n.outcome === 'blocking');
    if (!n) return wrong('it cannot be read');
    rows = rows.map(r => ({ ...r, state: 'conflict', reasons: [{ text: `With ${rows.length > 1 ? 'these changes' : 'this change'}, the original could not be imported any more: ${n.at ? `${n.at}: ` : ''}${n.text}` }] }));
    return answer();
  }
  // Every reference that led somewhere still does.
  const lost = (s: Sources) => [...s.placed].flatMap(([file, { parsed }]) => references(parsed.value, maps).filter(r => { try { s.target(file, r.at, r.reference); return false; } catch { return true; } })), before = lost(sources).length, after = lost(again.sources);
  if (after.length > before) {
    if (!rows.some(r => r.gone)) return wrong(`"${after[0].reference}" leads to nothing`);
    rows = rows.map(x => x.gone ? { ...x, state: 'conflict', reasons: [{ text: `"${after[0].reference}" in the original still refers to something that would be gone`, file: main }] } : x);
    return answer();
  }
  // What only the original knows is still there. UDM never knew it, so reading the result cannot tell.
  const nextApi = api && new ApiPlaces(again.sources), facts = keptIn(base, again.sources, plan, was, now, links, names, api);
  // A type of content that was not chosen says the same as before, and one that was chosen says the same as the one of UDM.
  if (api) {
    const at = (s: Sources, p: At) => same(valueAt(s.placed.get(p.file)?.parsed.value, p.pointer)), names = new Set(plan.touched.map(t => api.occurrence(t.at)).map(o => o && `${o.file}#${o.pointer}`)), free = !rows.some(r => 'gone' in r && r.gone) && !now.some(n => n.name && was.some(w => w.id === n.id && w.name !== n.name));
    for (const m of plan.media) if (m.how === 'too' ? at(again.sources, m.to) !== at(again.sources, m.from) : m.how === 'not' && free && at(again.sources, m.to) !== at(sources, m.to)) return wrong('a type of content is not as it was decided');
    if (free) for (const o of api.occurrences.values()) if (o.role !== 'named' && !names.has(`${o.file}#${o.pointer}`) && at(again.sources, plan.moved(o)) !== at(sources, o)) return wrong('a part of an operation is different that nobody wanted to change');
  }
  // The operations, their parameters and their types of content are the same.
  if (api && !equal([...api.outlineWith(plan.calls)], [...nextApi!.outline])) return wrong('an operation is different');
  if (facts.lost.length) { const { at, key } = facts.lost[0]; return wrong(`"${key}" of ${at.file}${line(at) ? `, line ${line(at)}` : ''} is not there any more, or is different`); }
  // A form that this version of OpenAPI does not have can still be read here, but not by everybody.
  if (api) {
    const had = new Set(api.foreign().map(f => { const m = plan.moved(f.at); return `${m.file}#${m.pointer} ${f.text}`; }));
    for (const f of nextApi!.foreign()) if (!had.has(`${f.at.file}#${f.at.pointer} ${f.text}`)) {
      const who = nearest(plan.touched.map(t => ({ ...t, at: plan.moved(t.at) })), f.at);
      for (const x of who.length ? who : plan.touched.flatMap(t => t.ids)) if (!plan.reasons.get(x)?.some(r => r.text === f.text)) plan.reasons.set(x, [...plan.reasons.get(x) ?? [], { kind: 'unsupported', text: f.text }]);
    }
    // For a list or an object, a call is written in another way than for a single value. Only the original can say how.
    const old = api.wires(), next = nextApi!.wires(), blame = (at: At, kind: Reason['kind'], text: string) => { const near = plan.touched.filter(t => api.reached(t.at).occurrences.some(o => o.file === at.file && o.pointer === at.pointer)), who = (near.length ? near : plan.touched).flatMap(t => t.ids); for (const x of who) if (!plan.reasons.get(x)?.some(r => r.text === text)) plan.reasons.set(x, [...plan.reasons.get(x) ?? [], { kind, text }]); };
    for (const { at, wire } of old.values()) {
      const m = plan.moved(at), now = next.get(`${m.file}#${m.pointer}`)?.wire, [use] = api.reached(at).uses;
      if (now && !writtenAlike(wire, now)) blame(at, 'unsupported', `${use ? `In "${useText(use)}"` : 'In a shared parameter or header'}, the original says how ${wireText(wire)} is written in the call. ${wireText(now)[0].toUpperCase()}${wireText(now).slice(1)} would need another decision about this, and UDM does not know it`);
    }
    const all = spreads(api, nextApi!);
    for (const c of all.clash) blame({ file: c.at.file, pointer: `${c.at.pointer}/schema` }, 'conflict', c.text);
    if (plan.reasons.size) { rows = rowsNow(); return answer(); }
    if (all.notes.length) rows = rows.map((r, i) => i ? r : { ...r, notes: [...r.notes, ...all.notes.slice(0, 5)] });
  }
  // Alternatives and conditions around the change still mean the same for everything else.
  const files0 = await renamedOnly(base, was, now, new Set(plan.cut), planned, written, keys, readSchema, request);
  // A rule for all names is not a condition if UDM knows it: it is what the names of the dynamic entries look like.
  const ofNames = new Set(was.flatMap(d => 'object' in d.type && d.type.object.entries ? links[d.type.object.entries.key.id] ?? [] : []).map(l => { const m = plan.moved(l); return `${m.file}#${m.pointer}`; }));
  for (const e of effects(files0, again.sources, maps)) {
    if (e.rule === 'condition' && e.place.pointer.endsWith('/propertyNames') && ofNames.has(`${e.place.file}#${e.place.pointer}`)) continue;
    const who = new Set(e.changed.flatMap(c => nearest(plan.touched.map(t => ({ ...t, at: plan.moved(t.at) })), c)));
    for (const x of who.size ? who : plan.touched.flatMap(t => t.ids)) if (!plan.reasons.get(x)?.some(r => r.text === e.text)) plan.reasons.set(x, [...plan.reasons.get(x) ?? [], { kind: 'conflict', text: e.text, place: valueAt(sources.placed.get(e.place.file)?.parsed.value, e.place.pointer) === undefined ? undefined : e.place }]);
  }
  if (plan.reasons.size) { rows = rowsNow(); return answer(); }
  // Imported again, it is the UDM of the architect, except for what the import has changed from the start.
  const view = { ...doc, definitions: withLimits(doc.definitions) }, against = (definitions: Definition[], links: Record<string, string[]>) => { const c = compareVersions(view.definitions, definitions); return changesSince(companionOf(view, companion.files, { links, definitions, import: companion.import }, c.ids), view).filter(x => !x.own); };
  const known = new Set(changes.map(c => c.id)), always = new Set(changesSince(companionOf(doc, companion.files, { links: start.answer.links, definitions: imported.map(d => d), import: companion.import }, back), doc).filter(c => !c.own && !known.has(back.get(c.id) ?? c.id)).map(c => `${c.id} ${c.text}`));
  // Some names were never in the original: the import makes them from the place. They are not a difference.
  const defines = surround?.defines ?? JSON_SCHEMA.defines, placed = byPlace(was.filter(d => d.name && links[d.id]?.[0]?.pointer && !defines(links[d.id][0])), id => links[id]?.map(l => { const m = plan.moved(l); return `${names.indexOf(m.file)}#${m.pointer}`; }) ?? []);
  for (const d of result) { const old = d.name ? placed(d, id => again.answer.links[id] ?? []) : undefined, n = old && now.find(n => n.id === old.id)?.name; if (n) d.name = n; }
  const rest = against(result, again.answer.links).filter(c => !always.has(`${c.id} ${c.text}`) && !(c.text === 'was added' && alone.has(links[old(c.id)]?.[0]?.file)));
  if (rest.length) { rows = check(rows, rest); return answer(); }
  // What the import says about the result is what it said about the original. A new difference would be a loss that nobody planned.
  const said = (n: typeof again.answer.conversion.notes) => Map.groupBy(n.filter(x => x.significant), x => x.code), [first, next] = [base.answer, again.answer].map(x => said(x.conversion.notes));
  for (const [code, list] of next) if (list.length > (first.get(code)?.length ?? 0) && !rows.some(r => r.text === 'was added') && code !== 'implied-type' && !(plan.closes && code === 'closed') && !(code === 'other-content' && plan.media.some(m => m.how !== 'too'))) { const n = list.find(l => !first.get(code)?.some(o => o.at === l.at)) ?? list[0]; rows = check(rows, [{ id: '', at: n.at, text: n.text }]); return answer(); }
  return answer({ facts: facts.facts, files: made.map(({ path, bytes }, i) => { const w = plan.texts.get(names[i]), copy = base.files[i] !== files[i]; return { path, bytes, ...(w || copy) && { places: changedIn(names[i]), hunks: hunks(decode(files[i].bytes), { text: decode(bytes), edits: copy ? undefined : w?.edits }) } }; }) });
}

const used = (uses: ApiUse[], c: Companion): Used[] => { const chosen = new Set(c.import.chosen), all = new Map(uses.map(u => [JSON.stringify([u.at, u.inside, u.method, u.address, u.part, u.status, u.media, u.name]), u])); return [...all.values()].map(u => ({ ...u, chosen: u.taken && u.key !== undefined && chosen.has(u.key) })); };
/** What the change of these fields and definitions means for who calls the API. */
function callersOf(doc: UdmDocument, c: Companion, ids: string[]): Callers {
  const was = importedState(c, elementsOf(doc.definitions), doc.definitions), side = (all: Definition[]) => {
    const byId = new Map(all.map(d => [d.id, d])), fields = elementsOf(all);
    return (id: string): Side | undefined => { const element = fields.get(id), d = byId.get(id); if (!element && !d) return undefined; const s = shapeOf(byId, element?.type, element ? undefined : d); return { element, kind: JSON.stringify([s.form, s.builtin, s.ref, s.items && shapeOf(byId, s.items).builtin]), limits: s.limits }; };
  }, [before, now] = [side(was), side(doc.definitions)], out: Callers = { request: [], response: [] };
  for (const id of ids) { const x = callers(before(id), now(id)); for (const k of ['request', 'response'] as const) for (const t of x[k]) if (!out[k].includes(t)) out[k].push(t); }
  return out;
}

/** Finds a definition by its place. The parameters of the path, of the query and the headers all come from one operation, so
 *  these are told apart by the places of their fields. Nothing if it is not certain. */
export function byPlace(all: Definition[], places: (id: string) => string[]) {
  const fields = (d: Definition, places: (id: string) => string[]) => 'object' in d.type ? d.type.object.elements.map(e => places(e.id)[0]).filter(p => p !== undefined) : [];
  const at = Map.groupBy(all, d => places(d.id)[0]);
  return (d: Definition, now: (id: string) => string[]): Definition | undefined => {
    const same = at.get(now(d.id)[0]) ?? [];
    if (same.length < 2) return same[0];
    const own = new Set(fields(d, now)), fit = same.filter(x => fields(x, places).some(p => own.has(p)));
    return fit.length === 1 ? fit[0] : undefined;
  };
}

/** The files with only the new names, and without the alternatives that go as a whole. A name that is new everywhere changes no meaning, so the rest is compared with this. */
async function renamedOnly(base: Stage, was: Definition[], now: Definition[], cut: Set<string>, planned: (now: Definition[]) => Plan, written: (p: Plan) => File[], keys: (p: Plan) => readonly [string[], Record<string, number>], read: typeof readSchema, request: { main: string; used: string[]; version?: string; reading: number }): Promise<Sources> {
  const fields = elementsOf(now), names = new Map(now.map(d => [d.id, d.name])), renamed = was.map(d => ({ ...d, ...d.name && names.get(d.id) && { name: names.get(d.id) }, type: 'object' in d.type ? { object: { ...d.type.object, ...d.type.object.composition && { composition: leftOf(d.type.object.composition, { has: i => !cut.has(i) }) }, elements: d.type.object.elements.filter(e => !cut.has(e.id)).map(e => ({ ...e, name: fields.get(e.id)?.name ?? e.name })) } } : d.type }));
  if (equal(renamed, was)) return base.sources;
  const plan = planned(renamed);
  if (plan.reasons.size || !plan.texts.size) return base.sources;
  const [chosen, picked] = keys({ ...plan, added: [] });
  return (await read({ ...request, files: written(plan), chosen, picked })).sources ?? base.sources;
}

function keptIn(base: Stage, after: Sources, plan: Plan, was: Definition[], now: Definition[], links: Record<string, At[]>, files: string[], api?: ApiPlaces) {
  const there = new Set(idsOf(now)), values = (s: Sources) => new Map(files.map(f => [f, s.placed.get(f)?.parsed.value])), names = new Map<string, Set<string>>(), fields = elementsOf(now), definitions = new Map(now.map(d => [d.id, d.name]));
  // What goes is known from UDM: the fields and definitions that are not in it any more. The rest is said by the plan.
  const options = new Set(was.flatMap(d => 'union' in d.type ? d.type.union.options.map(o => o.id) : []));
  // A kind that shares its place with the others does not take it along, and one that is still there keeps its place.
  const stays = new Set([...options].filter(x => there.has(x)).flatMap(x => links[x] ?? []).map(p => `${p.file}#${p.pointer}`));
  const gone = new Set([...idsOf(was).filter(x => !there.has(x) && !options.has(x)).flatMap(x => links[x] ?? []).filter(p => !stays.has(`${p.file}#${p.pointer}`)), ...plan.emptied].map(p => `${p.file}#${p.pointer}`)), out = new Set(was.flatMap(d => 'object' in d.type ? d.type.object.elements.filter(e => !there.has(e.id)).map(e => e.name) : []));
  const rename = (a: string, b?: string) => { if (b !== undefined && a !== b) names.set(a, (names.get(a) ?? new Set()).add(b)); };
  for (const d of was) { if (d.name) rename(d.name, definitions.get(d.id)); if ('object' in d.type) for (const e of d.type.object.elements) rename(e.name, fields.get(e.id)?.name); }
  const taken = new Set(plan.taken.map(t => `${t.at.file}#${t.at.pointer} ${t.key}`)), touched = new Set(plan.touched.map(t => `${t.at.file}#${t.at.pointer}`));
  // A field that is described at several places goes at all of them.
  const isGone = (p: At) => { const key = `${p.file}#${p.pointer}`; if (gone.has(key)) return true; const way = steps(p.pointer); return way.at(-2) === 'properties' && out.has(way.at(-1)!) && touched.has(`${p.file}#${p.pointer.slice(0, -(step(way.at(-1)!).length + '/properties'.length))}`); };
  // A file that nothing refers to any more is not read again. It is given out as it was.
  const before = values(base.sources), left = values(after);
  for (const f of files) if (!after.placed.has(f) && !plan.texts.has(f)) left.set(f, before.get(f));
  return kept(before, left, { moved: plan.moved, gone: isGone, named: p => plan.named.some(n => n.file === p.file && n.pointer === p.pointer), taken: (p, key) => taken.has(`${p.file}#${p.pointer} ${key}`), names, ...api && { api: { schemas: [...api.occurrences.values()].filter(o => !o.itself || plan.touched.some(t => t.at.file === o.file && (t.at.pointer === o.pointer || t.at.pointer.startsWith(`${o.pointer}/`)))), parts: [...plan.touched.map(t => t.at), ...plan.taken.map(t => t.at)].filter(p => !api.occurrence(p)), list: api.version.schemas, main: files[0], maps: aroundApi(api).maps } } });
}

/** A reference with a copy of what it refers to in its place. Only if the copy means the same there. */
function copied(s: Stage, at: At, open: (file: string) => Text): { file: string; at: string; value: unknown; text: string; from: string } | undefined {
  const root = s.sources.placed.get(at.file)?.parsed, schema = valueAt(root?.value, at.pointer);
  if (!root || !at.pointer || !isObject(schema) || typeof schema.$ref !== 'string') return undefined;
  let target: At;
  try { const t = s.sources.target(at.file, at.pointer, schema.$ref); target = { file: t.place, pointer: t.pointer }; } catch { return undefined; }
  const value = valueAt(root.value, target.pointer), area = (p: At) => s.sources.areaOf(p.file, p.pointer), inside = (p: At, q: At) => p.file === q.file && (p.pointer === q.pointer || p.pointer.startsWith(`${q.pointer}/`));
  // Its own references have to mean the same here, and nobody else may know it by a name.
  if (target.file !== at.file || area(target).pointer !== area(at).pointer || !isObject(value) || !copyable(value) || inside(at, target) || [...root.inexact.keys()].some(k => inside({ file: at.file, pointer: k }, target))) return undefined;
  // What contains itself would lead back to the old one.
  const seen = new Set<string>(), queue: At[] = [target];
  for (let p = queue.pop(); p; p = queue.pop()) {
    if (seen.has(`${p.file}#${p.pointer}`)) continue;
    seen.add(`${p.file}#${p.pointer}`);
    const here = p, v = valueAt(s.sources.placed.get(p.file)?.parsed.value, p.pointer), found: At[] = [];
    visit(v, (x, way) => { if (typeof x.$ref === 'string') try { const t = s.sources.target(here.file, here.pointer + way.map(step).join(''), x.$ref); found.push({ file: t.place, pointer: t.pointer }); } catch { /* It leads nowhere, also in the copy. */ } });
    if (found.some(t => inside(t, target) || inside(target, t))) return undefined;
    queue.push(...found);
  }
  const more = Object.keys(schema).length > 1;
  if (more && ((area(at).draft ?? 2020) <= 7 || 'allOf' in schema)) return undefined;
  const t = open(at.file), next = more ? Object.fromEntries(Object.entries(schema).map(([k, v]) => k === '$ref' ? ['allOf', [value]] : [k, v])) : value;
  try {
    if (more) { t.rename(`${at.pointer}/$ref`, 'allOf'); t.replace(`${at.pointer}/$ref`, [value]); } else t.replace(at.pointer, value);
    return { file: at.file, at: at.pointer, value: next, text: t.write().text, from: steps(target.pointer).at(-1) ?? target.file };
  } catch { return undefined; }
}

/** A limit beside a reference: the import reads both together as one type. So that is what has to come back. */
function withLimits(all: Definition[]): Definition[] {
  const byId = new Map(all.map(d => [d.id, d]));
  const flat = (d: Definition, depth = 0): Definition => {
    const to = 'ref' in d.type ? byId.get(d.type.ref.definition) : undefined;
    if (!to || depth > 50) return d;
    const { type, constraints } = flat(to, depth + 1), limits = new Map((constraints ?? []).map(c => [c.kind, c]));
    if (!('builtin' in type)) return d;
    for (const c of d.constraints ?? []) { const a = limits.get(c.kind)?.value as never, b = c.value as never; limits.set(c.kind, a === undefined ? c : { ...c, value: c.kind === 'enum' ? (a as unknown[]).filter(x => (b as unknown[]).some(y => equal(x, y))) : typeof a === 'number' ? tighter(c.kind, a, b) ?? b : b }); }
    return { ...d, type, constraints: [...limits.values()] };
  };
  return all.map(d => !d.name && d.constraints?.length ? flat(d) : d);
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
function check(rows: Row[], rest: Change[]): Row[] {
  const text = (c: Change) => `With this change, reading the original again gives something else: ${c.at} ${c.text}. So the original has a rule here that is not followed yet`, hit = rows.some(r => rest.some(c => c.id === r.id));
  return rows.map(r => { const mine = rest.filter(c => c.id === r.id || !hit); return mine.length ? { ...r, state: 'unsupported', reasons: mine.slice(0, 3).map(c => ({ text: text(c) })) } : r; });
}

const stateOf = (all: Reason[]): Row['state'] => all.some(r => r.kind === 'conflict') ? 'conflict' : all.some(r => r.kind === 'unsupported') ? 'unsupported' : all.length ? 'confirm' : 'updated';
function rowsOf(changes: Change[], plan: Plan, old: (id: string) => string, now: (id: string) => string, line: (p?: At) => number | undefined): Row[] {
  const left = new Map(plan.reasons), why = (all: Reason[]): Why[] => all.map(r => ({ text: r.text, ...r.place && { file: r.place.file, line: line(r.place) }, ...r.also && { also: r.also } })), rows = changes.map((c): Row => {
    const id = old(c.id), reasons = left.get(id) ?? left.get(c.id) ?? left.get(`new ${c.id}`) ?? [];
    for (const k of [id, c.id, `new ${c.id}`]) left.delete(k);
    return { ...c, state: stateOf(reasons), reasons: why(reasons), notes: plan.notes.get(id) ?? plan.notes.get(c.id) ?? [] };
  });
  // A reason can also belong to something that a change leads to.
  for (const [id, reasons] of left) rows.push({ id: now(id), at: steps(reasons[0].place?.pointer ?? '').filter(s => s !== 'properties').slice(-2).join(' / ') || 'The schema', text: 'has to be changed too', state: stateOf(reasons), reasons: why(reasons), notes: [] });
  return rows;
}
