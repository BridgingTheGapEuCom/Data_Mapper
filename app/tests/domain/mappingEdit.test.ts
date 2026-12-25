import { expect, test } from 'vitest';
import type { Change, FileEdit } from '../../src/domain/change';
import { withText } from '../../src/domain/edit';
import type { BmdlDocument, UdmDocument } from '../../src/domain/formats';
import { aboutMapping, removeMapping, setMapping, setMappingFile, setSchema } from '../../src/domain/mappingEdit';
import { checkUnit, type Project } from '../../src/domain/project';
import { frozenExamples } from './examples';

const project = frozenExamples();
const ORDER = 'bmdl-draft/order-to-invoice/', FILE = `${ORDER}mapping.bmdl.json`, BODY = 'map_invoice_body', BILLING = 'bmdl-draft/invoice-integration/mappings/billing.bmdl.json';
const edited = (c: Change): FileEdit => { if ('refused' in c) throw new Error(c.refused); return c.edit; };
const why = (c: Change) => 'refused' in c ? c.refused : 'possible';
const after = (p: Project, c: Change) => { const e = edited(c); return withText(p, e.path, e.text); };
const errors = (p: Project, folder: string) => p.units.filter(u => u.folder === folder.replace(/\/$/, '')).flatMap(u => checkUnit(p, u)).filter(f => f.severity === 'error').map(f => f.message);
const parsed = <T>(p: Project, path: string) => JSON.parse(p.files.get(path)!.text!) as T;
/** The project with a second version of the order schema, which can be another one. */
function second(change: (d: UdmDocument) => void = () => {}): Project {
  const d = parsed<UdmDocument>(project, `${ORDER}eshop-order.udm.json`);
  d.version = '0.2';
  change(d);
  return withText(project, `${ORDER}new/order.udm.json`, JSON.stringify(d));
}

test('what a mapping says about itself', () => {
  const about = aboutMapping(project, FILE, BODY)!;
  expect(about).toMatchObject({ name: 'Create Invoice: body', description: '', file: { path: FILE, version: '0.1', others: 1 }, uses: [] });
  expect(about.schemas.every(s => s.now && s.versions.length === 1 && s.versions[0].label === '0.1')).toBe(true);
  // It has to be reported when the version is not there, and not to look like another one.
  const d = parsed<UdmDocument>(project, `${ORDER}eshop-order.udm.json`), without = withText(project, `${ORDER}eshop-order.udm.json`, JSON.stringify({ ...d, version: '0.2' }));
  expect(aboutMapping(without, FILE, BODY)!.schemas.find(s => s.document === d.id)).toEqual({ document: d.id, name: d.name, now: '', versions: [{ path: '', label: '0.1, not in the project' }, { path: `${ORDER}eshop-order.udm.json`, label: '0.2' }] });
});

test('the name and the description change nothing else in the file', () => {
  const named = after(project, setMapping(project, FILE, BODY, 'name', ' Invoice ')), was = project.files.get(FILE)!.text!;
  expect(named.files.get(FILE)!.text).toBe(was.replace('"name": "Create Invoice: body"', '"name": "Invoice"'));
  expect(why(setMapping(project, FILE, BODY, 'name', ' '))).toBe('A mapping needs a name');
  const described = after(project, setMapping(project, FILE, BODY, 'description', 'One invoice\nper order'));
  expect(Object.keys(parsed<BmdlDocument>(described, FILE).mappings.find(m => m.id === BODY)!).slice(0, 4)).toEqual(['id', 'name', 'description', 'schemas']);
  expect(errors(described, ORDER)).toEqual([]);
  expect(after(described, setMapping(described, FILE, BODY, 'description', '')).files.get(FILE)!.text).toBe(was);
});

test('another version of a schema says which errors it brings, and only this mapping uses it', () => {
  const same = second(), e = edited(setSchema(same, FILE, BODY, 'udm_eshop_order', `${ORDER}new/order.udm.json`)), next = withText(same, FILE, e.text);
  expect(e.question).toBeUndefined();
  expect(parsed<BmdlDocument>(next, FILE).mappings.map(m => m.schemas.find(s => s.document === 'udm_eshop_order')!.version).sort()).toEqual(['0.1', '0.2']);
  expect(errors(next, ORDER)).toEqual([]);
  const less = second(d => { for (const x of d.definitions) if ('object' in x.type) x.type.object.elements = x.type.object.elements.filter(el => el.id !== 'el_order_currency'); });
  const q = edited(setSchema(less, FILE, BODY, 'udm_eshop_order', `${ORDER}new/order.udm.json`)).question!;
  expect(q.answer).toBe('Use this version');
  expect(q.items!.length).toBeGreaterThan(0);
  expect(q.items!.every(i => i.startsWith('Will be an error: '))).toBe(true);
  expect(why(setSchema(same, FILE, BODY, 'udm_eshop_order', 'gone.udm.json'))).toBe('This schema is not there any more');
});

test('a mapping that an integration uses names what does not fit there', () => {
  const m = parsed<BmdlDocument>(project, BILLING).mappings.find(x => x.id === BODY)!, document = m.output.document, s = project.schemas.find(x => x.doc.id === document && x.path.startsWith('bmdl-draft/invoice'))!;
  const p = withText(project, s.path.replace('.udm.json', '-2.udm.json'), JSON.stringify({ ...s.doc, version: '9' }));
  const q = edited(setSchema(p, BILLING, BODY, document, s.path.replace('.udm.json', '-2.udm.json'))).question!;
  expect(q.items!.join()).toContain('but the integration uses');
});

test('the version of a mapping file names the integrations, and changes none of them', () => {
  const e = edited(setMappingFile(project, BILLING, 'version', '0.2'));
  expect(e.also).toBeUndefined();
  expect(e.question).toMatchObject({ answer: 'Change the version' });
  expect(e.question!.items).toHaveLength(1);
  expect(edited(setMappingFile(project, BILLING, 'version', '0.1')).question).toBeUndefined();
  expect(edited(setMappingFile(project, FILE, 'version', '0.2')).question).toBeUndefined();
  expect(why(setMappingFile(project, FILE, 'version', ''))).toBe('A mapping file needs a version');
});

test('a mapping is only removed when nothing uses it, and its file stays', () => {
  expect(why(removeMapping(project, BILLING, BODY))).toContain('is still used');
  expect(aboutMapping(project, BILLING, BODY)!.uses).toEqual([expect.objectContaining({ part: expect.anything(), label: expect.stringContaining(':') })]);
  // A mapping that another one reuses.
  const reused = aboutMapping(project, 'bmdl-draft/mapping.bmdl.json', 'map_package_item')!;
  expect(reused.uses.map(u => u.mapping)).toEqual(['map_batch_to_run']);
  let p = after(project, removeMapping(project, FILE, BODY));
  expect(parsed<BmdlDocument>(p, FILE).mappings).toHaveLength(1);
  p = after(p, removeMapping(p, FILE, 'map_invoice_path'));
  expect(parsed<BmdlDocument>(p, FILE).mappings).toEqual([]);
  expect(errors(p, ORDER)).toEqual([]);
});
