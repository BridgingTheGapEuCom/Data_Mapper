import { fileName, folderOf, join } from '../project';
import { parse, valueAt, type Parsed } from './read';
import { Blocked, LIMITS, Stop } from './report';

// The files of an import, and what a reference in one of them means. Only the files that the architect has chosen are
// looked at. Nothing is ever requested, and no path leads out of them.

/** A chosen file. A loose one was chosen without its folder, so only its name is known. */
export interface SourceFile { path: string; loose?: boolean; bytes: Uint8Array }
/** A file that another one refers to. */
export interface Need { reference: string; from: string; found: boolean }
interface Placed { file: SourceFile; parsed: Parsed }
export interface Target { place: string; pointer: string; value: unknown }

/** What the application takes for its own files. An original with such a name would be mistaken for one. */
const OWN = /(^|\/)integration\.json$|\.(udm|bmdl)\.json$/i;
const REMOTE = /^[a-z][a-z\d+.-]*:/i;

export function checkFiles(files: { path: string; size: number }[]) {
  const mb = (n: number) => `${Math.ceil(n / 1e6)} MB`, large = files.find(f => f.size > LIMITS.file);
  if (files.length > LIMITS.files) throw new Stop('too-many-files', `These are ${files.length} files. An import can have up to ${LIMITS.files}. Choose the ones that belong together.`);
  if (large) throw new Stop('too-large', `${large.path} has ${mb(large.size)}. A file can have up to ${mb(LIMITS.file)}.`);
  if (files.reduce((n, f) => n + f.size, 0) > LIMITS.all) throw new Stop('too-large', `The files have more than ${mb(LIMITS.all)} together`);
}

export class Sources {
  /** The files that are used, by their place relative to the main one. */
  readonly placed = new Map<string, Placed>();
  readonly needs = new Map<string, Need>();
  /** Files that cannot be read. It matters only to what refers to them. */
  private readonly broken = new Map<string, Blocked>();
  private readonly addresses = new Map<string, string[]>();

  constructor(private readonly files: SourceFile[], readonly main: string) {
    checkFiles(files.map(f => ({ path: f.path, size: f.bytes.length })));
  }

  /** Reads the main file and everything that it leads to. */
  async open(adapter: { references: (value: unknown) => string[]; address: (value: unknown) => string | undefined }) {
    const file = this.files.find(f => f.path === this.main);
    if (!file) throw new Stop('no-file', 'Choose the main file');
    this.placed.set(this.main, { file, parsed: await parse(file.path, file.bytes) });
    let known = false;
    // A map also visits what is added on the way. A file that is there already is not read again, so circles end.
    for (const [from, { parsed }] of this.placed) for (const reference of new Set(adapter.references(parsed.value).map(r => r.split('#')[0]))) {
      if (!reference) continue;
      if (REMOTE.test(reference) && !known) {
        // Only now it matters which addresses the files say that they have.
        known = true;
        for (const f of this.files) {
          const address = await parse(f.path, f.bytes).then(p => adapter.address(p.value)?.replace(/#$/, ''), () => undefined);
          if (address) this.addresses.set(address, [...this.addresses.get(address) ?? [], f.path]);
        }
      }
      let place: string;
      try { place = this.placeOf(from, reference); } catch { this.needs.set(`${from} ${reference}`, { reference, from, found: false }); continue; }
      const there = this.placed.get(place)?.file ?? this.files.find(f => !f.loose && f.path === place) ?? this.files.find(f => f.loose && (f.path === place || (f.path === fileName(place) && ![...this.placed.values()].some(p => p.file === f))));
      this.needs.set(`${from} ${reference}`, { reference, from, found: Boolean(there) });
      if (!there || this.placed.has(place)) continue;
      try { this.placed.set(place, { file: there, parsed: await parse(there.path, there.bytes) }); } catch (e) { if (!(e instanceof Blocked)) throw e; this.broken.set(place, e); }
    }
  }

  private placeOf(from: string, reference: string): string {
    if (/^file:/i.test(reference) || /^[a-z]:[\\/]/i.test(reference) || /^[\\/]/.test(reference) || reference.includes('\\')) throw new Blocked('unsafe-reference', `"${reference}" is an address on one computer. Only the chosen files are looked at.`);
    if (REMOTE.test(reference)) {
      const all = this.addresses.get(reference) ?? [];
      if (all.length === 1) return all[0];
      throw new Blocked('not-fetched', all.length ? `Several of the files say that they are "${reference}"` : `"${reference}" is an address on the internet, and nothing is downloaded. Add the file that has this address.`);
    }
    let path: string;
    try { path = decodeURIComponent(reference); } catch { throw new Blocked('bad-reference', `"${reference}" is not a valid reference`); }
    const place = join(folderOf(from), path);
    // Without their folder, files can be anywhere beside each other. A chosen folder has an end.
    if (place.startsWith('../') && !this.files.some(f => f.loose)) throw new Blocked('unsafe-reference', `"${reference}" leads out of the chosen folder. Choose the folder that contains both files.`);
    return place;
  }

  /** What a reference means. */
  target(from: string, reference: string): Target {
    const [path, ...rest] = reference.split('#'), place = path ? this.placeOf(from, path) : from, at = this.placed.get(place);
    let pointer: string;
    try { pointer = decodeURIComponent(rest.join('#')); } catch { throw new Blocked('bad-reference', `"${reference}" is not a valid reference`); }
    if (this.broken.has(place)) throw new Blocked('missing-file', `"${path}" cannot be used. ${this.broken.get(place)!.message}`);
    if (!at) throw new Blocked('missing-file', `"${path}" is not among the chosen files. Add it.`);
    if (pointer && !pointer.startsWith('/')) throw new Blocked('bad-reference', `"${reference}" uses a name inside the file. Such references are not supported yet.`);
    const value = valueAt(at.parsed.value, pointer);
    if (value === undefined) throw new Blocked('missing-definition', `"${reference}" leads to nothing`);
    return { place, pointer, value };
  }

  /** The used files as they are stored: with their places relative to each other, and no path that leads out. The main one is first. */
  originals(): { path: string; file: string }[] {
    const all = [...this.placed], up = Math.max(...all.map(([p]) => p.split('/').filter(s => s === '..').length));
    const moved = all.map(([p, { file }]) => ({ path: join(Array(up).fill('main').join('/'), p), file: file.path }));
    const first = moved.map(m => m.path.split('/').slice(0, -1)).reduce((a, b) => a.slice(0, a.findIndex((s, i) => s !== b[i]) < 0 ? a.length : a.findIndex((s, i) => s !== b[i])));
    const paths = moved.map(m => ({ ...m, path: m.path.split('/').slice(first.length).join('/') }));
    const own = paths.find(m => OWN.test(m.path)), twice = paths.find((m, i) => paths.findIndex(x => x.path.toLowerCase() === m.path.toLowerCase()) < i);
    if (own) throw new Stop('own-name', `"${fileName(own.path)}" is the name of a file of this application. An original cannot be kept with this name.`);
    if (twice) throw new Stop('same-name', `Two of the files would be kept as "${twice.path}"`);
    return paths;
  }
  unused() { const used = new Set([...this.placed.values()].map(p => p.file)); return this.files.filter(f => !used.has(f)).map(f => f.path); }
}
