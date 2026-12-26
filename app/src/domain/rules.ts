import { isWhen, type Case, type Composition, type ObjectType, type When } from './formats';

// The rules between the fields of an object, for everything that has to change, compare or show them. What they mean is
// checked only by the checker.

const list = (c: { options?: unknown }) => Array.isArray(c.options) ? c.options as string[][] : [];
const cases = (c: { cases?: unknown }) => Array.isArray(c.cases) ? c.cases as Case[] : [];
/** All fields that a rule names. */
export const fieldsIn = (c: Composition): string[] => isWhen(c) ? [...new Set([c.by, ...cases(c).flatMap(x => [...x.elements ?? [], ...x.required ?? [], ...Object.keys(x.options ?? {})])])] : list(c).flat();
/** The same rule with other IDs. */
export const withNames = (c: Composition, at: (id: string) => string): Composition => isWhen(c)
  ? { ...c, by: at(c.by), ...c.only && { only: c.only.map(at) }, cases: c.cases.map(x => ({ ...x, ...x.elements && { elements: x.elements.map(at) }, ...x.required && { required: x.required.map(at) }, ...x.options && { options: Object.fromEntries(Object.entries(x.options).map(([f, o]) => [at(f), at(o)])) } })) }
  : { ...c, options: c.options.map(o => o.map(at)) };
/** A case without the parts that say nothing. */
export const tidyCase = ({ values, elements, required, options }: Case): Case => ({ values, ...elements?.length && { elements }, ...required?.length && { required }, ...options && Object.keys(options).length && { options } });
/** The rule with these cases. A field can only be limited to its cases if it is in one. */
const whole = ({ kind, by, only, cases: _, ...rest }: When, cases: Case[], more: string[] = only ?? []): When => { const left = more.filter(i => cases.some(x => x.elements?.includes(i))); return { kind, by, ...left.length && { only: left }, ...rest, cases }; };
const says = (c: Case) => Boolean(c.elements?.length || c.required?.length || (c.options && Object.keys(c.options).length));
/** The rules without the fields, and the kinds of a value, that are gone. A rule that says nothing any more goes too. */
export const leftOf = (rules: Composition[] | undefined, there: { has: (id: string) => boolean }): Composition[] | undefined => rules?.flatMap((c): Composition[] => {
  if (isWhen(c)) {
    if (!there.has(c.by)) return [];
    const left = c.cases.map(x => tidyCase({ values: x.values, elements: x.elements?.filter(i => there.has(i)), required: x.required?.filter(i => there.has(i)), options: x.options && Object.fromEntries(Object.entries(x.options).filter(([f, o]) => there.has(f) && there.has(o))) })).filter(says);
    return left.length ? [whole(c, left)] : [];
  }
  const options = c.options.map(o => o.filter(i => there.has(i))).filter(o => o.length);
  return options.length > 1 ? [{ ...c, options }] : [];
});
export const valuesText = (values: unknown[]) => { const all = values.map(v => typeof v === 'string' ? v : JSON.stringify(v)); return all.length > 1 ? `${all.slice(0, -1).join(', ')} or ${all.at(-1)}` : all[0] ?? ''; };
/** A rule in words, with the names of the fields: for each value by itself, or as one text. The order of what it lists does not matter. */
export function ruleTexts(c: Composition, name: (id: string) => string): [string, string][] {
  if (isWhen(c)) return [...c.only?.length ? [[`what must not be there outside of its cases of ${name(c.by)}:`, c.only.map(name).sort().join(', ')] as [string, string]] : [], ...c.cases.flatMap(x => {
    const required = x.required ?? [], there = x.elements ?? [], text = [
      ...required.map(i => `${name(i)} is ${there.includes(i) ? 'described and required' : 'required'}`), ...there.filter(i => !required.includes(i)).map(i => `${name(i)} is described`), ...Object.entries(x.options ?? {}).map(([f, o]) => `${name(f)} is "${name(o)}"`),
    ].sort().join(', ');
    return x.values.map((v): [string, string] => [`the rule for ${name(c.by)} = ${valuesText([v])}`, text]);
  })];
  const options = c.options.map(o => o.map(name).sort().join(' with ')).sort().join(', ');
  return [[c.kind, `${c.kind === 'anyOf' ? 'at least one of' : c.required ? 'one of' : 'at most one of'} ${options}`]];
}
/** What the rules say about one field, for people: "only there if kind is card". */
export function rulesFor(object: Pick<ObjectType, 'composition'> & { elements: { id: string; name: string }[] }, id: string): string[] {
  const name = (x: string) => object.elements.find(e => e.id === x)?.name ?? 'a field that is not there';
  return (Array.isArray(object.composition) ? object.composition : []).flatMap(c => {
    if (!isWhen(c)) {
      const groups = list(c), mine = c.kind === 'anyOf' ? groups.filter(o => o.includes(id)) : [];
      return mine.length ? [`at least one of these is there: ${groups.map(o => o.map(name).join(' with ')).join(', ')}`] : [];
    }
    const by = name(c.by), of = (has: (x: Case) => boolean) => cases(c).filter(has).flatMap(x => x.values ?? []), there = of(x => x.elements?.includes(id) === true), required = of(x => x.required?.includes(id) === true), out: string[] = [];
    if (c.by === id) return [`its value says which other fields are ${c.only?.length ? 'there' : cases(c).some(x => x.elements?.length) ? 'described' : 'required'}`];
    const only = c.only?.includes(id), belongs = `${only ? 'only there' : 'described'} if ${by} is ${valuesText(there)}`, beside = only ? '' : '; for other values, it can be there but is not described';
    if (there.length && there.length === required.length && there.every(v => required.includes(v))) out.push(`${belongs}, and then required${beside}`);
    else { if (there.length) out.push(belongs + beside); if (required.length) out.push(`required if ${by} is ${valuesText(required)}`); }
    return out;
  });
}
/** The same, as short as possible: "only card *" is a field that is only there, and then required, for a card. "for card" is described for a card, and not forbidden otherwise. "* if card" is always allowed, and required for a card. */
export function ruleMark(object: Pick<ObjectType, 'composition'>, id: string): string | undefined {
  const all = Array.isArray(object.composition) ? object.composition : [], parts = all.flatMap(c => {
    if (!isWhen(c)) return c.kind === 'anyOf' && list(c).some(o => o.includes(id)) ? ['1+ of n'] : [];
    if (c.by === id) return ['decides'];
    const of = (has: (x: Case) => boolean) => cases(c).filter(has).flatMap(x => x.values ?? []), there = of(x => x.elements?.includes(id) === true), required = of(x => x.required?.includes(id) === true);
    return there.length ? [`${c.only?.includes(id) ? 'only' : 'for'} ${there.map(v => valuesText([v])).join('/')}${there.every(v => required.includes(v)) ? ' *' : ''}`] : required.length ? [`* if ${required.map(v => valuesText([v])).join('/')}`] : [];
  });
  return parts.length ? [...new Set(parts)].join(', ') : undefined;
}

// ---- one field in a rule, for an editor ----

/** What holds for a field for one value of another one. "no": this case does not name it. "bare": it is required, but not described. "as" is the kind of its value. */
export interface InCase { there: 'no' | 'optional' | 'required'; bare?: true; as?: string }
const code = (v: unknown) => JSON.stringify(v);
/** All values that a rule names, and the ones that the deciding field can have, in this order. */
export const valuesOf = (rule: When | undefined, known: unknown[] = []): unknown[] => [...new Map([...known, ...cases(rule ?? {}).flatMap(c => c.values ?? [])].map(v => [code(v), v])).values()];
/** What a rule says about a field: for each of these values, and for any other. "only": where no case names it, it must not be there. */
export function inCases(rule: When | undefined, id: string, values: unknown[]): { each: InCase[]; other: 'no' | 'optional'; only: boolean } {
  const all = cases(rule ?? {}), named = all.some(c => c.elements?.includes(id));
  return { other: named ? 'no' : 'optional', only: rule?.only?.includes(id) === true, each: values.map(v => {
    const c = all.find(c => c.values?.some(x => code(x) === code(v))), as = c?.options?.[id];
    const bare = named && !c?.elements?.includes(id);
    return { there: c?.required?.includes(id) ? 'required' : bare ? 'no' : 'optional', ...bare && c?.required?.includes(id) && { bare }, ...as !== undefined && { as } };
  }) };
}
/** The rule with something else for one field. Cases that say the same become one. Without anything to say there is no rule. */
export function withField(rule: When, id: string, values: unknown[], each: InCase[], other: 'no' | 'optional', only = false): When | undefined {
  const named = other === 'no' || each.some(c => c.there === 'no' || c.bare), out: Case[] = [];
  const less = (l: string[] | undefined) => (l ?? []).filter(x => x !== id);
  for (const v of valuesOf(rule, values)) {
    const c = rule.cases.find(c => c.values.some(x => code(x) === code(v))), mine = each[values.findIndex(x => code(x) === code(v))] ?? { there: other };
    const { [id]: _, ...options } = c?.options ?? {}, there = mine.there !== 'no';
    const next = tidyCase({ values: [v], elements: [...less(c?.elements), ...named && there && (only || !mine.bare) ? [id] : []], required: [...less(c?.required), ...mine.there === 'required' ? [id] : []], options: { ...options, ...there && mine.as !== undefined && { [id]: mine.as } } });
    if (!says(next)) continue;
    const key = (x: Case) => code([x.elements?.toSorted(), x.required?.toSorted(), Object.entries(x.options ?? {}).sort()]), same = out.find(x => key(x) === key(next));
    if (same) same.values = [...same.values, v]; else out.push(next);
  }
  return out.length ? whole(rule, out, [...less(rule.only), ...only && named ? [id] : []]) : undefined;
}
