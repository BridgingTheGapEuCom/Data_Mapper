import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  (page as Page & { problems?: string[] }).problems = problems;
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
});
test.afterEach(({ page }) => expect((page as Page & { problems?: string[] }).problems).toEqual([]));

const show = (page: Page, list: string) => page.getByRole('navigation').getByRole('button', { name: list }).click();
const file = (page: Page, name: string) => page.getByRole('tree', { name: /^(Integrations|Mappings|Schemas|Example payloads)$/ }).getByRole('treeitem', { name });
const details = (page: Page) => page.locator('.document:not(.away)').getByRole('radio', { name: 'Details' }).check({ force: true });
const invoice = async (page: Page) => { await file(page, 'eShop order to invoice').click(); await details(page); };
const customer = async (page: Page) => { await file(page, 'CRM customer to Billing').click(); await details(page); };
const column = (page: Page, id: string) => page.locator(`[data-column="${id}"]`);
const row = (page: Page, columnId: string, key: string) => column(page, columnId).locator(`[data-key="${key}"]`);
const columnIds = (page: Page) => page.locator('[data-column]').evaluateAll(all => all.map(e => (e as HTMLElement).dataset.column));
const BODY = 'call_papi/part_p_invoices_request', LAYERS = ['call_eapi', 'call_papi', 'call_crm_sapi', 'call_crm', 'call_billing_sapi', 'call_billing'];

test.describe('documents', () => {
  test('several kinds of documents stay open, and an open one is not opened twice', async ({ page }) => {
    await invoice(page);
    await show(page, 'Mappings');
    await file(page, 'Create invoice: path').first().click();
    await show(page, 'Schemas');
    await file(page, 'ERP Global Order Batch').click();
    await show(page, 'Example payloads');
    await file(page, 'source.xml').click();
    await expect(page.getByRole('region', { name: /source\.xml/ })).toContainText('<');
    await show(page, 'Integrations');
    await invoice(page);
    await expect(page.getByRole('tab')).toHaveCount(4);
    await expect(page.getByRole('tab', { selected: true })).toContainText('eShop order to invoice');
  });

  test('tabs work with the keyboard', async ({ page }) => {
    await invoice(page);
    await customer(page);
    await page.getByRole('tab', { selected: true }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'eShop order to invoice' })).toBeFocused();
    await expect(page.getByRole('tabpanel')).toHaveCount(1);
    await page.keyboard.press('Delete');
    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(page.getByRole('tab', { name: 'CRM customer to Billing' })).toBeFocused();
  });

  test('the sidebar makes room when it closes, and everything comes back after a reload', async ({ page }) => {
    await invoice(page);
    const left = async () => (await column(page, 'call_eapi').boundingBox())!.x, before = await left();
    await row(page, 'call_papi', BODY).getByRole('button').click();
    await page.getByRole('separator', { name: 'Width of Process API, Create invoice', exact: true }).focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
    await show(page, 'Integrations');
    await expect(page.getByRole('tree', { name: 'Integrations' })).toHaveCount(0);
    expect(await left()).toBeLessThan(before - 200);
    await page.getByLabel('Theme').selectOption('dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(column(page, `view:${BODY}`)).toBeVisible();
    await expect(page.getByRole('tree', { name: 'Integrations' })).toHaveCount(0);
    expect((await column(page, 'call_papi').boundingBox())!.width).toBe(350);
  });

  test('the status bar shows the result of the checker', async ({ page }) => {
    await invoice(page);
    await expect(page.locator('footer')).toContainText(/0 errors\s*9 warnings\s*3 notes\s*3 mapped, 6 passed on unchanged, 5 required and not mapped/);
  });
});

test.describe('layers', () => {
  test('a part opens in its own column beside its layer; the others keep their width', async ({ page }) => {
    await invoice(page);
    expect(await columnIds(page)).toEqual(LAYERS);
    const widths = () => Promise.all(LAYERS.map(async id => (await column(page, id).boundingBox())!.width)), before = await widths();
    await row(page, 'call_papi', BODY).getByRole('button', { name: 'Open Body in its own column' }).click();
    expect(await columnIds(page)).toEqual(LAYERS.toSpliced(2, 0, `view:${BODY}`));
    expect(await widths()).toEqual(before);
    await page.getByRole('button', { name: /^Close the column Process API/ }).click();
    expect(await columnIds(page)).toEqual(LAYERS);
    await expect(page.locator(':focus')).toHaveAttribute('role', 'treeitem');
  });

  test('columns scroll by themselves, and headers and filters stay', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 420 });
    await invoice(page);
    for (const id of ['call_billing_sapi', 'call_billing']) await column(page, id).getByRole('button', { name: /^Expand all/ }).click();
    const tree = (id: string) => column(page, id).getByRole('tree');
    const filter = column(page, 'call_billing_sapi').getByRole('searchbox'), before = await filter.boundingBox();
    await tree('call_billing_sapi').evaluate(e => { e.scrollTop = 200; });
    expect(await tree('call_billing').evaluate(e => e.scrollTop)).toBe(0);
    expect(await filter.boundingBox()).toEqual(before);
    // The position is still there after another document was open.
    await customer(page);
    await invoice(page);
    expect(await tree('call_billing_sapi').evaluate(e => e.scrollTop)).toBe(200);
  });

  test('widths change with the mouse and have a minimum', async ({ page }) => {
    await invoice(page);
    const handle = page.getByRole('separator', { name: 'Width of Experience API, Create invoice' }), box = (await handle.boundingBox())!;
    const width = async () => (await column(page, 'call_eapi').boundingBox())!.width, other = (await column(page, 'call_papi').boundingBox())!.width;
    await page.mouse.move(box.x + 3, 400);
    await page.mouse.down();
    await page.mouse.move(box.x + 103, 400);
    expect(await width()).toBe(400);
    await page.mouse.move(100, 400);
    await page.mouse.up();
    expect(await width()).toBe(220);
    await page.mouse.move(700, 400);
    expect(await width()).toBe(220);
    expect((await column(page, 'call_papi').boundingBox())!.width).toBe(other);
  });

  test('a layer can be hidden', async ({ page }) => {
    await invoice(page);
    await page.getByText('Layers', { exact: true }).click();
    await page.getByRole('checkbox', { name: /^Process API/ }).uncheck();
    expect(await columnIds(page)).toEqual(LAYERS.filter(l => l !== 'call_papi'));
    await expect(page.getByText('Layers (1 hidden)')).toBeVisible();
  });

  test('messaging is not shown as HTTP', async ({ page }) => {
    await customer(page);
    const names = await column(page, 'call_eapi').getByRole('treeitem').evaluateAll(all => all.filter(e => e.getAttribute('aria-level') === '1').map(e => e.getAttribute('aria-label')));
    expect(names).toEqual(['Message', 'Acknowledgement status, Filled by "Customer acknowledgement"', 'Acknowledgement ACK, The customer was created, no content', 'Negative acknowledgement NACK, The customer was not created, no content'].map(x => expect.stringContaining(x.split(',')[0])));
  });

  test('a mapping definition shows every input and the output', async ({ page }) => {
    await show(page, 'Mappings');
    await page.locator('[data-key="mapping:bmdl-draft/order-to-invoice/mapping.bmdl.json:map_invoice_body"]').click();
    expect(await columnIds(page)).toEqual(['input:order', 'input:customer', 'input:priceList', 'output']);
  });
});

test.describe('schema trees', () => {
  test('everything works with the keyboard alone', async ({ page }) => {
    await invoice(page);
    await column(page, 'call_papi').getByRole('searchbox').focus();
    // Expand all, collapse all, the Mapping column and the tree; the other buttons need a selection.
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toHaveAttribute('aria-label', /^Request/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(focused).toHaveAttribute('data-key', BODY);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowRight');
    await expect(focused).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(focused).toHaveAttribute('aria-level', '4');
    await page.keyboard.press('Enter');
    await expect(focused).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(focused).toHaveAttribute('aria-expanded', 'false');
    // One Tab leaves the tree: first its width and the space after it, then the next layer.
    await page.keyboard.press('Tab');
    await expect(focused).toHaveAttribute('aria-label', /^Width of Process API/);
    await page.keyboard.press('Tab');
    await expect(focused).toHaveAttribute('aria-label', /^Space for connections after Process API/);
    await page.keyboard.press('Tab');
    await expect(focused).toHaveAttribute('aria-label', /^Filter fields of CRM System API/);
  });

  test('the button in the header opens the selected part in a column', async ({ page }) => {
    await invoice(page);
    await row(page, 'call_papi', BODY).click();
    await column(page, 'call_papi').locator('.tools').getByRole('button', { name: 'Open Body in its own column' }).press('Enter');
    await expect(column(page, `view:${BODY}`)).toBeVisible();
  });

  test('the filter finds closed fields and says how many', async ({ page }) => {
    await invoice(page);
    const crm = column(page, 'call_crm');
    await crm.getByRole('searchbox').fill('postal');
    await expect(crm.getByRole('treeitem', { name: /^postalCode/ })).toBeVisible();
    await expect(crm.getByRole('status')).toHaveText(/^\d+ fields match$/);
    await crm.getByRole('searchbox').press('Escape');
    await expect(crm.getByRole('treeitem', { name: /^postalCode/ })).toHaveCount(0);
  });

  test('names are shown, never IDs, and a field says what it is', async ({ page }) => {
    await show(page, 'Schemas');
    await file(page, 'ERP Global Order Batch').click();
    await page.getByRole('button', { name: /^Expand all of ERP/ }).click();
    const tree = page.getByRole('tree', { name: 'ERP Global Order Batch' });
    const text = await tree.innerText();
    expect(text).not.toMatch(/\b(el|def)_/);
    await page.getByRole('searchbox', { name: /^Filter fields of ERP/ }).fill('fulfillmentwarehouseid');
    await expect(tree.getByRole('treeitem', { name: /^FulfillmentWarehouseId, .*one of several options/ }).first()).toBeAttached();
  });

  test('a long tree keeps few rows in the page and does not lose the focus', async ({ page }) => {
    await show(page, 'Schemas');
    await file(page, 'ERP Global Order Batch').click();
    await page.setViewportSize({ width: 1440, height: 360 });
    await page.getByRole('button', { name: /^Expand all of ERP/ }).click();
    const tree = page.getByRole('tree', { name: 'ERP Global Order Batch' }), focused = page.locator(':focus');
    await tree.locator('[tabindex="0"]').focus();
    const first = await focused.getAttribute('data-key');
    await tree.evaluate(e => { e.scrollTop = e.scrollHeight; });
    await expect.poll(() => tree.getByRole('treeitem').count()).toBeLessThan(40);
    await expect(focused).toHaveAttribute('data-key', first!);
    await page.keyboard.press('End');
    await expect(focused).toBeInViewport();
    expect(await focused.getAttribute('data-key')).not.toBe(first);
  });
});

for (const theme of ['light', 'dark']) test(`no accessibility problems, ${theme}`, async ({ page }) => {
  await page.getByLabel('Theme').selectOption(theme);
  const scan = async () => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]);
  };
  await scan();
  await invoice(page);
  await row(page, 'call_papi', BODY).getByRole('button').click();
  await row(page, 'call_papi', BODY).click();
  await page.getByText('Layers', { exact: true }).click();
  await scan();
  await show(page, 'Schemas');
  await file(page, 'ERP Global Order Batch').click();
  await scan();
  await show(page, 'Example payloads');
  await file(page, 'source.xml').click();
  await scan();
  await page.getByRole('button', { name: 'Close project' }).click();
  await scan();
});
