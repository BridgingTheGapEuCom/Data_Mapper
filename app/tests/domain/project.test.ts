import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { checkUnit, openProject } from '../../src/domain/project';
import { exampleFiles, frozenExamples, root, unitAt } from './examples';

describe('project', () => {
  const project = frozenExamples();

  test('finds integrations, mappings without one, schemas and payloads', () => {
    expect(project.units.map(u => [u.folder, u.integration?.doc.id, u.mappingFiles.length])).toEqual([
      ['bmdl-draft/customer-integration', 'int_crm_customer', 2],
      ['bmdl-draft/invoice-integration', 'int_eshop_invoice', 2],
      ['bmdl-draft', undefined, 1],
      ['bmdl-draft/order-to-invoice', undefined, 1],
      ['complex_example', undefined, 1],
    ]);
    expect(project.schemas).toHaveLength(19);
    expect(project.payloads).toEqual(['complex_example/source.xml', 'complex_example/target.xml']);
    expect(project.broken).toEqual([]);
  });

  test.each(project.units.map(u => u.folder))('%s: the same findings as the command', folder => {
    const findings = checkUnit(project, unitAt(project, folder));
    const output = execFileSync('node', [path.join(root, 'bmdl-draft/check.mjs'), path.relative(path.join(root, 'bmdl-draft'), path.join(root, folder)) || '.', '--examples'], { encoding: 'utf8' });
    expect(findings.map(f => `${f.severity}: [${f.rule}] ${f.message}`)).toEqual(output.split('\n').filter(l => /^\w+: \[/.test(l)));
    expect(findings.progress.size).toBeGreaterThan(0);
  });

  test('a broken file is listed and does not stop the rest', () => {
    const files = exampleFiles().map(f => f.path.endsWith('crm.bmdl.json') ? { ...f, text: '{' } : f);
    files.push({ path: 'odd.udm.json', text: '{ "definitions": 5 }' });
    const broken = openProject(files);
    expect(broken.broken).toEqual(['bmdl-draft/invoice-integration/mappings/crm.bmdl.json', 'odd.udm.json']);
    const unit = unitAt(broken, 'bmdl-draft/invoice-integration');
    expect(unit.mappingFiles).toHaveLength(1);
    expect(checkUnit(broken, unit).some(f => f.severity === 'error' && f.message.includes('crm.bmdl.json'))).toBe(true);
  });

  test('findings point at the operation, the message part or the full target path', () => {
    const at = (folder: string, text: string) => checkUnit(project, unitAt(project, folder)).find(f => f.message.includes(text))!.at;
    expect(at('bmdl-draft/invoice-integration', 'op_first_name')).toMatchObject({ mapping: 'map_invoice_body', operation: 'op_first_name' });
    expect(at('bmdl-draft/invoice-integration', 'part_crm_header has no mapping')).toMatchObject({ call: 'call_crm', part: 'part_crm_header' });
    expect(at('bmdl-draft/customer-integration', 'el_billing_firstname is required')).toMatchObject({ mapping: 'map_billing_row', target: ['el_billing_firstname'] });
    // A field inside a list: the finding names the item's field, the location starts at the output.
    const file = 'bmdl-draft/order-to-invoice/mapping.bmdl.json', doc = JSON.parse(exampleFiles().find(f => f.path === file)!.text!);
    const loop = doc.mappings.flatMap((m: { operations: object[] }) => m.operations).find((o: object) => 'forEach' in o).forEach;
    loop.operations = [];
    const edited = openProject(exampleFiles().map(f => f.path === file ? { ...f, text: JSON.stringify(doc) } : f));
    const inside = checkUnit(edited, unitAt(edited, 'bmdl-draft/order-to-invoice')).filter(f => f.at.target?.length === loop.target.length + 1);
    expect(inside.length).toBeGreaterThan(0);
    for (const f of inside) expect(f.at.target!.slice(0, -1)).toEqual(loop.target);
  });
});

test('the domain does not know Vue, the browser or the platform', () => {
  const folder = path.resolve(import.meta.dirname, '../../src/domain');
  for (const f of fs.readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(folder, f), 'utf8');
    // The parser for expressions is given to the checker in one place.
    // The YAML library is large, so the one file that needs it is only loaded for a YAML file.
    expect(text, f).not.toMatch(/from '\.\/yamlText'/);
    for (const [, from] of text.matchAll(/from '([^']+)'/g)) if (!(from === 'yaml' && f.endsWith('yamlText.ts')) && !(from === 'lezer-feel' && f === 'project.ts')) expect(from, f).toMatch(f.includes(path.sep) ? /^\.\.?\/[\w-]+$|^jsonc-parser$/ : /^\.\/|check-core\.mjs$|^jsonc-parser$/);
    expect(text, f).not.toMatch(/\b(window|document\.(query|get|create|body)|localStorage|navigator)\b/);
  }
});

test('a mapping that the integration beside it does not list is still checked', () => {
  const folder = 'bmdl-draft/order-to-invoice', files = exampleFiles().filter(f => f.path.startsWith(`${folder}/`) && !f.path.endsWith('integration.json'));
  const integration = { path: `${folder}/integration.json`, text: JSON.stringify({ integrationVersion: '0.1', id: 'int_a', version: '0.1', schemas: [], systems: [{ id: 'sys_a', name: 'A' }], flow: { startedBy: 'sys_a', calls: [] } }) };
  const alone = openProject(files), both = openProject([...files, integration]), unit = both.units.find(u => !u.integration)!;
  expect(checkUnit(both, unit)).toEqual(checkUnit(alone, alone.units[0]));
  expect(checkUnit(both, unit).progress.size).toBe(2);
  // The integration itself says nothing about it.
  expect(checkUnit(both, both.units.find(u => u.integration)!).progress.size).toBe(1);
});

// Without this, a new example would not be tested, and nobody would notice.
const known = spawnSync('git', ['ls-files', 'bmdl-draft', 'complex_example'], { cwd: root, encoding: 'utf8' });
test.skipIf(known.status !== 0)('every example of the project is in the list', () => {
  expect(exampleFiles().map(f => f.path)).toEqual(known.stdout.split('\n').filter(f => /\.(json|xml)$/.test(f)));
});
