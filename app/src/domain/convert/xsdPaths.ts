// The small part of XPath that XSD allows in "xs:selector" and "xs:field". What is not in it is not guessed.

export interface Step { /** Missing for "." and "*". */ name?: { prefix?: string; local: string }; kind: 'self' | 'name' | 'any' | /** "p:*" */ 'any-of'; attribute: boolean; /** Where it is in the text. */ from: number; to: number }
/** One of the alternatives between "|". "deep" starts with ".//". */
export interface Way { deep: boolean; steps: Step[] }

const NAME = "[\\p{L}_][\\p{L}\\p{M}\\p{N}._\\u00B7-]*";
const TOKEN = new RegExp(`\\s*(?:(\\.//)|(/)|(\\|)|(@|attribute\\s*::)|(child\\s*::)|(\\.)|(\\*)|(${NAME}):\\*|(?:(${NAME}):)?(${NAME}))`, 'uy');

/** The alternatives of a path, or nothing if it is something else. */
export function pathOf(text: string, field: boolean): Way[] | undefined {
  const ways: Way[] = [], end = text.trimEnd().length;
  let way: Way = { deep: false, steps: [] }, attribute = false, child = false, wants = true;
  for (TOKEN.lastIndex = 0; TOKEN.lastIndex < end;) {
    const m = TOKEN.exec(text);
    if (!m) return undefined;
    const to = TOKEN.lastIndex, from = to - m[0].trimStart().length, [, deep, slash, or, at, axis, self, any, of, prefix, local] = m, last = way.steps.at(-1);
    if (deep) { if (way.deep || way.steps.length || attribute || child) return undefined; way.deep = true; continue; }
    if (slash) { if (wants || last?.attribute) return undefined; wants = true; continue; }
    if (or) { if (wants) return undefined; ways.push(way); way = { deep: false, steps: [] }; wants = true; continue; }
    if (at || axis) { if (!wants || attribute || child || (at && !field)) return undefined; if (at) attribute = true; else child = true; continue; }
    if (!wants || (self && (attribute || child))) return undefined;
    way.steps.push({ kind: self ? 'self' : any ? 'any' : of ? 'any-of' : 'name', ...(of || local) && { name: { prefix: of ?? prefix, local: local ?? '' } }, attribute, from, to });
    attribute = child = wants = false;
  }
  return wants || attribute || child ? undefined : [...ways, way];
}
