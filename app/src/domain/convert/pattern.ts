// Patterns. How much of a value a pattern describes, and the language it is written in, are two questions. In UDM it
// describes the whole value. Its language is the one of the format that the schema came from, or not known.

export type Language = 'json' | 'xsd' | undefined;
export const languageOf = (format: string | undefined): Language => format === 'xsd' ? 'xsd' : format === 'json-schema' || format === 'openapi' ? 'json' : undefined;

export const valid = (p: string) => { try { new RegExp(p, 'u'); return true; } catch { return false; } };
/** Goes through a pattern outside of its escapes and sets. */
function outside(p: string, see: (char: string, i: number, depth: number) => void) {
  let depth = 0, set = false;
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\') i++;
    else if (set) set = c !== ']';
    else if (c === '[') { set = true; if (p[i + 1] === '^') i++; }
    else { if (c === ')') depth--; see(c, i, depth); if (c === '(') depth++; }
  }
}
/** The parts of a pattern that belong together: its alternatives, and the anchors around all of it. */
function outline(p: string) {
  let alternatives = false, last = -1, closed = -1;
  outside(p, (c, i, depth) => { if (c === '|' && !depth) alternatives = true; if (c === '$') last = i; if (c === ')' && !depth && closed < 0) closed = i; });
  return { alternatives, start: p.startsWith('^'), end: last === p.length - 1 && last >= 0, /** All of it is in one group. */ group: p.startsWith('(?:') && closed === p.length - 1 };
}
/** Without the anchors around the whole pattern, if there are both. */
export function inner(p: string): string | undefined {
  const o = outline(p);
  if (o.alternatives || !o.start || !o.end) return undefined;
  const rest = p.slice(1, -1);
  return outline(rest).group ? rest.slice(3, -1) : rest;
}

/** A pattern of JSON Schema, which is found anywhere in a value, as one for the whole value. Nothing if it is not valid. */
export function fromJson(p: string): string | undefined {
  if (!valid(p)) return undefined;
  const whole = inner(p);
  if (whole !== undefined && valid(whole)) return whole;
  // A group more would change the numbers that a pattern uses to refer to its own groups.
  const any = '[\\s\\S]*', o = outline(p), open = /\\[1-9k]/.test(p) ? '(?:' : '(';
  if (!o.alternatives && o.start) return `${p.slice(1)}${any}`;
  if (!o.alternatives && o.end) return `${any}${p.slice(0, -1)}`;
  return `${any}${open}${p})${any}`;
}

export interface Written { text: string; /** The same signs stand for other characters. */ differs: boolean }
/** The pattern for JSON Schema. Nothing if it is not certain that it means the same. */
export function toJson(pattern: string, language: Language): Written | undefined {
  const done = (text: string, differs = false): Written | undefined => valid(text) ? { text: `^(?:${text})$`, differs } : undefined;
  if (language === 'json') return done(pattern);
  const p = language ? pattern : inner(pattern) ?? pattern;
  let out = '', set = false, differs = false;
  for (let i = 0; i < p.length; i++) {
    const c = p[i], next = p[i + 1];
    if (p.startsWith('[\\s\\S]', i)) { out += '[\\s\\S]'; i += 5; }
    else if (c === '\\') {
      if (next === undefined) return undefined;
      if ('dDwWsS'.includes(next)) differs = true;
      else if (next === 'p' || next === 'P') {
        // Blocks of characters have names only in XSD; categories are the same.
        const name = /^\{([A-Z][a-z]?)\}/.exec(p.slice(i + 2));
        if (!name || !language) return undefined;
        out += `\\${next}${name[0]}`; i += 1 + name[0].length;
        continue;
      } else if (!'\\|.?*+(){}[]-^nrt'.includes(next)) return undefined;
      out += next === '-' && !set ? '-' : c + next;
      i++;
    } else if (set) {
      if (c === '[' || (c === '-' && next === '[')) return undefined;
      if (c === ']') set = false;
      out += c;
    } else if (c === '[') { set = true; out += c; if (next === '^') { out += next; i++; } }
    else if (c === '^' || c === '$') { if (!language) return undefined; out += `\\${c}`; }
    else if ((c === '(' && next === '?') || ('*+?}'.includes(c) && next === '?')) return undefined;
    else { if (c === '.') differs = true; out += c; }
  }
  return done(out, differs);
}
