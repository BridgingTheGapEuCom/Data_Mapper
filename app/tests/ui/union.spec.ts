import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, UdmDocument } from '../../src/domain/formats';
import { openProject, Schemas } from '../../src/domain/project';
import { unionFiles, WORKFLOWS } from '../domain/union';
import { Author, button, footer, front, newMapping, openFolder, readFiles, saysOf } from './author';

// Values of several kinds: how they look, every way of mapping them, and changing them in the schema.
const problems: string[] = [];
test.use({ viewport: { width: 1600, height: 1100 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));

const inFolder = (files: { path: string; text: string }[]) => files.map(f => ({ ...f, path: `work/${f.path}` }));
const row = (page: Page, column: string, path: string) => front(page).locator(`[data-column="${column}"] [data-key="${column}/${path}"]`);
const cell = (page: Page, path: string) => row(page, 'output', path).locator('.cell');
const INPUT = 'input:call';
const expandAll = (page: Page) => page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
async function mapping(page: Page, files: { path: string; text: string }[]) {
  await openFolder(page, inFolder(files));
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Call to task/ }).last().click();
  await list.click();
  await expandAll(page);
}
const save = async (page: Page) => { await page.keyboard.press('Control+s'); await expect(footer(page)).toContainText('Saved'); return readFiles(page); };
async function schema(page: Page, files: { path: string; text: string }[]) {
  await openFolder(page, inFolder(files));
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: 'Call' }).click();
  await expandAll(page);
  const tree = page.getByRole('tree', { name: 'Call', exact: true });
  return { at: (name: RegExp) => tree.getByRole('treeitem', { name }), panel: page.getByRole('region', { name: 'Properties', exact: true }), now: async () => JSON.parse((await save(page))['work/call.udm.json']) as UdmDocument };
}
const kinds = (doc: UdmDocument, id: string) => { const t = doc.definitions.find(d => d.id === id)!.type; return 'union' in t ? t.union : undefined; };

test('the whole mapping is written in the forms: each kind to the same kind', async ({ page }) => {
  test.setTimeout(90_000);
  const all = inFolder(unionFiles(WORKFLOWS)), schemas = all.filter(f => f.path.endsWith('.udm.json')), before = JSON.parse(all.find(f => f.path.endsWith('.bmdl.json'))!.text) as BmdlDocument;
  await openFolder(page, schemas);
  await newMapping(page, before.mappings[0], undefined, id => schemas.find(s => JSON.parse(s.text).id === id)!.path);
  await new Author(page, before.mappings[0], before.mappings, new Schemas(openProject(all), before.mappings[0].schemas, 'work')).all();
  await expect(footer(page)).toContainText('0 errors');
  const files = await save(page), now = (JSON.parse(files[Object.keys(files).find(f => f.endsWith('.bmdl.json'))!]) as BmdlDocument).mappings;
  expect(saysOf(now[0], now)).toEqual(saysOf(before.mappings[0], before.mappings));
  for (const s of schemas) expect(files[s.path]).toBe(s.text);
});

test('kinds look different from fields, in the mapping and for a screen reader', async ({ page }) => {
  await mapping(page, unionFiles(WORKFLOWS));
  await expect(row(page, INPUT, 'el_id')).toContainText('string or number');
  await expect(row(page, INPUT, 'el_id/opt_id_text')).toContainText('(as string)');
  await expect(row(page, INPUT, 'el_id/opt_id_text')).toHaveAccessibleName(/one of the kinds of value that this can be/);
  await expect(row(page, INPUT, 'el_id/opt_id_text').locator('[data-mark="1/n"]')).toBeVisible();
  await expect(row(page, INPUT, 'el_contact/opt_mail').locator('[data-mark="1+/n"]')).toBeVisible();
  await expect(cell(page, 'to_el_params/to_opt_params_one/to_el_param_name')).toContainText('(as Param)');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  }
});

for (const how of ['mouse', 'keyboard'] as const) test(`a kind is connected with a kind, with the ${how}`, async ({ page }) => {
  await mapping(page, unionFiles());
  const link = async (a: string, b: string) => {
    if (how === 'mouse') { await row(page, INPUT, a).locator('.name').click(); await button(page, 'Map to another field').click(); await row(page, 'output', b).locator('.name').click(); }
    else { await row(page, INPUT, a).focus(); await page.keyboard.press('Enter'); await button(page, 'Map to another field').press('Enter'); await row(page, 'output', b).press('Enter'); }
  };
  await link('el_id/opt_id_text', 'to_el_id/to_opt_id_text');
  await link('el_params/opt_params_list', 'to_el_params/to_opt_params_list');
  await link('el_params/opt_params_list/el_param_name', 'to_el_params/to_opt_params_list/to_el_param_name');
  const m = (JSON.parse((await save(page))['work/mapping.bmdl.json']) as BmdlDocument).mappings[0], plain = (o: unknown) => JSON.stringify(o, (k, v) => k === 'id' || k === 'as' || k === 'from' ? undefined : v);
  expect(m.operations.map(plain)).toEqual([plain(WORKFLOWS[0]), plain({ forEach: { ...(WORKFLOWS.find(o => o.id === 'op_list') as { forEach: object }).forEach, operations: [(WORKFLOWS.find(o => o.id === 'op_list') as unknown as { forEach: { operations: object[] } }).forEach.operations[0]] } })]);
});

test('the schema editor makes a value of several kinds, adds a kind, changes and removes it', async ({ page }) => {
  const { at, panel, now } = await schema(page, unionFiles(WORKFLOWS));
  const type = panel.getByLabel('Type', { exact: true });
  await at(/^text/).first().click();
  await type.selectOption({ label: 'one of several kinds' });
  await expect(at(/^text/).first()).toContainText('string or integer');
  await expect(panel).toContainText('2 kinds');
  await panel.getByLabel('Choice', { exact: true }).selectOption({ label: 'At least one kind fits' });
  // The new kind is selected, so its type can be chosen at once.
  await button(page, 'Add a kind').press('Enter');
  await expect(panel).toContainText('One of several kinds');
  await expect(panel.getByLabel('Name', { exact: true })).toHaveValue('boolean');
  await type.selectOption({ label: 'Mail' });
  await expect(panel.getByLabel('Name', { exact: true })).toHaveValue('Mail');
  await expect(panel.getByLabel('Required')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  const doc = await now(), made = doc.definitions.flatMap(d => 'union' in d.type && d.type.union.options.some(o => o.id.startsWith('opt_text')) ? [d.type.union] : []);
  expect(made.map(u => [u.kind, u.options.map(o => o.name)])).toEqual([['anyOf', ['string', 'integer', 'Mail']]]);
  await button(page, 'Remove this kind').click();
  await expect(panel).toContainText('2 kinds');
  await panel.getByRole('button', { name: 'integer', exact: true }).click();
  await expect(panel).toContainText('needs at least two');
});

test('removing a kind that a mapping uses asks first, and a list can have null in it', async ({ page }) => {
  const { at, panel, now } = await schema(page, unionFiles(WORKFLOWS));
  await at(/^\(as list\)/).first().click();
  await button(page, 'Remove this kind').click();
  await expect(page.getByRole('alertdialog')).toContainText('What this removes is used by the mapping "Call to task"');
  await button(page, 'Remove it anyway').click();
  await expect(at(/^params/)).toContainText('string or Param');
  await expect(at(/^notes/)).toContainText('list of (string or null)');
  await at(/^notes/).click();
  await expect(panel.getByLabel('Items can be null', { exact: true })).toHaveValue('true');
  await panel.getByLabel('Items can be null', { exact: true }).selectOption('false');
  const doc = await now();
  expect(kinds(doc, 'def_params')!.options.map(o => o.id)).toEqual(['opt_params_text', 'opt_params_one']);
  expect(doc.definitions.find(d => d.id === 'def_notes')!.type).toEqual({ array: { items: { builtin: 'string' } } });
});

test('60 kinds: closed at first, found by their names, and quick to change', async ({ page }) => {
  const many = unionFiles([], ({ call }) => {
    const t = call.definitions.find(d => d.id === 'def_params')!.type;
    if (!('union' in t)) return;
    for (let i = 0; i < 57; i++) { call.definitions.push({ id: `def_many_${i}`, name: `Many${i}`, type: { object: { elements: [{ id: `el_many_${i}`, name: `only${i}`, role: 'property', required: true, nullable: false, type: { builtin: 'string' } }] } } }); t.union.options.push({ id: `opt_many_${i}`, name: `Many${i}`, type: { ref: { definition: `def_many_${i}` } } }); }
  });
  await openFolder(page, inFolder(many));
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: 'Call' }).click();
  const tree = page.getByRole('tree', { name: 'Call', exact: true }), params = tree.getByRole('treeitem', { name: /^params/ });
  await expect(params).toContainText('one of 60 kinds');
  await expect(tree.getByRole('treeitem', { name: /^\(as Many/ })).toHaveCount(0);
  await params.click();
  const panel = page.getByRole('region', { name: 'Properties', exact: true });
  // The list in the properties is closed too. It opens when it is wanted.
  await expect(panel.getByRole('button', { name: 'Many41', exact: true })).toBeHidden();
  await panel.getByText('60 kinds', { exact: true }).click();
  await panel.getByRole('button', { name: 'Many41', exact: true }).click();
  await expect(tree.getByRole('treeitem', { name: /^\(as Many41\)/ })).toBeFocused();
  await page.getByRole('searchbox', { name: /of Call$/ }).filter({ visible: true }).fill('Many52');
  await expect(tree.getByRole('treeitem', { name: /^\(as Many52\)/ })).toBeVisible();
  await expect(tree.getByRole('treeitem', { name: /^\(as Many41\)/ })).toHaveCount(0);
});
