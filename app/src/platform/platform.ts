import type { ProjectFile } from '../domain/project';

// Everything that depends on where the application runs. The browser implements it now; a desktop version can implement
// the same with native file access. The rest of the application never touches files directly.

/** What was in the file instead of the expected text. No text means that the file is gone. */
export type Written = { done: true } | { done: false; found?: string };

/** A project folder. */
export interface ProjectFolder {
  name: string;
  /** Where it comes from, for the user. */
  origin: 'folder' | 'import' | 'examples';
  /** Reads the files again each time, so the project can be reloaded. */
  read(): Promise<ProjectFile[]>;
  /** Writes only if the file still has the expected text (no text: only if it does not exist). Not there when files cannot be changed. */
  write?(path: string, text: string, expected?: string): Promise<Written>;
}

export interface Platform {
  /** Not there when the platform cannot open folders. Nothing is returned when the user cancels. */
  openFolder?: () => Promise<ProjectFolder | undefined>;
  /** A copy that can only be read, for platforms without folder access. */
  importFolder: () => Promise<ProjectFolder | undefined>;
  openExamples: () => Promise<ProjectFolder>;
  /** The folder of the last session, if the platform remembers it. Opening it may ask for permission. */
  lastFolder: () => Promise<{ name: string; open: () => Promise<ProjectFolder | undefined> } | undefined>;
}

const LARGE = 5_000_000;
const skipped = (name: string) => name.startsWith('.') || name === 'node_modules';

/** Only the kinds of files that the application shows. */
export const wanted = (path: string) => /\.(json|xml)$/i.test(path) && !path.split('/').some(skipped);
export const wantedFolder = (name: string) => !skipped(name);
export const readFile = async (path: string, file: File): Promise<ProjectFile> => ({ path, ...file.size <= LARGE && { text: await file.text() } });
