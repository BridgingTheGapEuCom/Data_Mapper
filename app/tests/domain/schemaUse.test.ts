import { expect, test } from 'vitest';
import { withText } from '../../src/domain/edit';
import { mappingRelations } from '../../src/domain/connections';
import { mappingsOf } from '../../src/domain/project';
import { schemaUsers } from '../../src/domain/schemaUse';
import { frozenExamples } from './examples';

const examples = frozenExamples(), BILLING = 'bmdl-draft/invoice-integration/mappings/billing.bmdl.json';
const mapping = examples.units.flatMap(mappingsOf).find(x => x.path === BILLING)!.mapping;
const schemaOf = (document: string) => examples.schemas.find(s => s.doc.id === document && s.path.startsWith('bmdl-draft/invoice-integration/'))!.path;
const output = schemaOf(mapping.output.document);
const mine = (path: string, id: string, project = examples) => schemaUsers(project, path, id).filter(u => u.path === BILLING);

test('every rule is found from the field that it fills and from those that it reads', () => {
  const relations = mappingRelations(mapping, [mapping]);
  expect(relations.length).toBeGreaterThan(10);
  for (const r of relations) {
    if (r.target.includes('/')) expect(mine(output, r.target.split('/').at(-1)!).map(u => u.field)).toContain(r.target);
    for (const s of r.sources.filter(x => x.key.includes('/'))) {
      const input = mapping.inputs.find(i => s.key.startsWith(`input:${i.name}/`))!;
      expect(mine(schemaOf(input.type.document), s.key.split('/').at(-1)!).map(u => u.field)).toContain(s.key);
    }
  }
});

test('a definition is made or read by a mapping, and describes a message part', () => {
  expect(mine(output, mapping.output.definition)).toMatchObject([{ mapping: mapping.id, field: 'output', text: 'makes it' }]);
  const [first] = mapping.inputs;
  expect(mine(schemaOf(first.type.document), first.type.definition).map(u => u.text)).toContain(`reads it as ${first.name}`);
  const parts = schemaUsers(examples, output, mapping.output.definition).filter(u => u.part);
  expect(parts.length).toBeGreaterThan(0);
  expect(parts.every(u => u.mapping === undefined && / of .+, /.test(u.text))).toBe(true);
});

test('another version of the schema is not the one that a mapping uses', () => {
  const file = examples.schemas.find(s => s.path === output)!, id = mapping.output.definition;
  const other = output.replace('.udm.json', '-next.udm.json');
  const project = withText(examples, other, JSON.stringify({ ...file.doc, version: '99.0' }));
  expect(schemaUsers(project, other, id)).toEqual([]);
  expect(schemaUsers(project, output, id)).toEqual(schemaUsers(examples, output, id));
});

test('a field that nothing names has no users', () => expect(schemaUsers(examples, output, 'el_nothing')).toEqual([]));
