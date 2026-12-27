// Small changes in a text, whatever its format is: each of them replaces one part, and everything else is copied as it is.

export interface Edit { from: number; to: number; text: string }
/** The edits in the order of the text. Nothing if two of them overlap. */
export function ordered(edits: Edit[]): Edit[] | undefined { const all = edits.toSorted((a, b) => a.from - b.from || a.to - b.to); return all.some((e, i) => i && e.from < all[i - 1].to) ? undefined : all; }
/** The text with the changes, which have to be in order. */
export function applied(text: string, edits: Edit[]): string { let out = '', last = 0; for (const e of edits) { out += text.slice(last, e.from) + e.text; last = e.to; } return out + text.slice(last); }

/** Outside of the planned places, both texts are letter for letter the same. */
export function untouched(before: string, after: string, edits: Edit[]): boolean {
  let old = 0, now = 0;
  for (const e of edits.toSorted((a, b) => a.from - b.from || a.to - b.to)) {
    if (e.from < old || before.slice(old, e.from) !== after.slice(now, now + e.from - old) || !after.startsWith(e.text, now + e.from - old)) return false;
    now += e.from - old + e.text.length; old = e.to;
  }
  return before.slice(old) === after.slice(now);
}

/** The lines that are different, for a person to look at. */
export interface Hunk { line: number; old: string[]; now: string[] }
export function hunks(text: string, { text: next, edits }: { text: string; /** Missing if it was made in several steps. */ edits?: Edit[] }): Hunk[] {
  if (!edits) return compared(text, next);
  const out: Hunk[] = [], starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineOf = (offset: number) => { let a = 0, b = starts.length - 1; while (a < b) { const m = Math.ceil((a + b) / 2); if (starts[m] <= offset) a = m; else b = m - 1; } return a; };
  const groups: { from: number; to: number; grown: number; before: number }[] = [];
  let shift = 0;
  for (const e of edits) {
    const from = lineOf(e.from), to = lineOf(e.to), grown = e.text.length - (e.to - e.from), g = groups.at(-1);
    if (g && from <= g.to) { g.to = Math.max(g.to, to); g.grown += grown; } else groups.push({ from, to, grown, before: shift });
    shift += grown;
  }
  for (const g of groups) {
    const a = starts[g.from], b = g.to + 1 < starts.length ? starts[g.to + 1] - 1 : text.length, split = (t: string) => t.replaceAll('\r', '').split('\n');
    let [old, now] = [split(text.slice(a, b)), split(next.slice(a + g.before, b + g.before + g.grown))], line = g.from + 1;
    while (old.length && now.length && old[0] === now[0]) { old = old.slice(1); now = now.slice(1); line++; }
    while (old.length && now.length && old.at(-1) === now.at(-1)) { old = old.slice(0, -1); now = now.slice(0, -1); }
    out.push({ line, old, now });
  }
  return out;
}
/** The same by looking for the lines that both texts have. */
function compared(a: string, b: string): Hunk[] {
  const [x, y] = [a, b].map(t => t.replaceAll('\r', '').split('\n'));
  let from = 0, end = 0;
  while (from < x.length && from < y.length && x[from] === y[from]) from++;
  while (end < x.length - from && end < y.length - from && x.at(-1 - end) === y.at(-1 - end)) end++;
  const old = x.slice(from, x.length - end), now = y.slice(from, y.length - end), out: Hunk[] = [];
  if (!old.length && !now.length) return [];
  if (old.length * now.length > 4e6) return [{ line: from + 1, old, now }];
  const n = Array.from({ length: old.length + 1 }, () => new Uint32Array(now.length + 1));
  for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) n[i][j] = old[i] === now[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  let open: Hunk | undefined;
  for (let i = 0, j = 0; i < old.length || j < now.length;) {
    if (i < old.length && j < now.length && old[i] === now[j]) { open = undefined; i++; j++; continue; }
    if (!open) out.push(open = { line: from + i + 1, old: [], now: [] });
    if (i < old.length && (j >= now.length || n[i + 1][j] >= n[i][j + 1])) open.old.push(old[i++]); else open.now.push(now[j++]);
  }
  return out;
}
