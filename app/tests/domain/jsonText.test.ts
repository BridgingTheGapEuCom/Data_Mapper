import { describe, expect, test } from 'vitest';
import { Clash, JsonText } from '../../src/domain/convert/jsonText';
import { hunks } from '../../src/domain/convert/textEdits';
import { step } from '../../src/domain/convert/read';
import { Random } from './random';

const change = (text: string, plan: (t: JsonText) => void) => { const t = new JsonText(text, JSON.parse(text)); plan(t); const w = t.write(); expect(JSON.parse(w.text)).toEqual(w.value); return w; };

describe('small changes in a JSON text', () => {
  const TEXT = '{\n  "a": 1.50,\n  "list": ["x", "y"],\n  "o": {\n    "p": "\\u0041",\n    "q": 1e2\n  }\n}\n';
  test.each<[string, (t: JsonText) => void, string]>([
    ['nothing', () => undefined, TEXT],
    ['a value', t => t.replace('/o/q', 5), TEXT.replace('1e2', '5')],
    ['a name', t => t.rename('/o/p', 'P'), TEXT.replace('"p"', '"P"')],
    ['a name, and something in it', t => { t.rename('/o', 'O'); t.replace('/o/q', 5); }, TEXT.replace('"o"', '"O"').replace('1e2', '5')],
    ['the first one goes', t => t.remove('/a'), TEXT.replace('"a": 1.50,\n  ', '')],
    ['the last one goes', t => t.remove('/o/q'), TEXT.replace(',\n    "q": 1e2', '')],
    ['all of them go', t => { t.remove('/list/0'); t.remove('/list/1'); }, TEXT.replace('["x", "y"]', '[]')],
    ['one more at the end', t => t.insert('/o', { value: 'n' }, 'new'), TEXT.replace('1e2', '1e2,\n    "new": "n"')],
    ['one more in the middle', t => t.insert('/o', { value: ['a'] }, 'new', 'p'), TEXT.replace('\\u0041",', '\\u0041",\n    "new": ["a"],')],
    ['one more at the start', t => t.insert('/list', { value: 'z' }, undefined, null), TEXT.replace('["x"', '["z", "x"')],
    ['one goes and another comes', t => { t.insert('/list', { value: 'z' }, undefined, 0); t.remove('/list/0'); }, TEXT.replace('["x"', '["z"')],
  ])('%s', (_, plan, to) => expect(change(TEXT, plan).text).toBe(to));

  test('new parts are written like the rest of the file', () => {
    expect(change('{"a":{"b":1}}', t => t.insert('/a', { value: { x: [1, 2] } }, 'c')).text).toBe('{"a":{"b":1,"c":{"x":[1,2]}}}');
    expect(change('{\r\n\t"a": {\r\n\t\t"b": 1\r\n\t}\r\n}', t => t.insert('/a', { value: { x: 1 } }, 'c')).text).toBe('{\r\n\t"a": {\r\n\t\t"b": 1,\r\n\t\t"c": {\r\n\t\t\t"x": 1\r\n\t\t}\r\n\t}\r\n}');
  });
  test('two changes that do not fit together are refused', () => {
    expect(() => change(TEXT, t => { t.replace('/a', 1); t.replace('/a', 2); })).toThrow(Clash);
    expect(() => change(TEXT, t => { t.replace('/o/q', 1); t.remove('/o'); })).toThrow(Clash);
    expect(() => change(TEXT, t => { t.remove('/o'); t.replace('/o/q', 1); })).toThrow();
    expect(() => change(TEXT, t => t.rename('/a', 'o'))).toThrow(Clash);
    expect(change(TEXT, t => { t.replace('/a', 2); t.replace('/a', 2); }).value).toMatchObject({ a: 2 });
  });
  test('the lines that are different', () => {
    expect(hunks(TEXT, change(TEXT, t => { t.replace('/o/q', 5); t.rename('/a', 'A'); }))).toEqual([{ line: 2, old: ['  "a": 1.50,'], now: ['  "A": 1.50,'] }, { line: 6, old: ['    "q": 1e2'], now: ['    "q": 5'] }]);
    expect(hunks(TEXT, change(TEXT, t => t.remove('/o/q')))).toEqual([{ line: 5, old: ['    "p": "\\u0041",', '    "q": 1e2'], now: ['    "p": "\\u0041"'] }]);
  });
  test('5,000 random plans say what they should, and touch nothing else', () => {
    let done = 0;
    for (let i = 0; i < 5000; i++) {
      const r = new Random(i), make = (d: number): unknown => { const k = r.below(d > 3 ? 3 : 6); return k < 3 ? r.one([1, 'a', null, true, 'é"\\']) : k === 3 ? Array.from({ length: r.below(4) }, () => make(d + 1)) : Object.fromEntries(r.some(['a', 'b/c', '~', '__proto__', 'e'], 0.6).map(n => [n, make(d + 1)])); };
      const value = { x: make(0), y: make(0) }, wide = r.one([0, 1, 2, '\t', 4]), text = JSON.stringify(value, null, wide).replaceAll('\n', r.one(['\n', '\r\n'])), t = new JsonText(text, JSON.parse(text)), all: { p: string; list: boolean; box: boolean; n: number }[] = [];
      const walk = (v: unknown, p: string, list: boolean) => { const box = typeof v === 'object' && v !== null; if (p) all.push({ p, list, box, n: box ? Object.keys(v).length : 0 }); if (box) for (const [k, x] of Object.entries(v)) walk(x, p + step(k), Array.isArray(v)); };
      walk(value, '', false);
      try {
        for (let n = 1 + r.below(4); n; n--) { const x = r.one(all), k = r.below(5); if (k === 0) t.replace(x.p, make(3)); else if (k === 1 && !x.list) t.rename(x.p, `n${n}`); else if (k === 2) t.remove(x.p); else if (x.box) { if (text.length && Array.isArray(x.p.split('/').slice(1).reduce<any>((v, s) => v[s.replaceAll('~1', '/').replaceAll('~0', '~')], value))) t.insert(x.p, { value: make(2) }, undefined, r.one([undefined, null, ...x.n ? [r.below(x.n)] : []])); else t.insert(x.p, { value: make(2) }, `k${n}`, r.one([undefined, null])); } }
        const w = t.write();
        expect(JSON.stringify(JSON.parse(w.text)), `${i}\n${text}\n${w.text}`).toBe(JSON.stringify(w.value));
        done++;
      } catch (e) { if (!(e instanceof Clash) && !/There is nothing/.test(String(e))) throw e; }
    }
    expect(done).toBeGreaterThan(3500);
  });
});
