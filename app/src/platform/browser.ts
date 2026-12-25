import { sameBytes as same } from '../domain/convert/bytes';
import type { Content, ProjectFile } from '../domain/project';
import { convert } from './convert';
import { readFile, schemaFile, wanted, wantedFolder, type Platform, type ProjectFolder, type Written } from './platform';

type Handle = FileSystemDirectoryHandle & { requestPermission?: (o: { mode: 'read' | 'readwrite' }) => Promise<PermissionState> };
const picker = (window as unknown as { showDirectoryPicker?: (o: { id: string; mode: 'read' }) => Promise<Handle> }).showDirectoryPicker;

function folder(handle: Handle): ProjectFolder {
  const read = async (from: FileSystemDirectoryHandle, base = ''): Promise<ProjectFile[]> => {
    const found: Promise<ProjectFile[]>[] = [];
    for await (const [name, entry] of from.entries()) {
      const path = base + name;
      if (entry.kind === 'directory') { if (wantedFolder(name)) found.push(read(entry as FileSystemDirectoryHandle, `${path}/`)); }
      else if (wanted(path)) found.push((entry as FileSystemFileHandle).getFile().then(async f => [await readFile(path, f)]));
    }
    return (await Promise.all(found)).flat();
  };
  return { name: handle.name, origin: 'folder', read: () => read(handle), bytes: path => bytes(handle, path), write: (path, content, expected) => write(handle, path, content, expected) };
}

const missing = (e: unknown) => { if (['NotFoundError', 'TypeMismatchError'].includes((e as Error).name)) return undefined; throw e; };
async function bytes(root: Handle, path: string): Promise<Uint8Array | undefined> {
  const steps = path.split('/'), name = steps.pop()!;
  let dir: FileSystemDirectoryHandle | undefined = root;
  for (const s of steps) dir = await dir?.getDirectoryHandle(s).catch(missing);
  const file = await dir?.getFileHandle(name).catch(missing);
  return file && new Uint8Array(await (await file.getFile()).arrayBuffer());
}
async function write(root: Handle, path: string, content: Content, expected?: string): Promise<Written> {
  if (root.requestPermission && await root.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('the browser was not allowed to change files in this folder');
  const steps = path.split('/'), name = steps.pop()!, missing = (e: unknown) => { if ((e as Error).name === 'NotFoundError') return undefined; throw e; };
  let dir: FileSystemDirectoryHandle = root;
  // Only a new file can be in a folder that is not there yet.
  for (const s of steps) dir = await dir.getDirectoryHandle(s, { create: expected === undefined });
  const there = await dir.getFileHandle(name).catch(missing), bytes = there && new Uint8Array(await (await there.getFile()).arrayBuffer());
  // Bytes are compared, not text, so that nothing that reading changed or left out gets lost. Only a mark at the start is kept apart.
  const marked = bytes?.[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF, found = marked ? bytes!.subarray(3) : bytes, encode = (t: string) => new TextEncoder().encode(t);
  if (found ? expected === undefined || !same(found, encode(expected)) : expected !== undefined) return { done: false, found: found && new TextDecoder().decode(found) };
  const out = await (there ?? await dir.getFileHandle(name, { create: true })).createWritable();
  // The file is replaced only when it is closed, so a failure before that leaves the old one.
  try { await out.write(typeof content === 'string' ? `${marked ? '\uFEFF' : ''}${content}` : content as Uint8Array<ArrayBuffer>); } catch (e) { await out.abort(); throw e; }
  await out.close();
  return { done: true };
}

// The browser can keep a folder handle between sessions, but only in IndexedDB.
function store<T>(mode: IDBTransactionMode, use: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('btg-data-mapper', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('handles');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result, request = use(db.transaction('handles', mode).objectStore('handles'));
      request.onsuccess = () => { resolve(request.result); db.close(); };
      request.onerror = () => { reject(request.error); db.close(); };
    };
  });
}

const cancelled = (e: unknown) => { if ((e as Error).name === 'AbortError') return undefined; throw e; };

export const browser: Platform = {
  ...picker && {
    async openFolder() {
      const handle = await picker.call(window, { id: 'project', mode: 'read' }).catch(cancelled);
      if (!handle) return undefined;
      // Without this, the folder has to be chosen again next time. That is no reason to stop.
      await store('readwrite', s => s.put(handle, 'last')).catch(() => undefined);
      return folder(handle);
    },
  },

  importFolder: () => new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', webkitdirectory: true, multiple: true });
    input.addEventListener('cancel', () => resolve(undefined));
    input.addEventListener('change', () => {
      const files = [...input.files ?? []];
      if (!files.length) return resolve(undefined);
      // The first step of the path is the chosen folder itself.
      const inside = (f: File) => f.webkitRelativePath.split('/').slice(1).join('/');
      resolve({
        name: files[0].webkitRelativePath.split('/')[0],
        origin: 'import',
        bytes: async path => { const f = files.find(f => inside(f) === path); return f && new Uint8Array(await f.arrayBuffer()); },
        read: () => Promise.all(files.filter(f => wanted(inside(f))).map(f => readFile(inside(f), f))),
      });
    });
    input.click();
  }),

  chooseSchemas: folder => new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, webkitdirectory: folder, ...!folder && { accept: '.json,.yaml,.yml,.xsd' } });
    input.addEventListener('cancel', () => resolve(undefined));
    input.addEventListener('change', () => {
      const files = [...input.files ?? []].map(f => ({ path: folder ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name, loose: !folder, size: f.size, bytes: async () => new Uint8Array(await f.arrayBuffer()) }));
      resolve(files.length ? folder ? files.filter(f => schemaFile(f.path)) : files : undefined);
    });
    input.click();
  }),

  download(name, content) {
    const url = URL.createObjectURL(new Blob([content as string | Uint8Array<ArrayBuffer>])), link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    // The browser needs the address until it has started.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },

  convert,

  async openExamples() {
    const { examples } = await import('./examples');
    return { name: 'Examples', origin: 'examples', read: async () => examples, bytes: async path => { const f = examples.find(e => e.path === path); return f && new TextEncoder().encode(f.text); } };
  },

  async lastFolder() {
    if (!picker) return undefined;
    const handle = await store<Handle | undefined>('readonly', s => s.get('last')).catch(() => undefined);
    return handle && { name: handle.name, open: async () => (await handle.requestPermission?.({ mode: 'read' })) === 'granted' ? folder(handle) : undefined };
  },
};
