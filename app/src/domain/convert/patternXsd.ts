import { inner, valid, type Language, type Written } from './pattern';

// Patterns for XSD. Both languages describe the whole value here, but they have other signs, and some signs stand for
// other characters. What is not certain gives nothing, so that it is reported and not copied.

const CATEGORY = /^\{(L[ultmo]?|M[nce]?|N[dlo]?|P[cdseifo]?|S[mcko]?|Z[slp]?|C[cfon]?)\}/, BLOCK = /^\{Is[A-Za-z0-9-]+\}/, TIMES = /^\{(\d+)(?:(,)(\d*))?\}/;
/** Characters that an XML file can have. */
export const xmlText = (s: string) => /^[\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]*$/u.test(s);

/** If a pattern follows the rules of XSD. */
export function validXsd(p: string): boolean {
  const s = [...p];
  let i = 0;
  const rest = () => s.slice(i, i + 60).join('');
  /** Behind a backslash: the character that it stands for, or true for a set of them. */
  const escape = (): string | true | undefined => {
    const c = s[i++];
    if (c === 'p' || c === 'P') { const m = CATEGORY.exec(rest()) ?? BLOCK.exec(rest()); if (!m) return undefined; i += m[0].length; return true; }
    return c === undefined ? undefined : 'sSiIcCdDwW'.includes(c) ? true : 'nrt'.includes(c) ? { n: '\n', r: '\r', t: '\t' }[c] : '\\|.?*+(){}-[]^'.includes(c) ? c : undefined;
  };
  const set = (): boolean => {
    if (s[i] === '^') i++;
    for (let first = true; ; first = false) {
      const c = s[i++];
      if (c === undefined || c === '[') return false;
      if (c === ']') return !first;
      if (c === '-' && s[i] === '[' && !first) { i++; return set() && s[i++] === ']'; }
      const from = c === '\\' ? escape() : c;
      if (from === undefined) return false;
      if (from === true || s[i] !== '-' || s[i + 1] === ']' || s[i + 1] === '[') continue;
      i++;
      const d = s[i++], to = d === '\\' ? escape() : d;
      if (typeof to !== 'string' || to.codePointAt(0)! < from.codePointAt(0)!) return false;
    }
  };
  const all = (): boolean => {
    while (i < s.length && s[i] !== ')') {
      const c = s[i++];
      if (c === '|') continue;
      if ('?*+{}]'.includes(c)) return false;
      if (c === '(') { if (!all() || s[i++] !== ')') return false; } else if (c === '[' ? !set() : c === '\\' && escape() === undefined) return false;
      if (s[i] !== undefined && '?*+'.includes(s[i])) i++;
      else if (s[i] === '{') { const m = TIMES.exec(rest()); if (!m || (m[3] && Number(m[3]) < Number(m[1]))) return false; i += m[0].length; }
    }
    return true;
  };
  return xmlText(p) && all() && i === s.length;
}

/** The sets that have a name. Those of JSON Schema are written out, because the same sign is another set in XSD. */
const SETS: Record<string, string> = { d: '0-9', w: 'A-Za-z0-9_', s: '\\s\\p{Z}\uFEFF' };
const literal = (c: string, special: string) => c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : special.includes(c) ? `\\${c}` : c;

/** The pattern for XSD. Nothing if it is not certain that it means the same. */
export function toXsd(pattern: string, language: Language): Written | undefined {
  // A sign that needs no backslash, but has one, is not allowed in XSD, although many programs accept it.
  const own = pattern.replace(/\\([^])/g, (all, c: string) => '$/"\'@#%&,:;<=>_`~! '.includes(c) ? c : all);
  // Not known, but only possible in XSD.
  if (language === 'xsd' || (!language && !valid(pattern))) return validXsd(own) ? { text: own, differs: false } : undefined;
  if (!valid(pattern)) return undefined;
  const s = [...inner(pattern) ?? pattern], sure = language === 'json';
  let out = '', differs = false, i = 0;
  const rest = () => s.slice(i, i + 60).join('');
  const escape = (): { char: string } | { set: string; not: boolean } | undefined => {
    const c = s[i++];
    if ('dDwWsS'.includes(c)) { const k = c.toLowerCase(), not = c !== k; if (sure) return { set: SETS[k], not }; differs = true; return { set: `\\${c}`, not: false }; }
    if (c === 'p' || c === 'P') { const m = CATEGORY.exec(rest()); if (!m) return undefined; i += m[0].length; return { set: `\\${c}${m[0]}`, not: false }; }
    if ('nrt'.includes(c)) return { char: { n: '\n', r: '\r', t: '\t' }[c]! };
    const code = c === 'x' || c === 'u' ? /^(?:\{([0-9a-f]+)\}|([0-9a-f]{4}))/i.exec(c === 'x' ? `00${rest()}` : rest()) : undefined;
    if (code) { i += code[0].length - (c === 'x' ? 2 : 0); const char = String.fromCodePoint(parseInt(code[1] ?? code[2], 16)); return xmlText(char) ? { char } : undefined; }
    return /[A-Za-z0-9]/.test(c) ? undefined : { char: c };
  };
  while (i < s.length) {
    const c = s[i++];
    if (c === '\\') {
      const e = escape();
      if (!e) return undefined;
      out += 'char' in e ? literal(e.char, '.\\?*+{}()[]|^') : sure && !e.set.startsWith('\\p') && !e.set.startsWith('\\P') ? `[${e.not ? '^' : ''}${e.set}]` : e.set;
    } else if (c === '[') {
      const any = /^(\\s\\S|\\S\\s|\\d\\D|\\D\\d|\\w\\W|\\W\\w)\]/.exec(rest());
      if (any) { out += '[\\s\\S]'; i += any[0].length; continue; }
      let inside = '';
      const not = s[i] === '^' ? (i++, '^') : '', atom = () => { const x = s[i++]; return x === '\\' ? escape() : { char: x }; };
      while (s[i] !== ']') {
        const a = atom();
        if (!a || ('not' in a && a.not)) return undefined;
        inside += 'char' in a ? literal(a.char, '\\[]-^') : a.set;
        if ('char' in a && s[i] === '-' && s[i + 1] !== ']') { i++; const b = atom(); if (!b || !('char' in b)) return undefined; inside += `-${literal(b.char, '\\[]-^')}`; }
      }
      i++;
      if (!inside) return undefined;
      out += `[${not}${inside}]`;
    } else if (c === '(') {
      out += c;
      if (s[i] === '?') { if (s[i + 1] !== ':') return undefined; i += 2; }
    } else if ('*+?'.includes(c) || c === '{') {
      if (c === '{') { i--; const m = TIMES.exec(rest())!; out += m[0]; i += m[0].length; } else out += c;
      // How much is taken first makes no difference for a whole value.
      if (s[i] === '?') i++;
    } else if (c === '.') { if (sure) out += '[^\\n\\r\u2028\u2029]'; else { differs = true; out += c; } }
    else if (c === '^' || c === '$') return undefined;
    else out += c === '|' || c === ')' ? c : literal(c, '');
  }
  return validXsd(out) ? { text: out, differs } : undefined;
}
