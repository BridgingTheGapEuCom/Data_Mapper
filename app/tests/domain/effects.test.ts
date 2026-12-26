import { describe, expect, test } from 'vitest';
import { areApart, effects } from '../../src/domain/convert/jsonEffects';
import { readSchema } from '../../src/domain/convert/convert';
import { judge, message, near, Random, randomSchema } from './random';
import { bytes } from './updating';

const S = 'https://json-schema.org/draft/2020-12/schema';
async function apart(A: unknown, B: unknown, $defs: object = {}) {
  const { sources } = await readSchema({ files: [{ path: 'a.json', bytes: bytes(JSON.stringify({ $schema: S, $defs: { ...$defs, A, B } })) }], main: 'a.json', used: [] });
  return areApart(sources!, { file: 'a.json', pointer: '/$defs/A' }, { file: 'a.json', pointer: '/$defs/B' });
}
const o = (properties: object, required: string[] = [], more: object = {}) => ({ type: 'object', properties, required, ...more });
describe('two alternatives that never fit the same message', () => {
  test.each<[string, unknown, unknown, boolean]>([
    ['other types', { type: 'string' }, { type: ['integer', 'null'] }, true],
    ['an integer is a number', { type: 'integer' }, { type: 'number' }, false],
    ['a type that both have', { type: ['string', 'null'] }, { type: ['integer', 'null'] }, false],
    ['other values', { enum: ['a', 'b'] }, { const: 'c' }, true],
    ['one value in both', { enum: ['a', 'b'] }, { enum: ['b'] }, false],
    ['other lengths', { type: 'string', maxLength: 3 }, { type: 'string', minLength: 4 }, true],
    ['the same length is possible', { type: 'string', maxLength: 4 }, { type: 'string', minLength: 4 }, false],
    ['numbers that touch', { type: 'number', maximum: 5 }, { type: 'number', exclusiveMinimum: 5 }, true],
    ['a field that tells them apart', o({ k: { const: 'x' } }, ['k']), o({ k: { const: 'y' } }), true],
    ['the same, but nobody needs it', o({ k: { const: 'x' } }), o({ k: { const: 'y' } }), false],
    ['only other fields', o({ a: {} }, ['a']), o({ b: {} }, ['b']), false],
    ['a closed one', o({ a: {} }, ['a']), o({ b: {} }, ['b'], { additionalProperties: false }), true],
    ['one forbids it', { type: 'object', required: ['a'] }, { type: 'object', not: { required: ['a'] } }, true],
    ['one forbids both together', { type: 'object', required: ['a'] }, { type: 'object', not: { required: ['a', 'b'] } }, false],
    ['behind references', { $ref: '#/$defs/X' }, { allOf: [{ type: 'number' }] }, true],
    ['all of its alternatives', { anyOf: [{ type: 'string' }, { type: 'boolean' }] }, { type: 'number' }, true],
    ['only a pattern', { type: 'string', pattern: '^a' }, { type: 'string', pattern: '^b' }, false],
  ])('%s', async (_, a, b, want) => { expect(await apart(a, b, { X: { type: 'string' } })).toBe(want); expect(await apart(b, a, { X: { type: 'string' } })).toBe(want); });

  test('no message fits two that are said to be apart, by another validator', async () => {
    let yes = 0;
    for (let i = 0; i < 1500; i++) {
      const r = new Random(i + 5e6), all = randomSchema(r) as { $defs: Record<string, unknown> }, { A, B, C } = all.$defs, X = randomSchema(new Random(i + 6e6)), root = { $schema: S, $defs: { A, B, C, P: { ...X, $defs: undefined, $schema: undefined }, Q: r.one([A, B, C]) } }, text = JSON.parse(JSON.stringify(root)) as typeof root;
      const { sources } = await readSchema({ files: [{ path: 'a.json', bytes: bytes(JSON.stringify(text)) }], main: 'a.json', used: [] });
      if (!sources || !areApart(sources, { file: 'a.json', pointer: '/$defs/P' }, { file: 'a.json', pointer: '/$defs/Q' })) continue;
      yes++;
      const messages = [...Array.from({ length: 10 }, () => near(r, text.$defs.P, text)), ...Array.from({ length: 10 }, () => near(r, text.$defs.Q, text)), ...Array.from({ length: 10 }, () => message(r))];
      const [p, q] = await Promise.all(['P', 'Q'].map(n => judge({ ...text, $ref: `#/$defs/${n}` }, messages).catch(e => { if (!(e instanceof RangeError)) throw e; return messages.map(() => false); })));
      messages.forEach((m, k) => expect(p[k] && q[k], `${i} ${JSON.stringify(m)}\n${JSON.stringify(text)}`).toBe(false));
    }
    if (process.env.SHOW) console.log('apart', yes);
    expect(yes).toBeGreaterThan(200);
  }, 60_000);
});

test.each(['x', 'default', 'examples', 'enum', 'const'])('alternatives are looked at in a field that is called "%s"', async name => {
  const at = async (a: object) => (await readSchema({ files: [{ path: 'a.json', bytes: bytes(JSON.stringify({ $schema: S, $defs: { A: o({ [name]: { oneOf: [o({ a }), o({ b: {} })] } }) } })) }], main: 'a.json', used: [] })).sources!;
  expect(effects(await at({ type: 'string' }), await at({ type: 'integer' })).map(e => [e.rule, e.place.pointer])).toEqual([['oneOf', `/$defs/A/properties/${name}/oneOf`]]);
});
