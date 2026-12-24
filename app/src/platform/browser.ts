import type { ProjectFile } from '../domain/project';
import { readFile, wanted, wantedFolder, type Platform, type ProjectFolder } from './platform';

type Handle = FileSystemDirectoryHandle & { requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState> };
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
  return { name: handle.name, origin: 'folder', read: () => read(handle) };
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
        read: () => Promise.all(files.filter(f => wanted(inside(f))).map(f => readFile(inside(f), f))),
      });
    });
    input.click();
  }),

  async openExamples() {
    const { examples } = await import('./examples');
    return { name: 'Examples', origin: 'examples', read: async () => examples };
  },

  async lastFolder() {
    if (!picker) return undefined;
    const handle = await store<Handle | undefined>('readonly', s => s.get('last')).catch(() => undefined);
    return handle && { name: handle.name, open: async () => (await handle.requestPermission?.({ mode: 'read' })) === 'granted' ? folder(handle) : undefined };
  },
};
