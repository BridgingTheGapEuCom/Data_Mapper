import type { Node } from './xml';
import { child, isXs, keyAt, type Declaration, type Place, type XsdPlaces } from './xsdPlaces';

// Where a new field of an object can be written. In a sequence, the order counts in every message, so there has to be one
// place that nobody has to guess: after the field that it follows in UDM, and before the next one. The new field belongs to
// the type of its object. A base type, or a group, only gets it if there is no other place, because others have them too.

const PARTICLES = ['element', 'group', 'sequence', 'choice', 'all', 'any'];
/** One particle on the way from a type to an element. */
interface Step { parent: Node; index: number; node: Node; /** The type or group that says it. */ holder: Declaration }
interface Route { steps: Step[]; /** It comes from a type that this one extends. */ base?: Declaration; order: number }
/** "at" gets the new element as its child with this number. Without a list of elements, it gets one first. */
export interface Room { at: Place; index: number; holder: Declaration; list?: 'sequence' | 'all'; /** There is no list of elements yet. */ makes?: true; /** The element in the original that is next to it. */ near?: Node }
export interface NoRoom { no: string; at?: Place }

/** Exactly once: what is in it is there as often as it says itself. */
const once = (n: Node) => (n.attrs.minOccurs ?? '1').trim() === '1' && (n.attrs.maxOccurs ?? '1').trim() === '1';
const isPlain = (n: Node) => isXs(n, 'sequence', 'all', 'group') && once(n);

/** The type that has the fields of an object. */
export function typeAt(p: XsdPlaces, at: Place): Declaration | undefined {
  const [d] = p.at(at), inner = d?.what === 'element' ? child(d.node, 'complexType') : undefined;
  return d?.what === 'complexType' ? d : inner && d && p.own(inner, d.source);
}
/** The way to each element of a type, in the order that messages have. */
function routes(p: XsdPlaces, type: Declaration): Map<string, Route[]> {
  const out = new Map<string, Route[]>();
  let order = 0;
  const go = (n: Node, holder: Declaration, steps: Step[], open: Declaration[], base?: Declaration) => n.nodes.forEach((x, index) => {
    if (!isXs(x, ...PARTICLES) || isXs(x, 'any')) return;
    const here = [...steps, { parent: n, index, node: x, holder }];
    if (isXs(x, 'element')) { const k = keyAt({ file: holder.file, pointer: x.pointer }), r: Route = { steps: here, ...base && { base }, order: order++ }; out.set(k, [...out.get(k) ?? [], r]); return; }
    if (!isXs(x, 'group')) return go(x, holder, here, open, base);
    const to = p.used(x, holder.source, 'ref')[0]?.to;
    if (to && !open.includes(to)) go(to.node, to, here, [...open, to], base);
  });
  const of = (t: Declaration, open: Declaration[], base?: Declaration) => {
    const by = p.derivation(t.node), to = by && isXs(by, 'extension') ? p.used(by, t.source)[0]?.to : undefined;
    if (to?.what === 'complexType' && !open.includes(to)) of(to, [...open, to], to);
    go(by ?? t.node, t, [], [], base);
  };
  of(type, [type]);
  return out;
}
/** The first list of elements in a type or in what it extends. */
function lists(p: XsdPlaces, type: Declaration): Node[] {
  const out: Node[] = [], seen = new Set<Declaration>();
  for (let t: Declaration | undefined = type; t && !seen.has(t);) { seen.add(t); const by: Node | undefined = p.derivation(t.node), list = (by ?? t.node).nodes.find(x => isXs(x, ...PARTICLES)); if (list) out.push(list); const to: Declaration | undefined = by && p.used(by, t.source)[0]?.to; t = to?.what === 'complexType' ? to : undefined; }
  return out;
}

const CHOICE = 'It would be in a choice between several elements. A choice is only for reading', GROUP = 'It would be in a group of elements that can be left out or repeated. UDM only knows both together, so it is not certain what the new field should be there';
const why = (n: Node) => isXs(n, 'choice') ? CHOICE : GROUP;

const isMixed = (t: Declaration) => [t.node, child(t.node, 'complexContent')].some(n => /^\s*(true|1)\s*$/.test(n?.attrs.mixed ?? ''));
/** With its first element, a type is no longer "as the type that it extends" or "empty". Other types can depend on that. */
function firstElement(p: XsdPlaces, type: Declaration, by?: Node): NoRoom | undefined {
  const empty = (t: Declaration) => !(p.derivation(t.node) ?? t.node).nodes.some(x => isXs(x, ...PARTICLES) && (!isXs(x, 'sequence', 'all', 'choice') || x.nodes.some(y => isXs(y, ...PARTICLES)))), at = { file: type.file, pointer: type.node.pointer };
  if (!empty(type)) return undefined;
  const to = by && p.used(by, type.source)[0]?.to;
  if (to && p.mixed(to) && !isMixed(type)) return { no: `The type that this one extends ("${to.name?.local ?? ''}") can have text between its elements. This one does not say that for elements of its own, so XSD does not allow any here`, at };
  if (lists(p, type).some(x => x.nodes.length)) return undefined;
  const other = p.mixed(type) ? undefined : p.forms(type).flatMap(t => p.derived(t)).find(t => isMixed(t) || (p.derivation(t.node) ?? t.node).nodes.some(x => isXs(x, 'all')));
  return other && { no: `The type "${other.name?.local ?? ''}" extends this one, and XSD only allows that as long as this one has no elements`, at };
}

/** A field that the original has already, with all of its places. */
export interface Known { keys: string[]; name: string }
/** "earlier" and "later" are the fields before and after the new one, in their order. */
export function roomFor(p: XsdPlaces, type: Declaration, attribute: boolean, earlier: Known[], later: Known[]): Room | NoRoom {
  const by = p.derivation(type.node), own = by ?? type.node, place = (n: Node, d = type): Place => ({ file: d.file, pointer: n.pointer }), { nodes } = own, [before] = earlier.slice(-1), [after] = later;
  if (/^\s*(true|1)\s*$/.test(type.node.attrs.abstract ?? '')) return { no: 'The type around it is abstract. Its fields here come from all types that can take its place, so it is not certain which of them should get the new one', at: place(type.node) };
  if (by && isXs(by, 'restriction')) return { no: 'The type around it restricts another one, and can only have what that one has. This is only for reading', at: place(by) };
  if (attribute) {
    // The order of attributes has no meaning. So the type gets it itself, and not a group that others use too.
    const near = nodes.findIndex(x => isXs(x, 'attribute') && keyAt(place(x)) === before?.keys[0]), last = nodes.findLastIndex(x => isXs(x, 'attribute', 'attributeGroup')), end = nodes.findIndex(x => isXs(x, 'anyAttribute', 'assert')), index = near >= 0 ? near + 1 : last >= 0 ? last + 1 : end >= 0 ? end : nodes.length;
    return { at: place(own), index, holder: type, ...index && { near: nodes[index - 1] } };
  }
  if (child(type.node, 'simpleContent')) return { no: 'The element around it has only a text and attributes. It cannot have elements too', at: place(type.node) };
  if (by && p.used(by, type.source)[0]?.name?.local === 'anyType' && !p.used(by, type.source)[0].to) return { no: 'The type around it takes every element already', at: place(by) };
  const all = routes(p, type), of = (x: Known) => x.keys.flatMap(k => all.get(k) ?? []), [a, b] = [before, after].map(x => x && of(x));
  for (const [x, r] of [[before, a], [after, b]] as const) if (x && r?.length !== 1) return { no: r?.length ? `"${x.name}" is there several times in the original, so it is not certain where the new field should be` : `It is not certain where "${x.name}" is in the type around it, so the new field next to it has no certain place` };
  const [prior, next] = [a?.[0], b?.[0]];
  if (prior && next && prior.order > next.order) return { no: `In the original, "${before!.name}" comes after "${after!.name}", and in the schema, it comes before it. So it is not certain where the new field should be` };
  // The same element can be at a second place, and then "at the end" in UDM is not the end in the original.
  const mixed = prior && earlier.find(x => of(x).some(r => r.order > prior.order)) || next && later.find(x => of(x).some(r => r.order < next.order));
  if (mixed) return { no: `The original has "${mixed.name}" at another place than the schema, or at several ones. So it is not certain if the new field should be before or after it` };
  if (next?.base) return { no: `"${after!.name}" comes from the type "${next.base.name?.local ?? ''}" that this one extends. Here, a new field can only come after all of its fields`, at: place(own) };
  const first = firstElement(p, type, by);
  if (first) return first;
  const left = prior?.base ? undefined : prior, list = nodes.find(x => isXs(x, ...PARTICLES)), kind = (n: Node) => n.local as 'sequence' | 'all';
  if (!list) {
    if (lists(p, type).some(x => isXs(x, 'all'))) return { no: 'The type around it extends one with "xs:all". XSD does not allow more elements there', at: place(own) };
    const index = nodes.findLastIndex(x => isXs(x, 'annotation')) + 1;
    return { at: place(own), index, holder: type, list: 'sequence', makes: true, near: own };
  }
  if (!left && !next) {
    if (!isXs(list, 'sequence', 'all') || !once(list)) return { no: isXs(list, 'group', 'any', 'element') ? 'The original has something here that the schema does not show, so it is not certain where the new field should be' : why(list), at: place(list) };
    if (list.nodes.some(x => isXs(x, ...PARTICLES))) return { no: 'The original has elements here that the schema does not show, so it is not certain where the new field should be', at: place(list) };
    return { at: place(list), index: list.nodes.length, holder: type, list: kind(list), near: list };
  }
  const found = (s: Step, index: number): Room => ({ at: place(s.parent, s.holder), index, holder: s.holder, list: kind(s.parent), near: s.node });
  if (left && next) {
    // The innermost list that has both of them.
    let i = 0;
    while (left.steps[i].node === next.steps[i].node) i++;
    const bad = left.steps.slice(0, i).find(s => !isPlain(s.node));
    return bad ? { no: why(bad.node), at: place(bad.node, bad.holder) } : found(left.steps[i], left.steps[i].index + 1);
  }
  // At the end or at the start: as far inside as everything is there exactly once. Others have a group too, so it stays as it is if it can.
  const { steps } = (left ?? next)!;
  let i = 0;
  while (i + 1 < steps.length && isPlain(steps[i].node) && !(i && isXs(steps[i].node, 'group'))) i++;
  if (!i || !isXs(steps[i].parent, 'sequence', 'all')) return { no: why(steps[i].node), at: place(steps[i].node, steps[i].holder) };
  return found(steps[i], left ? steps[i].index + 1 : steps[i].index);
}
