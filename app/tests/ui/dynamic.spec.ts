import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, UdmDocument } from '../../src/domain/formats';
import { openProject, Schemas } from '../../src/domain/project';
import { dynamicFiles, VALUES, WORKFLOWS } from '../domain/dynamic';
import { Author, button, footer, front, newMapping, openFolder, readFiles, saysOf } from './author';

// Objects whose field names are not known before: how they look, and every way of mapping them.
const problems: string[] = [];
test.use({ viewport: { width: 1600, height: 1100 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));

const inFolder = (files: { path: string; text: string }[]) => files.map(f => ({ ...f, path: `work/${f.path}` }));
const row = (page: Page, column: string, path: string) => front(page).locator(`[data-column="${column}"] [data-key="${column}/${path}"]`);
const cell = (page: Page, path: string) => row(page, 'output', path).locator('.cell');
const INPUT = 'input:product';
const expandAll = (page: Page) => page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
async function mapping(page: Page, files: { path: string; text: string }[]) {
  await openFolder(page, inFolder(files));
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Product to article/ }).last().click();
  await list.click();
  await expandAll(page);
}
const saved = async (page: Page) => { await page.keyboard.press('Control+s'); await expect(footer(page)).toContainText('Saved'); return (JSON.parse((await readFiles(page))['work/mapping.bmdl.json']) as BmdlDocument).mappings[0]; };

test('the whole mapping is written in the forms: names, values, one entry by its name, entries to entries, and fields beside them', async ({ page }) => {
  test.setTimeout(90_000);
  const all = inFolder(dynamicFiles(WORKFLOWS, VALUES)), schemas = all.filter(f => f.path.endsWith('.udm.json')), before = JSON.parse(all.find(f => f.path.endsWith('.bmdl.json'))!.text) as BmdlDocument;
  await openFolder(page, schemas);
  await newMapping(page, before.mappings[0], undefined, id => schemas.find(s => JSON.parse(s.text).id === id)!.path);
  await new Author(page, before.mappings[0], before.mappings, new Schemas(openProject(all), before.mappings[0].schemas, 'work')).all();
  await expect(footer(page)).toContainText('0 errors');
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  const files = await readFiles(page), now = (JSON.parse(files[Object.keys(files).find(f => f.endsWith('.bmdl.json'))!]) as BmdlDocument).mappings;
  expect(saysOf(now[0], now)).toEqual(saysOf(before.mappings[0], before.mappings));
  for (const s of schemas) expect(files[s.path]).toBe(s.text);
});

test('entries look different from fields, in the mapping and for a screen reader', async ({ page }) => {
  await mapping(page, dynamicFiles(WORKFLOWS, VALUES));
  await expect(row(page, INPUT, 'el_labels/el_label')).toContainText('(dynamic entries)');
  await expect(row(page, INPUT, 'el_labels/el_label').locator('[data-mark="{…}"]')).toBeVisible();
  await expect(row(page, INPUT, 'el_labels/el_label')).toContainText('any name → string');
  await expect(row(page, INPUT, 'el_labels/el_label')).toHaveAccessibleName(/properties with names that are not known before/);
  await expect(row(page, INPUT, 'el_labels/el_label/el_label_key')).toHaveAccessibleName(/^\(name\).*the name of one of these properties/);
  await expect(row(page, INPUT, 'el_labels/el_label/el_label_value')).toHaveAccessibleName(/^\(value\).*the value of one of these properties/);
  await expect(row(page, INPUT, 'el_labels/el_label_default').locator('[data-mark="{…}"]')).toHaveCount(0);
  await expect(cell(page, 'el_texts/el_text/el_text_key')).toContainText('(name)');
  await expect(cell(page, 'el_german')).toContainText('germanLabel');
  await cell(page, 'el_texts/el_text').getByRole('button').first().click();
  await expect(page.getByRole('dialog')).toContainText('(dynamic entries)');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  }
  await page.keyboard.press('Escape');
});

/** Connects two fields, with the mouse or with the keyboard. */
const by = {
  mouse: async (page: Page, a: string, b: string) => {
    await row(page, INPUT, a).locator('.name').click();
    await button(page, 'Map to another field').click();
    await row(page, 'output', b).locator('.name').click();
  },
  keyboard: async (page: Page, a: string, b: string) => {
    await row(page, INPUT, a).focus();
    await page.keyboard.press('Enter');
    await button(page, 'Map to another field').press('Enter');
    await row(page, 'output', b).press('Enter');
  },
};
for (const how of ['mouse', 'keyboard'] as const) test(`entries are connected with entries, and fields beside them, with the ${how}`, async ({ page }) => {
  await mapping(page, dynamicFiles());
  const link = by[how];
  await link(page, 'el_labels/el_label_default', 'el_texts/el_text_main');
  await expect(cell(page, 'el_texts/el_text_main')).toContainText('product.labels.default');
  // Its name can only be read inside of a loop, and this is said.
  await link(page, 'el_labels/el_label/el_label_key', 'el_texts/el_text/el_text_key');
  await expect(front(page).locator('.hint p')).toContainText('Map a list to');
  await page.keyboard.press('Escape');
  await link(page, 'el_labels/el_label', 'el_texts/el_text');
  await expect(cell(page, 'el_texts/el_text')).not.toHaveText('not mapped');
  await link(page, 'el_labels/el_label/el_label_key', 'el_texts/el_text/el_text_key');
  await link(page, 'el_labels/el_label/el_label_value', 'el_texts/el_text/el_text_value');
  await expect(cell(page, 'el_texts/el_text/el_text_value')).toContainText('(value)');
  await link(page, 'el_prices/el_price', 'el_costs/el_cost');
  await link(page, 'el_prices/el_price/el_price_key', 'el_costs/el_cost/el_cost_key');
  await link(page, 'el_prices/el_price/el_price_value/el_amount', 'el_costs/el_cost/el_cost_value/el_value');
  const m = await saved(page), plain = (o: unknown) => JSON.stringify(o, (k, v) => k === 'id' || k === 'as' || k === 'from' ? undefined : v);
  expect(m.operations.map(plain)).toEqual(['op_main', 'op_texts', 'op_costs'].map(id => plain(WORKFLOWS.find(o => o.id === id))));
  await expect(footer(page)).toContainText('0 errors');
});

test('the schema editor adds entries, changes their value, and shows what a mapping loses', async ({ page }) => {
  const files = dynamicFiles(WORKFLOWS, VALUES), doc = JSON.parse(files[0].text) as UdmDocument;
  await openFolder(page, inFolder(files));
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: 'Product' }).click();
  await expandAll(page);
  const tree = page.getByRole('tree', { name: 'Product', exact: true }), at = (name: RegExp) => tree.getByRole('treeitem', { name }), panel = page.getByRole('region', { name: 'Properties', exact: true });
  const now = async () => { await page.keyboard.press('Control+s'); await expect(footer(page)).toContainText('Saved'); return JSON.parse((await readFiles(page))['work/product.udm.json']) as UdmDocument; };
  // An object without entries gets some, with the keyboard.
  await at(/^\(value\).*object/).focus();
  await page.keyboard.press('Enter');
  await expect(panel).toContainText('Value of an entry');
  await panel.getByLabel('Description', { exact: true }).fill('One price');
  await page.keyboard.press('Tab');
  await at(/^\(dynamic entries\)/).first().click();
  await expect(panel).toContainText('Dynamic entries');
  await expect(panel).toContainText('ordinary properties beside the fields');
  await expect(panel.getByLabel('Required')).toHaveCount(0);
  await at(/^\(value\)/).first().click();
  await panel.getByLabel('Type', { exact: true }).selectOption({ label: 'integer' });
  const one = await now(), labels = one.definitions.find(d => d.id === 'def_labels')!.type;
  expect('object' in labels && labels.object.entries).toMatchObject({ id: 'el_label', key: { id: 'el_label_key' }, value: { id: 'el_label_value', type: { builtin: 'integer' } } });
  expect(one.definitions.map(d => d.id)).toEqual(doc.definitions.map(d => d.id));
  expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  // Without them, the mapping has nothing to read any more. This is an error, and undo brings all of it back.
  await at(/^labels/).click();
  await panel.getByLabel('Dynamic entries', { exact: true }).selectOption('false');
  await expect(page.getByRole('alertdialog')).toContainText('What this removes is used by');
  await button(page, 'Remove it anyway').click();
  await expect(at(/^\(dynamic entries\)/)).toHaveCount(1);
  // The error is in the mapping, where the footer counts it.
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await page.getByRole('treeitem', { name: /^Product to article/ }).last().click();
  await expect(footer(page)).toContainText(/[1-9]\d* errors?/);
  await page.getByRole('tab', { name: /^Product\b(?! to)/ }).click();
  await button(page, /^Undo/).click();
  await expect(at(/^\(dynamic entries\)/)).toHaveCount(2);
  await expect(footer(page)).toContainText('0 errors');
});
