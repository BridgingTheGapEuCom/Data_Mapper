import { child, isXs, keyAt, type Constraint, type Declaration, type Use, type XsdPlaces } from './xsdPlaces';
import type { Usage } from './jsonReach';

// What a change of one part of an XSD does to the others: everything that uses it, over all steps, the messages that can
// contain it, and the rules that compare its values. "Not imported" is always said, because then UDM does not show what
// happens there. What nobody can know from the files is said too, and never counts as "nobody uses it".

export interface XsdUse { name: string; file: string; line: number; /** What it does with it: "has this type", "is made from it". */ how: string; /** It uses it over another part. */ over?: string; /** The schema shows it. */ shown: boolean }
export interface XsdRule { name: string; what: string; file: string; line: number; text: string; /** Only one of both sides that it compares gets the change. */ apart?: true }
export interface XsdReach {
  /** What changes. */ part: { name: string; file: string; line: number };
  /** The file has no namespace of its own, and counts for each of these. */ counts?: string[];
  /** Every element, attribute, type and group that gets it. The ones that name it come first. */ uses: XsdUse[];
  /** Types that are made from it, by an extension or a restriction. */ derived: XsdUse[];
  /** What a message can start with. */ roots: { name: string; file: string; line: number; shown: boolean }[]; /** The same, but only for messages that name a type with "xsi:type". */ perhaps: { name: string; file: string; line: number; shown: boolean }[];
  rules: XsdRule[];
  /** What a new name of a global part means. */ named: string[];
  /** Why there is no way to change it for one use only. */ single?: string;
}

const WORDS: Partial<Record<Declaration['what'], string>> = { element: 'element', attribute: 'attribute', complexType: 'type', simpleType: 'type', group: 'group', attributeGroup: 'group of attributes' };
const HOW: Record<Use['how'], string> = { type: 'has this type', ref: 'refers to it', extends: 'is made from it, with more', restricts: 'is made from it, with stricter rules', item: 'is a list of it in one text', member: 'has it as one of several types', substitutes: 'can take its place', refers: '' };
/** Such as: element "id" in type "Line". */
export function title(d: Declaration): string {
  const own = d.name ? `${WORDS[d.what] ?? d.what} "${d.name.local}"` : undefined, top = topOf(d);
  if (own) return d.global || top === d ? own : `${own} in ${title(top)}`;
  return d.in ? `the type of ${title(d.in)}` : 'a type without a name';
}
export function topOf(d: Declaration): Declaration { let x = d; while (x.in) x = x.in; return x; }
const inOrder = (a: { file: string; line: number }, b: { file: string; line: number }) => a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line;
const line = (d: { node: { line: number } }) => d.node.line;

/** Every simple type that a value has to fit, starting with this place. Also through references, lists and unions. */
export function valueChain(p: XsdPlaces, d: Declaration, seen = new Set<Declaration>()): Set<Declaration> {
  if (seen.has(d)) return seen;
  seen.add(d);
  const by = d.what === 'complexType' ? p.derivation(d.node) : d.what === 'simpleType' ? child(d.node, 'restriction', 'list', 'union') : d.node;
  // The base of a complex content is no value.
  if (!by || (d.what === 'complexType' && !child(d.node, 'simpleContent'))) return seen;
  for (const u of p.used(by, d.source)) if (u.to && ['type', 'ref', 'extends', 'restricts', 'item', 'member'].includes(u.how)) valueChain(p, u.to, seen);
  for (const n of by.nodes) if (isXs(n, 'simpleType', 'complexType')) { const inner = p.own(n, d.source); if (inner) valueChain(p, inner, seen); }
  return seen;
}
/** All declarations whose values have to fit this one. */
export const valueUsers = (p: XsdPlaces, d: Declaration): Declaration[] => p.declarations.filter(x => x !== d && ['element', 'attribute', 'simpleType', 'complexType'].includes(x.what) && valueChain(p, x).has(d));

/** The types that have something directly in their content: around it, over groups, and by an extension. */
export function holdersOf(p: XsdPlaces, around: Declaration): Declaration[] {
  const all = new Set<Declaration>(), open = [around];
  for (let x = open.pop(); x; x = open.pop()) {
    if (all.has(x)) continue;
    all.add(x);
    if (x.what === 'group' || x.what === 'attributeGroup') open.push(...p.usesOf(x).filter(u => u.how === 'ref').map(u => u.from));
    if (x.what === 'complexType') open.push(...p.derived(x));
  }
  return [...all].filter(x => x.what === 'complexType');
}

/** Every use, from the nearest outward. */
export function usesFrom(p: XsdPlaces, start: Declaration): { use: Use; over?: Declaration }[] {
  const out: { use: Use; over?: Declaration }[] = [], seen = new Set<Declaration>(), known = new Set<Use>(), top = topOf(start), open = [start];
  for (let d = open.shift(); d; d = open.shift()) for (let x: Declaration | undefined = d; x && !seen.has(x); x = x.in) {
    seen.add(x);
    for (const use of p.usesOf(x)) if (use.how !== 'refers' && !known.has(use)) { known.add(use); out.push({ use, ...topOf(x) !== top && { over: topOf(x) } }); open.push(use.from); }
  }
  return out;
}

/** If the import shows a use. A group, or a type that others are made from, has no place of its own in UDM: then its own uses say it. */
export function isShown(p: XsdPlaces, u: Use, shown: Set<string>): boolean {
  if (shown.has(keyAt(u))) return true;
  for (let x: Declaration | undefined = u.from; x; x = x.in) if (shown.has(keyAt(x))) return true;
  const top = topOf(u.from);
  return top.what !== 'element' && top.what !== 'attribute' && p.usesOf(top).some(v => v.how !== 'refers');
}

const RULES: Partial<Record<Declaration['what'], string>> = { key: 'key', keyref: 'reference to a key', unique: 'rule that a value is there only once' };
export const ruleName = (p: XsdPlaces, c: Constraint) => `the rule "${c.rule.name?.local ?? ''}" (${c.rule.what}, ${p.lineOf(c.rule)})`;
export interface Effect { name?: string; optional?: boolean; /** It can be there more often. */ more?: boolean; value?: boolean }
/** The rules that have to do with some declarations: in one of their paths, or by the value that they compare. */
export function rulesOf(p: XsdPlaces, all: Declaration[], e: Effect): XsdRule[] {
  const out = new Map<Constraint, string[]>(), apart = new Set<Constraint>();
  for (const d of all) for (const s of p.stepsOf(d)) {
    const inField = s.rule.fields.findIndex(f => f.includes(s.path)), said = out.get(s.rule) ?? [], say = (t: string) => { if (!said.includes(t)) said.push(t); }, last = s.path.steps.at(-1) === s.step;
    out.set(s.rule, said);
    if (e.name !== undefined) say('Its path gets the new name, and finds the same as before');
    if (e.more && inField < 0) say('It compares more entries now, because there can be more of them');
    if (e.optional) say(inField < 0 || !last ? `It looks for its entries here. If they are left out, ${p.constraints.some(c => c.refers?.to === s.rule.rule) ? 'a value that refers to one of them finds nothing' : 'there is nothing to compare'}` : s.rule.rule.what === 'key' ? 'It needs this value. So messages without it are still refused' : 'It does not look at entries without this value. So they are not compared any more');
    if (e.value && inField >= 0 && last) {
      say('It compares this value');
      // The other side can keep its limits. Then some values fit only one of both.
      const pairs = s.rule.refers?.to ? p.constraints.filter(c => c.rule === s.rule.refers!.to) : p.constraints.filter(c => c.refers?.to === s.rule.rule);
      for (const c of pairs) for (const o of new Set((c.fields[inField] ?? []).flatMap(f => f.steps.at(-1)?.leads ?? []))) if (!all.includes(o)) apart.add(s.rule) && say(`It is compared with the ${title(o)} (${p.lineOf(o)}), which stays as it is. Values that only one of both allows can never be the same`);
    }
  }
  return [...out].filter(([, t]) => t.length).map(([c, t]) => ({ name: c.rule.name?.local ?? '', what: RULES[c.rule.what] ?? c.rule.what, file: c.rule.file, line: line(c.rule), text: t.join('. '), ...apart.has(c) && { apart: true as const } }));
}

interface Reached { reach: XsdReach; usages: Usage[]; /** Each part around it that has a name is used so many times by others. */ direct: { of: Declaration; uses: Use[] }[] }
/** A file without a namespace has everything once for each namespace that it counts for. It is one place, so all of them get the change. */
export function reachOf(p: XsdPlaces, d: Declaration | undefined, around: Declaration, shown: Set<string>, effect: Effect): Reached {
  const forms = p.forms(d ?? around), all = forms.map(f => d ? one(p, f, f.in ?? f, shown, effect) : one(p, undefined, f, shown, effect));
  if (all.length === 1) return all[0];
  const each = <T>(get: (r: Reached) => T[]): T[] => [...new Map(all.flatMap(get).map(x => [JSON.stringify(x), x])).values()], [{ reach }] = all;
  return { usages: each(r => r.usages), direct: all.flatMap(r => r.direct), reach: { ...reach, uses: each(r => r.reach.uses), derived: each(r => r.reach.derived), roots: each(r => r.reach.roots), perhaps: each(r => r.reach.perhaps), rules: each(r => r.reach.rules), counts: forms.map(f => f.source.uri) } };
}
function one(p: XsdPlaces, d: Declaration | undefined, around: Declaration, shown: Set<string>, effect: Effect): Reached {
  const start = d ?? around, all = usesFrom(p, start), { roots, perhaps } = p.affected(start), users = d && effect.value ? valueUsers(p, d) : [];
  const at = (x: Declaration) => ({ name: x.name!.local, file: x.file, line: line(x), shown: shown.has(keyAt(x)) }), called = (u: Use) => u.how === 'ref' || u.how === 'substitutes' ? u.how === 'ref' && isXs(u.node, 'group', 'attributeGroup') ? title(u.from) : `${WORDS[u.node.local as Declaration['what']] ?? u.node.local} "${u.to!.name!.local}" in ${title(u.from)}` : title(u.from);
  const uses = all.map(({ use, over }): XsdUse => ({ name: called(use), file: use.file, line: line(use), how: use.how === 'ref' && isXs(use.node, 'group', 'attributeGroup') ? 'has the group' : HOW[use.how], ...over && { over: title(over) }, shown: isShown(p, use, shown) }));
  const usages = all.flatMap(({ use, over }): Usage[] => {
    const text = use.how === 'item' || use.how === 'member', seen = isShown(p, use, shown);
    return seen && !text ? [] : [{ file: use.file, pointer: use.pointer, line: line(use), name: called(use), why: seen ? 'text' : 'apart', ...over && { over: title(over) } }];
  });
  // A global element is what a message can start with, also if nothing refers to it.
  if (d?.global && d.what === 'element' && !shown.has(keyAt(d))) usages.push({ file: d.file, pointer: d.pointer, line: line(d), name: `messages that start with "${d.name!.local}"`, why: 'apart' });
  // Its uses are what tells who has it. Without one, only the part itself is left.
  const direct: { of: Declaration; uses: Use[] }[] = [], seen = new Set<Declaration>(), open: Declaration[] = [start];
  for (let x = open.pop(); x; x = open.pop()) for (let y: Declaration | undefined = x; y && !seen.has(y); y = y.in) {
    seen.add(y);
    const own = p.usesOf(y).filter(u => u.how !== 'refers');
    if (y.global && own.length) direct.push({ of: y, uses: own });
    if (y.what === 'group' || y.what === 'attributeGroup') open.push(...own.map(u => u.from));
  }
  return {
    usages, direct,
    reach: { part: { name: title(start), file: start.file, line: line(start) }, uses, derived: uses.filter((_, i) => ['extends', 'restricts'].includes(all[i].use.how)), roots: roots.map(at).sort(inOrder), perhaps: perhaps.map(at).sort(inOrder), rules: rulesOf(p, [...d ? [d] : [], ...users], effect), named: [] },
  };
}
