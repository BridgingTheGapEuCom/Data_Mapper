import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { exampleFiles } from '../domain/examples';

const problems: string[] = [];
test.use({ viewport: { width: 1400, height: 800 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

const TITLE = 'ERP Global Order Batch';
async function open(page: Page, title = TITLE) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: title }).click();
}
const tree = (page: Page) => page.getByRole('tree', { name: TITLE, exact: true });
const list = (page: Page) => page.getByRole('tree', { name: `Definitions of ${TITLE}` });
const panel = (page: Page) => page.getByRole('region', { name: 'Properties', exact: true });
const value = (page: Page, section: string, label: string) => panel(page).getByRole('region', { name: section }).locator(`dt:text-is("${label}") + dd`);
/** The text of what is chosen. */
const chosen = (page: Page, label: string) => panel(page).getByRole('region', { name: 'Field', exact: true }).getByLabel(label, { exact: true }).locator('option:checked');
const filter = (page: Page) => page.getByRole('searchbox', { name: /^Filter (fields|definitions and fields) of/ });

test('a field shows its properties, and its definition is kept apart', async ({ page }) => {
  await open(page);
  await expect(panel(page)).toContainText('complex_example/order-batch.udm.json');
  await filter(page).fill('batchId');
  await tree(page).getByRole('treeitem', { name: /^batchId/ }).click();
  await expect(panel(page).getByRole('heading', { name: 'batchId' })).toBeVisible();
  await expect(chosen(page, 'Required')).toHaveText('Yes');
  await expect(chosen(page, 'Nullable')).toHaveText('No');
  await expect(chosen(page, 'Role')).toHaveText('Attribute (XML)');
  await expect(chosen(page, 'Sensitive')).toHaveText(/Yes|No|Not decided/);
  await filter(page).fill('isHazmat');
  await tree(page).getByRole('treeitem', { name: /^isHazmat/ }).first().click();
  await expect(chosen(page, 'Default')).toHaveText('false');
});

test('references lead to a definition and from there to its places, with the keyboard', async ({ page }) => {
  await open(page);
  await filter(page).fill('priority');
  await tree(page).getByRole('treeitem', { name: /^priority/ }).focus();
  await page.keyboard.press('Enter');
  await expect(value(page, 'Type: OrderPriorityType', 'Allowed values')).toContainText('STANDARD');
  await panel(page).getByRole('button', { name: 'Show definition: OrderPriorityType' }).press('Enter');
  const definition = list(page).getByRole('treeitem', { name: /^OrderPriorityType/ });
  await expect(definition).toBeFocused();
  await expect(definition).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('radio', { name: 'Definitions' })).toBeChecked();
  await panel(page).getByRole('button', { name: /\/ priority$/ }).press('Enter');
  await expect(list(page).getByRole('treeitem', { name: /^priority/ })).toBeFocused();
  await expect(panel(page).getByRole('heading', { name: 'priority', exact: true })).toBeVisible();
});

test('the other view shows the same field, and the same place when coming back', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Expand all of ERP/ }).click();
  const all = tree(page).locator('[data-key$="/el_o_currency"]');
  await filter(page).fill('currency');
  await all.last().click();
  const key = await all.last().getAttribute('data-key');
  await page.getByTitle('Show each definition once').click();
  await expect(list(page).locator('[aria-selected="true"]')).toHaveAttribute('data-key', /^def_\w+\/el_o_currency$/);
  await page.getByTitle(/^Show the whole structure/).click();
  await expect(tree(page).locator('[aria-selected="true"]')).toHaveAttribute('data-key', key!);
});

test('anonymous definitions are named after their place and never with an ID', async ({ page }) => {
  await open(page);
  await page.getByTitle('Show each definition once').click();
  await list(page).getByRole('treeitem', { name: /^Anonymous definitions/ }).dblclick();
  await expect(list(page).getByRole('treeitem', { name: /^GlobalOrderBatch \/ Orders,/ })).toBeVisible();
  expect(await list(page).innerText()).not.toMatch(/\b(el|def)_/);
  await list(page).getByRole('treeitem', { name: /^GlobalOrderBatch \/ Orders,/ }).click();
  await expect(panel(page)).toContainText('Anonymous definition');
  await expect(panel(page)).toContainText('Belongs to');
  await page.getByRole('button', { name: 'About this schema' }).click();
  expect(await panel(page).innerText()).not.toMatch(/\b(el|def)_/);
});

test('the panel is resized, closed and stays closed', async ({ page }) => {
  await open(page);
  const handle = page.getByRole('separator', { name: 'Width of the properties' }), width = async () => Math.round((await panel(page).boundingBox())!.width);
  const before = await width();
  await handle.press('ArrowLeft');
  expect(await width()).toBe(before + 10);
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 3, 400); await page.mouse.down(); await page.mouse.move(box.x - 47, 400); await page.mouse.up();
  expect(await width()).toBe(before + 60);
  await page.getByRole('button', { name: 'Close the properties' }).click();
  const button = page.getByRole('button', { name: 'Properties', exact: true });
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await tree(page).getByRole('treeitem').first().click();
  await expect(panel(page)).toHaveCount(0);
  await page.reload();
  await expect(tree(page)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await button.click();
  expect(await width()).toBe(before + 60);
});

test('findings mark the row, are in the panel, and the list of problems leads to them', async ({ page }) => {
  const files = exampleFiles().filter(f => f.path === 'complex_example/order-batch.udm.json').map(f => ({ path: 'orders.udm.json', text: f.text!.replace('"def_o_metadata" } }', '"def_gone" } }').replace('"udmVersion"', '"owner": "ERP team",\n  "udmVersion"') }));
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('broken') }));
  await page.goto('/');
  await page.evaluate(async all => { const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('broken', { create: true }); for (const f of all) { const out = await (await root.getFileHandle(f.path, { create: true })).createWritable(); await out.write(f.text); await out.close(); } }, files);
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Schemas' }).click();
  await page.getByRole('tree', { name: 'Schemas' }).getByRole('treeitem', { name: TITLE }).click();
  // What the application does not know is still shown.
  await expect(panel(page)).toContainText('"owner"');
  await page.getByRole('button', { name: /1 error/ }).click();
  await page.getByRole('region', { name: 'Problems' }).getByRole('button', { name: /^Error/ }).click();
  const row = tree(page).getByRole('treeitem', { name: /^BatchMetadata, missing definition, .*has an error/ });
  await expect(row).toBeFocused();
  await expect(panel(page)).toContainText('does not exist in this schema');
  await expect(chosen(page, 'Type')).toHaveText('A definition that is not in this schema');
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await open(page);
  const scan = async () => { const { violations } = await new AxeBuilder({ page }).options({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze(); expect(violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]); };
  await scan();
  await filter(page).fill('priority');
  await tree(page).getByRole('treeitem', { name: /^priority/ }).click();
  await panel(page).getByText(/^Used in/).click();
  await scan();
  await page.getByTitle('Show each definition once').click();
  await scan();
});
