import { describe, expect, test } from 'vitest';
import { updateOriginal } from '../../src/domain/convert/update';
import { clashes, type Neighbour } from '../../src/domain/convert/together';
import { ALL } from './apis';
import { filesOf, names, openAll, outAll, tree } from './severalFiles';
import { agreed, bytes, imported, type Imported, type Udm } from './updating';

// One file that several schemas were imported from. Each export has only its own changes. If two schemas want the same
// place in different ways, no file is given out.

const neighbour = (i: Imported, name = 'Second'): Neighbour => ({ path: 'schemas/second.udm.json', name, ...i, doc: { ...i.doc, id: 'udm_second' } });
/** What the first one gets, while the second one has its own changes. */
async function both(a: Imported, b: Imported, mine: (u: Udm) => void, theirs: (u: Udm) => void, confirmed = true) {
  const first = (await agreed(a, mine, true)).now, second = confirmed ? (await agreed(b, theirs, true)).now : { ...b, doc: (await agreed(b, theirs)).udm.doc };
  return { alone: await updateOriginal(first), answer: await updateOriginal({ ...first, others: [neighbour(second)] }), first, second };
}
describe.each(ALL)('two schemas of one API, in %s', v => {
  const n = names(false), get = '/paths/~1orders/get', post = '/paths/~1orders/post', two = async () => [await openAll(tree(v), { chosen: [get] }), await openAll(tree(v), { chosen: [post] })] as const;
  const city = (name: string) => (u: Udm) => { u.field('Address/city').name = name; };
  test('the same place in two ways: nothing is written, and both are named', async () => {
    const [a, b] = await two(), { alone, answer } = await both(a, b, city('town'), city('place'));
    expect(alone.files).toHaveLength(5);
    expect(answer.files).toBeUndefined();
    expect(answer.planned!.filter(f => f.hunks).map(f => f.path)).toEqual([n.common]);
    expect(answer.others).toEqual([{ path: 'schemas/second.udm.json', name: 'Second', files: a.files.map(f => f.path), changes: 1, conflicts: [6, 8].map(line => ({ file: n.common, line, text: '"Second" changes the same part of this file in another way' })) }]); // The name of the field, and the list of the required ones.
  });
  test('the same change in both is no conflict', async () => {
    const [a, b] = await two(), { alone, answer } = await both(a, b, city('town'), city('town'));
    expect([answer.files, answer.others![0].conflicts]).toEqual([alone.files, []]);
  });
  test('different places: each export has only its own changes, and says so', async () => {
    const [a, b] = await two(), { alone, answer } = await both(a, b, city('town'), u => { u.field('Line/nr').required = true; });
    expect([answer.files, answer.others![0].changes, answer.others![0].conflicts]).toEqual([alone.files, 1, []]);
    expect(outAll(answer.files!)[n.common].definitions.Line.required).toBeUndefined();
  });
  test('a change of the other one that is not finished stops only what is at the same place', async () => {
    const [a, b] = await two();
    expect((await both(a, b, city('town'), city('place'), false)).answer).toMatchObject({ planned: expect.any(Array), others: [{ conflicts: [{ file: n.common, text: expect.stringContaining('cannot be written yet. So it is not known if both fit together') }] }] });
    expect((await both(a, b, u => { u.field('Line/nr').required = true; }, city('place'), false)).answer.files).toHaveLength(5);
  });
  test('without a change of the second, or without a change of the first, nothing is in the way', async () => {
    const [a, b] = await two();
    expect((await both(a, b, city('town'), () => {})).answer).toMatchObject({ others: [{ changes: 0, conflicts: [] }] });
    expect((await both(a, b, () => {}, city('town'))).answer.files).toEqual(a.files);
  });
  test('a second one that is not connected could change everything', async () => {
    const [a, b] = await two(), { now } = await agreed(a, city('town'), true), { companion: _, ...rest } = neighbour(b);
    const answer = await updateOriginal({ ...now, others: [rest] });
    expect([answer.files, answer.others![0].conflicts.map(c => c.file)]).toEqual([undefined, [n.common]]);
  });
  test('a newer copy of the original, and another version of this schema, are named and never put together', async () => {
    const [a, b] = await two(), { now } = await agreed(a, city('town'), true), second = neighbour((await agreed(b, city('place'), true)).now);
    expect((await updateOriginal({ ...now, others: [{ ...second, files: second.files.map(f => ({ ...f, bytes: bytes(' ' + new TextDecoder().decode(f.bytes)) })) }] })).others).toEqual([{ path: 'schemas/second.udm.json', name: 'Second', files: [], unlike: a.files.map(f => f.path), changes: 1, conflicts: [] }]);
    const version = await updateOriginal({ ...now, others: [{ ...second, doc: { ...second.doc, id: now.doc.id } }] });
    expect([version.files?.length, version.others]).toEqual([5, [{ path: 'schemas/second.udm.json', name: 'Second', files: a.files.map(f => f.path), sameSchema: true, changes: 1, conflicts: [] }]]);
    // A file that has nothing to do with it is not named.
    expect((await updateOriginal({ ...now, others: [{ ...second, files: second.files.map((_, k) => ({ path: `far${k}.json`, bytes: bytes('{}') })) }] })).others).toBeUndefined();
    // One of the files is a newer copy, and the others are the same: the others are compared, and the newer one is named.
    const mixed = await updateOriginal({ ...now, others: [{ ...second, files: second.files.map((f, k) => k ? f : { ...f, bytes: bytes(' ' + new TextDecoder().decode(f.bytes)) }) }] });
    expect([mixed.files, mixed.others![0].unlike, mixed.others![0].conflicts.length > 0]).toEqual([undefined, [n.main], true]);
  });
  test('only one of the files is shared, and it has another path there', async () => {
    const [a] = await two(), t = tree(v), common = filesOf(t).find(f => f.path === n.common)!, order = filesOf(t).find(f => f.path === n.order)!;
    const b = (await imported([{ path: 'x/order.json', bytes: order.bytes }, { path: 'x/common.json', bytes: common.bytes }]))!;
    const { answer } = await both(a, b, city('town'), city('place'));
    expect([answer.files, answer.others![0].files.sort(), answer.others![0].conflicts.map(c => c.file)]).toEqual([undefined, [n.common, n.order].sort(), [n.common, n.common]]);
  });
});
test('two files with one path are never exported', async () => {
  const i = await openAll(tree('3.0'));
  expect(await updateOriginal({ ...i, files: i.files.map((f, k) => k === 1 ? { ...f, path: i.files[0].path.toUpperCase() } : f) })).toMatchObject({ rows: [], problem: expect.stringContaining('would be written as') });
});
test('what counts as one place', () => {
  const was = { type: 'object', properties: { a: { type: 'string', maxLength: 5 }, b: { type: 'string' } }, required: ['a', 'b'] }, say = (a: unknown, b: unknown) => clashes(was, { ...was, ...a as object }, { ...was, ...b as object });
  const p = was.properties;
  expect(say({ properties: { ...p, a: { type: 'integer' } } }, { properties: { ...p, b: { type: 'integer' } } })).toEqual([]);
  expect(say({ properties: { ...p, a: { type: 'string', maxLength: 6 } } }, { properties: { ...p, a: { type: 'string', maxLength: 7 } } })).toEqual(['/properties/a']);
  expect(say({ properties: { ...p, c: {} } }, { properties: { ...p, d: {} } })).toEqual([]);
  expect(say({ properties: { ...p, c: { x: {} } } }, { properties: { ...p, c: { y: {} } } })).toEqual(['/properties/c']);
  expect(say({ properties: { b: p.b, x: p.a } }, { properties: { b: p.b, y: p.a } })).toEqual(['/properties']);
  expect(say({ properties: { b: p.b } }, { properties: { ...p, a: { type: 'string', maxLength: 6 } } })).toEqual(['/properties/a']);
  expect(say({ required: ['a'] }, { required: ['b'] })).toEqual(['/required']);
  expect(say({ properties: { ...p, a: { type: 'integer', maxLength: 5 } } }, { properties: { ...p, a: { type: 'string', maxLength: 7 } } })).toEqual(['/properties/a']);
});
