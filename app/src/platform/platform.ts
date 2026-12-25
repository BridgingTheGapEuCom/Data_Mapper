import { readable } from '../domain/convert/bytes';
import { LARGE, LARGE_SCHEMA, type Content, type ProjectFile } from '../domain/project';
import type { convert } from './convert';

// Everything that depends on where the application runs. The browser implements it now; a desktop version can implement
// the same with native file access. The rest of the application never touches files directly.

/** What was in the file instead of the expected text. No text means that the file is gone. */
export type Written = { done: true } | { done: false; found?: string };

/** A file that the user has chosen for an import. A loose one came without its folder. It is read only when it is needed. */
export interface Chosen { path: string; loose: boolean; size: number; bytes: () => Promise<Uint8Array> }

/** A project folder. */
export interface ProjectFolder {
  name: string;
  /** Where it comes from, for the user. */
  origin: 'folder' | 'import' | 'examples';
  /** Reads the files again each time, so the project can be reloaded. */
  read(): Promise<ProjectFile[]>;
  /** A file exactly as it is, whatever its size. Nothing if it is not there. The text of a file does not say how it was written. */
  bytes(path: string): Promise<Uint8Array | undefined>;
  /** Writes only if the file still has the expected text (no text: only if it does not exist). Bytes are written as they are. Not there when files cannot be changed. */
  write?(path: string, content: Content, expected?: string): Promise<Written>;
}

export interface Platform {
  /** Not there when the platform cannot open folders. Nothing is returned when the user cancels. */
  openFolder?: () => Promise<ProjectFolder | undefined>;
  /** A copy that can only be read, for platforms without folder access. */
  importFolder: () => Promise<ProjectFolder | undefined>;
  /** Schema files from anywhere, or all of a folder. Nothing is returned when the user cancels. */
  chooseSchemas: (folder: boolean) => Promise<Chosen[] | undefined>;
  /** Gives a file to the user, outside of the project. */
  download: (name: string, content: Content) => void;
  /** Conversions in the background. */
  convert: typeof convert;
  openExamples: () => Promise<ProjectFolder>;
  /** The folder of the last session, if the platform remembers it. Opening it may ask for permission. */
  lastFolder: () => Promise<{ name: string; open: () => Promise<ProjectFolder | undefined> } | undefined>;
}

const skipped = (name: string) => name.startsWith('.') || name === 'node_modules';

/** Only the kinds of files that the application shows. */
export const wanted = (path: string) => /\.(json|xml|xsd|ya?ml)$/i.test(path) && !path.split('/').some(skipped);
export const wantedFolder = (name: string) => !skipped(name);
/** Files that a schema can be imported from. */
export const schemaFile = (path: string) => /\.(json|ya?ml|xsd)$/i.test(path) && !path.split('/').some(skipped);
export const readFile = async (path: string, file: File): Promise<ProjectFile> => ({
  path,
  // Only a file that is never written back is read in the encoding that it names.
  ...file.size <= (/\.(udm|source)\.json$/.test(path) ? LARGE_SCHEMA : LARGE) && { text: /\.json$/i.test(path) ? await file.text() : readable(new Uint8Array(await file.arrayBuffer())) },
});
