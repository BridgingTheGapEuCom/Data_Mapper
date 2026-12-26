import { idsOf } from '../../src/domain/convert/companion';
import { expect, test } from 'vitest';
import type { Element, Type } from '../../src/domain/formats';
import { judge, message, near, Random, randomSchema } from './random';
import { Document, parse } from 'yaml';
import { resolved, undone } from '../../src/domain/convert/decide';
import { updateOriginal } from '../../src/domain/convert/update';
import { bytes, imported, textOf, Udm, update } from './updating';

// Random changes in random schemas. A validator that shares no code with the application compares the original with the
// result: a message has to get the same answer, unless it has something to do with the change.

type Json = Record<string, unknown>;
interface Made { what: string; /** What a message has to look like, so that the change says nothing about it. */ apart: (m: unknown) => boolean }
const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const has = (m: unknown, name: string): boolean => Array.isArray(m) ? m.some(x => has(x, name)) : isObject(m) && (Object.hasOwn(m, name) || Object.values(m).some(x => has(x, name)));

/** One change in UDM, or nothing if this schema has no place for it. */
function change(u: Udm, r: Random): Made | undefined {
  const objects = u.all.filter(d => 'object' in d.type), all = objects.flatMap(d => u.object(d).elements.map(e => ({ d, e }))), anonymous = (e: Element) => 'ref' in e.type ? u.all.find(d => d.id === (e.type as { ref: { definition: string } }).ref.definition && !d.name) : undefined;
  const named = u.all.filter(d => d.name), k = r.below(17);
  // Fields with any name: a message says nothing about them if it only has names that are known.
  const withFree = objects.filter(d => u.free(d));
  if (r.chance(withFree.length ? 0.3 : 0.08)) {
    const d = r.one(withFree.length && r.chance(0.9) ? withFree : objects);
    if (!d) return undefined;
    const o = u.object(d), fixed = new Set(o.elements.map(e => e.name)), apart = (m: unknown): boolean => Array.isArray(m) ? m.every(apart) : !isObject(m) || Object.entries(m).every(([k, v]) => fixed.has(k) && apart(v)), x = u.free(d);
    if (!x) { o.entries = { id: 'el_free', key: { id: 'el_free_key', type: r.chance(0.6) ? { builtin: 'string' } : u.define({ type: { builtin: 'string' }, constraints: [{ kind: 'pattern', value: 'z+' }] }) }, value: { id: 'el_free_value', type: r.one<Type>([{ builtin: 'integer' }, { ref: { definition: r.one(named).id } }]), nullable: r.chance(0.3) } }; return { what: 'add-names', apart }; }
    switch (r.below(6)) {
      case 0: delete o.entries; u.tidy(); return { what: 'remove names', apart };
      case 1: { const to = r.one(['string', 'integer', 'boolean'].filter(b => b !== ('builtin' in x.value.type && x.value.type.builtin))); if (!('builtin' in x.value.type)) return undefined; x.value.type = { builtin: to }; return { what: `type-names ${to}`, apart }; }
      case 2: x.value.nullable = !x.value.nullable; return { what: 'null-names', apart };
      case 3: x.value.description = 'new words'; return { what: 'description-names', apart: () => true };
      case 4: u.limit2(x.value, 'maxLength', 3); return 'builtin' in x.value.type || JSON.stringify(u.all).includes('"string"') ? { what: 'limit-names', apart } : undefined;
      default: u.limit2(x.key, 'pattern', 'z+'); return { what: 'pattern-names', apart };
    }
  }
  // One of several kinds: what is not of this kind has nothing to do with it.
  const unions = u.all.flatMap(d => 'union' in d.type ? [d.type.union] : []);
  if (unions.length && r.chance(0.3)) {
    const x = r.one(unions), o = r.one(x.options), d = 'ref' in o.type ? u.all.find(d => d.id === (o.type as { ref: { definition: string } }).ref.definition) : undefined, b = 'builtin' in o.type ? o.type.builtin : d && !d.name && 'builtin' in d.type ? d.type.builtin : undefined, texts = b === 'string' || b === 'date', numbers = b === 'integer' || b === 'decimal';
    const none = (is: (m: unknown) => boolean) => function apart(m: unknown): boolean { return !is(m) && (Array.isArray(m) ? m.every(apart) : !isObject(m) || Object.values(m).every(apart)); }, apart = none(m => texts ? typeof m === 'string' : numbers ? typeof m === 'number' : b === 'boolean' ? typeof m === 'boolean' : typeof m === 'object');
    switch (r.below(6)) {
      case 0: if (texts) u.limit2(o, 'maxLength', r.one([1, 3])); else if (numbers) u.limit2(o, 'maximum', r.one([1, 5])); else return undefined; return { what: 'limit-kind', apart };
      case 1: if (!b || x.options.some(y => 'builtin' in y.type && y.type.builtin === 'boolean')) return undefined; o.type = { builtin: 'boolean' }; u.tidy(); return { what: 'type-kind boolean', apart: none(m => typeof m === 'boolean' || (texts ? typeof m === 'string' : typeof m === 'number')) };
      case 2: if (x.options.length < 3) return undefined; x.options.splice(x.options.indexOf(o), 1); u.tidy(); return { what: 'remove-kind', apart: b ? apart : () => false };
      case 3: if (x.options.some(y => y.id === 'opt_new')) return undefined; x.options.push({ id: 'opt_new', name: 'boolean', type: { builtin: 'boolean' } }); return { what: 'add-kind', apart: none(m => typeof m === 'boolean') };
      case 4: if (x.kind === 'types') return undefined; x.kind = x.kind === 'oneOf' ? 'anyOf' : 'oneOf'; return { what: 'choice-kind', apart: () => false };
      default: o.name = 'New kind'; return { what: 'rename-kind', apart: () => true };
    }
  }
  if (!all.length) return undefined;
  const { d, e } = r.one(all), name = e.name, apart = (m: unknown) => !has(m, name), grouped = JSON.stringify(u.object(d).composition ?? '').includes(`"${e.id}"`);
  const builtin = (t: Type) => 'builtin' in t ? t.builtin : undefined, base = builtin(e.type) ?? builtin(anonymous(e)?.type ?? e.type);
  switch (k) {
    case 0: case 1: if (u.object(d).elements.some(x => x.name === 'zz')) return undefined; e.name = 'zz'; return { what: `rename ${name}`, apart: m => !has(m, 'zz') && !has(m, name) };
    case 2: e.required = !e.required; return { what: `required ${name}`, apart: m => u.object(d).elements.length > 0 && complete(m, name) };
    case 3: e.nullable = !e.nullable; return { what: `null ${name}`, apart: m => !holdsNull(m, name) };
    case 4: { const n = r.one([1, 2, 5]); if (base === 'string') u.limit2(e, 'maxLength', n); else if (base === 'integer' || base === 'decimal') u.limit2(e, 'maximum', n); else return undefined; return { what: `limit ${name}`, apart }; }
    case 5: { const to = r.one(['string', 'integer', 'boolean', 'date'].filter(x => x !== base)); if (!base || anonymous(e)) return undefined; e.type = { builtin: to }; delete e.default; return { what: `type ${name} ${to}`, apart }; }
    case 6: e.description = 'new words'; return { what: `description ${name}`, apart: () => true };
    case 7: {
      // The rule goes on without the field, as in the Schema Editor. A field that is an option by itself takes its alternative with it.
      const o = u.object(d), rules = (o.composition ?? []) as { options: string[][] }[], whole = rules.some(c => c.options.some(x => x.length === 1 && x[0] === e.id));
      if (grouped) { o.composition = rules.map(c => ({ ...c, options: c.options.map(x => x.filter(i => i !== e.id)).filter(x => x.length) })).filter(c => c.options.length > 1); if (!o.composition.length) delete o.composition; } o.elements = o.elements.filter(x => x !== e); u.tidy(); /* Without a field that was required, a message is right now and was wrong before. */ return { what: `remove ${name}`, apart: m => apart(m) && (whole || !e.required || !holdsObject(m)) }; }
    case 8: if (u.object(d).elements.some(x => x.name === 'zz')) return undefined; u.object(d).elements.splice(r.below(all.length), 0, { id: 'el_zz', name: 'zz', role: 'property', required: r.chance(0.3), nullable: r.chance(0.3), type: r.one<Type>([{ builtin: 'string' }, { ref: { definition: r.one(named).id } }]) }); return { what: 'add zz', apart: m => !u.object(d).elements.find(x => x.id === 'el_zz')?.required && !has(m, 'zz') };
    case 9: { const x = r.one(named), old = x.name; if (u.all.some(y => y.name === 'New name')) return undefined; x.name = 'New name'; return { what: `definition ${old}`, apart: () => true }; }
    case 10: { const x = anonymous(e), c = x?.constraints?.[0]; if (!x || !c) return undefined; u.limit2(e, c.kind, undefined); return { what: `no ${c.kind} ${name}`, apart }; }
    case 11: { const kind = r.one(['exclusiveMinimum', 'exclusiveMaximum']); if (base !== 'decimal') return undefined; const other = kind.replace('exclusiveM', 'm'); if (r.chance(0.5)) u.limit2(e, other, undefined); u.limit2(e, kind, r.one([0, 1, 2.5])); return { what: `${kind} ${name}`, apart }; }
    case 12: if (base !== 'decimal') return undefined; u.limit2(e, 'fractionDigits', r.one([undefined, 0, 1, 3])); return { what: `digits ${name}`, apart };
    case 13: { const t = 'array' in e.type ? e.type : anonymous(e)?.type; if (!t || !('array' in t)) return undefined; if (t.array.uniqueItems) delete t.array.uniqueItems; else t.array.uniqueItems = true; return { what: `unique ${name}`, apart }; }
    case 14: if (base !== 'string') return undefined; u.limit2(e, 'format', r.one([undefined, 'ulid'])); return { what: `format ${name}`, apart: () => true };
    case 15: { const w = r.below(3); if (w === 0) e.examples = ['one', 2]; else if (w === 1) e.deprecated = !e.deprecated || undefined; else e.access = r.one([undefined, 'readOnly', 'writeOnly']); return { what: `remark ${name}`, apart: () => true }; }
    default: { const x = anonymous(e); if (!x || !('object' in x.type) || u.all.some(y => y.name === 'Moved')) return undefined; x.name = 'Moved'; return { what: `name ${name}`, apart: () => true }; }
  }
}
/** Every object has the field, so whether it is required does not matter. */
const complete = (m: unknown, name: string): boolean => Array.isArray(m) ? m.every(x => complete(x, name)) : !isObject(m) || (Object.hasOwn(m, name) && Object.values(m).every(x => complete(x, name)));
const holdsObject = (m: unknown): boolean => Array.isArray(m) ? m.some(holdsObject) : isObject(m);
const holdsNull = (m: unknown, name: string): boolean => Array.isArray(m) ? m.some(x => holdsNull(x, name)) : isObject(m) && ((Object.hasOwn(m, name) && m[name] === null) || Object.values(m).some(x => holdsNull(x, name)));

/** The parts of the work. Each has a file of its own, so that they run at the same time. */
const PARTS = 4, EACH = 300;
/** A remark with its own number in every part, which only the original knows. */
function marked(s: unknown, on: string[] = [], key = ''): string[] {
  if (Array.isArray(s)) s.forEach(x => marked(x, on)); else if (isObject(s)) {
    if (!['properties', '$defs', 'patternProperties', 'dependentSchemas', 'dependentRequired'].includes(key) && !('x-mark' in s)) { s['x-mark'] = `m${on.length}`; on.push(s['x-mark'] as string); }
    for (const [k, v] of Object.entries(s)) if (!['enum', 'const', 'default', 'examples', 'x-mark'].includes(k)) marked(v, on, ['properties', '$defs', 'patternProperties', 'dependentSchemas'].includes(key) ? '' : k);
  }
  return on;
}
/** As YAML, partly in one line, and with an anchor for what is there twice. */
function asYaml(s: unknown, r: Random): string {
  const doc = new Document(s, { aliasDuplicateObjects: true });
  return `# the start\n${doc.toString({ indentSeq: r.chance(0.5), lineWidth: 0, collectionStyle: r.one(['any', 'any', 'block']) })}# the end\n`;
}
/** One object at two places, so that YAML writes an alias. */
function twice(s: Json, r: Random): Json { const p = s.properties; if (isObject(p) && r.chance(0.5)) { const [a, b] = Object.keys(p); if (a && b && isObject(p[a])) p[b] = p[a]; } return s; }
export const randomChanges = (part: number) => {
  test(`the result says the same, except for the change, part ${part}`, async () => {
    const outcome = new Map<string, number>(), wrong: string[] = [];
    const decided = new Map<string, number>();
    let written = 0, messages = 0, beside = 0;
    for (let i = part * 1e6; written < EACH && i < part * 1e6 + 20000; i++) {
      const r = new Random(i), yaml = part === PARTS - 1, schema = yaml ? twice(randomSchema(r), r) : randomSchema(r), marks = i % 3 ? marked(schema) : [], text = yaml ? asYaml(schema, r) : JSON.stringify(schema, null, r.one([0, 2, '\t'])), it = await imported([{ path: yaml ? 's.yaml' : 's.json', bytes: bytes(text) }]);
      if (!it) continue;
      // One change, or up to three that have to fit together.
      let made: Made | undefined;
      const first = await update(it, u => { for (let n = i % 2 ? 1 : 1 + r.below(3); n > 0; n--) { const one = change(u, r), before = made; if (one) made = before ? { what: `${before.what}, ${one.what}`, apart: m => before.apart(m) && one.apart(m) } : one; } });
      let { answer } = first;
      if (!made || !answer.rows.length) continue;
      // What is offered has to work: the first decision of each row is taken, and then everything is checked as before.
      const asked = answer.rows.find(x => x.options?.some(o => o.choice !== 'undo'));
      if (asked) {
        const o = asked.options!.find(x => x.choice !== 'undo')!, done = resolved(first.udm.doc, it.companion, asked.id, { ...o, choice: o.choice as 'take-out' })!, after = await updateOriginal({ ...it, ...done });
        // What holds for everything that uses a place also holds for a field with a name that fits a pattern.
        if (o.choice === 'for-all' && made.what.includes('names')) continue;
        decided.set(o.choice, (decided.get(o.choice) ?? 0) + 1);
        // Nothing loses its identity, and what changes too was said before.
        const ids = new Set(idsOf(done.doc.definitions)), said = new Set([asked.id, ...o.follow.map(f => f.id), ...first.answer.rows.map(x => x.id)]);
        const lost = idsOf(first.udm.doc.definitions).filter(x => !ids.has(x)), more = after.rows.filter(x => !said.has(x.id));
        if (lost.length) wrong.push(`${o.choice} takes an ID away: ${lost.join()}, ${JSON.stringify(first.udm.doc.definitions.filter(d => lost.includes(d.id)))} ${JSON.stringify({ ...o, pieces: 0 })}\n${i} ${made.what}\n${text}`);
        if (more.length && after.files) wrong.push(`${o.choice} changes something that was not said: ${more.map(x => `${x.id} ${x.at} ${x.text}`).join()} ${JSON.stringify({ ...o, pieces: 0 })} ROW ${JSON.stringify(asked.at + asked.text)}\n${i} ${made.what}\n${text}`);
        const own = after.rows.find(x => x.id === asked.id);
        if (after.problem || (own?.state !== 'updated' && !o.notes.some(n => n.startsWith('Another decision')) && answer.rows.length === 1)) wrong.push(`${o.choice} ${o.rule} does not work: ${JSON.stringify(own?.reasons)} ${after.problem}\n${i} ${made.what}\n${text}`);
        answer = after;
      }
      for (const x of first.answer.rows) if (x.options?.some(o => o.choice === 'undo') && !undone(first.udm.doc, it.companion, new Set([x.id]))) wrong.push(`undo ${i}`);
      // What is called no problem beside a conflict can be written as soon as the conflict is gone.
      const no = first.answer.rows.filter(x => x.state !== 'updated');
      if (no.length && no.length < first.answer.rows.length && !first.answer.unchecked) {
        const rest = undone(first.udm.doc, it.companion, new Set(no.map(x => x.id))), alone = rest && await updateOriginal({ ...it, doc: rest });
        beside++;
        if (!alone?.files) wrong.push(`called no problem, and is one: ${JSON.stringify(alone?.rows.map(x => x.reasons))}\n${i} ${made.what}\n${text}`);
      }
      const kind = made.what.includes(',') ? 'several' : made.what.split(' ')[0], count = (s: string) => outcome.set(s, (outcome.get(s) ?? 0) + 1), where = `${i} ${made.what}\n${text}`;
      if (answer.problem) wrong.push(`${answer.problem}\n${where}`);
      if (!answer.files) { count(`${kind}: ${answer.rows.find(x => x.state !== 'updated')?.state}`); if (!answer.problem && answer.rows.every(x => !x.reasons.length)) wrong.push(`no reason\n${where}`); if (process.env.SHOW) for (const x of answer.rows.flatMap(x => x.reasons)) count(`   ${kind}: ${x.text.replace(/"[^"]*"/g, '"…"').replace(/: .*$/, m => m.length > 80 ? ': …' : m)}`); continue; }
      count(`${kind}: written`);
      const now = textOf(answer.files[0].bytes), next = (yaml ? parse(now, { merge: true }) : JSON.parse(now)) as Json, all = Array.from({ length: 12 }, () => near(r, schema, schema)).concat(Array.from({ length: 4 }, () => message(r))).filter(made.apart);
      // Remarks only go with something that was removed, or with a type that was replaced, or if the report says so.
      if (!/remove|type/.test(made.what)) { const left = new Set(JSON.stringify(next).match(/"x-mark":"m\d+"/g)); const said = answer.rows.flatMap(x => x.notes).join(); for (const m of marks) if (!left.has(`"x-mark":"${m}"`) && !said.includes(`"${m}"`)) wrong.push(`${m} is lost\n${where}\n${now}`); }
      if (yaml && !/^# the start\n[^]*# the end\n$/.test(now)) wrong.push(`a comment is lost\n${where}\n${now}`);
      // Some schemas refer to themselves without an end. The validator has no answer then, and it must be the same afterwards.
      const judged = (s: Json) => judge(s, all).catch(e => { if (!(e instanceof RangeError)) throw e; return undefined; }), [a, b] = [await judged(schema), await judged(next)];
      if (!a || !b) { count('without an end'); if (a || b) wrong.push(`${a ? 'Now' : 'No longer'} without an end\n${where}\n${JSON.stringify(next)}`); continue; }
      written++; messages += all.length;
      all.forEach((m, n) => { if (a[n] !== b[n]) wrong.push(`${JSON.stringify(m)}: ${a[n]}, then ${b[n]}\n${where}\n${JSON.stringify(next)}`); });
    }
    if (process.env.SHOW) console.log([...outcome].sort(([, a], [, b]) => b - a).map(([k, n]) => `${n} ${k}`).join('\n'), messages, [...decided]);
    expect(wrong.slice(0, 4).join('\n\n'), `${wrong.length} are wrong`).toBe('');
    expect(written).toBe(EACH);
    expect(beside).toBeGreaterThan(3);
    expect(messages).toBeGreaterThan(EACH * 5);
  }, 60_000);
};
