import { describe, expect, test } from 'vitest';
import { Document, parse, visit } from 'yaml';
import { Clash } from '../../src/domain/convert/jsonText';
import { plain } from '../../src/domain/convert/jsonKept';
import { step } from '../../src/domain/convert/read';
import { YamlText } from '../../src/domain/convert/yamlText';
import { Random } from './random';

const read = (text: string) => parse(text, { merge: true }) as unknown;
const change = (text: string, plan: (t: YamlText) => void) => { const t = new YamlText(text, read(text)); plan(t); const w = t.write(); expect(plain(read(w.text)), w.text).toBe(plain(w.value)); return w.text; };
const TEXT = `# about the file
a: 1.50   # a price
"b": 'it''s'

o:
  # about p
  p: x
  q: |
    two
    lines
  r: [1, 2]  # some
list:
- u: 1
  v: 2
- u: 3
empty:
`;
describe('small changes in a YAML text', () => {
  test.each<[string, (t: YamlText) => void, string]>([
    ['nothing', () => undefined, TEXT],
    ['a value', t => t.replace('/a', 2), TEXT.replace('1.50', '2')],
    ['a value with its quotes', t => t.replace('/b', "o'k"), TEXT.replace("it''s", "o''k")],
    ['a text that older readers take for something else', t => t.replace('/o/p', 'yes'), TEXT.replace('p: x', 'p: \'yes\'')],
    ['a value where there was none', t => t.replace('/empty', 'x'), TEXT.replace('empty:', 'empty: x')],
    ['a name', t => t.rename('/b', 'c d'), TEXT.replace('"b"', '"c d"')],
    ['one goes, its comment above stays', t => t.remove('/o/p'), TEXT.replace('  p: x\n', '')],
    ['the first of an entry goes', t => t.remove('/list/0/u'), TEXT.replace('- u: 1\n  v: 2', '- v: 2')],
    ['the last one goes', t => t.remove('/o/r'), TEXT.replace('  r: [1, 2]  # some\n', '')],
    ['all of them go', t => { t.remove('/list/0'); t.remove('/list/1'); }, TEXT.replace('list:\n- u: 1\n  v: 2\n- u: 3', 'list: []')],
    ['one more at the end', t => t.insert('/o', { value: { x: 'q', z: [1] } }, 'm'), TEXT.replace('# some\n', '# some\n  m:\n    x: q\n    z: [1]\n')],
    ['one more after a long text', t => t.insert('/o', { value: 'n' }, 'm', 'q'), TEXT.replace('    lines\n', '    lines\n  m: \'n\'\n')],
    ['one more at the start', t => t.insert('/o', { value: 'x' }, 'm', null), TEXT.replace('  p: x', '  m: x\n  p: x')],
    ['one more in one line', t => t.insert('/o/r', { value: 'a,b' }, undefined, 0), TEXT.replace('[1, 2]', '[1, "a,b", 2]')],
    ['one more entry', t => t.insert('/list', { value: { a: 1, b: { c: 1 } } }), TEXT.replace('- u: 3\n', '- u: 3\n- a: 1\n  b:\n    c: 1\n')],
    ['a block instead of a value', t => t.replace('/o/p', { a: { b: 1 } }), TEXT.replace('p: x', 'p:\n    a:\n      b: 1')],
    ['a value instead of a block', t => t.replace('/list', 5), TEXT.replace('list:\n- u: 1\n  v: 2\n- u: 3', 'list: 5')],
  ])('%s', (_, plan, to) => expect(change(TEXT, plan)).toBe(to));
  test('two new parts after the same line', () => { for (const deeper of [true, false]) expect(change('a:\n  b:\n    c: 1\n', t => { const all = [() => t.insert('/a', { value: 2 }, 'x'), () => t.insert('/a/b', { value: 3 }, 'z')]; for (const f of deeper ? all.toReversed() : all) f(); })).toBe('a:\n  b:\n    c: 1\n    z: 3\n  x: 2\n'); });
  test('Windows line ends stay', () => expect(change('a:\r\n  b: 1\r\n  c: 2\r\n', t => { t.insert('/a', { value: 3 }, 'd'); t.remove('/a/b'); })).toBe('a:\r\n  c: 2\r\n  d: 3\r\n'));
  test('comments are never lost with something that is written again', () => {
    expect(() => change('a:\n  b: 1 # why\n  c: 2\n', t => t.replace('/a', 5))).toThrow(/comments/);
    expect(() => change('a: [1, # why\n  2]\n', t => t.remove('/a/1'))).toThrow(/comments/);
  });

  const SHARED = 'base: &b\n  type: string\n  max: 5\none: *b\ntwo:\n  <<: *b\n  max: 9\nthree: &n text\nfour: *n\n';
  test('what an anchor stands for only changes if all of its places do', () => {
    for (const p of ['/base/max', '/one/max', '/two/type']) expect(() => change(SHARED, t => t.replace(p, 'x')), p).toThrow(/stands for several places/);
    expect(change(SHARED, t => { t.replace('/base/max', 6); t.replace('/one/max', 6); })).toBe(SHARED.replace('max: 5', 'max: 6'));
    expect(change(SHARED, t => { for (const p of ['base', 'one', 'two']) t.replace(`/${p}/type`, 'x'); })).toBe(SHARED.replace('string', 'x'));
    expect(change(SHARED, t => t.replace('/two/max', 1))).toBe(SHARED.replace('9', '1'));
    expect(() => change(SHARED, t => t.replace('/three', 'x'))).toThrow(/several places/);
  });
  test('an alias can get a value of its own, and the anchor stays', () => {
    expect(change(SHARED, t => t.replace('/four', 'x'))).toBe(SHARED.replace('*n', 'x'));
    expect(change(SHARED, t => { t.remove('/four'); t.remove('/one'); })).toBe(SHARED.replace('four: *n\n', '').replace('one: *b\n', ''));
    expect(() => change(SHARED, t => t.remove('/base'))).toThrow(/would be gone/);
    expect(() => change(SHARED, t => t.remove('/two/type'))).toThrow(/several places/);
    expect(() => change(SHARED, t => t.remove('/two/max'))).toThrow(/several places/);
    expect(() => change(SHARED, t => { t.insert('/base', { value: 1 }, 'n'); t.insert('/one', { value: 1 }, 'n'); })).toThrow(/several places/);
    expect(change(SHARED, t => t.insert('/two', { value: 1 }, 'm', 'type'))).toBe(SHARED.replace('  max: 9\n', '  m: 1\n  max: 9\n'));
  });

  test('5,000 random plans say what they should, and every comment outside stays', () => {
    let done = 0, clash = 0;
    for (let i = 0; i < 5000; i++) {
      const r = new Random(i), make = (d: number): unknown => { const k = r.below(d > 3 ? 3 : 6); return k < 3 ? r.one([1, 'a', null, true, 'é"\\', 'no', '# x', "it's", 'two\nlines\n', '- a', '2020-01-01', '', ' s']) : k === 3 ? Array.from({ length: r.below(4) }, () => make(d + 1)) : Object.fromEntries(r.some(['a', 'b/c', '~', 'c: d', 'e', '1'], 0.6).map(n => [n, make(d + 1)])); };
      const value = { x: make(0), y: make(0), z: 1 }, doc = new Document(value);
      let comments = 0;
      visit(doc, { Pair: (_, p) => { const k = p.key as { commentBefore?: string }; if (r.chance(0.15)) k.commentBefore = ` c${++comments}`; }, Collection: (_, n) => { if (r.chance(0.2)) n.flow = true; } });
      const text = doc.toString({ indent: r.one([2, 4]), indentSeq: r.chance(0.5), lineWidth: 0, singleQuote: r.chance(0.5) }).replaceAll('\n', r.one(['\n', '\r\n'])), t = new YamlText(text, read(text)), all: { p: string; list: boolean; box: boolean; n: number; isList: boolean }[] = [];
      const walk = (v: unknown, p: string, list: boolean) => { const box = typeof v === 'object' && v !== null; if (p) all.push({ p, list, box, n: box ? Object.keys(v).length : 0, isList: Array.isArray(v) }); if (box) for (const [k, x] of Object.entries(v)) walk(x, p + step(k), Array.isArray(v)); };
      walk(read(text), '', false);
      let removes = false;
      try {
        for (let n = 1 + r.below(4); n; n--) { const x = r.one(all), k = r.below(5); if (k === 0) t.replace(x.p, make(3)); else if (k === 1 && !x.list) t.rename(x.p, `n${n}`); else if (k === 2) { t.remove(x.p); removes = true; } else if (x.box) t.insert(x.p, { value: make(2) }, x.isList ? undefined : `k${n}`, r.one([undefined, null, ...x.isList && x.n ? [r.below(x.n)] : []])); }
        const w = t.write();
        expect(plain(read(w.text)), `${i}\n${text}\n-----\n${w.text}`).toBe(plain(w.value));
        if (!removes) for (let c = 1; c <= comments; c++) expect(w.text, `${i} ${c}\n${text}\n-----\n${w.text}`).toMatch(new RegExp(`# c${c}\\b`));
        done++;
      } catch (e) { if (!(e instanceof Clash)) throw new Error(`${i}\n${text}\n${(e as Error).stack}`); clash++; }
    }
    if (process.env.SHOW) console.log(done, clash);
    expect(done).toBeGreaterThan(3500);
  }, 30_000);
});
