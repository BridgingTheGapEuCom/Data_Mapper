import { decode } from './bytes';
import type { Definition, Type } from '../formats';
import { changesSince, companionOf, idsOf } from './companion';
import { readSchema } from './convert';
import { withLimits } from './jsonResult';
import type { At, Reason } from './jsonUpdate';
import type { Sources } from './sources';
import { hunks, untouched, type Edit } from './textEdits';
import { check, DEFECT, placeOf, rowsOf, type Changed, type Outcome, type Row, type Writer } from './updateParts';
import { became, brought, renamed } from './follow';
import { compareVersions, withIds } from './versions';
import { XmlEdits } from './xmlEdit';
import { XmlText } from './xmlText';
import type { Node } from './xml';
import { tidy } from './xsdRead';
import { keyOf } from './xsd';
import { child, isXs, keyAt, placeAt, referencesChanged, rulesChanged, sameName, XsdPlaces, type Place } from './xsdPlaces';
import { holdersOf } from './xsdReach';
import { fits, newProblems, problems } from './xsdRules';
import { XsdPlanner } from './xsdUpdate';

// How a change is written into the files of an XSD, and the checks of the result. That a validator would take the file is no proof
// of anything here: a key can lose its elements, and the file stays valid. So what each name and each path leads to is
// compared before and after, and what is not certain is refused.

/** "One value at most is there twice" and similar notes of the import. These come with a default that the architect wants. */
const EXPECTED = new Set(['empty-default']);
/** The order counts as soon as there are two elements. This is said about each new one. */
const ORDER = 'order';
/** A global element can be null. This is said before somebody agrees to it, because UDM cannot show it for the element itself. */
const NULL = 'type-null';

const placesOf = new WeakMap<Sources, XsdPlaces>();
/** The original is the same for each look at it. */
const placed = (s: Sources): XsdPlaces => { let p = placesOf.get(s); if (!p) placesOf.set(s, p = new XsdPlaces(s)); return p; };

export const xsdResult: Writer = async ({ doc, companion, files, changes, decisions, as, stop }) => {
  const { request, start, a, b, imported, was } = as, names = [...start.sources.placed.keys()];

  // ---- the same things in the import, in the imported state, and now ----
  const there = new Set(idsOf(doc.definitions)), { ids } = compareVersions(was, doc.definitions, Object.fromEntries(b.filter(x => there.has(x)).map(x => [x, x]))), back = new Map([...ids].map(([now, old]) => [old, now]));
  const inB = new Set(b), now = withIds(doc.definitions, x => ids.get(x) ?? (inB.has(x) ? `new ${x}` : x)), old = (x: string) => ids.get(x) ?? x;
  const moved = compareVersions(was, imported, Object.fromEntries(b.map(x => [x, x]))).different.filter(d => changes.some(c => old(c.id) === d.id));
  if (moved.length) return stop(`This version of the application reads "${moved[0].at}" in another way than the one that imported it. Connect the schema with its original again`);
  const links = Object.fromEntries(a.map((x, i) => [b[i], (start.answer.links[x] ?? []).map(l => placeOf(l, names))]));

  // ---- the plan ----
  const chosen = new Map(decisions.map(d => [`${old(d.on)} ${keyAt(placeOf(d.about, names))} ${d.rule}`, d.choice]));
  const edits = new XmlEdits(file => files[names.indexOf(file)].bytes), before = placed(start.sources), newId = (x: string) => changes.find(c => old(c.id) === x || `new ${c.id}` === x)?.id;
  const plan = new XsdPlanner({ places: before, edits, links, was, now, changed: changes.map(c => old(c.id)), decided: (id, key, rule) => chosen.get(`${id} ${key} ${rule}`) }).run(), line = (p?: At) => p && start.sources.placed.get(p.file)?.parsed.line(p.pointer);
  const asNow = (r: Reason): Reason => r.ways ? { ...r, ways: r.ways.map(w => w.shared ? { ...w, shared: { ...w.shared, values: w.shared.values.map(x => back.get(x) ?? x) } } : w) } : r;
  let rows: Row[] = rowsOf(changes, plan, old, x => newId(x) ?? back.get(x) ?? x, line);
  const answer = (more: Partial<Outcome> = {}): Outcome & { names: string[] } => ({ rows, reasons: new Map([...plan.reasons].map(([k, v]) => [back.get(k) ?? k.replace(/^new /, ''), v.map(asNow)])), names, ...more });
  if (rows.some(r => r.state !== 'updated')) return answer();

  // ---- the result, and the checks ----
  const wrong = (why: string) => answer({ problem: `${DEFECT} (${why}).` }), { checks } = plan;
  const made = new Map<string, { bytes: Uint8Array; text: string; edits: Edit[]; root: Node }>();
  for (const [file, edit] of edits.changed) {
    let list: Edit[], bytes: Uint8Array;
    try { list = edit.edits(); bytes = edit.text.write(list); } catch (e) {
      // Such as a name with a letter that the encoding of the file does not have.
      const why = e instanceof Error ? e.message : String(e), who = new Set(plan.touched.filter(t => t.at.file === file).flatMap(t => t.ids).map(x => back.get(x) ?? x)), all = !rows.some(r => who.has(r.id));
      rows = rows.map(r => all || who.has(r.id) ? { ...r, state: 'conflict', reasons: [{ text: why }] } : r);
      return answer();
    }
    if (!list.length) continue;
    // Each file that is written was named before.
    if (!plan.touched.some(t => t.at.file === file)) return wrong(`${file} would change, and no change says so`);
    // (1) Outside of the planned places, the file is letter for letter the same. (2) The new file, read by itself, is the old one with what was planned.
    const text = decode(bytes), sorted = list.toSorted((x, y) => x.from - y.from || x.to - y.to), { root } = new XmlText(bytes), bad = edit.different(root);
    if (!untouched(edit.text.text, text, sorted)) return wrong('a place that nobody wanted to change is different');
    if (bad !== undefined) return wrong(`line ${line({ file, pointer: bad }) ?? 1} of ${file} does not say what was planned`);
    made.set(file, { bytes, text, edits: sorted, root });
  }
  if (!made.size) return wrong('nothing was written');
  const moves = new Map<string, Place>(), to = (p: Place): Place => { if (!made.has(p.file)) return { file: p.file, pointer: p.pointer }; const k = keyAt(p); let m = moves.get(k); if (!m) moves.set(k, m = { file: p.file, pointer: edits.of(p.file).moved(p.pointer) ?? `gone ${p.pointer}` }); return m; };
  const picked = Object.fromEntries(Object.entries(request.picked).map(([k, v]) => [keyAt(to(placeAt(k))), v]));
  /** An element of the new files. */
  const node = (p: Place) => nodeAt(made.get(p.file)?.root ?? edits.of(p.file).text.root, p.pointer), at = (key: string): Place => to(placeAt(key)), nextAt = (l: string[] | undefined) => (l ?? []).map(x => keyAt(placeOf(x, nextNames)));
  // The import was told what to take by name. A part with another name is still the same part. Only the namespace of the main file has such names.
  const { uri } = before.schema.files[0], called = new Map([...checks.names].flatMap(k => { const d = before.at(placeAt(k)).find(d => d.source.uri === uri), n = node(at(k)); return d?.global && n ? [[keyOf({ kind: d.what === 'element' ? 'element' : 'type', local: d.name!.local }), keyOf({ kind: d.what === 'element' ? 'element' : 'type', local: n.attrs.name })]] : []; }));
  // A new type that nothing uses has to be asked for, and one that is gone cannot be. The import only takes what is in the namespace of the main file.
  const key = (what: string, local: string) => keyOf({ kind: what === 'element' ? 'element' : 'type', local }), ended = new Set(plan.touched.filter(t => t.how === 'gone').flatMap(t => before.at(t.at)).filter(d => d.global && d.source.uri === uri).map(d => key(d.what, d.name!.local))), begun = checks.fresh.filter(f => f.what === 'type' && before.schema.files.some(x => x.place === f.file && x.uri === uri)).map(f => key('type', f.node.attrs!.name));
  const again = await readSchema({ ...request, files: files.map((f, i) => ({ path: f.path, bytes: made.get(names[i])?.bytes ?? f.bytes })), chosen: companion.import.chosen && [...companion.import.chosen.filter(k => !ended.has(k)).map(k => called.get(k) ?? k), ...begun], picked }), nextNames = [...again.sources?.placed.keys() ?? []];
  const result = again.answer.conversion.result && sameForm(imported, id => links[id].map(p => keyAt(to(p))), again.answer.conversion.result, id => nextAt(again.answer.links[id]), before, to, new Set([...checks.names].map(k => keyAt(at(k)))), k => node(placeAt(k))?.attrs.name);
  /** Says it at the changes that are next to a place of the new file. */
  const refuse = (state: 'conflict' | 'unsupported', why: string, at?: Place) => {
    const near = at ? plan.touched.filter(t => { if (t.at.file !== at.file) return false; const p = to(t.at).pointer; return p === at.pointer || p.startsWith(`${at.pointer}/`) || at.pointer.startsWith(`${p}/`); }) : [], who = new Set((near.length ? near : plan.touched).flatMap(t => t.ids).map(x => back.get(x) ?? x));
    const all = !rows.some(r => who.has(r.id));
    rows = rows.map(r => all || who.has(r.id) ? { ...r, state, reasons: [...r.state === state ? r.reasons : [], { text: why }] } : r);
  };
  if (!again.sources) return wrong('it cannot be read');
  const next = new XsdPlaces(again.sources);

  /** The new elements and attributes, where they are now. */
  const fresh = checks.fresh.map(f => ({ ...f, at: { file: f.file, pointer: edits.of(f.file).placed(f.node) ?? 'gone' } }));
  // Two global parts with one name: then every reference is unclear, so this is said first.
  const kind = (x: { what: string }) => x.what === 'simpleType' ? 'complexType' : x.what;
  for (const k of checks.names) { const p = at(k), d = next.at(p).find(d => d.global && next.declarations.some(x => x !== d && x.global && kind(x) === kind(d) && sameName(x.name, d.name))); if (d) refuse('conflict', `There is another "${d.name!.local}" in the original already`, p); }
  if (rows.some(r => r.state !== 'updated')) return answer();

  // (3) Every name leads to the same part as before, except for the types that were chosen.
  const chosenTypes = new Set(checks.types.keys()), gone = (k: string) => !node(at(k)), wrapped = new Set([...checks.limits].filter(k => { const n = edits.node(placeAt(k)); return n && isXs(n, 'element', 'attribute'); }));
  for (const { was: u } of referencesChanged(before, next, to)) { const k = keyAt(u); if (!(chosenTypes.has(k) && (u.how === 'type' || u.how === 'restricts')) && !(wrapped.has(k) && u.how === 'type') && !(checks.copies.has(k) && u.how === 'ref') && !gone(k)) return wrong(`"${u.written}" in line ${line(u)} of ${u.file} means something else`); }
  /** The restriction that a limit is in: the one that was there, or the new one inside of an element. */
  const restrictionOf = (k: string): Node | undefined => { const n = node(at(k)); return n && (isXs(n, 'restriction') ? n : ((t?: Node) => t && child(t, 'restriction'))(child(n, 'simpleType'))); };
  const usesAfter = Map.groupBy(next.uses, keyAt), usesIn = (file: string, n?: Node) => n && usesAfter.get(keyAt({ file, pointer: n.pointer })), usesBefore = Map.groupBy(before.uses, keyAt);
  for (const [k, type] of checks.types) {
    const { file } = placeAt(k), n = wrapped.has(k) ? restrictionOf(k) : node(at(k)), u = usesIn(file, n)?.find(u => (u.how === 'type' || u.how === 'restricts'));
    if (!u || !sameName(u.name, type) || (u.state !== 'known' && u.state !== 'built-in')) return wrong('a type is not the one that was chosen');
  }
  // A use with a declaration of its own has the name that messages had there before, and the same type if no other one was chosen.
  for (const [k, c] of checks.copies) {
    const [d] = next.at(at(k)), [g] = before.at(placeAt(c.of)), was = usesBefore.get(c.of)?.find(u => u.how === 'type'), by = wrapped.has(k) ? restrictionOf(k) : undefined, is = usesIn(placeAt(k).file, by ?? node(at(k)))?.find(u => u.how === (by ? 'restricts' : 'type'));
    if (!d || !g || d.global || !sameName(d.name, { uri: g.name!.uri, local: c.name })) return wrong('a use has another name in messages');
    if (!c.type && !sameName(was?.name, is?.name)) return wrong('a use has another type');
  }
  for (const k of wrapped) if (!checks.types.has(k) && !checks.copies.has(k)) {
    const was = usesBefore.get(k)?.filter(u => u.how === 'type') ?? [], is = usesIn(placeAt(k).file, restrictionOf(k))?.filter(u => u.how === 'restricts') ?? [];
    if (!was.length || was.length !== is.length || was.some((o, i) => !sameName(o.name, is[i].name) || o.state !== is[i].state)) return wrong('a new type is not made from the one that was there');
  }
  // What is new is there, and each name in it means what was chosen.
  for (const { at: p, what, type, node: f } of fresh) {
    const n = node(p), all = usesIn(p.file, n)?.filter(u => u.how === (what === 'restriction' ? 'restricts' : what === 'ref' ? 'ref' : 'type')) ?? [];
    if (!n || n.local !== f.local || (what !== 'restriction' && what !== 'ref' && !next.at(p).some(d => d.name?.local === f.attrs!.name))) return wrong('something new is not where it should be');
    if (type ? !all.length || all.some(u => !sameName(u.name, type) || (u.state !== 'known' && u.state !== 'built-in')) : all.length) return wrong('the type of something new is not the one that was chosen');
  }
  // (4) Every path of a key finds the same elements and attributes.
  for (const { was: c } of rulesChanged(before, next, to)) refuse('conflict', `The rule "${c.rule.name?.local ?? ''}" (${c.rule.what}, ${before.lineOf(c.rule)}) would not find the same elements any more`);
  // (5) The rules of XSD that a small change can break. What was wrong before stays as it was, and is not the fault of this change.
  const found = newProblems(before, next, to);
  for (const p of found) refuse('conflict', `XSD does not allow this: ${p.text}`, p);
  const open = new Set(problems(next).filter(p => p.rule === 'too-large').map(keyAt));
  for (const p of checks.contents) if (open.has(keyAt(at(p)))) refuse('unsupported', 'The type around it is too large to check if it is always clear what an element belongs to', at(p));
  for (const k of checks.names) if (!next.at(at(k)).length) return wrong('a name is not there');
  for (const d of [...[...checks.names].map(at), ...fresh.filter(f => f.what === 'element' || f.what === 'attribute').map(f => f.at)].flatMap(p => next.at(p))) {
    const around = d.global ? next.usesOf(d).filter(u => u.how === 'ref').map(u => u.from) : d.in ? [d.in] : [];
    if (around.flatMap(x => holdersOf(next, x)).some(x => { const c = next.contentOf(x); return (d.what === 'attribute' ? c.attributes : c.elements).some(e => e !== d && sameName(e.name, d.name)); })) refuse('conflict', `There is another "${d.name!.local}" here already`, d);
  }
  // A value that is not certain to fit is no value. The rules above only find what is certainly wrong.
  for (const p of [...[...checks.presets].map(at), ...fresh.filter(f => f.what === 'element' || f.what === 'attribute').map(f => f.at)]) {
    const n = node(p), value = n?.attrs.default ?? n?.attrs.fixed, all = next.at(p).map(d => fits(next, value ?? '', next.typeOf(d)));
    if (value === undefined) continue;
    const ok = all.includes(false) ? false : all.length > 0 && all.every(x => x === true) ? true : undefined;
    if (ok === false && found.some(f => f.rule === 'default')) continue;
    if (!ok) refuse(ok === false ? 'conflict' : 'unsupported', `The ${n!.attrs.default !== undefined ? 'default' : 'fixed'} value "${value}" of the original ${ok === false ? 'does not fit' : 'may not fit'} the type and its limits`, p);
  }
  for (const { file, by } of [...[...checks.limits].map(k => ({ file: placeAt(k).file, by: restrictionOf(k) })), ...fresh.filter(f => f.what === 'restriction').map(f => ({ file: f.file, by: node(f.at) }))]) {
    const own = by && next.at({ file, pointer: by.pointer.slice(0, by.pointer.lastIndexOf('/nodes/')) })[0], u = usesIn(file, by)?.find(u => u.how === 'restricts');
    if (!by || !own) return wrong('a new limit is not where it should be');
    const inner = child(by, 'simpleType'), from = inner ? next.at({ file, pointer: inner.pointer })[0] : u?.to ?? (u?.state === 'built-in' ? { builtIn: u.name!.local } : undefined);
    for (const f of by.nodes) if (isXs(f, 'enumeration', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive')) {
      const v = f.attrs.value ?? '', ok = from && fits(next, v, from), whole = f.local !== 'enumeration' || fits(next, v, own);
      if (!ok || !whole) { refuse(ok === false || whole === false ? 'conflict' : 'unsupported', `${f.local === 'enumeration' ? 'The allowed value' : 'The limit'} "${v}" ${ok === false || whole === false ? 'does not fit' : 'may not fit'} ${ok ? 'the other limits' : 'the type that this is made from'}`, { file, pointer: by.pointer }); break; }
    }
  }
  if (rows.some(r => r.state !== 'updated')) return answer();

  // (6) Imported again, it is the UDM of the architect, except for what the import has changed from the start.
  if (!result) {
    const n = again.answer.conversion.notes.find(n => n.outcome === 'blocking');
    if (!n) return wrong('it cannot be imported');
    refuse('conflict', `With ${rows.length > 1 ? 'these changes' : 'this change'}, the original could not be imported any more: ${n.at ? `${n.at}: ` : ''}${n.text}`);
    return answer();
  }
  const view = { ...doc, definitions: asRead(withLimits(doc.definitions)) }, against = (definitions: Definition[], links: Record<string, string[]>) => { const c = compareVersions(view.definitions, definitions); return changesSince(companionOf(view, companion.files, { links, definitions, import: companion.import }, c.ids), view).filter(x => !x.own); };
  const known = new Set(changes.map(c => c.id)), always = new Set(changesSince(companionOf(view, companion.files, { links: start.answer.links, definitions: imported, import: companion.import }, back), view).filter(c => !c.own && !known.has(back.get(c.id) ?? c.id)).map(c => `${c.id} ${c.text}`)), used = new Set(JSON.stringify(view.definitions).match(/"definition":"[^"]*"/g)?.map(x => (JSON.parse(`{${x}}`) as { definition: string }).definition));
  // A type that nothing uses any more, because its last use got another one, stays in UDM. The import only takes what is used.
  // Nothing in it may have a change of its own, because nobody could check it then.
  const byId = new Map(view.definitions.map(d => [d.id, d])), quiet = (d: Definition, seen = new Set<string>()): boolean => {
    if (seen.has(d.id)) return true;
    seen.add(d.id);
    const inner = (t: Type): boolean => { if ('array' in t) return inner(t.array.items); const x = 'ref' in t ? byId.get(t.ref.definition) : undefined; return !x || x.name !== undefined || quiet(x, seen); };
    return !known.has(d.id) && ('object' in d.type ? d.type.object.elements.every(e => !known.has(e.id) && inner(e.type)) : inner(d.type));
  }, stays = (id: string) => { const p = links[id]?.[0]; return p !== undefined && node(to(p)) !== undefined; };
  const left = (c: { id: string; text: string }) => c.text === 'was added' && was.some(d => d.id === old(c.id) && ((stays(d.id) && quiet(byId.get(c.id)!)) || (!('object' in d.type) && !used.has(c.id))));
  const same = compareVersions(view.definitions, result).ids, rest = against(result, again.answer.links).filter(c => !always.has(`${c.id} ${c.text}`) && !left(c));
  if (rest.length) {
    // One place of the original can say it for others too. Then the new file knows what else is different for them.
    const more = plan.leads.size ? became({ all: imported, at: id => links[id].map(p => keyAt(to(p))) }, { all: result, at: id => nextAt(again.answer.links[id]) }, new Map(a.map((x, i) => [x, b[i]])), new Map([...same].map(([x, y]) => [x, old(y)])))?.filter(x => !plan.leads.has(x.id)) : undefined;
    // What it brings can be in UDM already. Then something else is different, and it is said below.
    const has = more && brought(now, more);
    if (more?.length && (!has || JSON.stringify(has) !== JSON.stringify(now))) {
      const names = [...new Set(rest.map(c => c.at))], ids = new Set([...plan.leads.keys()].map(x => back.get(x) ?? x)), why = `The original says this for other parts of the schema too, and the schema says something else there: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
      rows = rows.map(r => ids.has(r.id) ? { ...r, state: 'conflict', reasons: [{ text: why }] } : r);
      for (const [x, ways] of plan.leads) plan.reasons.set(x, [{ kind: 'conflict', text: why, ways }]);
      return answer({ brings: renamed(more, x => back.get(x) ?? x) });
    }
    rows = check(rows, rest); return answer();
  }
  // A new note of the import would be a loss that nobody planned.
  const said = (n: typeof again.answer.conversion.notes) => Map.groupBy(n.filter(x => x.significant), x => x.code), [first, then] = [start.answer, again.answer].map(x => said(x.conversion.notes));
  for (const [code, list] of then) if (list.length > (first.get(code)?.length ?? 0) && !(EXPECTED.has(code) && (checks.presets.size || checks.fresh.some(f => f.node.attrs?.default !== undefined))) && !(code === NULL && checks.nulls) && !(code === ORDER && checks.order.length)) { const n = list.find(l => !first.get(code)?.some(o => o.at === l.at)) ?? list[0]; rows = check(rows, [{ id: '', at: n.at, text: n.text }]); return answer(); }

  // The order of elements counts in messages, and UDM is the same in every order. So it is looked at by itself.
  const order = new Map(result.flatMap(d => 'object' in d.type ? d.type.object.elements.map((e, i) => [same.get(e.id) ?? e.id, [d.id, i] as const] as const) : []));
  for (const o of checks.order) { const [x, y, z] = [o.after, o.id, o.before].map(k => k === undefined ? undefined : order.get(back.get(k) ?? k)); if (!y || (x && (x[0] !== y[0] || x[1] > y[1])) || (z && (z[0] !== y[0] || z[1] < y[1]))) return wrong('a new element is not in its place'); }
  for (const t of plan.touched) if (t.fresh) { const p = edits.of(t.at.file).placed(t.fresh), text = new XmlText(made.get(t.at.file)!.bytes), n = p === undefined ? undefined : text.at(p); if (n) rows = rows.map(r => t.ids.some(x => (back.get(x) ?? x) === r.id) ? { ...r, notes: [...r.notes, `It is in line ${text.line(n.from)} of the new ${t.at.file}`] } : r); }

  const places = Map.groupBy(plan.touched.filter(t => made.has(t.at.file)), t => t.at.file), changed = (file: string): Changed[] => (places.get(file) ?? []).map(t => { const n = t.fresh ?? edits.node(t.at)!, a = n.attrs ?? {}; return { name: a.name ?? a.ref ?? a.xpath ?? n.local, line: line(t.near ?? t.at), how: t.how, ids: t.ids.map(x => back.get(x) ?? x) }; }).sort((x, y) => (x.line ?? 0) - (y.line ?? 0));
  const facts = start.answer.conversion.notes.filter(n => n.outcome === 'lost').reduce((n, x) => n + (x.each?.length ?? 1), 0);
  return answer({ facts, files: files.map((f, i) => { const m = made.get(names[i]); return m ? { path: f.path, bytes: m.bytes, places: changed(names[i]), hunks: hunks(edits.of(names[i]).text.text, m) } : f; }) });
};

/** A global element with limits is a definition in UDM, and one without them is not. So a limit can change how a field that refers to
 *  it is written in UDM, and not what it says. Here it is written as before. */
function sameForm(old: Definition[], oldAt: (id: string) => string[], next: Definition[], nextAt: (id: string) => string[], before: XsdPlaces, to: (p: Place) => Place, renamed: Set<string>, called: (pointer: string) => string | undefined): Definition[] {
  const out = structuredClone(next), byId = new Map(old.map(d => [d.id, d])), refs = new Map(before.uses.flatMap(u => u.how === 'ref' && u.to?.what !== 'group' && u.to?.what !== 'attributeGroup' && u.to ? [[keyAt(to(u)), keyAt(to(u.to))] as const] : [])), taken = new Set(idsOf(next));
  // If two parts have the same name, the import adds a word to one of them. This can change with a new name of the other one.
  // A file that counts for several namespaces gives one for each of them from the same place, always in the same order.
  const names = Map.groupBy(old.filter(d => d.name && oldAt(d.id).length), d => oldAt(d.id)[0]);
  for (const [p, all] of Map.groupBy(out.filter(d => d.name && nextAt(d.id).length), d => nextAt(d.id)[0])) all.forEach((d, i) => { const name = renamed.has(p) ? called(p) : names.get(p)?.[i]?.name; if (name !== undefined) d.name = name; });
  // What is looked for has a name, and never is an object. New definitions of this function have no name.
  const simple = (all: Definition[], at: (id: string) => string[]) => { const by = new Map<string, Definition>(); for (const d of all) { const [p] = at(d.id); if (d.name && !('object' in d.type) && p !== undefined && !by.has(p)) by.set(p, d); } return by; };
  const oldSimple = simple(old, oldAt), newSimple = simple(out, nextAt), outById = new Map(out.map(x => [x.id, x])), was = new Map<string, boolean>();
  /** The type of a value, also of each entry of a list. */
  const value = (t: Type, all: Map<string, Definition>): Type => { const d = 'ref' in t ? all.get(t.ref.definition) : undefined; return 'array' in t ? value(t.array.items, all) : d && !d.name && 'array' in d.type ? value(d.type.array.items, all) : t; };
  const fields = (all: Definition[]) => all.flatMap(d => 'object' in d.type ? d.type.object.elements : []);
  for (const e of fields(old)) { const [p] = oldAt(e.id), g = refs.get(p); if (g !== undefined) { const v = value(e.type, byId); was.set(p, 'ref' in v && v.ref.definition === oldSimple.get(g)?.id); } }
  const put = (t: Type, v: Type): Type => { if ('array' in t) return { array: { ...t.array, items: put(t.array.items, v) } }; const d = 'ref' in t ? outById.get(t.ref.definition) : undefined; if (d && !d.name && 'array' in d.type) { d.type = put(d.type, v); return t; } return v; };
  for (const e of fields(out)) {
    const [p] = nextAt(e.id), g = refs.get(p), d = g === undefined ? undefined : newSimple.get(g), named = was.get(p);
    if (!d || named === undefined) continue;
    const v = value(e.type, outById), is = 'ref' in v && v.ref.definition === d.id;
    if (is && !named) { let id = `${d.id}_own`; while (taken.has(id)) id += '_'; taken.add(id); if (d.constraints) { const x = { id, type: structuredClone(d.type), constraints: structuredClone(d.constraints) }; out.push(x); outById.set(id, x); } e.type = put(e.type, d.constraints ? { ref: { definition: id } } : structuredClone(d.type)); }
    else if (!is && named && !d.constraints && JSON.stringify(v) === JSON.stringify(d.type)) e.type = put(e.type, { ref: { definition: d.id } });
  }
  return out;
}

function nodeAt(root: Node, pointer: string): Node | undefined { let n: Node | undefined = root; for (const s of pointer.split('/nodes/').slice(1)) n = n?.nodes[Number(s)]; return pointer.startsWith('gone') ? undefined : n; }

/** What says the same in XML: a required list needs an entry, and the spaces at the start of a line are no part of a description. */
function asRead(all: Definition[]): Definition[] {
  const lists = new Map<string, boolean>();
  for (const d of all) if ('object' in d.type) for (const e of d.type.object.elements) if ('ref' in e.type) lists.set(e.type.ref.definition, e.required);
  const text = <T extends { description?: string }>(x: T): T => { if (x.description === undefined) return x; const { description, ...more } = x, t = tidy(description.replaceAll('\r\n', '\n')); return (t ? { ...x, description: t } : more) as T; };
  return all.map(d => {
    const n = text(d), needed = lists.get(d.id);
    if ('object' in n.type) return { ...n, type: { object: { ...n.type.object, elements: n.type.object.elements.map(text) } } };
    if (!('array' in n.type) || n.name || needed === undefined) return n;
    const { minItems, ...list } = n.type.array, low = needed ? Math.max(1, minItems ?? 0) : (minItems ?? 0) > 1 ? minItems : undefined;
    return { ...n, type: { array: { ...list, ...low !== undefined && { minItems: low } } } };
  });
}
