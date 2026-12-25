import { exportFile, importSchema, type ExportRequest, type ImportRequest } from '../domain/convert/convert';
import { updateOriginal, type UpdateRequest } from '../domain/convert/update';

// Conversions run here, so that the window can be used while a large file is read, and so that they can be stopped.
export type Request = { import: ImportRequest } | { export: ExportRequest } | { update: UpdateRequest };
addEventListener('message', async (e: MessageEvent<Request>) => {
  // A thrown error reaches the page only from the event itself, so it is sent like an answer.
  try { postMessage({ answer: 'import' in e.data ? await importSchema(e.data.import) : 'update' in e.data ? await updateOriginal(e.data.update) : await exportFile(e.data.export) }); } catch (x) { postMessage({ failed: (x as Error).message }); }
});
