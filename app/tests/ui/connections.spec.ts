import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1900, height: 950 }, actionTimeout: 5000 });
const problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems.length = 0;
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the examples' }).click();
});
test.afterEach(() => expect(problems).toEqual([]));

const open = async (page: Page, name: string) => {
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem', { name }).click();
  await page.locator('.document:not(.away)').getByRole('radio', { name: 'Details' }).check({ force: true });
  await page.getByRole('navigation').getByRole('button', { name: 'Integrations' }).click();
};
const customer = async (page: Page) => {
  await open(page, 'CRM customer to Billing');
  for (const id of ['call_sapi', 'call_billing']) await column(page, id).getByRole('button', { name: /^Expand all/ }).click();
};
const column = (page: Page, id: string) => page.locator(`[data-column="${id}"]`);
const field = (page: Page, columnId: string, name: string) => column(page, columnId).getByRole('treeitem', { name: new RegExp(`^${name},`) }).first();
const mode = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const lines = (page: Page) => page.locator('svg g[data-relation]');
const card = (page: Page) => page.getByRole('dialog');

test.describe('modes', () => {
  test('All shows everything, and dims what is not related to the selection', async ({ page }) => {
    await customer(page);
    const all = await lines(page).count();
    expect(all).toBeGreaterThan(8);
    await expect(page.locator('g.dim')).toHaveCount(0);
    await field(page, 'call_billing', 'STREET').locator('.name').click();
    await expect(lines(page)).toHaveCount(all);
    await expect(page.locator('g.strong')).toHaveCount(2);
    await expect(page.locator('g.dim')).toHaveCount(all - 2);
    await expect(page.locator('g.dim').first()).toHaveCSS('opacity', '0.4');
  });

  test('Focus shows only the lines of the selection, Hide none; the choice is kept', async ({ page }) => {
    await customer(page);
    await mode(page, 'Focus').check({ force: true });
    await expect(lines(page)).toHaveCount(0);
    await field(page, 'call_billing', 'STREET').locator('.name').click();
    await expect(lines(page)).toHaveCount(2);
    await mode(page, 'Hide').check({ force: true });
    await expect(lines(page)).toHaveCount(0);
    await page.reload();
    await expect(mode(page, 'Hide')).toBeChecked();
    // The mappings can still be found.
    await field(page, 'call_billing', 'STREET').getByRole('button', { name: 'Show the mappings of STREET' }).click();
    await expect(card(page)).toContainText('addresses / street');
  });
});

test.describe('lines', () => {
  const ends = (page: Page) => page.locator('g.strong circle').evaluateAll(all => all.map(c => { const r = c.getBoundingClientRect(); return Math.round(r.y + r.height / 2); }).sort((a, b) => a - b));
  const middle = async (page: Page, id: string, name: string) => { const b = (await field(page, id, name).boundingBox())!; return Math.round(b.y + b.height / 2); };

  test('end at their fields, also after scrolling and closing', async ({ page }) => {
    await customer(page);
    await mode(page, 'Focus').check({ force: true });
    await field(page, 'call_billing', 'DOOR_NUM').locator('.name').click();
    const check = async () => expect.poll(async () => {
      const at = await ends(page), wanted = [await middle(page, 'call_billing', 'DOOR_NUM'), await middle(page, 'call_sapi', 'doorNumber')];
      return wanted.every(y => at.some(e => Math.abs(e - y) <= 1));
    }).toBe(true);
    await check();
    await column(page, 'call_sapi').getByRole('tree').evaluate(e => { e.scrollTop = 60; });
    await check();
    // A closed object stands for its fields.
    await field(page, 'call_sapi', 'addresses').press('ArrowLeft');
    const y = await middle(page, 'call_sapi', 'addresses');
    await expect.poll(async () => (await ends(page)).some(e => Math.abs(e - y) <= 1)).toBe(true);
  });

  test('stay out of the columns', async ({ page }) => {
    await open(page, 'eShop order to invoice');
    await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
    await expect(lines(page).first()).toBeAttached();
    const top = await page.locator('[data-column] [role="treeitem"]').evaluateAll(all => all.every(e => {
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
      return x < 0 || x > innerWidth || y > e.closest('[role="tree"]')!.getBoundingClientRect().bottom || !document.elementFromPoint(x, y)?.closest('svg g[data-relation]');
    }));
    expect(top).toBe(true);
  });

  test('the space for them can be widened, with the mouse and the keyboard, and stays', async ({ page }) => {
    await customer(page);
    const handle = page.getByRole('separator', { name: 'Space for connections after Billing System API' });
    const gap = async () => { const a = (await column(page, 'call_sapi').boundingBox())!, b = (await column(page, 'call_billing').boundingBox())!; return b.x - a.x - a.width; };
    expect(await gap()).toBe(56);
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 3, 400);
    await page.mouse.down();
    await page.mouse.move(box.x + 203, 400);
    await page.mouse.up();
    expect(await gap()).toBe(256);
    const width = (await column(page, 'call_sapi').boundingBox())!.width;
    await handle.press('ArrowRight');
    expect(await gap()).toBe(266);
    expect((await column(page, 'call_sapi').boundingBox())!.width).toBe(width);
    await page.reload();
    expect(await gap()).toBe(266);
  });

  test('a click near a line selects it; its card opens from the button on the line', async ({ page }) => {
    await customer(page);
    const at = await page.locator('g[data-relation] .hit').first().evaluate((p: SVGPathElement) => {
      const q = p.getPointAtLength(p.getTotalLength() / 2), m = p.getScreenCTM()!;
      return { x: q.x * m.a + m.e, y: q.y * m.d + m.f - 5 };
    });
    await page.mouse.click(at.x, at.y);
    await expect(card(page)).toHaveCount(0);
    const node = page.locator('.node');
    await expect(node).toBeFocused();
    await expect(node).toHaveAccessibleName(/^Show the mapping\. .+ → /);
    await expect(page.locator('g.chosen')).not.toHaveCount(0);
    const width = (s: string) => page.locator(s).first().evaluate(e => parseFloat(getComputedStyle(e).strokeWidth));
    expect(await width('g.chosen .line')).toBeGreaterThan(await width('g.dim .line'));
    await page.keyboard.press('Enter');
    await expect(card(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(node).toBeFocused();
    await expect(page.locator('g.chosen')).not.toHaveCount(0);
  });
});

test.describe('a mapping with several inputs', () => {
  const dispatch = async (page: Page) => {
    await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
    await page.locator('[data-key$="map_dispatch_manifest"]').click();
    await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
    await page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
    await expect(lines(page).first()).toBeAttached();
  };
  const BATCH = 'input:batch', MASTER = 'input:masterData';
  /** For every line: the height at which it goes behind a column, and those of its ends. */
  const passes = (page: Page) => page.locator('g[data-relation] .line').evaluateAll(all => all.map(e => e.getAttribute('d')!.split(/(?=M)/).map(p => [...p.matchAll(/-?\d+/g)].map(m => Number(m[0]))))
    .filter(segments => segments.length === 2).map(([a, b]) => ({ from: a[1], to: b.at(-1)!, at: a.at(-1)!, out: b[1] })));

  for (const width of [1100, 1440, 1900]) test(`lines take the direct way and go behind a column between rows, ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await dispatch(page);
    for (const scroll of [0, 13, 400]) {
      await column(page, BATCH).getByRole('tree').evaluate((e, y) => { e.scrollTop = y; }, scroll);
      await column(page, 'output').getByRole('tree').evaluate((e, y) => { e.scrollTop = y; }, scroll / 2);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const all = await passes(page);
      expect(all.length).toBeGreaterThan(5);
      for (const p of all) {
        expect(p.out).toBe(p.at);
        // Half a row is needed to get to the border between two rows.
        expect(p.at).toBeGreaterThanOrEqual(Math.min(p.from, p.to) - 18);
        expect(p.at).toBeLessThanOrEqual(Math.max(p.from, p.to) + 18);
        const inRow = ((p.at % 28) + 28) % 28;
        expect(Math.min(inRow, 28 - inRow)).toBeLessThanOrEqual(3);
      }
    }
  });

  test('the passed column still works, also where a line passes', async ({ page }) => {
    await dispatch(page);
    await field(page, MASTER, 'facilityName').locator('.name').click();
    await expect(field(page, MASTER, 'facilityName')).toHaveAttribute('aria-selected', 'true');
    // Only its own lines are selected: none that goes behind it to another column.
    expect(await page.locator('g.strong .line').evaluateAll(all => all.every(e => e.getAttribute('d')!.split('M').length === 2))).toBe(true);
  });

  test('the bar names the selected operation and opens its card', async ({ page }) => {
    await dispatch(page);
    await field(page, 'output', 'CarrierSCAC').locator('.name').click();
    const bar = page.getByRole('button', { name: 'Rule in words: countryCode and 2 more → CarrierSCAC' }).and(page.locator('.selection'));
    await bar.press('Enter');
    await expect(card(page)).toHaveAccessibleName('Rule in words');
    const inside = (await card(page).boundingBox())!, all = (await page.locator('.workspace').first().boundingBox())!;
    expect(inside.y + inside.height).toBeLessThanOrEqual(all.y + all.height);
    await page.keyboard.press('Escape');
    await expect(bar).toBeFocused();
  });

  test('related fields are revealed only on request, with the keyboard, also in closed objects', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 520 });
    await dispatch(page);
    await page.getByRole('button', { name: /^Collapse all of batch/ }).click();
    await field(page, 'output', 'CarrierSCAC').locator('.name').click();
    const tree = column(page, BATCH).getByRole('tree');
    expect(await tree.evaluate(e => e.scrollTop)).toBe(0);
    await expect(field(page, BATCH, 'priority')).toHaveCount(0);
    const before = await column(page, 'output').getByRole('tree').evaluate(e => e.scrollTop);
    await page.getByRole('button', { name: 'Reveal related fields' }).press('Enter');
    await expect(field(page, BATCH, 'priority')).toBeInViewport();
    await expect(field(page, MASTER, 'countryCode')).toBeInViewport();
    expect(await tree.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
    expect(await column(page, 'output').getByRole('tree').evaluate(e => e.scrollTop)).toBe(before);
    await expect(page.getByRole('status').filter({ hasText: 'Related fields shown in 3 columns' })).toHaveCount(1);
  });

  test('free width goes to the columns, not to the space between them', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await dispatch(page);
    const boxes = () => Promise.all([BATCH, MASTER, 'output'].map(async id => (await column(page, id).boundingBox())!));
    const [a, b, c] = await boxes();
    expect(a.width).toBeGreaterThan(320);
    expect(c.width).toBe(a.width + 280);
    expect(b.x - a.x - a.width).toBe(56);
    expect(c.x + c.width).toBeGreaterThan(1400);
    // One column can be resized without a change to the others.
    await page.getByRole('separator', { name: /^Width of masterData/ }).press('ArrowLeft');
    const after = await boxes();
    expect(after.map(x => x.width)).toEqual([a.width, b.width - 10, c.width]);
  });
});

test.describe('operation card', () => {
  test('works with the keyboard, grows as the same element, and gives the focus back', async ({ page }) => {
    await customer(page);
    const row = field(page, 'call_billing', 'STREET');
    await row.locator('.name').click();
    await column(page, 'call_billing').locator('.tools').getByRole('button', { name: 'Show the mappings of STREET' }).press('Enter');
    await expect(card(page)).toHaveAccessibleName('Copy');
    await expect(card(page)).toContainText('Read throughbillingAddress');
    await expect(card(page)).toContainText('Warning: The lookup "billingAddress" may find nothing');
    const small = (await card(page).boundingBox())!;
    await card(page).evaluate(e => { (e as HTMLElement).dataset.same = 'yes'; });
    await card(page).getByRole('button', { name: 'Expand the card' }).press('Enter');
    expect((await card(page).boundingBox())!.width).toBeGreaterThan(1500);
    await expect(card(page)).toHaveAttribute('data-same', 'yes');
    await expect(card(page).getByRole('region', { name: 'The operation in the file' })).toContainText('"map"');
    await expect(card(page).getByRole('button', { name: 'Collapse the card' })).toBeFocused();
    await page.keyboard.press('Escape');
    expect(await card(page).boundingBox()).toEqual(small);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await expect(row).toBeFocused();
  });

  test('a field with several operations offers a choice', async ({ page }) => {
    await customer(page);
    const type = column(page, 'call_sapi').getByRole('treeitem', { name: /^type,.*read by \d+ operations/ }).first();
    await type.getByRole('button', { name: 'Show the mappings of type' }).click();
    await expect(card(page)).toHaveAccessibleName('Mappings of type');
    await card(page).getByRole('listitem').first().getByRole('button').click();
    await expect(card(page)).toContainText('Fills');
    await card(page).getByRole('button', { name: 'Back to the list' }).click();
    await expect(card(page)).toHaveAccessibleName('Mappings of type');
  });

  test('does not cover its field at the right edge', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await customer(page);
    await field(page, 'call_billing', 'STREET').getByRole('button', { name: /^Show the mappings/ }).click();
    const box = (await card(page).boundingBox())!, row = (await field(page, 'call_billing', 'STREET').boundingBox())!;
    expect(box.x + box.width <= row.x || box.x >= row.x + row.width).toBe(true);
  });

  test('its field names lead to the fields', async ({ page }) => {
    await customer(page);
    await field(page, 'call_billing', 'STREET').getByRole('button', { name: /^Show the mappings/ }).click();
    await card(page).getByRole('button', { name: 'addresses / street' }).click();
    await expect(field(page, 'call_sapi', 'street')).toBeFocused();
    await expect(field(page, 'call_sapi', 'street')).toHaveAttribute('aria-selected', 'true');
  });
});

test.describe('problems', () => {
  test('lead to the operation, also in a closed object of a hidden layer', async ({ page }) => {
    await open(page, 'eShop order to invoice');
    await page.getByText('Layers', { exact: true }).click();
    await page.getByRole('checkbox', { name: /^Billing System API/ }).uncheck();
    await page.locator('footer').getByRole('button').click();
    await page.getByRole('region', { name: 'Problems' }).getByRole('button', { name: /Invoice \/ customer \/ firstName/ }).click();
    await expect(card(page)).toContainText('Warning: Invoice / customer / firstName: optional source, required target');
    await expect(field(page, 'call_billing_sapi', 'firstName')).toBeInViewport();
  });

  test('a part without a mapping is selected', async ({ page }) => {
    await open(page, 'eShop order to invoice');
    await page.locator('footer').getByRole('button').click();
    await page.getByRole('region', { name: 'Problems' }).getByRole('button', { name: /Request Headers has no mapping Process API/ }).click();
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', /^Headers, No mapping yet.*has a warning/);
    await expect(card(page)).toHaveCount(0);
  });
});

for (const theme of ['light', 'dark']) test(`no accessibility problems, ${theme}`, async ({ page }) => {
  await page.getByLabel('Theme').selectOption(theme);
  await customer(page);
  await page.locator('footer').getByRole('button').click();
  await field(page, 'call_billing', 'STREET').getByRole('button', { name: /^Show the mappings/ }).click();
  const scan = async () => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => `${n.target} ${n.failureSummary}`).join(' | ')}`)).toEqual([]);
  };
  await scan();
  await card(page).getByRole('button', { name: 'Expand the card' }).click();
  await scan();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.node')).toHaveCount(1);
  await scan();
});
