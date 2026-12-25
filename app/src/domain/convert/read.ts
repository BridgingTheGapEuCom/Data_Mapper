import { findNodeAtLocation, parseTree, printParseErrorCode, visit } from 'jsonc-parser';
import { Blocked, LIMITS } from './report';
import { decode } from './bytes';

// A source file as plain values. JSON.parse alone is not enough: of two equal keys, it keeps the last one without a word.

export interface Parsed { value: unknown; /** The line of a value, for the report. */ line: (pointer: string) => number | undefined }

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
    onError: (code, _offset, _length, line) => { throw new Blocked('not-readable', `This is not valid JSON: ${printParseErrorCode(code)} in line ${line + 1}`); },
  }, { disallowComments: true });
  let tree: ReturnType<typeof parseTree>;
  return { value: JSON.parse(text), line: p => {
    tree ??= parseTree(text);
    let node = tree;
    for (const s of steps(p)) node = node && findNodeAtLocation(node, [node.type === 'array' ? Number(s) : s]);
    return node && text.slice(0, node.offset).split('\n').length;
  } };
}

async function yaml(text: string): Promise<Parsed> {
  const { LineCounter, parseDocument } = await import('yaml'), lines = new LineCounter(), doc = parseDocument(text, { lineCounter: lines, prettyErrors: false }), [problem] = [...doc.errors, ...doc.warnings];
  if (problem && /call stack/i.test(problem.message)) throw tooDeep();
  if (problem) throw new Blocked('not-readable', `This is not valid YAML: ${problem.message}, in line ${lines.linePos(problem.pos[0]).line}`);
  let value: unknown;
  // An alias can make a small file very large; the library stops that.
  try { value = doc.toJS({ maxAliasCount: 100 }); } catch (e) { throw new Blocked('not-readable', `This YAML cannot be read: ${(e as Error).message}`); }
  checkDepth(value);
  return { value, line: p => {
    const at = doc.getIn(steps(p), true) as { range?: [number, number, number] } | undefined;
    return at?.range && lines.linePos(at.range[0]).line;
  } };
}

export async function parse(path: string, bytes: Uint8Array): Promise<Parsed> {
  let text: string;
  try { text = decode(bytes); } catch { throw new Blocked('encoding', 'The characters of this file cannot be read. JSON and YAML have to be UTF-8.'); }
  if (/^\s*</.test(text)) throw new Blocked('format', 'XSD files cannot be imported yet');
  try { return /\.ya?ml$/i.test(path) ? await yaml(text) : json(text); } catch (e) { if (e instanceof RangeError) throw tooDeep(); throw e; }
}
