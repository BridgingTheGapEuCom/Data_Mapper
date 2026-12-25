import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1600, height: 900 }, actionTimeout: 5000 });
const problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
});
test.afterEach(() => expect(problems).toEqual([]));

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
const column = (page: Page, id: string) => page.locator(`[data-column="${id}"]`);
const field = (page: Page, id: string, name: string) => column(page, id).getByRole('treeitem', { name: new RegExp(`^${name},`) }).first();
const width = async (page: Page, id: string) => (await column(page, id).boundingBox())!.width;
async function dispatch(page: Page) {
  await nav(page, 'Mappings');
  await page.locator('[data-key$="map_dispatch_manifest"]').click();
  await nav(page, 'Mappings');
  await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
  await expect(field(page, 'output', 'SourceBatchRef')).toBeVisible();
}

test('the output says how each field is filled, without a click; inputs have no such column', async ({ page }) => {
  await dispatch(page);
  await expect(field(page, 'output', 'SourceBatchRef').locator('.cell')).toHaveText('← batch.batchId');
  await expect(field(page, 'output', 'ManifestId')).toHaveAccessibleName(/^ManifestId, string, “Generate a unique manifest ID\.”, required/);
  // Screen readers get all of a text that is cut on the screen.
  await expect(field(page, 'output', 'FullStreet')).toHaveAccessibleName(/if address\.StreetLine2 exists → .*; else → address\.StreetLine1/);
  await expect(column(page, 'input:batch').locator('.cell')).toHaveCount(0);
  await expect(column(page, 'input:batch').getByRole('button', { name: /Mapping column/ })).toHaveCount(0);
});

test('a cell opens the card of its operation, with the mouse and the keyboard', async ({ page }) => {
  await dispatch(page);
  const card = page.getByRole('dialog'), row = field(page, 'output', 'CarrierSCAC'), cell = row.locator('.cell button');
  await cell.click();
  await expect(card).toHaveAccessibleName('Rule in words');
  await expect(card).toContainText('Choose the carrier for this route.');
  await card.getByRole('button', { name: 'Expand the card' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(cell).toBeFocused();
  // Tab goes from a row to its cell; the arrow keys go on to the next row.
  await page.keyboard.press('ArrowDown');
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^ServiceLevel/);
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveText(/^lookup\(/);
  await page.keyboard.press('Enter');
  await expect(card).toHaveAccessibleName('Function lookup');
});

test('a condition is one operation with branches, and each branch can be reached', async ({ page }) => {
  await dispatch(page);
  await field(page, 'output', 'commercialDock').locator('.cell button').click();
  const card = page.getByRole('dialog');
  await expect(card.getByRole('listitem')).toHaveCount(2);
  await expect(card).toHaveAccessibleName('Condition for commercialDock');
  await expect(card.getByRole('listitem')).toHaveText(['if address.isResidential = true → false', 'else → true']);
  await expect(page.locator('.node')).toHaveText('if');
  await expect(page.locator('.node')).toHaveAccessibleName('Show the if and else branches. Condition → commercialDock');
  await expect(page.locator('.selection')).toHaveText('Condition → commercialDock');
  await expect(field(page, 'output', 'commercialDock')).toHaveAccessibleName(/filled by 1 operation\b/);
  await card.getByRole('listitem').nth(1).getByRole('button').click();
  await expect(card).toContainText('Only when');
  await card.getByRole('button', { name: 'Back to the list' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(2);
});

test('the column can be resized and hidden, and stays that way', async ({ page }) => {
  await dispatch(page);
  const total = await width(page, 'output'), other = await width(page, 'input:batch');
  const cell = async () => (await field(page, 'output', 'SourceBatchRef').locator('.cell').boundingBox())!, first = await cell();
  const heading = (await column(page, 'output').locator('.heading').boundingBox())!;
  expect(Math.abs(heading.x - first.x)).toBeLessThanOrEqual(1);
  // The boundary changes only the share of the fields.
  await page.getByRole('separator', { name: /^Boundary between the fields and the mapping of Output/ }).press('ArrowLeft');
  expect(await width(page, 'output')).toBe(total);
  expect((await cell()).width).toBe(first.width + 10);
  // The edge of the layer gives its width to the Mapping column.
  await page.getByRole('separator', { name: /^Width of Output/ }).press('ArrowRight');
  expect((await cell()).width).toBe(first.width + 20);
  await column(page, 'output').getByRole('button', { name: /^Hide the Mapping column/ }).click();
  expect(await width(page, 'output')).toBe(total - first.width - 10);
  await page.reload();
  await expect(column(page, 'output').locator('.cell')).toHaveCount(0);
  await column(page, 'output').getByRole('button', { name: /^Show the Mapping column/ }).click();
  expect((await cell()).width).toBe(first.width + 20);
  expect(await width(page, 'input:batch')).toBe(other);
});

test('in an integration it is about the message parts of that layer', async ({ page }) => {
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem', { name: 'eShop order to invoice' }).click();
  await page.getByRole('radio', { name: 'Details' }).check({ force: true });
  await nav(page, 'Integrations');
  const crm = column(page, 'call_crm_sapi');
  await expect(crm.locator('[data-key="call_crm_sapi/part_s_customer_path"], [data-key^="call_crm_sapi/"]').first().locator('.cell')).toContainText('mapping "Get customer: path parameters" (request: Process API Request Body)');
  await expect(field(page, 'call_crm_sapi', 'customerId').locator('.cell')).toHaveText('← request.order.customerId');
  // Layers that only pass data on have the column when it is asked for.
  const process = column(page, 'call_papi');
  await expect(process.locator('.cell')).toHaveCount(0);
  await process.getByRole('button', { name: /^Show the Mapping column/ }).click();
  await expect(process.getByRole('treeitem', { name: /^Body/ }).first().locator('.cell')).toHaveText('← Experience API Request Body, unchanged');
  // The whole text can be read without the mouse.
  await crm.getByRole('treeitem', { name: /^Path parameters/ }).locator('.cell button').press('Enter');
  await expect(page.getByRole('dialog')).toContainText('(request: Process API Request Body)');
});

for (const theme of ['light', 'dark']) test(`no accessibility problems, ${theme}`, async ({ page }) => {
  await page.getByLabel('Theme').selectOption(theme);
  await dispatch(page);
  await field(page, 'output', 'commercialDock').locator('.cell button').click();
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]);
});
