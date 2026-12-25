import { describe, expect, test } from 'vitest';
import type { Element, Type } from '../../src/domain/formats';
import { judge, message, near, Random, randomSchema } from './random';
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
  const named = u.all.filter(d => d.name), k = r.below(12);
  if (!all.length) return undefined;
  const { d, e } = r.one(all), name = e.name, apart = (m: unknown) => !has(m, name), grouped = JSON.stringify(u.object(d).composition ?? '').includes(`"${e.id}"`);
  const builtin = (t: Type) => 'builtin' in t ? t.builtin : undefined, base = builtin(e.type) ?? builtin(anonymous(e)?.type ?? e.type);
  switch (k) {
    case 0: case 1: if (u.object(d).elements.some(x => x.name === 'zz')) return undefined; e.name = 'zz'; return { what: `rename ${name}`, apart: m => !has(m, 'zz') && !has(m, name) };
    case 2: if (grouped) return undefined; e.required = !e.required; return { what: `required ${name}`, apart: m => u.object(d).elements.length > 0 && complete(m, name) };
    case 3: e.nullable = !e.nullable; return { what: `null ${name}`, apart: m => !holdsNull(m, name) };
    case 4: { const n = r.one([1, 2, 5]); if (base === 'string') u.limit2(e, 'maxLength', n); else if (base === 'integer' || base === 'decimal') u.limit2(e, 'maximum', n); else return undefined; return { what: `limit ${name}`, apart }; }
    case 5: { const to = r.one(['string', 'integer', 'boolean', 'date'].filter(x => x !== base)); if (!base || anonymous(e)) return undefined; e.type = { builtin: to }; delete e.default; return { what: `type ${name} ${to}`, apart }; }
    case 6: e.description = 'new words'; return { what: `description ${name}`, apart: () => true };
    case 7: { if (grouped) return undefined; const o = u.object(d); o.elements = o.elements.filter(x => x !== e); u.tidy(); return { what: `remove ${name}`, apart }; }
    case 8: if (u.object(d).elements.some(x => x.name === 'zz')) return undefined; u.object(d).elements.splice(r.below(all.length), 0, { id: 'el_zz', name: 'zz', role: 'property', required: r.chance(0.3), nullable: r.chance(0.3), type: r.one<Type>([{ builtin: 'string' }, { ref: { definition: r.one(named).id } }]) }); return { what: 'add zz', apart: m => !u.object(d).elements.find(x => x.id === 'el_zz')?.required && !has(m, 'zz') };
    case 9: { const x = r.one(named), old = x.name; if (u.all.some(y => y.name === 'New name')) return undefined; x.name = 'New name'; return { what: `definition ${old}`, apart: () => true }; }
    case 10: { const x = anonymous(e), c = x?.constraints?.[0]; if (!x || !c) return undefined; u.limit2(e, c.kind, undefined); return { what: `no ${c.kind} ${name}`, apart }; }
    default: { const x = anonymous(e); if (!x || !('object' in x.type) || u.all.some(y => y.name === 'Moved')) return undefined; x.name = 'Moved'; return { what: `name ${name}`, apart: () => true }; }
  }
}
/** Every object has the field, so whether it is required does not matter. */
const complete = (m: unknown, name: string): boolean => Array.isArray(m) ? m.every(x => complete(x, name)) : !isObject(m) || (Object.hasOwn(m, name) && Object.values(m).every(x => complete(x, name)));
const holdsNull = (m: unknown, name: string): boolean => Array.isArray(m) ? m.some(x => holdsNull(x, name)) : isObject(m) && ((Object.hasOwn(m, name) && m[name] === null) || Object.values(m).some(x => holdsNull(x, name)));

/** The parts of the work, so that they run at the same time. */
const PARTS = 4, EACH = 300;
describe.each(Array.from({ length: PARTS }, (_, i) => i))('random changes, part %i', part => {
  test('the result says the same, except for the change', async () => {
    const outcome = new Map<string, number>(), wrong: string[] = [];
    let written = 0, messages = 0;
    for (let i = part * 1e6; written < EACH && i < part * 1e6 + 20000; i++) {
      const r = new Random(i), schema = randomSchema(r), text = JSON.stringify(schema, null, r.one([0, 2, '\t'])), it = await imported([{ path: 's.json', bytes: bytes(text) }]);
      if (!it) continue;
      // One change, or up to three that have to fit together.
      let made: Made | undefined;
      const { answer } = await update(it, u => { for (let n = i % 2 ? 1 : 1 + r.below(3); n > 0; n--) { const one = change(u, r), before = made; if (one) made = before ? { what: `${before.what}, ${one.what}`, apart: m => before.apart(m) && one.apart(m) } : one; } });
      if (!made || !answer.rows.length) continue;
      const kind = made.what.includes(',') ? 'several' : made.what.split(' ')[0], count = (s: string) => outcome.set(s, (outcome.get(s) ?? 0) + 1), where = `${i} ${made.what}\n${text}`;
      if (answer.problem) wrong.push(`${answer.problem}\n${where}`);
      if (!answer.files) { count(`${kind}: ${answer.rows.find(x => x.state !== 'updated')?.state}`); if (!answer.problem && answer.rows.every(x => !x.reasons.length)) wrong.push(`no reason\n${where}`); if (process.env.SHOW) for (const x of answer.rows.flatMap(x => x.reasons)) count(`   ${kind}: ${x.text.replace(/"[^"]*"/g, '"…"').replace(/: .*$/, m => m.length > 80 ? ': …' : m)}`); continue; }
      count(`${kind}: written`);
      const next = JSON.parse(textOf(answer.files[0].bytes)) as Json, all = Array.from({ length: 12 }, () => near(r, schema, schema)).concat(Array.from({ length: 4 }, () => message(r))).filter(made.apart);
      // Some schemas refer to themselves without an end. The validator has no answer then, and it must be the same afterwards.
      const judged = (s: Json) => judge(s, all).catch(e => { if (!(e instanceof RangeError)) throw e; return undefined; }), [a, b] = [await judged(schema), await judged(next)];
      if (!a || !b) { count('without an end'); if (a || b) wrong.push(`${a ? 'Now' : 'No longer'} without an end\n${where}\n${JSON.stringify(next)}`); continue; }
      written++; messages += all.length;
      all.forEach((m, n) => { if (a[n] !== b[n]) wrong.push(`${JSON.stringify(m)}: ${a[n]}, then ${b[n]}\n${where}\n${JSON.stringify(next)}`); });
    }
    if (process.env.SHOW) console.log([...outcome].sort(([, a], [, b]) => b - a).map(([k, n]) => `${n} ${k}`).join('\n'), messages);
    expect(wrong.slice(0, 4).join('\n\n'), `${wrong.length} are wrong`).toBe('');
    expect(written).toBe(EACH);
    expect(messages).toBeGreaterThan(EACH * 5);
  }, 60_000);
});
