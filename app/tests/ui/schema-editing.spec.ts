import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { UdmDocument } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';

const problems: string[] = [];
test.use({ viewport: { width: 1400, height: 900 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

const FILE = 'eshop-order.udm.json', files = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/order-to-invoice/')).map(f => ({ path: f.path.split('/').at(-1)!, text: f.text! }));
const original = files.find(f => f.path === FILE)!.text, TITLE = (JSON.parse(original) as UdmDocument & { name: string }).name;

async function write(page: Page, all: { path: string; text: string }[]) {
  await page.evaluate(async list => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('schema', { create: true }); for (const f of list) { const out = await (await root.getFileHandle(f.path, { create: true })).createWritable(); await out.write(f.text); await out.close(); } }, all);
}
const read = (page: Page) => page.evaluate(async p => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('schema')).getFileHandle(p)).getFile()).text(), FILE);
async function open(page: Page) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('schema') }));
  await page.goto('/');
  await write(page, files);
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: TITLE }).click();
  await page.getByRole('button', { name: `Expand all of ${TITLE}` }).click();
}
const tree = (page: Page) => page.getByRole('tree', { name: TITLE, exact: true });
const list = (page: Page) => page.getByRole('tree', { name: `Definitions of ${TITLE}` });
const field = (page: Page, name: string) => tree(page).getByRole('treeitem', { name: new RegExp(`^${name},`) });
const panel = (page: Page) => page.getByRole('region', { name: 'Properties', exact: true });
const form = (page: Page) => page.getByRole('region', { name: /^New (field|definition)$/ });
const question = (page: Page) => page.getByRole('alertdialog');

test('properties are changed, undone, redone and saved', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  const name = panel(page).getByLabel('Name', { exact: true });
  await name.fill('currencyCode');
  await name.press('Enter');
  await expect(field(page, 'currencyCode')).toBeVisible();
  await expect(name).toBeFocused();
  await panel(page).getByLabel('Required').selectOption('No');
  await panel(page).getByLabel('Sensitive').selectOption('Yes');
  await expect(field(page, 'currencyCode')).toHaveAccessibleName(/sensitive, optional/);
  await panel(page).getByLabel('Sensitive').selectOption('Not decided');
  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(panel(page).getByLabel('Sensitive')).toHaveValue('true');
  await page.getByRole('button', { name: /^Redo/ }).click();
  await expect(panel(page).getByLabel('Sensitive')).toHaveValue('');
  expect(await read(page)).toBe(original);
  // A text that is still being typed is saved too.
  await panel(page).getByLabel('Description').fill('ISO 4217');
  await page.keyboard.press('Control+s');
  await expect(page.locator('footer')).toContainText('Saved');
  const saved = await read(page), element = (JSON.parse(saved) as UdmDocument).definitions.flatMap(d => 'object' in d.type ? d.type.object.elements : []).find(e => e.name === 'currencyCode');
  expect(element).toMatchObject({ required: false, description: 'ISO 4217' });
  expect(element).not.toHaveProperty('sensitive');
  expect(saved.split('\n').length - original.split('\n').length).toBe(1);
});

test('Escape takes a text back, and an empty name is refused', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  const name = panel(page).getByLabel('Name', { exact: true });
  await name.fill('x');
  await name.press('Escape');
  await expect(name).toHaveValue('currency');
  await name.fill('');
  await name.press('Enter');
  await expect(panel(page).getByRole('alert')).toHaveText('A field needs a name');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a field is added after the selected one with the keyboard, and removed again', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  await page.getByRole('button', { name: 'Add field' }).press('Enter');
  await expect(form(page).getByLabel('Name')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(form(page).getByRole('alert')).toHaveText('Give the field a name');
  await page.keyboard.type('channel');
  await form(page).getByLabel('Required').selectOption('Yes');
  await form(page).getByLabel('Name').press('Enter');
  await expect(field(page, 'channel')).toBeFocused();
  await expect(field(page, 'channel')).toHaveAttribute('aria-selected', 'true');
  expect(Number(await field(page, 'channel').getAttribute('aria-posinset'))).toBe(Number(await field(page, 'currency').getAttribute('aria-posinset')) + 1);
  await panel(page).getByRole('button', { name: 'Remove this field' }).press('Enter');
  await expect(field(page, 'channel')).toHaveCount(0);
  await expect(tree(page).getByRole('treeitem', { name: /^Order,/ }).first()).toBeFocused();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('an object is added with a field in it, and undo gives the focus to the tree', async ({ page }) => {
  await open(page);
  await tree(page).getByRole('treeitem', { name: /^Order,/ }).first().click();
  await page.getByRole('button', { name: 'Add field' }).click();
  await form(page).getByLabel('Name').fill('payment');
  await form(page).getByLabel('Type', { exact: true }).selectOption('object');
  await form(page).getByRole('button', { name: 'Add this field' }).click();
  await expect(field(page, 'payment')).toBeFocused();
  await page.getByRole('button', { name: 'Add field' }).click();
  await form(page).getByLabel('Name').fill('method');
  await form(page).getByRole('button', { name: 'Add this field' }).click();
  await expect(field(page, 'method')).toHaveAttribute('aria-level', '3');
  await page.keyboard.press('Control+z');
  await expect(field(page, 'method')).toHaveCount(0);
  await expect(tree(page).locator(':focus')).toHaveCount(1);
});

test('a limit makes a definition, which is promoted and used by another field', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  await expect(panel(page)).toContainText('The first one adds an anonymous definition');
  await panel(page).getByLabel('Allowed values').fill('EUR\nUSD');
  await panel(page).getByLabel('Pattern').click();
  await expect(panel(page).getByRole('region', { name: 'Type', exact: true })).toContainText('Anonymous definition');
  await expect(panel(page).getByLabel('Allowed values')).toHaveValue('EUR\nUSD');
  await panel(page).getByLabel('Minimum length').fill('three');
  await panel(page).getByLabel('Minimum length').press('Enter');
  await expect(panel(page).getByRole('alert')).toHaveText('This has to be a whole number, 0 or more');
  await panel(page).getByLabel('Minimum length').press('Escape');

  await panel(page).getByRole('button', { name: 'Promote to reusable definition' }).click();
  const name = panel(page).getByLabel('Name of the reusable definition');
  await expect(name).toBeFocused();
  await name.fill('CurrencyCode');
  await name.press('Enter');
  await expect(field(page, 'currency')).toContainText('string · CurrencyCode');
  // From now on it can be shared, so it is changed on its own page.
  await expect(panel(page).getByLabel('Allowed values')).toHaveCount(0);
  await field(page, 'sku').click();
  await panel(page).getByLabel('Type', { exact: true }).selectOption({ label: 'CurrencyCode' });
  await panel(page).getByRole('button', { name: 'Show definition: CurrencyCode' }).click();
  await expect(list(page).getByRole('treeitem', { name: /^CurrencyCode/ })).toBeFocused();
  await expect(panel(page)).toContainText('Used in 2 places. A change here applies to all of them.');
  await expect(panel(page)).toContainText('Give those fields another type first');
  await expect(panel(page).getByLabel('Allowed values')).toBeVisible();
});

test('a list is switched on with its limits, and a wrong limit is shown by the checker', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  await panel(page).getByLabel('List', { exact: true }).selectOption('Yes');
  await expect(field(page, 'currency')).toContainText('list of string');
  await panel(page).getByLabel('Minimum items').fill('5');
  await panel(page).getByLabel('Maximum items').fill('1');
  await panel(page).getByLabel('Maximum items').press('Enter');
  await expect(panel(page)).toContainText('Needs at least 5 items but allows at most 1');
  await expect(field(page, 'currency')).toHaveAccessibleName(/has an error/);
  // An error never prevents saving.
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('footer')).toContainText('Saved');
});

test('a default is a choice of its own', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  await expect(panel(page).getByLabel('Default value')).toHaveCount(0);
  await panel(page).getByLabel('Default', { exact: true }).selectOption('A value');
  await panel(page).getByLabel('Default value').fill('EUR');
  await panel(page).getByLabel('Default value').press('Enter');
  await expect(field(page, 'currency')).toHaveAccessibleName(/schema default "EUR"/);
  await panel(page).getByLabel('Default', { exact: true }).selectOption('None');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a field that a mapping uses is removed only after a question; the version too', async ({ page }) => {
  await open(page);
  await field(page, 'currency').click();
  await panel(page).getByRole('button', { name: 'Remove this field' }).click();
  await expect(question(page)).toContainText('the mapping "Create Invoice: body"');
  await page.keyboard.press('Escape');
  await expect(field(page, 'currency')).toBeVisible();
  await page.getByRole('button', { name: 'About this schema' }).click();
  const version = panel(page).getByLabel('Version');
  await version.fill('0.2');
  await version.press('Enter');
  await expect(question(page)).toContainText('will not find this schema until the version there is changed too');
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(version).toHaveValue('0.1');
  await field(page, 'currency').click();
  await panel(page).getByRole('button', { name: 'Remove this field' }).click();
  await question(page).getByRole('button', { name: 'Remove it anyway' }).click();
  await expect(field(page, 'currency')).toHaveCount(0);
});

test('a reusable definition is added and removed', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Add definition' }).click();
  await form(page).getByLabel('Name').fill('Address');
  await form(page).getByRole('button', { name: 'Add this definition' }).click();
  await expect(list(page).getByRole('treeitem', { name: /^Address/ })).toBeFocused();
  await page.getByRole('button', { name: 'Add field' }).click();
  await form(page).getByLabel('Name').fill('city');
  await form(page).getByRole('button', { name: 'Add this field' }).click();
  await expect(list(page).getByRole('treeitem', { name: /^city/ })).toBeFocused();
  await list(page).getByRole('treeitem', { name: /^Address/ }).click();
  await panel(page).getByRole('button', { name: 'Remove this definition and the 1 field in it' }).click();
  await expect(list(page).getByRole('treeitem', { name: /^Address/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems while editing, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await open(page);
  const scan = async () => { const { violations } = await new AxeBuilder({ page }).options({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze(); expect(violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]); };
  await field(page, 'currency').click();
  await panel(page).getByLabel('Name', { exact: true }).fill('');
  await panel(page).getByLabel('Name', { exact: true }).press('Enter');
  await scan();
  await panel(page).getByLabel('Name', { exact: true }).press('Escape');
  await panel(page).getByLabel('Allowed values').fill('EUR');
  await panel(page).getByLabel('Pattern').click();
  await panel(page).getByRole('button', { name: 'Promote to reusable definition' }).click();
  await scan();
  await page.getByRole('button', { name: 'Add field' }).click();
  await scan();
});
