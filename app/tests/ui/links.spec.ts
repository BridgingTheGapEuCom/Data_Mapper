import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The ways between a mapping, an integration and the schemas that they use.
const problems: string[] = [];
test.use({ viewport: { width: 1500, height: 860 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
});
test.afterEach(() => expect(problems).toEqual([]));

const shown = (page: Page) => page.locator('.document:not(.away)');
const users = (page: Page) => shown(page).getByRole('region', { name: 'Used by', exact: true });
const inSchema = (page: Page) => shown(page).getByRole('button', { name: 'Show in schema' });
const field = (page: Page, column: string, name: RegExp) => shown(page).locator(`[data-column="${column}"]`).getByRole('treeitem', { name }).first();
async function openMapping(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await page.getByRole('tree', { name: 'Mappings' }).getByRole('treeitem', { name: /^Create invoice: body/ }).click();
  await shown(page).getByRole('button', { name: /^Expand all of Output/ }).click();
}
const pick = (page: Page, name: RegExp) => field(page, 'output', name).click({ position: { x: 110, y: 12 } });

test('a field leads to its schema, and from there back to the rule', async ({ page }) => {
  await openMapping(page);
  await expect(inSchema(page)).toHaveCount(0);
  await pick(page, /^firstName/);
  await inSchema(page).focus();
  await page.keyboard.press('Enter');
  await expect(shown(page).getByRole('treeitem', { name: /^firstName/ }).first()).toBeFocused();
  await expect(shown(page).getByRole('heading', { name: 'firstName' })).toBeVisible();
  await expect(users(page)).toContainText('Used by 1 mapping');
  await expect(users(page)).toContainText('Create invoice: body');
  await users(page).getByRole('button', { name: 'fills invoice.customer.firstName' }).click();
  await expect(field(page, 'output', /^firstName/)).toBeFocused();
  await expect(field(page, 'output', /^firstName/)).toHaveAttribute('aria-selected', 'true');
});

test('a message part leads to its definition, and from there back to the part', async ({ page }) => {
  await openMapping(page);
  await field(page, 'output', /^InvoiceRequest/).click({ position: { x: 110, y: 12 } });
  await inSchema(page).click();
  await expect(shown(page).getByRole('heading', { name: 'InvoiceRequest' })).toBeVisible();
  await expect(users(page)).toContainText('makes it');
  await expect(users(page)).toContainText(/Used by \d+ mappings? and \d+ integrations?/);
  await users(page).getByRole('button', { name: / of .+, / }).first().click();
  await expect(shown(page).getByRole('region', { name: 'Properties', exact: true }).getByLabel('Kind', { exact: true })).toBeFocused();
});

test('the buttons of the bar never cover each other', async ({ page }) => {
  await openMapping(page);
  await pick(page, /^invoice/);
  await expect(inSchema(page)).toBeVisible();
  for (const width of [1920, 1840, 1800, 1640, 1620, 1500, 1366, 1024]) {
    await page.setViewportSize({ width, height: 860 });
    await expect.poll(() => shown(page).locator('.bar').first().evaluate(bar => {
      const all = [...bar.querySelectorAll('button, summary, .modes label')].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect());
      return all.some((a, i) => all.slice(i + 1).some(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
    }), { message: `${width} px` }).toBe(false);
  }
});

for (const colorScheme of ['light', 'dark'] as const) test(`no accessibility problems, ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await openMapping(page);
  const scan = async () => { const { violations } = await new AxeBuilder({ page }).options({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'], rules: { 'label-content-name-mismatch': { enabled: true } } }).analyze(); expect(violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]); };
  await pick(page, /^firstName/);
  await scan();
  await inSchema(page).click();
  await expect(users(page)).toBeVisible();
  await scan();
});
