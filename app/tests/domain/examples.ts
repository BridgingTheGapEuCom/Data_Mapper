import fs from 'node:fs';
import path from 'node:path';
import listed from '../../../mapping_rules_format/example-files.json' with { type: 'json' };
import { openProject, type ProjectFile } from '../../src/domain/project';

export const root = path.resolve(import.meta.dirname, '../../../mapping_rules_format');

/** Only the examples of this project. Somebody can have more files in the same folders, and the tests must not depend on them. */
export const exampleFiles = (): ProjectFile[] => listed.map(f => ({ path: f, text: fs.readFileSync(path.join(root, f), 'utf8') }));

/** Any change to a canonical document while it is only being shown makes the test fail. */
export function frozenExamples() {
  const project = openProject(exampleFiles());
  const freeze = (x: unknown): void => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } };
  for (const f of project.files.keys()) if (f.endsWith('.json')) freeze(project.source.parse(f));
  return project;
}

export const unitAt = (project: ReturnType<typeof frozenExamples>, folder: string) => project.units.find(u => u.folder === folder)!;
