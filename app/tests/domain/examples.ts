import fs from 'node:fs';
import path from 'node:path';
import { openProject, type ProjectFile } from '../../src/domain/project';

export const root = path.resolve(import.meta.dirname, '../../../mapping_rules_format');

export function exampleFiles(): ProjectFile[] {
  return fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(f => /\.(json|xml)$/.test(f))
    .map(f => ({ path: f.split(path.sep).join('/'), text: fs.readFileSync(path.join(root, f), 'utf8') }));
}

/** Any change to a canonical document while it is only being shown makes the test fail. */
export function frozenExamples() {
  const project = openProject(exampleFiles());
  const freeze = (x: unknown): void => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } };
  for (const f of project.files.keys()) if (f.endsWith('.json')) freeze(project.source.parse(f));
  return project;
}

export const unitAt = (project: ReturnType<typeof frozenExamples>, folder: string) => project.units.find(u => u.folder === folder)!;
