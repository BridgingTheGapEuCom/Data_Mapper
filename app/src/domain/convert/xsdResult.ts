import { decode } from './bytes';
import type { Definition } from '../formats';
import { changesSince, companionOf, idsOf } from './companion';
import { readSchema } from './convert';
import { withLimits } from './jsonResult';
import type { At, Reason } from './jsonUpdate';
import { hunks, untouched, type Edit } from './textEdits';
import { check, DEFECT, placeOf, rowsOf, type Changed, type Outcome, type Row, type Writer } from './updateParts';
import { compareVersions, withIds } from './versions';
import { XmlEdit } from './xmlEdit';
import { XmlText } from './xmlText';
import type { Node } from './xml';
import { tidy } from './xsdRead';
import { child, isXs, referencesChanged, rulesChanged, sameName, XsdPlaces, type Place } from './xsdPlaces';
import { fits, newProblems, problems } from './xsdRules';
import { XsdPlanner } from './xsdUpdate';

// How a change is written into an XSD, and the checks of the result. That a validator would take the file is no proof
// of anything here: a key can lose its elements, and the file stays valid. So what each name and each path leads to is
// compared before and after, and what is not certain is refused.

/** "One value at most is there twice" and similar notes of the import. These come with a default that the architect wants. */
const EXPECTED = new Set(['empty-default']);
const none = new Map<string, Reason[]>();

export const xsdResult: Writer = async ({ doc, companion, files, changes, as, stop }) => {
  const { request, start, a, b, imported, was } = as, names = [...start.sources.placed.keys()], [main] = names;
  if (names.length > 1) return { rows: changes.map(c => ({ ...c, state: 'unsupported', reasons: [{ text: `The original has ${names.length} files. Writing into an XSD with several files is a later step` }], notes: [] })), reasons: none, names };

  // ---- the same things in the import, in the imported state, and now ----
  const there = new Set(idsOf(doc.definitions)), { ids } = compareVersions(was, doc.definitions, Object.fromEntries(b.filter(x => there.has(x)).map(x => [x, x]))), back = new Map([...ids].map(([now, old]) => [old, now]));
  const now = withIds(doc.definitions, x => ids.get(x) ?? (b.includes(x) ? `new ${x}` : x)), old = (x: string) => ids.get(x) ?? x;
  const moved = compareVersions(was, imported, Object.fromEntries(b.map(x => [x, x]))).different.filter(d => changes.some(c => old(c.id) === d.id));
  if (moved.length) return stop(`This version of the application reads "${moved[0].at}" in another way than the one that imported it. Connect the schema with its original again`);
  const links = Object.fromEntries(a.map((x, i) => [b[i], (start.answer.links[x] ?? []).map(l => placeOf(l, names))]));

  // ---- the plan ----
  const text = new XmlText(files[0].bytes), edit = new XmlEdit(text), before = new XsdPlaces(start.sources), newId = (x: string) => changes.find(c => old(c.id) === x || `new ${c.id}` === x)?.id;
  const plan = new XsdPlanner({ places: before, edit, links, was, now, changed: changes.map(c => old(c.id)) }).run(), line = (p?: At) => p && start.sources.placed.get(p.file)?.parsed.line(p.pointer);
  let rows: Row[] = rowsOf(changes, plan, old, x => newId(x) ?? back.get(x) ?? x, line);
  const answer = (more: Partial<Outcome> = {}): Outcome & { names: string[] } => ({ rows, reasons: new Map([...plan.reasons].map(([k, v]) => [back.get(k) ?? k.replace(/^new /, ''), v])), names, ...more });
  if (rows.some(r => r.state !== 'updated')) return answer();

  // ---- the result, and the checks ----
  const wrong = (why: string) => answer({ problem: `${DEFECT} (${why}).` }), { checks } = plan;
  let edits: Edit[], bytes: Uint8Array;
  try { edits = edit.edits(); bytes = text.write(edits); } catch (e) {
    // Such as a name with a letter that the encoding of the file does not have.
    const why = e instanceof Error ? e.message : String(e);
    rows = rows.map(r => ({ ...r, state: 'conflict', reasons: [{ text: why }] }));
    return answer();
  }
  if (!edits.length) return wrong('nothing was written');
  // (1) Outside of the planned places, the file is letter for letter the same. (2) The new file, read by itself, is the old one with what was planned.
  const after = decode(bytes);
  if (!untouched(text.text, after, edits.toSorted((x, y) => x.from - y.from || x.to - y.to))) return wrong('a place that nobody wanted to change is different');
  const root = new XmlText(bytes).root, bad = edit.different(root);
  if (bad !== undefined) return wrong(`line ${line({ file: main, pointer: bad }) ?? 1} does not say what was planned`);
  const to = (p: Place): Place => ({ file: p.file, pointer: edit.moved(p.pointer) ?? `gone ${p.pointer}` }), picked = Object.fromEntries(Object.entries(request.picked).map(([k, v]) => { const i = k.indexOf('#'), m = to({ file: k.slice(0, i), pointer: k.slice(i + 1) }); return [`${m.file}#${m.pointer}`, v]; }));
  const again = await readSchema({ ...request, files: [{ path: files[0].path, bytes }], chosen: companion.import.chosen, picked }), result = again.answer.conversion.result;
  /** Says it at the changes that are next to a place of the new file. */
  const refuse = (state: 'conflict' | 'unsupported', why: string, at?: Place) => {
    const near = at ? plan.touched.filter(t => { const p = to(t.at).pointer; return p === at.pointer || p.startsWith(`${at.pointer}/`) || at.pointer.startsWith(`${p}/`); }) : [], who = new Set((near.length ? near : plan.touched).flatMap(t => t.ids).map(x => back.get(x) ?? x));
    const all = !rows.some(r => who.has(r.id));
    rows = rows.map(r => all || who.has(r.id) ? { ...r, state, reasons: [...r.state === state ? r.reasons : [], { text: why }] } : r);
  };
  if (!again.sources) return wrong('it cannot be read');
  const next = new XsdPlaces(again.sources), at = (pointer: string): Place => to({ file: main, pointer });

  // (3) Every name leads to the same part as before, except for the types that were chosen.
  const chosenTypes = new Set(checks.types.keys()), gone = (pointer: string) => !nodeAt(root, at(pointer).pointer), wrapped = new Set([...checks.limits].filter(p => { const n = nodeAt(text.root, p); return n && isXs(n, 'element', 'attribute'); }));
  for (const { was: u } of referencesChanged(before, next, to)) if (!(chosenTypes.has(u.pointer) && (u.how === 'type' || u.how === 'restricts')) && !(wrapped.has(u.pointer) && u.how === 'type') && !gone(u.pointer)) return wrong(`"${u.written}" in line ${line(u)} means something else`);
  /** The restriction that a limit is in: the one that was there, or the new one inside of an element. */
  const restrictionOf = (pointer: string): Node | undefined => { const n = nodeAt(root, at(pointer).pointer); return n && (isXs(n, 'restriction') ? n : ((t?: Node) => t && child(t, 'restriction'))(child(n, 'simpleType'))); };
  for (const [pointer, type] of checks.types) {
    const n = wrapped.has(pointer) ? restrictionOf(pointer) : nodeAt(root, at(pointer).pointer), u = next.uses.find(u => u.pointer === n?.pointer && (u.how === 'type' || u.how === 'restricts'));
    if (!u || !sameName(u.name, type) || (u.state !== 'known' && u.state !== 'built-in')) return wrong('a type is not the one that was chosen');
  }
  for (const pointer of wrapped) if (!checks.types.has(pointer)) {
    const old = before.uses.find(u => u.pointer === pointer && u.how === 'type'), n = restrictionOf(pointer), u = next.uses.find(u => u.pointer === n?.pointer && u.how === 'restricts');
    if (!old || !u || !sameName(old.name, u.name) || old.state !== u.state) return wrong('a new type is not made from the one that was there');
  }
  // (4) Every path of a key finds the same elements and attributes.
  for (const { was: c } of rulesChanged(before, next, to)) refuse('conflict', `The rule "${c.rule.name?.local ?? ''}" (${c.rule.what}, line ${c.rule.node.line}) would not find the same elements any more`);
  // (5) The rules of XSD that a small change can break. What was wrong before stays as it was, and is not the fault of this change.
  const found = newProblems(before, next, to);
  for (const p of found) refuse('conflict', `XSD does not allow this: ${p.text}`, p);
  const open = new Set(problems(next).filter(p => p.rule === 'too-large').map(p => p.pointer));
  for (const p of checks.contents) if (open.has(at(p).pointer)) refuse('unsupported', 'The type around it is too large to check if it is always clear what an element belongs to', at(p));
  for (const pointer of checks.names) {
    const p = at(pointer), [d] = next.at(p);
    if (!d) return wrong('a name is not there');
    for (let x = d.in; x; x = x.in) if (x.what === 'complexType') { const c = next.contentOf(x); if ((d.what === 'attribute' ? c.attributes : c.elements).some(e => e !== d && sameName(e.name, d.name))) refuse('conflict', `There is another "${d.name!.local}" here already`, p); break; }
  }
  // A value that is not certain to fit is no value. The rules above only find what is certainly wrong.
  for (const pointer of checks.presets) {
    const n = nodeAt(root, at(pointer).pointer), value = n?.attrs.default ?? n?.attrs.fixed, [d] = next.at(at(pointer));
    if (value === undefined) continue;
    const ok = d && fits(next, value, next.typeOf(d));
    if (ok === false && found.some(f => f.rule === 'default')) continue;
    if (!ok) refuse(ok === false ? 'conflict' : 'unsupported', `The ${n!.attrs.default !== undefined ? 'default' : 'fixed'} value "${value}" of the original ${ok === false ? 'does not fit' : 'may not fit'} the type and its limits`, at(pointer));
  }
  for (const pointer of checks.limits) {
    const by = restrictionOf(pointer), own = by && next.at({ file: main, pointer: by.pointer.slice(0, by.pointer.lastIndexOf('/nodes/')) })[0], u = by && next.uses.find(u => u.pointer === by.pointer && u.how === 'restricts');
    if (!by || !own) return wrong('a new limit is not where it should be');
    const inner = child(by, 'simpleType'), from = inner ? next.at({ file: main, pointer: inner.pointer })[0] : u?.to ?? (u?.state === 'built-in' ? { builtIn: u.name!.local } : undefined);
    for (const f of by.nodes) if (isXs(f, 'enumeration', 'minInclusive', 'maxInclusive', 'minExclusive', 'maxExclusive')) {
      const v = f.attrs.value ?? '', ok = from && fits(next, v, from), whole = f.local !== 'enumeration' || fits(next, v, own);
      if (!ok || !whole) { refuse(ok === false || whole === false ? 'conflict' : 'unsupported', `${f.local === 'enumeration' ? 'The allowed value' : 'The limit'} "${v}" ${ok === false || whole === false ? 'does not fit' : 'may not fit'} ${ok ? 'the other limits' : 'the type that this is made from'}`, { file: main, pointer: by.pointer }); break; }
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
  const left = (c: { id: string; text: string }) => c.text === 'was added' && !used.has(c.id) && was.some(d => d.id === old(c.id) && !('object' in d.type));
  const rest = against(result, again.answer.links).filter(c => !always.has(`${c.id} ${c.text}`) && !left(c));
  if (rest.length) { rows = check(rows, rest); return answer(); }
  // A new note of the import would be a loss that nobody planned.
  const said = (n: typeof again.answer.conversion.notes) => Map.groupBy(n.filter(x => x.significant), x => x.code), [first, then] = [start.answer, again.answer].map(x => said(x.conversion.notes));
  for (const [code, list] of then) if (list.length > (first.get(code)?.length ?? 0) && !(EXPECTED.has(code) && checks.presets.size)) { const n = list.find(l => !first.get(code)?.some(o => o.at === l.at)) ?? list[0]; rows = check(rows, [{ id: '', at: n.at, text: n.text }]); return answer(); }

  const places: Changed[] = plan.touched.map(t => { const n = edit.node(t.at.pointer)!; return { name: n.attrs.name ?? n.attrs.ref ?? n.attrs.xpath ?? n.local, line: line(t.at), how: t.how, ids: t.ids.map(x => back.get(x) ?? x) }; }).sort((x, y) => (x.line ?? 0) - (y.line ?? 0));
  const facts = start.answer.conversion.notes.filter(n => n.outcome === 'lost').reduce((n, x) => n + (x.each?.length ?? 1), 0);
  return answer({ facts, files: [{ path: files[0].path, bytes, places, hunks: hunks(text.text, { text: after, edits: edits.toSorted((x, y) => x.from - y.from || x.to - y.to) }) }] });
};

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
