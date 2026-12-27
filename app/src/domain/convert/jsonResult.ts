import { leftOf } from '../rules';
import type { Definition } from '../formats';
import { decode, encode } from './bytes';
import { changesSince, companionOf, elementsOf, idsOf } from './companion';
import { readSchema } from './convert';
import { references, SCHEMA_MAPS, visit } from './jsonDrafts';
import { effects } from './jsonEffects';
import { copyable, kept, plain as same } from './jsonKept';
import { JsonText, type Text } from './jsonText';
import { nearest, Planner, type At, type Choice, type Plan, type Reason } from './jsonUpdate';
import { tighter } from './limits';
import { isObject, step, steps, valueAt } from './read';
import { refusals } from './openapiRefuse';
import { ApiNames } from './openapiNames';
import { ApiPlaces, useText, wireText, writtenAlike } from './openapiPlaces';
import type { Sources } from './sources';
import { spreads } from './openapiParts';
import { aroundApi, JSON_SCHEMA } from './surround';
import { hunks, untouched } from './textEdits';
import { byPlace, check, DEFECT, equal, placeOf, rowsOf, used, yaml, type Changed, type File, type Outcome, type Stage, type Writer } from './updateParts';
import { compareVersions, withIds } from './versions';

// How a change is written into JSON Schema and OpenAPI, as JSON or YAML, and the checks of the result.

const none = new Map<string, Reason[]>();
export const jsonResult: Writer = async ({ doc, companion, files, changes, decisions, as, stop }) => {
  const isApi = doc.source?.format === 'openapi', { request, start, read, a, b, id, imported, was } = as;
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
};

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
export function withLimits(all: Definition[]): Definition[] {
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
