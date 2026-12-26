import { describe, expect, test } from 'vitest';
import { compareVersions, withIds, type Comparison } from '../../src/domain/convert/versions';
import { importedSchema, nextVersion, versionPath } from '../../src/domain/create';
import { withFiles } from '../../src/domain/edit';
import type { Definition, Element, Type } from '../../src/domain/formats';
import { openProject } from '../../src/domain/project';
import { checkSchema } from '../../src/domain/schema';
import { schemaUsers, usedIn } from '../../src/domain/schemaUse';
import { exampleFiles } from './examples';
import { Random, randomUdm } from './random';

// Definitions are written by their names. The old version has IDs with "o", the new one with "n", so a mix-up is seen.
type Spec = string | { [field: string]: Spec } | [Spec];
const TEXT = 'string';
function make(side: string, all: Record<string, Spec>, more: Record<string, Partial<Element>> = {}): Definition[] {
  const out: Definition[] = [];
  let n = 0;
  const type = (s: Spec): Type => {
    if (typeof s === 'string') return s in all ? { ref: { definition: `${side}:${s}` } } : { builtin: s };
    const id = `${side}#${++n}`, d: Definition = { id, type: { builtin: 'any' } };
    out.push(d); d.type = body(s, id);
    return { ref: { definition: id } };
  };
  const body = (s: Spec, at: string): Type => typeof s === 'string' ? type(s) : Array.isArray(s) ? { array: { items: type(s[0]) } }
    : { object: { elements: Object.entries(s).map(([k, v]) => { const [name, twice = ''] = k.split("'"); return { id: `${at}/${name}${twice}`, name, role: 'property', required: false, nullable: false, type: type(v), ...more[name] }; }) } };
  for (const [name, s] of Object.entries(all)) { const d: Definition = { id: `${side}:${name}`, name, type: { builtin: 'any' } }; out.push(d); d.type = body(s, d.id); }
  return out;
}
const list = (t: { at: string }[]) => t.map(x => x.at).sort();
const say = (c: Comparison) => ({ gone: list(c.gone), added: list(c.added), unclear: list(c.unclear), different: c.different.map(d => `${d.at} ${d.text}`).sort() });
const ids = (all: Definition[]) => all.flatMap(d => [d.id, ...'object' in d.type ? d.type.object.elements.map(e => e.id) : []]);
/** Compares, and checks what always has to be true. */
function compare(old: Record<string, Spec>, next: Record<string, Spec>, same: Record<string, string> = {}, more?: Record<string, Partial<Element>>) {
  const [a, b] = [make('o', old, more), make('n', next)], before = JSON.stringify([a, b]), c = compareVersions(a, b, same), all = ids(c.definitions);
  expect(JSON.stringify([a, b])).toBe(before);
  expect(new Set(all).size).toBe(all.length);
  // Every old ID is found again, or it is named as gone or unclear, or it belongs to something without a name.
  const named = new Set([...c.gone, ...c.unclear].map(t => t.id)), silent = a.filter(d => !d.name).map(d => d.id);
  for (const id of ids(a)) expect(all.includes(id) || named.has(id) || silent.includes(id), id).toBe(true);
  return c;
}

describe('what is the same', () => {
  const order: Record<string, Spec> = { Order: { id: TEXT, customer: { name: TEXT, tags: [TEXT] }, lines: [{ sku: TEXT, price: 'Money' }] }, Money: { amount: 'decimal' } };
  test('the same schema again keeps every ID, and has no differences', () => {
    const c = compare(order, order);
    expect(c.definitions).toEqual(make('o', order));
    expect([say(c), c.unchanged]).toEqual([{ gone: [], added: [], unclear: [], different: [] }, 10]);
  });
  test('any schema that only gets other IDs gets the old ones back', () => {
    for (let i = 0; i < 300; i++) {
      const old = randomUdm(new Random(i)), next = withIds(structuredClone(old), id => `new ${id}`), c = compareVersions(old, next);
      expect(c.definitions).toEqual(old);
      expect([c.different, c.gone, c.added, c.unclear, c.free]).toEqual([[], [], [], [], []]);
    }
  });
  test('names have to be exactly equal', () => {
    expect(say(compare({ A: { orderId: TEXT } }, { A: { OrderID: TEXT, order_id: TEXT } }))).toMatchObject({ gone: ['A / orderId'], added: ['A / OrderID', 'A / order_id'] });
  });
});

describe('the difficult cases', () => {
  test('a renamed field is gone and new, until the architect says that it is the same', () => {
    const old = { A: { currency: TEXT } }, next = { A: { currencyCode: TEXT } };
    expect(say(compare(old, next))).toEqual({ gone: ['A / currency'], added: ['A / currencyCode'], unclear: [], different: [] });
    const c = compare(old, next, { 'o:A/currency': 'n:A/currencyCode' });
    expect(say(c)).toEqual({ gone: [], added: [], unclear: [], different: ['A / currency is called currencyCode now'] });
    expect(ids(c.definitions)).toEqual(['o:A', 'o:A/currency']);
    expect(c.different[0].moved).toBe(false);
  });
  test('a field in another object keeps its ID only by a decision, and is marked because paths no longer lead to it', () => {
    const c = compare({ A: { x: TEXT, b: 'B' }, B: { y: TEXT } }, { A: { b: 'B' }, B: { y: TEXT, x: TEXT } }, { 'o:A/x': 'n:B/x' });
    expect(c.different.map(d => [d.at, d.text, d.moved])).toEqual([['A / x', 'is in B now', true]]);
    expect(say(compare({ A: { x: TEXT }, B: { y: TEXT } }, { A: {}, B: { y: TEXT, x: TEXT } }))).toMatchObject({ gone: ['A / x'], added: ['B / x'] });
  });
  test('a renamed definition: after the decision, its fields are compared by name', () => {
    const old = { A: { c: 'Customer' }, Customer: { name: TEXT, old: TEXT } }, next = { A: { c: 'Party' }, Party: { name: TEXT, more: TEXT } };
    const before = compare(old, next);
    expect(say(before)).toEqual({ gone: ['Customer', 'Customer / name', 'Customer / old'], added: ['Party'], unclear: [], different: ['A / c was Customer, is Party'] });
    expect(before.gone.map(g => g.inside)).toEqual([false, true, true]);
    const c = compare(old, next, { 'o:Customer': 'n:Party' });
    expect(say(c)).toEqual({ gone: ['Customer / old'], added: ['Party / more'], unclear: [], different: ['Customer is called Party now'] });
    expect(ids(c.definitions)).toContain('o:Customer/name');
  });
  test('a reusable definition is compared once, however often it is used', () => {
    const c = compare({ A: { x: 'M', y: 'M', z: ['M'] }, M: { v: TEXT } }, { A: { x: 'M', y: 'M', z: ['M'] }, M: { v: 'integer' } });
    expect(say(c).different).toEqual(['M / v was string, is integer']);
  });
  test('a place that uses another definition keeps the ID of its field', () => {
    const c = compare({ A: { x: 'M' }, M: { v: TEXT } }, { A: { x: 'N' }, M: { v: TEXT }, N: { v: TEXT } });
    expect(say(c)).toEqual({ gone: [], added: ['N'], unclear: [], different: ['A / x was M, is N'] });
    expect(ids(c.definitions)).toEqual(['o:A', 'o:A/x', 'o:M', 'o:M/v', 'n:N', 'n:N/v']);
  });
  test('a definition that gets a name is the same only if it is used in this one place', () => {
    const old = { A: { x: { v: TEXT } } };
    const c = compare(old, { A: { x: 'M' }, M: { v: TEXT } });
    expect([ids(c.definitions), say(c).gone]).toEqual([['o:A', 'o:A/x', 'o#1', 'o#1/v'], []]);
    const twice = compare(old, { A: { x: 'M', y: 'M' }, M: { v: TEXT } });
    expect(say(twice)).toEqual({ gone: ['A / x / v'], added: ['A / y', 'M'], unclear: [], different: ['A / x was object, is M'] });
  });
  test('a definition that loses its name is gone and can be connected', () => {
    const old = { A: { x: 'M' }, M: { v: TEXT } }, next = { A: { x: { v: TEXT } } }, c = compare(old, next);
    expect(say(c).gone).toEqual(['M', 'M / v']);
    expect(c.free.filter(t => t.kind === 'definition').map(t => t.id)).toEqual(['n#1']);
    expect(say(compare(old, next, { 'o:M': 'n#1' }))).toMatchObject({ gone: [], different: ['A / x was M, is object', 'M has no name any more'] });
  });
  test('a single object becomes a list, or the reverse: the field and what is inside keep their IDs', () => {
    const one = { A: { x: { v: TEXT } } }, many: Record<string, Spec> = { A: { x: [{ v: TEXT }] } };
    for (const [old, next, text] of [[one, many, 'was object, is list of object'], [many, one, 'was list of object, is object']] as const) {
      const c = compare(old, next);
      expect(say(c)).toEqual({ gone: [], added: [], unclear: [], different: [`A / x ${text}`] });
      expect(ids(c.definitions).filter(i => i.startsWith('n') && i.includes('/'))).toEqual([]);
    }
  });
  test('the type of the entries of a list changes', () => { expect(say(compare({ A: { x: [TEXT] } }, { A: { x: ['integer'] } })).different).toEqual(['A / x was list of string, is list of integer']); });
  test('one becomes several: at most one gets the old ID, and only by a decision', () => {
    const old = { A: { a: 'Address' }, Address: { city: TEXT } }, next = { A: { a: 'Home', b: 'Work' }, Home: { city: TEXT }, Work: { city: TEXT } };
    expect(say(compare(old, next))).toMatchObject({ gone: ['Address', 'Address / city'], added: ['A / b', 'Home', 'Work'] });
    const c = compare(old, next, { 'o:Address': 'n:Home' });
    expect(ids(c.definitions)).toEqual(['o:A', 'o:A/a', 'n:A/b', 'o:Address', 'o:Address/city', 'n:Work', 'n:Work/city']);
  });
  test('several become one: it keeps one ID, and a new thing cannot be given twice', () => {
    const old = { Home: { city: TEXT }, Work: { city: TEXT } }, next = { Address: { city: TEXT } };
    const c = compare(old, next, { 'o:Home': 'n:Address', 'o:Work': 'n:Address' });
    expect([ids(c.definitions), say(c).gone, c.free]).toEqual([['o:Home', 'o:Home/city'], ['Work', 'Work / city'], []]);
  });
  test('the same name with another type keeps its ID', () => {
    const c = compare({ A: { q: 'integer' } }, { A: { q: { value: 'integer' } } });
    expect(say(c)).toEqual({ gone: [], added: [], unclear: [], different: ['A / q was integer, is object'] });
  });
  test('the same name twice in one object is always unclear, also when only one side has it', () => {
    const one = { A: { id: TEXT, x: TEXT } }, two = { A: { id: TEXT, "id'2": TEXT, x: TEXT } };
    for (const [old, next, n] of [[two, two, 2], [one, two, 1], [two, one, 2]] as const) {
      const c = compare(old, next);
      expect([say(c).unclear, say(c).gone, say(c).added]).toEqual([Array(n).fill('A / id'), [], []]);
      expect(ids(c.definitions).filter(i => i.includes('/id')).every(i => i.startsWith('n'))).toBe(true);
    }
    const c = compare(two, two, { 'o:A/id': 'n:A/id2' });
    expect([say(c).unclear, c.free.map(t => t.id)]).toEqual([['A / id'], ['n:A/id']]);
  });
  test('two definitions with one name are unclear too', () => {
    const a = make('o', { A: { x: TEXT } }), twice = [...make('n', { A: { x: TEXT } }), ...make('m', { A: { x: TEXT } })];
    expect(compareVersions(a, twice).unclear.map(t => t.id)).toEqual(['o:A']);
  });
  test('definitions that contain themselves end', () => {
    const c = compare({ N: { next: 'N', all: ['N'] } }, { N: { next: 'N', all: ['N'], x: TEXT } });
    expect(say(c)).toEqual({ gone: [], added: ['N / x'], unclear: [], different: [] });
  });
  test('a decision that no longer fits is ignored', () => {
    expect(say(compare({ A: { x: TEXT } }, { A: {} }, { 'o:A/x': 'n:none', 'o:none': 'n:A', 'o:A': 'n:A/x' })).gone).toEqual(['A / x']);
  });
});

test('what an architect has written stays, unless the source says something itself', () => {
  const c = compare({ A: { x: TEXT, y: TEXT } }, { A: { x: TEXT, y: TEXT } }, {}, { x: { sensitive: true, description: 'mine', ...{ note: 1 } } });
  expect(c.definitions[0].type).toMatchObject({ object: { elements: [{ id: 'o:A/x', sensitive: true, description: 'mine', note: 1 }, {}] } });
  const next = make('n', { A: { x: TEXT } }, { x: { description: 'theirs' } }), d = compareVersions(make('o', { A: { x: TEXT } }, { x: { description: 'mine' } }), next);
  expect([d.different[0].text, (d.definitions[0].type as { object: { elements: Element[] } }).object.elements[0].description]).toEqual(['has another description', 'theirs']);
});
test('small facts are compared, and the examples are not shown', () => {
  const of = (e: object, d: object = {}, c: object[] = [], list: object = {}): Definition[] => [
    { id: 'd', name: 'A', type: { object: { elements: [{ id: 'e', name: 'x', role: 'property', required: false, nullable: false, type: { ref: { definition: 'l' } }, ...e }] } }, ...d } as Definition,
    { id: 'l', type: { array: { items: { ref: { definition: 'v' } }, ...list } } }, { id: 'v', type: { builtin: 'decimal' }, ...c.length && { constraints: c } } as Definition];
  const a = of({ examples: ['me@x.test'], access: 'readOnly', deprecated: true }, { description: 'Old' }, [{ kind: 'exclusiveMinimum', value: 0 }, { kind: 'fractionDigits', value: 2 }], { uniqueItems: true }), b = of({ examples: ['you@x.test'], access: 'writeOnly' }, { description: 'New' }, [{ kind: 'minimum', value: 0 }, { kind: 'format', value: 'money' }]);
  expect(say(compareVersions(a, b)).different).toEqual(['A / x an entry can be there twice now; exclusiveMinimum 0 is gone; fractionDigits 2 is gone; minimum 0 is new; format money is new; has other examples; is not deprecated any more; is only for requests now ("writeOnly")', 'A has another description']);
  expect(compareVersions(a, a).different).toEqual([]);
  // What an architect wrote stays if the new version says nothing about it, as for a description.
  const c = compareVersions(a, of({}));
  expect([c.definitions[0].description, (c.definitions[0].type as { object: { elements: Element[] } }).object.elements[0].examples]).toEqual(['Old', ['me@x.test']]);
});
test('limits, defaults, null, required and alternatives are compared', () => {
  const old = make('o', { A: { a: TEXT, b: TEXT, c: TEXT } }), next = make('n', { A: { a: TEXT, b: TEXT, c: TEXT } }), fields = (d: Definition[]) => (d[0].type as { object: { elements: Element[]; composition?: object[] } }).object;
  Object.assign(fields(old).elements[0], { default: 'x', nullable: true }); Object.assign(fields(next).elements[0], { required: true });
  for (const [side, all, max] of [['o', old, 3], ['n', next, 4]] as const) { all.push({ id: `${side}#9`, type: { builtin: 'string' }, constraints: [{ kind: 'maxLength', value: max }] }); fields(all).elements[1].type = { ref: { definition: `${side}#9` } }; }
  fields(next).composition = [{ kind: 'oneOf', required: true, options: [['n:A/b'], ['n:A/c']] }];
  const c = structuredClone([old, next]);
  for (const [i, value] of ['^a+$', 'a+'].entries()) c[i][c[i].length - 1].constraints = [{ kind: 'pattern', value }];
  // Only the text is known to be different, not the meaning.
  expect(say(compareVersions(c[0], c[1])).different).toContain('A / b pattern is written in another way: was ^a+$, is a+ (this can still mean the same)');
  expect(say(compareVersions(old, next)).different).toEqual(['A / a is required now; cannot be null any more; default "x" is gone', 'A / b maxLength was 3, is 4', 'A oneOf one of b, c is new']);
});

describe('in the project', () => {
  const project = openProject(exampleFiles()), used = project.schemas.find(s => usedIn(project, s.path).size > 5)!;
  test('the quick count finds everything that the exact one finds', () => {
    for (const s of project.schemas) {
      const quick = usedIn(project, s.path);
      for (const id of ids(s.doc.definitions)) if (schemaUsers(project, s.path, id).length) for (const u of schemaUsers(project, s.path, id)) expect(quick.get(id)?.some(q => q.path === u.path && q.mapping === u.mapping), `${s.path} ${id}`).toBe(true);
    }
  });
  test('a new version has the same ID and another file, and changes nothing else', () => {
    const { doc, path } = used, version = nextVersion(project, doc), file = versionPath(path, doc.version, version), next = compareVersions(doc.definitions, withIds(structuredClone(doc.definitions), i => `new_${i}`)).definitions;
    const add = (v: string, f = file) => importedSchema(project, { name: 'ignored', file: f, format: 'json-schema', definitions: next, links: { links: {}, definitions: next, import: { chosen: [] } }, originals: [{ path: 'a.json', bytes: new Uint8Array([1]) }], newer: { path, version: v } });
    const c = add(version);
    if ('refused' in c) throw new Error(c.refused);
    const after = withFiles(project, new Map([...c.edit.also!.map(f => [f.path, f.text] as const), [c.edit.path, c.edit.text]]));
    for (const [p, f] of project.files) expect(after.files.get(p)).toEqual(f);
    const made = after.schemas.find(s => s.path === file)!;
    expect([made.doc.id, made.doc.version, made.doc.name, made.doc.definitions]).toEqual([doc.id, version, doc.name, doc.definitions]);
    expect(checkSchema(after, file).filter(f => f.severity !== 'info')).toEqual(checkSchema(project, path).filter(f => f.severity !== 'info'));
    expect(usedIn(after, file).size).toBe(0);
    expect(usedIn(after, path)).toEqual(usedIn(project, path));
    expect(add(doc.version, 'x.udm.json')).toEqual({ refused: `There is a version ${doc.version} already` });
    expect(add(' ')).toEqual({ refused: 'Give the new version a number' });
    expect(add('9', path)).toEqual({ refused: `${path} exists already` });
  });
  test('names of files and numbers of versions', () => {
    expect(versionPath('s/order.udm.json', '1.0', '1.1')).toBe('s/order-1.1.udm.json');
    expect(versionPath('s/order-1.0.udm.json', '1.0', '2 beta/3')).toBe('s/order-2-beta-3.udm.json');
    const p = (...v: string[]) => ({ schemas: v.map(version => ({ doc: { id: 'a', version } })) }) as never;
    expect([nextVersion(p('1.0', '1.1'), { id: 'a', version: '1.0', definitions: [] }), nextVersion(p('x'), { id: 'a', version: 'x', definitions: [] }), nextVersion(p('9'), { id: 'a', version: '9', definitions: [] })]).toEqual(['1.2', 'x.1', '10']);
  });
});
