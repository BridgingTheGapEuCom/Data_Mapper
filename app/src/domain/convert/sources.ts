import { fileName, folderOf, join } from '../project';
import { parse, valueAt, type Parsed } from './read';
import { Blocked, LIMITS, Stop } from './report';
import type { Draft } from './jsonDrafts';

// The files of an import, and what a reference in one of them means. Only the files that the architect has chosen are
// looked at. Nothing is ever requested, and no path leads out of them. All formats use this one resolver.

/** A chosen file. A loose one was chosen without its folder, so only its name is known. */
export interface SourceFile { path: string; loose?: boolean; bytes: Uint8Array }
/** A file that another one refers to. */
export interface Need { reference: string; from: string; found: boolean }
/** A file, or a part of it that has an address of its own. Inside of it, "#" means its start, and its names are its own. */
export interface Area {
  pointer: string;
  /** The address that it says is its own, which can be relative to what is around it. */ id?: string;
  /** Names inside of it, and the places that have them. */ names: Map<string, string[]>;
  /** The names that another area can take over ("$dynamicAnchor"). For "$recursiveAnchor", the name is empty. */ moving: Set<string>;
  draft?: Draft; /** It says that it uses a draft that nobody knows. */ unknown?: Blocked;
}
/** A reference, and where it is: what it means depends on the area around it. */
export interface Reference { reference: string; at: string }
/** "base" is what relative addresses in an area start from. */
type Based = Area & { base: string };
interface Placed { file: SourceFile; parsed: Parsed; areas: Map<string, Based> }
export interface Target { place: string; pointer: string; value: unknown }

/** What the application takes for its own files. An original with such a name would be mistaken for one. */
const OWN = /(^|\/)integration\.json$|\.(udm|bmdl)\.json$/i;
const REMOTE = /^[a-z][a-z\d+.-]*:/i;
const decode = (s: string, reference: string) => { try { return decodeURIComponent(s); } catch { throw new Blocked('bad-reference', `"${reference}" is not a valid reference`); } };
/** An address from the point of view of another one. Both can be on the internet or a path. Nothing is ever opened with it. */
function against(base: string, path: string): string {
  if (REMOTE.test(path) || REMOTE.test(base)) { try { return new URL(path, REMOTE.test(base) ? base : undefined).href; } catch { return path; } }
  return path.startsWith('/') ? path : `${base.startsWith('/') ? '/' : ''}${join(folderOf(base), decode(path, path))}`;
}
const NAMING: Partial<Record<Draft, string>> = { 4: '"id": "#', 6: '"$id": "#', 7: '"$id": "#', 2019: '"$anchor": "', 2020: '"$anchor": "' };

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
  /** The areas that have an address, also in chosen files that are not used yet. */
  private readonly addresses = new Map<string, { file: SourceFile; pointer: string }[]>();
  private readonly read = new Map<SourceFile, Promise<Parsed>>();

  constructor(private readonly files: SourceFile[], readonly main: string) {
    checkFiles(files.map(f => ({ path: f.path, size: f.bytes.length })));
  }

  private parse(f: SourceFile) { const there = this.read.get(f) ?? parse(f.path, f.bytes); this.read.set(f, there); return there; }

  /** Reads the main file and everything that it leads to. */
  async open(adapter: { references: (value: unknown) => Reference[]; areas: (value: unknown) => Area[] }) {
    const file = this.files.find(f => f.path === this.main);
    if (!file) throw new Stop('no-file', 'Choose the main file');
    const known = new Set<SourceFile>();
    const index = (place: string, file: SourceFile, parsed: Parsed) => {
      const areas = new Map<string, Based>();
      // What is around an area comes before it.
      for (const a of adapter.areas(parsed.value)) {
        const base = a.pointer ? areaAt(areas, a.pointer.slice(0, a.pointer.lastIndexOf('/'))).base : place, id = a.id && against(base, a.id);
        // A file with a relative address is still found where it is.
        areas.set(a.pointer, { ...a, base: id && (a.pointer || REMOTE.test(id) || id.startsWith('/')) ? id : base });
        // Without its place, only a complete address is certain.
        if (id && (REMOTE.test(id) || id.startsWith('/') || (a.pointer && this.placed.get(place)?.file === file)) && !this.addresses.get(id)?.some(x => x.file === file && x.pointer === a.pointer)) this.addresses.set(id, [...this.addresses.get(id) ?? [], { file, pointer: a.pointer }]);
      }
      return areas;
    };
    const add = async (place: string, file: SourceFile) => {
      const placed: Placed = { file, parsed: await this.parse(file), areas: new Map() };
      this.placed.set(place, placed); known.add(file);
      placed.areas = index(place, file, placed.parsed);
    };
    await add(this.main, file);
    // A map also visits what is added on the way. A file that is there already is not read again, so circles end.
    for (const [from, { parsed }] of this.placed) {
      const seen = new Set<string>();
      for (const { reference, at } of adapter.references(parsed.value)) {
        const path = reference.split('#')[0], area = this.areaOf(from, at), key = `${area.pointer} ${path}`;
        if (!path || seen.has(key)) continue;
        seen.add(key);
        // Only for a complete address it matters which addresses the other files say that they have.
        if (REMOTE.test(path) || /^\//.test(path) || REMOTE.test(area.base)) for (const f of this.files) if (!known.has(f)) { known.add(f); await this.parse(f).then(p => index(f.path, f, p), () => undefined); }
        const need = (found: boolean) => this.needs.set(`${from} ${path}`, { reference: path, from, found: found && this.needs.get(`${from} ${path}`)?.found !== false });
        let to: ReturnType<Sources['find']>;
        try { to = this.find(from, at, path); } catch (e) { if (!(e instanceof Blocked)) throw e; need(false); continue; }
        const { place } = to;
        if (place === from) continue;
        const there = this.placed.get(place)?.file ?? to.file ?? this.fileAt(place);
        need(Boolean(there));
        if (!there || this.placed.has(place)) continue;
        try { await add(place, there); } catch (e) { if (!(e instanceof Blocked)) throw e; this.broken.set(place, e); }
      }
    }
  }
  private fileAt(place: string) { return this.files.find(f => !f.loose && f.path === place) ?? this.files.find(f => f.loose && (f.path === place || (f.path === fileName(place) && ![...this.placed.values()].some(p => p.file === f)))); }
  areaOf(place: string, pointer: string): Based { return areaAt(this.placed.get(place)!.areas, pointer); }

  /** The file, and the start in it, that the part of a reference before "#" means. */
  private find(from: string, at: string, path: string): { place: string; pointer: string; file?: SourceFile } {
    const own = this.areaOf(from, at);
    if (!path) return { place: from, pointer: own.pointer };
    if (/^file:/i.test(path) || /^[a-z]:[\\/]/i.test(path) || path.includes('\\')) throw new Blocked('unsafe-reference', `"${path}" is an address on one computer. Only the chosen files are looked at.`);
    const uri = against(own.base, path), all = this.addresses.get(uri) ?? [], remote = REMOTE.test(uri);
    const known = all.map(({ file, pointer }) => ({ file, pointer, place: [...this.placed].find(([, p]) => p.file === file)?.[0] ?? file.path }));
    if (known.length === 1) return known[0];
    // A file is looked for beside the one that refers to it, whatever addresses they have. A part of a file is not beside anything.
    if (!REMOTE.test(path) && !path.startsWith('/') && (!own.pointer || !remote)) {
      const place = this.placeOf(own.pointer ? own.base : from, path);
      if (!known.length || known.some(k => k.place === place)) return { place, pointer: '' };
    }
    if (known.length) throw new Blocked('not-fetched', `There is more than one "${uri}" in the files, so it is not certain which one is meant`);
    if (!remote) throw new Blocked('unsafe-reference', `"${path}" is an address on one computer. Only the chosen files are looked at.`);
    throw new Blocked('not-fetched', `${uri === path ? `"${path}"` : `"${path}" means "${uri}" here. This`} is an address on the internet, and nothing is downloaded. Add the file that has this address.`);
  }
  private placeOf(from: string, path: string): string {
    const place = join(folderOf(from), decode(path, path));
    // Without their folder, files can be anywhere beside each other. A chosen folder has an end.
    if (place.startsWith('../') && !this.files.some(f => f.loose)) throw new Blocked('unsafe-reference', `"${path}" leads out of the chosen folder. Choose the folder that contains both files.`);
    return place;
  }

  /** What a reference means. "at" is where it is. However it is written, the same thing has the same place and pointer. */
  target(from: string, at: string, reference: string): Target {
    const [path, ...rest] = reference.split('#'), { place, pointer: start } = this.find(from, at, path), file = this.placed.get(place), part = decode(rest.join('#'), reference);
    if (this.broken.has(place)) throw new Blocked('missing-file', `"${path}" cannot be used. ${this.broken.get(place)!.message}`);
    if (!file) throw new Blocked('missing-file', `"${path}" is not among the chosen files. Add it.`);
    let pointer = start + part;
    if (part && !part.startsWith('/')) {
      const area = file.areas.get(start)!, all = area.names.get(part) ?? [];
      if (all.length > 1) throw new Blocked('same-name', `"${reference}" is not certain: ${all.length} things have the name "${part}"`);
      if (!all.length) throw new Blocked('missing-definition', `"${reference}" leads to nothing. Nothing has the name "${part}"${start ? ' in this part of the file, which has an address of its own' : ''}.${area.draft && NAMING[area.draft] ? ` Here, a name is written as ${NAMING[area.draft]}${part}".` : ''}`);
      pointer = all[0];
    }
    const value = valueAt(file.parsed.value, pointer);
    if (value === undefined) throw new Blocked('missing-definition', `"${reference}" leads to nothing${start && valueAt(file.parsed.value, part) !== undefined ? `. It is in a part of the file with an address of its own ("${file.areas.get(start)!.id}"), so it does not start at the start of the file` : ''}`);
    return { place, pointer, value };
  }

  /** What a reference means that depends on the way to it. It is certain if only one place has the name. */
  moving(from: string, at: string, reference: string): Target {
    const t = this.target(from, at, reference), name = decodeURIComponent(reference.split('#').slice(1).join('#')), count = [...this.placed.values()].flatMap(p => [...p.areas.values()]).filter(a => a.moving.has(name)).length;
    if (!name.startsWith('/') && this.areaOf(t.place, t.pointer).moving.has(name) && count > 1) throw new Blocked('dynamic', `"${reference}" means something else depending on where it is used: ${count} parts of the files define it. UDM has one meaning for each definition.`);
    return t;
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

/** The innermost area around a place. */
function areaAt(areas: Map<string, Based>, pointer: string): Based {
  if (areas.size > 1) for (let p = pointer; p; p = p.slice(0, p.lastIndexOf('/'))) { const a = areas.get(p); if (a) return a; }
  return areas.get('')!;
}
