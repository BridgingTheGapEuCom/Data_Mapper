import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, Operation } from '../../src/domain/formats';
import { exampleFiles } from '../domain/examples';

const FILE = 'mapping.bmdl.json', ORDER = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/order-to-invoice/')).map(f => ({ path: f.path.split('/').at(-1)!, text: f.text! })), original = ORDER.find(f => f.path === FILE)!.text;
const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 860 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));

/** The invoice mapping, in which nothing fills the currency. */
async function start(page: Page) {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('rules') }));
  await page.goto('/');
  await page.evaluate(async all => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('rules', { create: true });
    for (const f of all) { const out = await (await dir.getFileHandle(f.path, { create: true })).createWritable(); await out.write(f.text); await out.close(); }
  }, ORDER);
  await button(page, 'Open folder').click();
  const list = page.getByRole('navigation').getByRole('button', { name: 'Mappings' });
  await list.click();
  await page.getByRole('treeitem', { name: /^Create Invoice: body/ }).click();
  await list.click();
  await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
}
async function free(page: Page) {
  await start(page);
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Remove this mapping').click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
}
const field = (page: Page, column: string, name: string) => page.locator(`[data-column="${column}"]`).getByRole('treeitem', { name: new RegExp(`^${name},`) });
const cell = (page: Page, name: string) => field(page, 'output', name).locator('.cell');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const card = (page: Page) => page.getByRole('dialog');
const box = (page: Page, name: string) => card(page).getByLabel(name, { exact: true });
const footer = (page: Page) => page.locator('footer');
const text = (page: Page) => page.evaluate(async p => (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle('rules')).getFileHandle(p)).getFile()).text(), FILE);
async function saved(page: Page, id: string) {
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  const all = (list: Operation[]): Operation[] => list.flatMap(o => [o, ...all(o.forEach?.operations ?? []), ...all(o.then ?? [])]);
  return (JSON.parse(await text(page)) as BmdlDocument).mappings.flatMap(m => all(m.operations)).find(o => o.id === id);
}

test('a fixed value is written with the keyboard, changed into a function, and undone', async ({ page }) => {
  await free(page);
  await expect(field(page, 'output', 'currency')).toBeFocused();
  await button(page, 'Write a rule').press('Enter');
  await expect(box(page, 'Filled with')).toBeFocused();
  // Nothing is written until all of it is there.
  await box(page, 'Filled with').selectOption('value');
  await button(page, 'Add rule').press('Enter');
  await expect(card(page).getByRole('alert')).toHaveText('Write the value');
  await box(page, 'Fixed value').fill('EUR');
  await page.keyboard.press('Enter');
  await expect(cell(page, 'currency')).toHaveText('= "EUR"');
  await expect(field(page, 'output', 'currency')).toBeFocused();
  await expect(card(page)).toHaveCount(0);

  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await expect(box(page, 'Fixed value')).toHaveValue('EUR');
  await box(page, 'Filled with').selectOption('function');
  await box(page, 'Function').selectOption('default');
  await box(page, 'Value').fill('order curr');
  await page.keyboard.press('Enter');
  await expect(box(page, 'Value')).toHaveValue('order.currency');
  await box(page, 'Sort of fallback').selectOption('fixed');
  await box(page, 'Fallback').fill('EUR');
  await box(page, 'missing').check();
  await box(page, 'Description').fill('Old orders have none');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'currency')).toHaveText('default(order.currency, "EUR") when missing');
  expect(await saved(page, 'op_currency')).toEqual({ id: 'op_currency', description: 'Old orders have none', transform: { function: 'default', inputs: { value: { from: 'order', path: ['el_order_currency'] }, fallback: { literal: 'EUR' } }, when: ['missing'], target: ['el_inv_currency'] } });
  await button(page, /^Undo changing rule for currency/).click();
  await expect(cell(page, 'currency')).toHaveText('= "EUR"');
});

test('a value is picked in the schema while the form waits', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Description').fill('kept');
  await button(page, 'Pick field in a schema').click();
  await expect(card(page)).toBeHidden();
  await expect(page.locator('.hint p')).toHaveText('Choose the field that is read');
  // A field that cannot be read is refused, and the choice goes on.
  await field(page, 'output', 'orderReference').click();
  await expect(page.locator('.hint p')).toContainText('has to come from an input');
  await field(page, 'input:order', 'currency').click();
  await expect(box(page, 'Field')).toHaveValue('order.currency');
  await expect(box(page, 'Description')).toHaveValue('kept');
  // Escape only ends picking.
  await button(page, 'Pick field in a schema').click();
  await page.keyboard.press('Escape');
  await expect(box(page, 'Field')).toHaveValue('order.currency');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('← order.currency');
});

test('the form closes without a change, and every rule of the example stays the same', async ({ page }) => {
  await start(page);
  for (const name of ['currency', 'orderReference']) {
    await cell(page, name).getByRole('button').click();
    await button(page, 'Change this rule').click();
    await button(page, 'Change rule').click();
    await expect(card(page)).toHaveCount(0);
  }
  await expect(button(page, /^Undo/)).toBeDisabled();
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Change this rule')).toBeVisible();
  expect(await text(page)).toBe(original);
});

test('a rule in words names its values, and a table translates', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('words');
  await box(page, 'Rule').fill('Use the currency of the country.');
  await button(page, 'Add value').click();
  await expect(box(page, 'Value 1')).toBeFocused();
  await box(page, 'Value 1').fill('order.currency');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(box(page, 'Its name')).toHaveValue('currency');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('“Use the currency of the country.”');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await box(page, 'Filled with').selectOption('function');
  await box(page, 'Function').selectOption('lookup');
  await box(page, 'Value').fill('order.currency');
  await page.keyboard.press('Enter');
  await box(page, 'Value 1 to translate').fill('E');
  await box(page, 'Translation 1').fill('EUR');
  await button(page, 'Add pair').click();
  await expect(box(page, 'Value 2 to translate')).toBeFocused();
  await button(page, 'Remove pair 2').click();
  await box(page, 'If nothing matches').selectOption('error');
  await button(page, 'Change rule').click();
  expect((await saved(page, 'op_currency'))!.transform).toEqual({ function: 'lookup', inputs: { value: { from: 'order', path: ['el_order_currency'] } }, table: { E: 'EUR' }, onNoMatch: 'error', target: ['el_inv_currency'] });
});

test('a field is left out with a reason, and filled again', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('omit');
  await box(page, 'Reason').fill('Billing knows it');
  await button(page, 'Add rule').click();
  await expect(cell(page, 'currency')).toHaveText('left out: Billing knows it');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Change this rule').click();
  await box(page, 'Reason').fill('Fixed in Billing');
  await button(page, 'Change rule').click();
  await expect(cell(page, 'currency')).toHaveText('left out: Fixed in Billing');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'No longer leave it out').click();
  await expect(cell(page, 'currency')).toHaveText('not mapped');
});

test('a warning is accepted with a reason, and that is taken back', async ({ page }) => {
  await free(page);
  await button(page, 'Write a rule').click();
  await box(page, 'Filled with').selectOption('function');
  await box(page, 'Function').selectOption('generate');
  await box(page, 'Generates').selectOption('randomNumber');
  await button(page, 'Add rule').click();
  await expect(page.locator('.hint p')).toContainText('Written, with a warning');
  await cell(page, 'currency').getByRole('button').click();
  await button(page, 'Accept…').click();
  await button(page, 'Accept warning').click();
  await expect(card(page).getByRole('alert')).toContainText('Write the reason');
  await card(page).getByLabel('Reason for accepting this warning').fill('Only for tests');
  await page.keyboard.press('Enter');
  await expect(card(page).locator('.notes')).toContainText('Only for tests');
  await button(page, 'No longer accept').click();
  await expect(button(page, 'Accept…')).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await free(page);
  await button(page, 'Write a rule').click();
  const scan = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(v => `${v.id}: ${v.nodes[0].html}`)).toEqual([]);
  await button(page, 'Add rule').click();
  await box(page, 'Field').click();
  await scan();
  await page.keyboard.press('Escape');
  await box(page, 'Filled with').selectOption('function');
  for (const f of ['concat', 'default', 'lookup', 'itemAt']) { await box(page, 'Function').selectOption(f); await scan(); }
  await box(page, 'Filled with').selectOption('words');
  await button(page, 'Add value').click();
  await scan();
});
