import type { Definition, UdmDocument } from '../formats';
import type { FormatId } from './adapter';
import { changesSince, elementsOf, importedState, type Companion, type Decision } from './companion';
import { around, before, mediaOf, mirrored, placeIn, resolved, stateOf as stateNow, undone, validDecisions, withBrought, type Step } from './decide';
import type { Brought } from './follow';
import { shapeOf } from './jsonReach';
import { jsonResult } from './jsonResult';
import type { At, Reason, Way } from './jsonUpdate';
import { callers, type Callers, type Side } from './openapiNames';
import type { ApiUse } from './openapiPlaces';
import { WRITES } from './surround';
import { xsdResult } from './xsdResult';
import { compared, type Beside } from './together';
import { asImported, equal, used, type Impact, type Occurs, type Option, type Outcome, type Row, type UpdateAnswer, type UpdateRequest, type Why, type Writer } from './updateParts';

export { asImported, byPlace } from './updateParts';
export type { Changed, Impact, Occurs, Option, Row, UpdateAnswer, UpdateRequest, Used } from './updateParts';

// The original with the changes of the architect: planned, written, and then read again. The result is only given if
// (1) nothing outside of the planned places is different, (2) everything that only the original knows is still there,
// (3) no other alternative or condition gets another meaning, and (4) reading it gives the UDM of the architect.
// These checks do not know the plan. That a file can be read, or that UDM is right, is not taken as a proof of the rest.
// How a change is written, and most of the checks, belong to the format.

const WRITERS: Partial<Record<FormatId, Writer>> = { 'json-schema': jsonResult, openapi: jsonResult, xsd: xsdResult };
interface Answered { got: Outcome; /** The next question, and what it can be answered with. */ further?: { text: string; ways: Way[] }; step: Step; now: { alone: UdmDocument; doc: UdmDocument; companion: Companion } }
const doubt = (unsure: string[]): Why[] => unsure.slice(0, 3).map(text => ({ text: `It cannot be changed for everything that uses it, because it is not certain what that is: ${text}` }));
/** So many places of the original are followed for one answer. */
const MOST = 20;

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
async function own(asked: UpdateRequest): Promise<UpdateAnswer> {
  const request: UpdateRequest = asked.doc.source?.format === 'xsd' ? { ...asked, seen: new Map() } : asked, { doc, companion } = request, first = await attempt(request, validDecisions(companion, doc)), { reasons, ...answer } = first, refused = () => answer.rows.filter(r => r.state !== 'updated');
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
    // A definition can only go if nothing uses it any more. So what used it before goes with it, with what was decided about it.
    const joined = new Set(doc.source?.format === 'xsd' && row.gone ? [...around({ definitions: before(doc, companion) }, [row.id])].filter(id => changed.has(id)) : []), options: Option[] = [], rest = new Set([...all].filter(id => id !== row.id && changed.has(id) && !joined.has(id))), without = (ids: Set<string>) => ids.size ? undone(doc, companion, ids) : doc;
    // What this change refers to can be new itself. Then it stays, because one is nothing without the other.
    let alone = without(rest);
    if (!alone) { for (const r of answer.rows) if (r.text === 'was added' && doc.definitions.some(d => d.id === r.id)) rest.delete(r.id); alone = without(rest); }
    const said = row.reasons.length;
    let last = '';
    for (const question of reasons.get(row.id)?.flatMap(r => r.ways ?? []) ?? []) {
      if (!alone || late()) continue;
      // Without knowing everything that changes, nobody could agree to it.
      if (question.shared?.unsure.length) { row.reasons = [...row.reasons, ...doubt(question.shared.unsure)]; continue; }
      const own = validDecisions(companion, doc).filter(d => (d.on === row.id || joined.has(d.on)) && !rest.has(d.on)), files = first.names ?? [];
      let failed = '';
      const aboutOf = (way: Way) => `${request.files.findIndex((_, i) => files[i] === way.place.file)}#${way.place.pointer}`;
      /** One answer, tried. It works, or it leads to the next question, or it is nothing. */
      const answered = async (way: Way, now: { alone: UdmDocument; doc: UdmDocument; companion: Companion }): Promise<Answered | undefined> => {
        const about = aboutOf(way);
        // An XSD is written first, and the new import says what else is different now. So nothing has to be guessed.
        if (doc.source?.format === 'xsd') {
          let brings: Brought[] | undefined, whole: { doc: UdmDocument } | undefined = now, done = resolved(now.alone, now.companion, row.id, { choice: way.choice, rule: way.rule, about }), got = done && await attempt({ ...request, doc: done.doc, companion: done.companion }, done.companion.decisions as Decision[]);
          for (let n = 0; got?.brings && n < 5; n++) {
            brings = [...brings ?? [], ...got.brings]; whole = withBrought(now.doc, brings); done = resolved(now.alone, now.companion, row.id, { choice: way.choice, rule: way.rule, about, brings });
            if (!whole) { failed = 'Another change of this schema stands against what this one brings with it'; return undefined; }
            got = done && await attempt({ ...request, doc: done.doc, companion: done.companion }, done.companion.decisions as Decision[]);
          }
          if (!done || !got || got.brings) return undefined;
          const next = got.rows.filter(r => r.state !== 'updated'), open = got.reasons.get(row.id), further = !got.files && next.length === 1 && next[0].id === row.id && !got.problem && open?.length && open.every(r => r.ways?.length && !r.ways.some(w => w.rule === way.rule && equal(w.place, way.place))) ? { text: next[0].reasons[0].text, ways: open.flatMap(r => r.ways!) } : undefined;
          failed = got.problem ?? next[0]?.reasons.at(-1)?.text ?? '';
          return got.files || further ? { got, further, step: { choice: way.choice, rule: way.rule, about, ...brings && { brings } }, now: { alone: done.doc, doc: whole!.doc, companion: done.companion } } : undefined;
        }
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
        ...shared.some(x => x.xsd) && { xsd: shared.flatMap(x => x.xsd ? [x.xsd] : []) },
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

async function attempt({ doc, companion, files, seen }: UpdateRequest, decisions: Decision[]): Promise<Outcome & { names?: string[] }> {
  const none = new Map<string, Reason[]>(), changes = changesSince(companion, doc).filter(c => !c.own), all = (state: Row['state'], text: string): Row[] => changes.map(c => ({ ...c, state, reasons: [{ text }], notes: [] }));
  if (!changes.length) {
    // Also without a change, the links have to be the ones of the import. If a field is missing in them that the
    // architect took out, there would seem to be no change, and it would be exported as if nothing had been done.
    const as = await asImported({ doc, companion, files, seen });
    return 'problem' in as ? { rows: [], problem: as.problem, reasons: none } : { rows: [], files, reasons: none };
  }
  const format = doc.source?.format as FormatId;
  if (!WRITES.has(format)) return { rows: all('unsupported', 'Writing changes into this format is not possible yet'), reasons: none };
  const stop = (problem: string): Outcome => ({ rows: all('unsupported', 'See above'), problem, reasons: none }), as = await asImported({ doc, companion, files, seen });
  if ('problem' in as) return stop(as.problem);
  return WRITERS[format]!({ doc, companion, files, changes, decisions, as, stop });
}

/** What the change of these fields and definitions means for who calls the API. */
function callersOf(doc: UdmDocument, c: Companion, ids: string[]): Callers {
  const was = importedState(c, elementsOf(doc.definitions), doc.definitions), side = (all: Definition[]) => {
    const byId = new Map(all.map(d => [d.id, d])), fields = elementsOf(all);
    return (id: string): Side | undefined => { const element = fields.get(id), d = byId.get(id); if (!element && !d) return undefined; const s = shapeOf(byId, element?.type, element ? undefined : d); return { element, kind: JSON.stringify([s.form, s.builtin, s.ref, s.items && shapeOf(byId, s.items).builtin]), limits: s.limits }; };
  }, [before, now] = [side(was), side(doc.definitions)], out: Callers = { request: [], response: [] };
  for (const id of ids) { const x = callers(before(id), now(id)); for (const k of ['request', 'response'] as const) for (const t of x[k]) if (!out[k].includes(t)) out[k].push(t); }
  return out;
}
