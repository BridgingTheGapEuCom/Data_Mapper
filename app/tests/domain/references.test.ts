import { describe, expect, test, vi } from 'vitest';
import type { FormatId } from '../../src/domain/convert/adapter';
import { exportSchema, importSchema, type ImportRequest } from '../../src/domain/convert/convert';
import { visit } from '../../src/domain/convert/jsonDrafts';
import { significant, type Conversion } from '../../src/domain/convert/report';
import { compareVersions } from '../../src/domain/convert/versions';
import type { Definition, Type } from '../../src/domain/formats';
import { judge, message, near, Random, randomSchema } from './random';

// References inside of files: pointers, names and addresses, in every draft. Whatever a reference looks like, it has to
// give the same schema, and the independent validator has to agree about the messages.

type Json = Record<string, unknown>;
const DRAFTS = ['4', '6', '7', '2019', '2020'] as const;
const uri = (d: string) => ({ 2020: 'https://json-schema.org/draft/2020-12/schema', 2019: 'https://json-schema.org/draft/2019-09/schema' })[d] ?? `http://json-schema.org/draft-0${d}/schema#`;
const file = (path: string, v: unknown, loose = false) => ({ path, loose, bytes: new TextEncoder().encode(JSON.stringify(v)) });
const run = (files: ReturnType<typeof file>[], more: Partial<ImportRequest> = {}) => importSchema({ files, main: files[0].path, used: [], ...more });
const read = (v: unknown, more: Partial<ImportRequest> = {}) => run([file('root.json', v)], more);
const obj = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more });
const codes = (c: Conversion<unknown>) => c.notes.map(n => `${n.outcome}${n.significant && n.outcome !== 'blocking' ? '!' : ''} ${n.code}`).sort();
const write = (definitions: Definition[], start = definitions[0].id) => exportSchema({ format: 'json-schema' as FormatId, doc: { id: 'x', version: '1', definitions, source: { format: 'json-schema', main: 'x' } }, start });
/** The fields of a definition, and what they lead to. */
function fields(all: Definition[], name: string): Record<string, string> {
  const by = new Map(all.map(d => [d.id, d])), say = (t: Type): string => 'ref' in t ? ((d = by.get(t.ref.definition)!) => d.name ?? say(d.type))() : 'array' in t ? `list of ${say(t.array.items)}` : 'object' in t ? `{${t.object.elements.map(e => `${e.name}: ${say(e.type)}`).join(', ')}}` : 'union' in t ? `<${t.union.kind}: ${t.union.options.map(o => `${o.name}: ${say(o.type)}`).join(', ')}>` : t.builtin;
  const d = all.find(d => d.name === name)!;
  return 'object' in d.type ? Object.fromEntries(d.type.object.elements.map(e => [e.name, say(e.type)])) : { '': say(d.type) };
}

/** The same schema with other references. With "pointer", only the form around them is the same as for the others. "address" gives each definition an address of its own, so that "#" means something else in it. */
function other(schema: Json, way: 'pointer' | 'name' | 'address' | 'moving', d: string): Json {
  const s = structuredClone(schema), list = (s.$defs ?? s.definitions) as Json, base = 'https://ref.test/root.json', idKey = d === '4' ? 'id' : '$id';
  if (way !== 'pointer') visit(s, x => { if (typeof x.$ref === 'string') { const name = x.$ref.split('/').at(-1)!; if (way === 'moving') { delete x.$ref; x.$dynamicRef = `#n-${name}`; } else x.$ref = way === 'name' ? `#n-${name}` : `parts/${name}.json`; } });
  // Inside of a part, an address starts from the part.
  if (way === 'address') { s[idKey] = base; for (const v of Object.values(list)) visit(v, x => { if (typeof x.$ref === 'string') x.$ref = x.$ref.replace('parts/', ''); }); }
  for (const [k, v] of Object.entries(list)) {
    // A schema that is only true has no place for a name.
    const x = (typeof v === 'object' ? v : {}) as Json;
    // Next to a reference, the older drafts ignore a name.
    const own = way === 'pointer' ? {} : way === 'address' ? { [idKey]: `parts/${k}.json` } : way === 'moving' ? { $dynamicAnchor: `n-${k}` } : +d >= 2019 ? { $anchor: `n-${k}` } : { [idKey]: `#n-${k}` };
    list[k] = '$ref' in x && +d < 2019 ? { ...own, allOf: [x] } : { ...own, ...x };
  }
  return s;
}
/** Without what only says that an address is not kept. */
const said = (c: Conversion<unknown>) => codes(c).filter(x => x !== 'lost address');

describe('every way to refer to a definition, in every draft', () => {
  const LIST = (d: string) => +d >= 2019 ? '$defs' : 'definitions';
  const order = (d: string): Json => {
    const to = (n: string) => ({ $ref: `#/${LIST(d)}/${n}` });
    return { $schema: uri(d), ...obj({ number: { type: 'string' }, billing: to('Address'), delivery: obj({ to: to('Address'), stops: { type: 'array', items: to('Address') } }), lines: { type: 'array', items: obj({ item: to('Item'), parts: { type: 'array', items: to('Item') } }) } }, { required: ['number'] }),
      [LIST(d)]: { Address: obj({ city: { type: 'string' }, country: to('Code') }, { required: ['city'] }), Code: { type: 'string', maxLength: 2 }, Item: obj({ code: to('Code'), contains: { type: 'array', items: to('Item') }, from: to('Address') }) } };
  };
  test.each(DRAFTS.flatMap(d => [[d, 'name'], [d, 'address'], ...d === '2020' ? [[d, 'moving']] : []] as ['4', 'name'][]))('draft %s by %s', async (d, way) => {
    const plain = order(d), changed = other(plain, way, d), a = await read(plain), b = await read(changed);
    expect(codes(a.conversion)).toEqual([]);
    expect(said(b.conversion)).toEqual([]);
    expect(b.conversion.result).toEqual(a.conversion.result);
    expect(a.conversion.result!.filter(x => x.name).map(x => x.name)).toEqual(['root', 'Address', 'Code', 'Item']);
    // Nothing is copied, however often it is used.
    expect(fields(b.conversion.result!, 'Item')).toEqual({ code: 'Code', contains: 'list of Item', from: 'Address' });
    const item = { code: 'NO', contains: [{ contains: [{ code: 'NO' }] }] }, messages = [{ number: '1' }, { number: '1', lines: [{ item }] }, { number: '1', lines: [{ item: { contains: [{ contains: [{ code: 'NOR' }] }] } }] }, { number: '1', delivery: { stops: [{}] } }, { number: '1', delivery: { stops: [{ city: 'Oslo', country: 'NO' }] } }];
    const want = [true, true, false, false, true], out = JSON.parse(write(b.conversion.result!).result!);
    expect([await judge(plain, messages), await judge(changed, messages), await judge(out, messages)]).toEqual([want, want, want]);
    // And back again, from the exported file.
    const back = await read(out);
    expect([said(back.conversion).filter(x => x !== 'lost remark'), compareVersions(b.conversion.result!, back.conversion.result!).different, compareVersions(b.conversion.result!, back.conversion.result!).gone]).toEqual([[], [], []]);
  });
  test('a pointer, a name and an address that lead to one thing give one definition', async () => {
    const T = { $id: 'address.json', $anchor: 'top', ...obj({ city: { type: 'string', $anchor: 'city' } }) };
    const { conversion: c } = await read({ $schema: uri('2020'), $id: 'https://x.test/root.json', ...obj({ a: { $ref: '#/$defs/T' }, b: { $ref: 'address.json' }, c: { $ref: 'address.json#' }, d: { $ref: 'address.json#top' }, e: { $ref: 'https://x.test/address.json' }, f: { $ref: './../address.json' }, g: { $ref: 'root.json#/$defs/T' }, h: { $ref: '/address.json' }, i: { $ref: 'address.json#city' }, j: { $ref: '#/$defs/T/properties/city' }, k: { $ref: 'address.json#/properties/city' } }), $defs: { T } });
    expect(fields(c.result!, 'root')).toEqual({ ...Object.fromEntries([...'abcdefgh'].map(k => [k, 'T'])), i: 'city', j: 'city', k: 'city' });
    expect(c.result!.map(d => d.name)).toEqual(['root', 'T', 'city']);
  });
  test('random schemas give the same with every kind of reference', async () => {
    let converted = 0;
    for (let i = 0; i < 300; i++) {
      const r = new Random(i), source = randomSchema(r), plain = other(source, 'pointer', '2020'), a = await read(plain, { chosen: [''] }), messages = [...Array.from({ length: 8 }, () => near(r, plain, plain)), ...Array.from({ length: 4 }, () => message(r))];
      for (const way of ['name', 'address', 'moving'] as const) {
        const changed = other(plain, way, '2020'), b = await read(changed, { chosen: [''] }), where = `${i} ${way} ${JSON.stringify(changed)}`;
        expect([said(b.conversion), b.conversion.result], where).toEqual([said(a.conversion), a.conversion.result]);
        // For something that refers to itself without an end, the validator does not end either.
        const judged = (s: Json) => judge(s, messages).catch(e => { if (!(e instanceof RangeError)) throw e; return 'without an end'; });
        expect(await judged(changed), where).toEqual(await judged(plain));
      }
      for (const d of ['7', '2019']) {
        const older = { ...source, $schema: uri(d) }, [x, y] = [await read(other(older, 'pointer', d), { chosen: [''] }), await read(other(older, 'name', d), { chosen: [''] })];
        expect([said(y.conversion), y.conversion.result], `${i} ${d}`).toEqual([said(x.conversion), x.conversion.result]);
      }
      if (a.conversion.result) converted++;
    }
    expect(converted).toBeGreaterThan(100);
  }, 40_000);
  test('names with special signs are found again, also by other tools', async () => {
    const names = ['Two words', 'Größe/Maß', '100%', 'a?b', '~tilde', 'say "x"', '[0]', '日本', 'a%20b'], definitions: Definition[] = [{ id: 'r', name: 'All', type: { object: { elements: names.map((_, i) => ({ id: `e${i}`, name: `f${i}`, role: 'property', required: false, nullable: false, type: { ref: { definition: `d${i}` } } })) } } }, ...names.map((name, i) => ({ id: `d${i}`, name, type: { builtin: i % 2 ? 'string' : 'integer' } }))];
    const out = write(definitions).result!, back = await read(JSON.parse(out));
    expect(fields(back.conversion.result!, 'All')).toEqual(Object.fromEntries(names.map((n, i) => [`f${i}`, n])));
    expect(await judge(JSON.parse(out), [Object.fromEntries(names.map((_, i) => [`f${i}`, i % 2 ? 'x' : 1])), { f7: 1 }, { f8: 'x' }])).toEqual([true, false, false]);
    // The validator does not read the code for this sign, so only the way back is tested.
    const sharp = write([{ id: 'r', name: 'All', type: { object: { elements: [{ id: 'e', name: 'f', role: 'property', required: false, nullable: false, type: { ref: { definition: 'd' } } }] } } }, { id: 'd', name: 'a#b', type: { builtin: 'string' } }]).result!;
    expect([sharp.includes('"#/$defs/a%23b"'), fields((await read(JSON.parse(sharp))).conversion.result!, 'All')]).toEqual([true, { f: 'a#b' }]);
  });
  test('a newer version that refers in another way is the same schema', async () => {
    const a = (await read(order('7'))).conversion.result!, b = (await read(other(order('2020'), 'name', '2020'))).conversion.result!, c = compareVersions(a, b, {});
    expect([c.different, c.gone, c.added, c.unclear, c.unchanged > 10]).toEqual([[], [], [], [], true]);
  });
});

describe('what counts depends on the draft', () => {
  const using = (d: string | undefined, target: object, ref: string, more: object = {}) => read({ ...d && { $schema: uri(d) }, ...obj({ f: { $ref: ref } }), definitions: { T: target }, ...more }, { chosen: [''] });
  test.each<[string, object, string, string[]]>([
    ['a name in "id"', { id: '#x', type: 'string' }, '#x', ['4']], ['a name in "$id"', { $id: '#x', type: 'string' }, '#x', ['6', '7']], ['"$anchor"', { $anchor: 'x', type: 'string' }, '#x', ['2019', '2020']], ['"$dynamicAnchor"', { $dynamicAnchor: 'x', type: 'string' }, '#x', ['2020']],
    ['an address in "id"', { id: 'x.json', type: 'string' }, 'x.json', ['4']], ['an address in "$id"', { $id: 'x.json', type: 'string' }, 'x.json', ['6', '7', '2019', '2020']], ['an address with a name', { $id: 'x.json#n', type: 'string' }, 'x.json#n', ['6', '7']],
    ['a name with a sign', { $anchor: 'a.b-c_d', type: 'string' }, '#a%2Eb-c_d', ['2019', '2020']],
  ])('%s', async (_, target, ref, works) => {
    for (const d of DRAFTS) {
      const { conversion: c } = await using(d, target, ref);
      expect(Boolean(c.result), d).toBe(works.includes(d));
      if (!c.result) expect(codes(c).filter(x => x.startsWith('blocking')), d).toEqual([ref.startsWith('#') || ref.includes('#n') && +d >= 2019 ? 'blocking missing-definition' : 'blocking missing-file']);
    }
  });
  test('the reason says how a name is written in this draft', async () => {
    expect((await using('2020', { $id: '#x', type: 'string' }, '#x')).conversion.notes.find(n => n.outcome === 'blocking')!.text).toBe('"#x" leads to nothing. Nothing has the name "x". Here, a name is written as "$anchor": "x".');
    expect((await using('4', { $anchor: 'x', type: 'string' }, '#x')).conversion.notes.find(n => n.outcome === 'blocking')!.text).toContain('"id": "#x"');
  });
  test('beside a reference, the older drafts ignore a name and an address', async () => {
    for (const d of ['7', '2020']) for (const [own, ref] of [[+d > 7 ? { $anchor: 'x' } : { $id: '#x' }, '#x'], [{ $id: 'x.json' }, 'x.json']] as const) expect(Boolean((await read({ $schema: uri(d), ...obj({ f: { $ref: ref } }), definitions: { T: { ...own, $ref: 'root.json#/definitions/S' }, S: { type: 'string' } } }, { chosen: [''] })).conversion.result), `${d} ${ref}`).toBe(+d > 7);
  });
  test('a file that does not say its draft is asked about if names or addresses matter', async () => {
    const keys = async (v: object) => (await read(v)).versions?.length;
    expect(await keys({ ...obj({ f: { $ref: '#x' } }), $defs: { T: { $anchor: 'x', type: 'string' } } })).toBe(5);
    expect(await keys({ ...obj({ f: { $ref: '#x' } }), definitions: { T: { $id: '#x', type: 'string' } } })).toBe(5);
    expect(await keys({ ...obj({ f: { $ref: '#/definitions/T' } }), definitions: { T: { $id: 'x.json', type: 'string' } } })).toBe(5);
    // Some tools write where something is. This is not a name, and changes nothing.
    expect(await keys({ $id: 'https://x.test/a.json', ...obj({ f: { $id: '#/properties/f', type: 'string' }, g: { $ref: '#/properties/f' } }) })).toBeUndefined();
    const b = await using(undefined, { $id: '#x', type: 'string' }, '#x', {});
    expect(codes(b.conversion)).toEqual(['blocking no-version']);
    expect((await read({ ...obj({ f: { $ref: '#x' } }), definitions: { T: { $id: '#x', type: 'string' } } }, { version: '7' })).conversion.result).toBeDefined();
  });
  test('names in values, examples and names of fields are no names', async () => {
    const { conversion: c } = await read({ $schema: uri('2020'), ...obj({ $anchor: { type: 'string' }, $id: { type: 'string' }, a: { $ref: '#x' }, b: { type: 'string', examples: [{ $anchor: 'x' }], default: '#x' } }), $defs: { T: { $anchor: 'x', type: 'string' }, E: { examples: [{ $anchor: 'x' }], type: 'integer' } } });
    expect(fields(c.result!, 'root')).toEqual({ $anchor: 'string', $id: 'string', a: 'T', b: 'string' });
  });
  test('a part of a file can have a draft of its own', async () => {
    const old = { $schema: uri('7'), $id: 'old.json', ...obj({ n: { $ref: '#/definitions/N', maximum: 5 } }), definitions: { N: { type: 'integer' } } }, bundle = (part: object) => ({ $schema: uri('2020'), $id: 'https://x.test/root.json', ...obj({ f: { $ref: 'old.json' } }), $defs: { Old: part } });
    const { conversion: c } = await read(bundle(old), { chosen: [''] });
    expect([fields(c.result!, 'Old'), codes(c)]).toEqual([{ n: 'N' }, ['lost address', 'lost address', 'lost beside-ref']]);
    expect(codes((await read(bundle({ ...old, $schema: 'https://x.test/mine' }), { chosen: [''] })).conversion)).toContain('blocking draft');
  });
});

describe('what a reference leads to is certain, or it is refused', () => {
  const root = (ref: unknown, $defs: object = {}, more: object = {}) => ({ $schema: uri('2020'), ...obj({ f: { $ref: ref }, ok: { type: 'string' } }), $defs, ...more });
  test.each<[string, unknown, object, string, string]>([
    ['a missing definition', '#/$defs/None', {}, 'missing-definition', '"#/$defs/None" leads to nothing'], ['a missing name', '#none', {}, 'missing-definition', 'Nothing has the name "none"'],
    ['a name that is there twice', '#x', { A: { $anchor: 'x', type: 'string' }, B: { $anchor: 'x', type: 'integer' } }, 'same-name', '2 things have the name "x"'],
    ['an address that is there twice', 'https://x.test/a', { A: { $id: 'https://x.test/a', type: 'string' }, B: { $id: 'https://x.test/a', type: 'integer' } }, 'not-fetched', 'more than one'],
    ['an address that nobody has', 'https://x.test/a', {}, 'not-fetched', 'nothing is downloaded'], ['a reference that is no text', 5, {}, 'bad-reference', 'not a text'], ['a broken text', '#%zz', {}, 'bad-reference', 'not a valid reference'],
    ['something that is no schema', '#/$defs/N', { N: 5 }, 'not-a-schema', 'not a schema'], ['a name of another part', '#y', { A: { $id: 'a.json', properties: { q: { $anchor: 'y', type: 'string' } } } }, 'missing-definition', 'Nothing has the name "y"'],
  ])('%s', async (_, ref, $defs, code, text) => {
    const { conversion: c } = await read(root(ref, $defs), { chosen: [''] }), found = c.notes.filter(n => n.outcome === 'blocking');
    expect([c.result, found.map(n => n.code), found[0]?.text.includes(text), c.notes.some(n => /"any"/.test(n.text))]).toEqual([undefined, [code], true, false]);
    expect(found[0].external?.line).toBeGreaterThan(0);
  });
  test('"#" in a part with an address means this part, and the reason says so', async () => {
    const part = { $id: 'part.json', ...obj({ a: { $ref: '#/$defs/Shared' } }) }, a = await read(root('part.json', { Part: part, Shared: { type: 'string' } }), { chosen: [''] });
    expect(a.conversion.notes.find(n => n.outcome === 'blocking')!.text).toBe('"#/$defs/Shared" leads to nothing. It is in a part of the file with an address of its own ("part.json"), so it does not start at the start of the file');
    const b = await read(root('part.json', { Part: { ...part, $defs: { Shared: { type: 'integer' } } }, Shared: { type: 'string' } }), { chosen: [''] });
    expect(fields(b.conversion.result!, 'Part')).toEqual({ a: 'Shared' });
    expect(b.conversion.result!.find(d => d.name === 'Shared')!.type).toEqual({ builtin: 'integer' });
  });
  test('only what is chosen has to be complete', async () => { expect((await read(root('#none', { Good: obj({ a: {} }) }), { chosen: ['/$defs/Good'] })).conversion.result?.map(d => d.name)).toEqual(['Good']); });
});

describe('references that depend on the way to them', () => {
  const tree = (d: string) => d === '2019' ? { $schema: uri(d), $id: 'https://x.test/tree.json', $recursiveAnchor: true, ...obj({ value: { type: 'string' }, children: { type: 'array', items: { $recursiveRef: '#' } } }) } : { $schema: uri(d), $id: 'https://x.test/tree.json', $dynamicAnchor: 'node', ...obj({ value: { type: 'string' }, children: { type: 'array', items: { $dynamicRef: '#node' } } }) };
  test.each(['2019', '2020'])('with one meaning they are ordinary references, draft %s', async d => {
    const a = await read(tree(d)), good = { children: [{ children: [{ value: 'x' }] }] }, bad = { children: [{ children: [{ value: 1 }] }] };
    expect(fields(a.conversion.result!, 'root')).toEqual({ value: 'string', children: 'list of root' });
    expect([await judge(tree(d), [good, bad]), await judge(JSON.parse(write(a.conversion.result!).result!), [good, bad])]).toEqual([[true, false], [true, false]]);
  });
  test.each(['2019', '2020'])('with several they are refused, draft %s', async d => {
    const strict = { ...d === '2019' ? { $recursiveAnchor: true } : { $dynamicAnchor: 'node' }, $schema: uri(d), $id: 'https://x.test/strict.json', $ref: 'tree.json', properties: { note: { type: 'string' } } };
    const a = await run([file('strict.json', strict), file('tree.json', tree(d))]);
    expect([a.conversion.result, codes(a.conversion).filter(c => c.startsWith('blocking')), a.conversion.notes.find(n => n.code === 'dynamic')?.text]).toEqual([undefined, ['blocking dynamic'], expect.stringContaining('2 parts of the files define it')]);
  });
  test('without such a name they are ordinary references too', async () => {
    expect(fields((await read({ $schema: uri('2019'), ...obj({ a: { $recursiveRef: '#' } }) })).conversion.result!, 'root')).toEqual({ a: 'root' });
    expect(fields((await read({ $schema: uri('2020'), ...obj({ a: { $dynamicRef: '#x' } }), $defs: { T: { $anchor: 'x', type: 'string' } } })).conversion.result!, 'root')).toEqual({ a: 'T' });
    expect(codes((await read({ $schema: uri('2019'), ...obj({ a: { $recursiveRef: '#/x' } }) })).conversion)).toEqual(['blocking bad-reference']);
  });
});

describe('something that contains itself', () => {
  /** Converts, compares the messages with the source, and goes there and back. */
  async function trip(schema: Json, good: unknown[], bad: unknown[]) {
    const a = await read({ $schema: uri('2020'), ...schema }, { chosen: [''] }), c = a.conversion;
    expect(c.result, JSON.stringify(c.notes)).toBeDefined();
    const out = JSON.parse(write(c.result!).result!), all = [...good, ...bad], want = [...good.map(() => true), ...bad.map(() => false)];
    expect(await judge({ $schema: uri('2020'), ...schema }, all)).toEqual(want);
    if (!significant(c).length) expect(await judge(out, all)).toEqual(want); else expect((await judge(out, good)).every(Boolean)).toBe(true);
    const back = await read(out), same = compareVersions(c.result!, back.conversion.result!);
    expect([same.different, same.gone, same.added]).toEqual([[], [], []]);
    return c;
  }
  const deep = (leaf: object, ...way: string[]) => way.reduceRight<object>((x, k) => k.endsWith('[]') ? { [k.slice(0, -2)]: [x] } : { [k]: x }, leaf);
  test('directly, in lists, and through each other', async () => {
    const c = await trip({ ...obj({ company: { $ref: '#/$defs/Company' } }), $defs: { Company: obj({ name: { type: 'string' }, parent: { $ref: '#/$defs/Company' }, staff: { type: 'array', items: { $ref: '#/$defs/Person' } } }), Person: obj({ name: { type: 'string' }, employer: { $ref: '#/$defs/Company' }, reports: { type: 'array', items: { $ref: '#/$defs/Person' } } }) } },
      [deep({ name: 'x' }, 'company', 'parent', 'staff[]', 'reports[]', 'employer')], [deep({ name: 1 }, 'company', 'parent', 'staff[]', 'reports[]', 'employer')]);
    expect(codes(c)).toEqual([]);
    expect(c.result!.filter(d => d.name).map(d => d.name)).toEqual(['root', 'Company', 'Person']);
  });
  test('with more rules beside the reference', async () => {
    for (const child of [{ allOf: [{ $ref: '#/$defs/Node' }, { required: ['id'] }] }, { $ref: '#/$defs/Node', required: ['id'] }]) {
      const c = await trip({ $ref: '#/$defs/Node', $defs: { Node: obj({ id: { type: 'integer' }, child }) } , type: 'object' }, [{ child: { id: 1, child: { id: 2 } } }, {}], [{ child: {} }, { child: { id: 1, child: {} } }, { child: { id: 1, child: { id: 2, child: { id: 'x' } } } }]);
      expect(c.result!.map(d => d.name)).toEqual(['root', 'child']);
      expect(fields(c.result!, 'child')).toEqual({ id: 'integer', child: 'child' });
      expect(codes(c)).toEqual(['approximated recursive', 'lost copied', 'lost copied']);
    }
  });
  test('in a list with more rules', async () => {
    const c = await trip({ ...obj({ tree: { $ref: '#/$defs/Node' } }), $defs: { Node: obj({ id: { type: 'integer' }, nodes: { type: 'array', minItems: 1, items: { allOf: [{ $ref: '#/$defs/Node' }, { required: ['id'] }] } } }) } }, [deep({ id: 1 }, 'tree', 'nodes[]')], [deep({}, 'tree', 'nodes[]'), { tree: { nodes: [{ id: 1, nodes: [] }] } }, { tree: { nodes: [{ id: 1, nodes: [{}] }] } }]);
    expect(fields(c.result!, 'Node')).toEqual({ id: 'integer', nodes: 'nodes' });
    expect(fields(c.result!, 'nodes')).toEqual({ '': 'list of {id: integer, nodes: nodes}' });
  });
  test('with a base that all share', async () => {
    const c = await trip({ ...obj({ item: { $ref: '#/$defs/Folder' } }), $defs: { Base: obj({ name: { type: 'string' }, in: { $ref: '#/$defs/Folder' } }, { required: ['name'] }), Folder: { allOf: [{ $ref: '#/$defs/Base' }, obj({ files: { type: 'array', items: { $ref: '#/$defs/File' } } })] }, File: { allOf: [{ $ref: '#/$defs/Base' }, obj({ size: { type: 'integer' } })] } } },
      [deep({ name: 'a', size: 1, in: { name: 'b' } }, 'item', 'in')].map(x => ({ item: { name: 'z', ...(x as { item: object }).item } })), [{ item: { name: 'a', in: {} } }, { item: { name: 'a', files: [{ name: 'b', size: 'x' }] } }]);
    expect(fields(c.result!, 'File')).toEqual({ name: 'string', in: 'Folder', size: 'integer' });
  });
  test('through alternatives', async () => {
    const c = await trip({ ...obj({ rule: { $ref: '#/$defs/Rule' } }), $defs: { Rule: { anyOf: [{ $ref: '#/$defs/And' }, { $ref: '#/$defs/Not' }] }, And: obj({ kind: { type: 'string' }, next: { $ref: '#/$defs/And' } }), Not: obj({ kind: { type: 'string' }, next: { $ref: '#/$defs/Not' }, of: { $ref: '#/$defs/Rule' } }) } }, [deep({ kind: 'x' }, 'rule', 'next', 'next', 'of')], [{ rule: 1 }]);
    expect(fields(c.result!, 'Rule')).toEqual({ kind: 'string', next: 'next', of: 'Rule' });
    expect(fields(c.result!, 'next')).toEqual({ kind: 'string', next: 'next', of: 'Rule' });
  });
  test('with null, a description and a default it keeps them at every level', async () => {
    const c = await trip({ ...obj({ n: { $ref: '#/$defs/N' } }), $defs: { N: obj({ a: { type: 'string' }, up: { description: 'above', anyOf: [{ $ref: '#/$defs/N', required: ['a'] }, { type: 'null' }] } }) } }, [{ n: { up: null } }, { n: { up: { a: 'x', up: null } } }], [{ n: { up: {} } }, { n: { up: { a: 'x', up: {} } } }]);
    const up = c.result!.find(d => d.name === 'up')!.type;
    expect('object' in up && up.object.elements.find(e => e.name === 'up')).toMatchObject({ nullable: true, description: 'above' });
  });
  test('a base that is reached in many ways is no circle', async () => {
    const O = (properties: object, more: object = {}) => ({ type: 'object', properties, ...more }), T = { type: 'string' }, to = (n: string) => ({ $ref: `#/$defs/${n}` });
    const $defs = { Base: O({ id: T }, { required: ['id'] }), A: { allOf: [to('Base'), O({ a: T })] }, B: { allOf: [to('Base'), to('A'), O({ b: T })] }, C: { allOf: [to('A'), to('B'), to('Base'), O({ c: T })] }, D: { allOf: [to('C'), to('B'), to('A'), to('Base'), O({ d: T })] } };
    const c = (await importSchema({ files: [{ path: 'r.json', bytes: new TextEncoder().encode(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs })) }], main: 'r.json', used: [] })).conversion;
    const d = c.result!.find(d => d.name === 'D')!.type as { object: { elements: { name: string; required: boolean }[] } };
    expect(d.object.elements.map(e => e.name + (e.required ? '*' : '')).sort()).toEqual(['a', 'b', 'c', 'd', 'id*']);
    // One inside the other, below alternatives, where everything is copied.
    const deep = (n: number): object => n ? { allOf: [to('Base')], ...O({ next: deep(n - 1) }) } : T, x = (await importSchema({ files: [{ path: 'r.json', bytes: new TextEncoder().encode(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'X', oneOf: [O({ k: { const: 1 }, v: deep(6) }), O({ k: { const: 2 }, v: deep(5) })], $defs: { Base: $defs.Base } })) }], main: 'r.json', used: [] })).conversion;
    expect(x.notes.filter(n => n.outcome === 'blocking').map(n => n.code)).not.toContain('circle');
    // What really has no end is still refused, also if it only comes back on another way.
    for (const all of [{ X: { allOf: [to('X')] } }, { X: { allOf: [to('Y'), O({ a: T })] }, Y: { allOf: [to('X'), O({ b: T })] } }, { X: { allOf: [to('Y'), to('Z')], type: 'object' }, Y: { allOf: [to('Z')], type: 'object' }, Z: { allOf: [to('Y')], type: 'object' } }]) {
      const e = (await importSchema({ files: [{ path: 'r.json', bytes: new TextEncoder().encode(JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: all })) }], main: 'r.json', used: [] })).conversion;
      expect([e.result, new Set(e.notes.filter(n => n.outcome === 'blocking').map(n => n.code))], JSON.stringify(all)).toEqual([undefined, new Set(['circle'])]);
    }
  });
  test('one definition that is used twice at one place is no circle', async () => {
    const c = await trip({ $defs: { Base: obj({ id: { type: 'integer' }, up: { $ref: '#/$defs/Base' } }), A: { allOf: [{ $ref: '#/$defs/Base' }, obj({ a: { type: 'string' } })] }, B: { allOf: [{ $ref: '#/$defs/Base' }, obj({ b: { type: 'string' } })] } }, allOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }] }, [{ id: 1, up: { id: 2 }, a: 'x', b: 'y' }], [{ id: 'x' }, { up: { up: { id: 'x' } } }, { b: 1 }]);
    expect(fields(c.result!, 'root')).toEqual({ id: 'integer', up: 'Base', a: 'string', b: 'string' });
  });
  test('without an end it is refused', async () => {
    for (const $defs of [{ A: { $ref: '#/$defs/A' } }, { A: { allOf: [{ $ref: '#/$defs/A' }, obj({ a: {} })] } }, { A: { allOf: [{ $ref: '#/$defs/B' }, { type: 'object' }] }, B: { allOf: [{ $ref: '#/$defs/A' }, { type: 'object' }] } }, { A: { $anchor: 'a', $ref: '#a' } }]) {
      const { conversion: c } = await read({ $schema: uri('2020'), $defs });
      expect([c.result, new Set(c.notes.filter(n => n.outcome === 'blocking').map(n => n.code))], JSON.stringify($defs)).toEqual([undefined, new Set(['circle'])]);
    }
  });
});

describe('addresses in several files', () => {
  const T = (type: string) => ({ $schema: uri('2020'), $id: `https://x.test/schemas/${type}.json`, type });
  test('a relative address starts from the address of the file, and then from its place', async () => {
    const main = { $schema: uri('2020'), $id: 'https://x.test/schemas/order.json', ...obj({ a: { $ref: 'string.json' }, b: { $ref: '/schemas/integer.json' }, c: { $ref: 'beside.json' } }) };
    const a = await run([file('v1/main.json', main), file('v1/other/one.json', T('string')), file('two.json', T('integer')), file('v1/beside.json', { type: 'boolean' }), file('three.json', T('number'))]);
    expect([codes(a.conversion).filter(c => c !== 'lost address'), a.needs.map(n => n.found), a.unused]).toEqual([[], [true, true, true], ['three.json']]);
    expect(a.conversion.result!.map(d => d.type)).toEqual([expect.anything(), { builtin: 'string' }, { builtin: 'integer' }, { builtin: 'boolean' }]);
    // Where a file is decides, if several copies have one address.
    const copies = await run([file('v1/main.json', { ...main, ...obj({ a: { $ref: 'string.json' } }) }), file('v1/string.json', T('string')), file('v2/string.json', { ...T('string'), type: 'integer' })]);
    expect([copies.conversion.result?.[1].type, copies.unused]).toEqual([{ builtin: 'string' }, ['v2/string.json']]);
  });
  test('one file can hold several, also if it is not the main one', async () => {
    const bundle = { $schema: uri('2020'), $defs: { A: { ...T('string') }, B: { $id: 'https://x.test/b/', ...obj({ s: { $ref: '../schemas/string.json' }, me: { $ref: '' }, own: { $ref: '#/$defs/In' }, name: { $ref: '#in' } }), $defs: { In: { $anchor: 'in', type: 'integer' } } } } };
    const a = await run([file('main.json', { $schema: uri('2020'), ...obj({ b: { $ref: 'https://x.test/b/' }, n: { $ref: 'https://x.test/b/#in' } }) }), file('bundle.json', bundle)]);
    expect([fields(a.conversion.result!, 'B'), fields(a.conversion.result!, 'main'), a.originals.length]).toEqual([{ s: 'A', me: 'B', own: 'In', name: 'In' }, { b: 'B', n: 'In' }, 2]);
  });
  test('names of another file', async () => {
    const b = { $schema: uri('7'), definitions: { T: { $id: '#t', type: 'string' } } }, get = async (ref: string) => (await run([file('x/a.json', { $schema: uri('2020'), ...obj({ f: { $ref: ref } }) }), file('b.json', b)])).conversion;
    expect(fields((await get('../b.json#t')).result!, 'a')).toEqual({ f: 'T' });
    expect((await get('../b.json#u')).notes[0].text).toContain('"$id": "#u"');
  });
  test('alternatives with equal references that mean something else are not equal', async () => {
    const part = (id: string, type: string) => ({ $id: id, ...obj({ x: { $ref: '#/$defs/T' }, y: { $ref: 'https://x.test/z' } }), $defs: { T: { type } } });
    const get = async (a: string, b: string) => { const { conversion: c } = await read({ $schema: uri('2020'), $id: 'https://x.test/r', ...obj({ f: { oneOf: [{ $ref: 'a' }, { $ref: 'b' }] } }), $defs: { A: part('a', a), B: part('b', b), Z: { $id: 'z', type: 'boolean' } } }, { chosen: [''] }), f = c.result!.find(d => 'object' in d.type && d.type.object.elements.some(e => e.name === 'x'))!; return 'object' in f.type ? f.type.object.elements.map(e => 'builtin' in e.type ? e.type.builtin : c.result!.find(d => 'ref' in e.type && d.id === e.type.ref.definition)!.name) : []; };
    expect(await get('string', 'integer')).toEqual([undefined, 'Z']);
    expect(await get('string', 'string')).toEqual(['string', 'Z']);
  });
  test('nothing is requested, and no path leads out', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    for (const [id, ref, code] of [['https://x.test/a.json', 'b.json', 'missing-file'], ['https://x.test/a.json', '/b.json', 'not-fetched'], ['https://x.test/a.json', '//y.test/b', 'not-fetched'], ['https://x.test/a.json', 'file:///etc/passwd', 'unsafe-reference'], ['file:///home/me/a.json', '/etc/passwd', 'not-fetched'], ['/a/b.json', '/etc/passwd', 'unsafe-reference'], ['a.json', '../../b.json', 'unsafe-reference'], ['urn:x:a', 'b.json', 'missing-file'], ['https://x.test/a.json', 'urn:x:b', 'not-fetched']]) expect((await read({ $schema: uri('2020'), $id: id, ...obj({ f: { $ref: ref } }) })).conversion.notes.filter(n => n.outcome === 'blocking').map(n => n.code), `${id} ${ref}`).toEqual([code]);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});
