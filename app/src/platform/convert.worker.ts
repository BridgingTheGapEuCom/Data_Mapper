import { exportFile, importSchema, type ExportRequest, type ImportRequest } from '../domain/convert/convert';
import { originalFacts } from '../domain/convert/onlyOriginal';
import { readAgain, type RereadRequest } from '../domain/convert/reread';
import { updateOriginal, type UpdateRequest } from '../domain/convert/update';

// Conversions run here, so that the window can be used while a large file is read, and so that they can be stopped.
export type Request = { import: ImportRequest } | { export: ExportRequest } | { update: UpdateRequest } | { again: RereadRequest } | { facts: UpdateRequest };
addEventListener('message', async (e: MessageEvent<Request>) => {
  // A thrown error reaches the page only from the event itself, so it is sent like an answer.
  try { postMessage({ answer: 'import' in e.data ? await importSchema(e.data.import) : 'facts' in e.data ? await originalFacts(e.data.facts) : 'again' in e.data ? await readAgain(e.data.again) : 'update' in e.data ? await updateOriginal(e.data.update) : await exportFile(e.data.export) }); } catch (x) { postMessage({ failed: (x as Error).message }); }
});
