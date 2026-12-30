import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { exampleFiles } from '../domain/examples';
import { front, openFolder, panel, readFiles } from './author';

// A file with something that the application does not know can be looked at, but not changed.

const FOLDER = 'bmdl-draft/invoice-integration/', files = exampleFiles().filter(f => f.path.startsWith(FOLDER)).map(f => ({ path: f.path.replace(FOLDER, ''), text: f.text! }));
const SCHEMA = files.find(f => f.path.endsWith('.udm.json'))!.path, MAPPING = files.find(f => f.path.endsWith('.bmdl.json'))!.path;
const withUnknown = (path: string) => files.map(f => f.path === path ? { ...f, text: JSON.stringify({ ...JSON.parse(f.text), futureThing: true }, null, 2) } : f);
const show = async (page: Page, list: string, name: string) => {
  await page.getByRole('button', { name: list, exact: true }).click();
  await page.getByRole('tree', { name: list }).getByRole('treeitem', { name }).first().click();
};
const nameOf = (path: string) => { const d = JSON.parse(files.find(f => f.path === path)!.text); return (d.mappings?.[0].name ?? d.name) as string; };
const only = (page: Page) => front(page).getByRole('region', { name: 'Only for reading' });

test('a schema with something unknown is shown without anything to change it', async ({ page }) => {
  const mine = withUnknown(SCHEMA);
  await openFolder(page, mine);
  await show(page, 'Schemas', nameOf(SCHEMA));
  await expect(only(page)).toContainText(`${SCHEMA} is only for reading.`);
  await only(page).getByText('Show what is not known (1)').click();
  await expect(only(page).getByRole('listitem')).toHaveText('"futureThing" is not known here');
  // It is still shown with everything else.
  await expect(panel(page)).toContainText('"futureThing"');
  await expect(panel(page).getByText('Export this schema')).toBeVisible();
  await expect(panel(page).locator('dl input, dl select, dl textarea')).toHaveCount(0);
  await front(page).getByRole('treeitem').first().click();
  await expect(front(page).getByRole('button', { name: /^(Add field|Add definition|Promote to|Add a kind|Remove )/ })).toHaveCount(0);
  await expect(panel(page).locator('input, select, textarea')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await readFiles(page)).toEqual(Object.fromEntries(mine.map(f => [f.path, f.text])));
});

test('a mapping with something unknown is shown without anything to change it', async ({ page }) => {
  await openFolder(page, withUnknown(MAPPING));
  await show(page, 'Mappings', nameOf(MAPPING));
  await expect(only(page)).toContainText(`${MAPPING} is only for reading.`);
  await expect(page.locator('footer')).toContainText('1 error');
  await front(page).getByRole('button', { name: 'About this mapping' }).click();
  const card = page.getByRole('dialog');
  await expect(card.getByText('Mapping file')).toBeVisible();
  await expect(card.locator('input, select, textarea')).toHaveCount(0);
  await expect(card.getByRole('button', { name: /^(Rename|Remove|New input)/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  // The Mapping column shows each rule, and opens its card.
  await front(page).getByRole('button', { name: /^Expand all of Output/ }).click();
  await front(page).locator('button.text:not(.quiet)').first().click();
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: /Change|Remove|Only when|Accept|other cases/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await front(page).getByRole('treeitem').last().click();
  await expect(front(page).getByRole('button', { name: /^(Map to another field|Write a rule|Fill several fields)$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('without anything unknown, there is no message', async ({ page }) => {
  await openFolder(page, files);
  await show(page, 'Schemas', nameOf(SCHEMA));
  await expect(only(page)).toHaveCount(0);
  await expect(front(page).getByRole('button', { name: 'Add definition' }).first()).toBeVisible();
});
