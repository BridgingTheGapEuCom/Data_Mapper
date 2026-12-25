import { findNodeAtLocation, parseTree, printParseErrorCode, visit } from 'jsonc-parser';
import { Blocked, LIMITS } from './report';
import { decode } from './bytes';
import { parseXml } from './xml';

// A source file as plain values. JSON.parse alone is not enough: of two equal keys, it keeps the last one without a word.

export interface Parsed { value: unknown; /** Numbers that JavaScript cannot hold exactly, by their pointer, as they are written. */ inexact: Map<string, string>; /** The line of a value, for the report. */ line: (pointer: string) => number | undefined }

export const steps = (pointer: string) => pointer.split('/').slice(1).map(s => s.replaceAll('~1', '/').replaceAll('~0', '~'));
export const step = (name: string | number) => `/${String(name).replaceAll('~', '~0').replaceAll('/', '~1')}`;
export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** The value at a pointer. Only what the file itself has counts, not what every object has. */
export function valueAt(value: unknown, pointer: string): unknown {
  let x = value;
  for (const s of steps(pointer)) {
    if (typeof x !== 'object' || x === null || !Object.hasOwn(x, s)) return undefined;
    x = (x as Record<string, unknown>)[s];
  }
  return x;
}

/** The digits of a number and where they start, so that 1.50 and 15e-1 are the same. */
function digits(text: string) {
  const [, whole, part = '', power = '0'] = /^[-+]?(\d*)\.?(\d*)(?:e([-+]?\d+))?$/i.exec(text) ?? [], all = `${whole}${part}`.replace(/^0+/, '');
  return whole === undefined ? undefined : `${all.replace(/0+$/, '')} ${all ? Number(power) - part.length + (all.length - all.replace(/0+$/, '').length) : 0}`;
}
export const inexactly = (text: string, value: number) => { const d = digits(text); return d !== undefined && d !== digits(String(value)); };

const tooDeep = () => new Blocked('too-deep', `This is nested more than ${LIMITS.nesting} levels deep, or contains itself`);
function checkDepth(value: unknown) {
  const open: [unknown, number][] = [[value, 0]];
  for (let x = open.pop(); x; x = open.pop()) {
    if (typeof x[0] !== 'object' || x[0] === null) continue;
    if (x[1] >= LIMITS.nesting) throw tooDeep();
    for (const v of Object.values(x[0])) open.push([v, x[1] + 1]);
  }
}

function json(text: string): Parsed {
  const inexact = new Map<string, string>();
  const open: Set<string>[] = [];
  let depth = 0;
  const enter = () => { if (++depth > LIMITS.nesting) throw tooDeep(); };
  visit(text, {
    onObjectBegin: () => { enter(); open.push(new Set()); }, onObjectEnd: () => { depth--; open.pop(); },
    onArrayBegin: enter, onArrayEnd: () => { depth--; },
    onObjectProperty: (name, _offset, _length, line) => {
      if (open.at(-1)!.has(name)) throw new Blocked('same-key', `"${name}" is there twice in one object, in line ${line + 1}. It is not clear which one counts.`);
      open.at(-1)!.add(name);
    },
    onLiteralValue: (value, offset, length, _line, _character, path) => { if (typeof value === 'number' && length > 15) { const t = text.slice(offset, offset + length); if (inexactly(t, value)) inexact.set(path().map(step).join(''), t); } },
    onError: (code, _offset, _length, line) => { throw new Blocked('not-readable', `This is not valid JSON: ${printParseErrorCode(code)} in line ${line + 1}`); },
  }, { disallowComments: true });
  let tree: ReturnType<typeof parseTree>;
  return { value: JSON.parse(text), inexact, line: p => {
    tree ??= parseTree(text);
    let node = tree;
    for (const s of steps(p)) node = node && findNodeAtLocation(node, [node.type === 'array' ? Number(s) : s]);
    return node && text.slice(0, node.offset).split('\n').length;
  } };
}

async function yaml(text: string): Promise<Parsed> {
  const { isAlias, isMap, isPair, isScalar, isSeq, LineCounter, parseDocument, visit: walk } = await import('yaml'), lines = new LineCounter(), doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, merge: true }), [problem] = [...doc.errors, ...doc.warnings];
  if (problem && /call stack/i.test(problem.message)) throw tooDeep();
  if (problem) throw new Blocked('not-readable', `This is not valid YAML: ${problem.message}, in line ${lines.linePos(problem.pos[0]).line}`);
  let value: unknown;
  // An alias can make a small file very large; the library stops that.
  try { value = doc.toJS({ maxAliasCount: 100 }); } catch (e) { throw new Blocked('not-readable', `This YAML cannot be read: ${(e as Error).message}`); }
  checkDepth(value);
  const inexact = new Map<string, string>();
  walk(doc, { Scalar(key, node, path) {
    if (typeof node.value !== 'number' || !node.source || node.source.length <= 15 || !inexactly(node.source, node.value)) return;
    const all = [...path, node], at: (string | number)[] = all.flatMap((n, i): (string | number)[] => isPair(n) ? [isScalar(n.key) ? String(n.key.value) : ''] : i && 'items' in (all[i - 1] as object) && !isPair(all[i - 1]) ? [(all[i - 1] as { items: unknown[] }).items.indexOf(n)] : []);
    if (key !== 'key') inexact.set(at.map(s => step(s)).join(''), node.source);
  } });
  return { value, inexact, line: p => {
    // What an alias or a merge key ("<<") stands for is somewhere else in the file.
    const real = (n: unknown) => isAlias(n) ? n.resolve(doc) : n;
    const inside = (n: unknown, key: string): unknown => {
      const x = real(n);
      if (isSeq(x)) return x.items[Number(key)];
      if (!isMap(x)) return undefined;
      const own = x.items.find(i => isScalar(i.key) && String(i.key.value) === key && !merges(i.key));
      return own ? own.value : x.items.filter(i => merges(i.key)).flatMap(i => { const v = real(i.value); return isSeq(v) ? v.items : [v]; }).map(v => inside(v, key)).find(v => v !== undefined);
    };
    const merges = (k: unknown) => isScalar(k) && (typeof k.value === 'symbol' || (k.value === '<<' && k.type === 'PLAIN'));
    const at = steps(p).reduce<unknown>(inside, doc.contents) as { range?: [number, number, number] | null } | undefined;
    return at?.range ? lines.linePos(at.range[0]).line : undefined;
  } };
}

export async function parse(path: string, bytes: Uint8Array): Promise<Parsed> {
  let text: string;
  try { text = decode(bytes); } catch { throw new Blocked('encoding', 'The characters of this file cannot be read. JSON and YAML have to be UTF-8, and XML has to say what it is.'); }
  try { if (/^\uFEFF?\s*</.test(text)) return parseXml(text); return /\.ya?ml$/i.test(path) ? await yaml(text) : json(text); } catch (e) { if (e instanceof RangeError) throw tooDeep(); throw e; }
}
