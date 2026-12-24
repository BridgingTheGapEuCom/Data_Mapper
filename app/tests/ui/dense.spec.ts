import { expect, test, type Locator, type Page } from '@playwright/test';

// Three inputs and an output, each with 90 rows, and lines from every input to the output: whatever a line could cover
// or take a click from is there.
const GROUPS = 9, FIELDS = 9, INPUTS = ['first', 'second', 'third'];
const each = (n: number) => Array.from({ length: n }, (_, i) => i);
const element = (id: string, name: string, type: object) => ({ id, name, role: 'property', required: false, nullable: false, type });
const schema = (id: string) => ({
  udmVersion: '0.1', id: `udm_${id}`, version: '0.1', name: `${id} schema`,
  definitions: [{ id: `def_${id}`, name: id, type: { object: { elements: each(GROUPS).map(g => element(`el_${id}_${g}`, `${id}Group${g}`, { object: { elements: each(FIELDS).map(f => element(`el_${id}_${g}_${f}`, `${id}Field${g}x${f}`, { builtin: 'string' })) } })) } } }],
});
const used = [...INPUTS, 'result'];
const mapping = {
  bmdlVersion: '0.1', id: 'bmdl_dense', version: '0.1', name: 'Dense', mappings: [{
    id: 'map_dense', name: 'Dense mapping', schemas: used.map(id => ({ document: `udm_${id}`, version: '0.1' })),
    inputs: INPUTS.map(name => ({ name, type: { document: `udm_${name}`, definition: `def_${name}` } })), output: { document: 'udm_result', definition: 'def_result' },
    operations: each(GROUPS).flatMap(g => each(FIELDS).map(f => {
      const from = INPUTS[(g + f) % 3], [a, b] = [(g + 1) % GROUPS, (f * 2) % FIELDS];
      return { id: `op_${g}_${f}`, map: { source: { from, path: [`el_${from}_${a}`, `el_${from}_${a}_${b}`] }, target: [`el_result_${g}`, `el_result_${g}_${f}`] } };
    })),
  }],
};
const files = [...used.map(id => ({ path: `${id}.udm.json`, text: JSON.stringify(schema(id)) })), { path: 'dense.bmdl.json', text: JSON.stringify(mapping) }];

test.use({ viewport: { width: 1700, height: 860 }, actionTimeout: 5000 });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('dense') }));
  await page.goto('/');
  await page.evaluate(async all => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('dense', { create: true });
    for (const f of all) {
      const out = await (await root.getFileHandle(f.path, { create: true })).createWritable();
      await out.write(f.text);
      await out.close();
    }
  }, files);
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await page.getByRole('treeitem', { name: /^Dense mapping/ }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await expandAll(page);
  await expect(lines(page).nth(20)).toBeAttached();
});

const expandAll = (page: Page) => page.getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
const lines = (page: Page) => page.locator('g[data-relation]');
const column = (page: Page, id: string) => page.locator(`[data-column="${id}"]`);
const tree = (page: Page, id: string) => column(page, id).getByRole('tree');
const field = (page: Page, id: string, name: string) => column(page, id).getByRole('treeitem', { name: new RegExp(`^${name},`) });
const mode = (page: Page, name: string) => page.getByRole('radio', { name, exact: true }).check({ force: true });
const MIDDLE = ['input:second', 'input:third'];

/** The largest difference of a colour, from 0 to 255. Icons can be smoothed a little differently; a line is far more. */
const difference = (page: Page, ...images: Buffer[]) => page.evaluate(async all => {
  const [a, b] = await Promise.all(all.map(async text => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(text), c => c.charCodeAt(0))])), canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    canvas.drawImage(image, 0, 0);
    return canvas.getImageData(0, 0, image.width, image.height).data;
  }));
  return a.length === b.length ? a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0) : 255;
}, images.map(i => i.toString('base64')));
/** The columns look the same with and without lines. */
async function untouched(page: Page, shown = 'All') {
  await page.mouse.move(2, 2);
  const look = async () => { await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); return Promise.all(MIDDLE.map(id => tree(page, id).screenshot())); };
  await mode(page, shown);
  await expect(lines(page).first()).toBeAttached();
  const withLines = await look();
  await mode(page, 'Hide');
  await expect(lines(page)).toHaveCount(0);
  const without = await look();
  await mode(page, shown);
  for (const [i, image] of withLines.entries()) expect(await difference(page, image, without[i]), `${MIDDLE[i]}, ${shown}`).toBeLessThanOrEqual(8);
}
/** Every point of a line that the mouse can reach is outside the columns. */
const reachable = (page: Page) => page.evaluate(() => {
  const found = { gutter: 0, column: 0 };
  const boxes = [...document.querySelectorAll('[data-column]')].map(e => e.getBoundingClientRect());
  for (let x = 0; x < innerWidth; x += 7) for (let y = 215; y < innerHeight - 30; y += 7) {
    if (document.elementFromPoint(x, y)?.closest('g[data-relation]')) found[boxes.some(b => x >= b.left && x < b.right) ? 'column' : 'gutter']++;
  }
  return found;
});

test('no line is seen or reached in a column, in any state of the workspace', async ({ page }) => {
  await untouched(page);
  await field(page, 'output', 'resultField0x0').locator('.name').click();
  await untouched(page, 'Focus');
  await untouched(page);
  const check = async () => { const at = await reachable(page); expect(at.column).toBe(0); expect(at.gutter).toBeGreaterThan(20); };
  await check();

  await tree(page, 'input:second').evaluate(e => { e.scrollTop = 333; });
  await tree(page, 'input:third').evaluate(e => { e.scrollTop = 1010; });
  await untouched(page);
  await check();

  await page.getByRole('separator', { name: /^Width of second/ }).press('Home');
  await page.getByRole('separator', { name: /^Space for connections after first/ }).press('Home');
  await page.getByRole('separator', { name: /^Space for connections after second/ }).focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await untouched(page);
  await check();

  await column(page, 'input:second').getByRole('searchbox').fill('x3');
  await untouched(page);
  await page.setViewportSize({ width: 1200, height: 640 });
  await page.locator('.columns').evaluate(e => { e.scrollLeft = 250; });
  await untouched(page);
  await check();
});

test('fields and their arrows work where lines go behind them', async ({ page }) => {
  // The rows at whose borders lines go in.
  const at = await lines(page).locator('.line').evaluateAll(all => all.map(e => e.getAttribute('d')!.split(/(?=M)/)).filter(p => p.length > 1).map(p => Number(p[0].match(/-?\d+$|-?\d+(?=\s*$)/)![0])));
  expect(at.length).toBeGreaterThan(10);
  const top = (await tree(page, 'input:second').boundingBox())!, card = page.getByRole('dialog');
  for (const y of [...new Set(at)].filter(v => v > 10 && v < top.height - 10).slice(0, 8)) for (const x of [150, 230]) {
    await page.mouse.click(top.x + x, top.y + y);
    const row = tree(page, 'input:second').locator('[aria-selected="true"]'), box = (await row.boundingBox())!;
    expect(top.y + y).toBeGreaterThanOrEqual(box.y - 1);
    expect(top.y + y).toBeLessThanOrEqual(box.y + box.height + 1);
    await expect(card).toHaveCount(0);
    await expect(page.locator('g.chosen')).toHaveCount(0);
  }
  const group = field(page, 'input:second', 'secondGroup0');
  await group.locator('.twist').click();
  await expect(group).toHaveAttribute('aria-expanded', 'false');
  await group.locator('.twist').click();
  await expect(group).toHaveAttribute('aria-expanded', 'true');
});

test('dragging starts at the field, not at a line', async ({ page }) => {
  // Mapping by dragging comes later. This makes a row draggable to see that nothing takes the pointer from it.
  const row = field(page, 'input:second', 'secondField0x4');
  await row.evaluate(e => {
    (e as HTMLElement).draggable = true;
    e.addEventListener('dragstart', d => { document.body.dataset.dragged = (d.target as HTMLElement).dataset.key; });
  });
  const box = (await row.boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 1);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 30, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('body')).toHaveAttribute('data-dragged', /el_second_0_4$/);
});

test('a line behind columns can be selected in every gutter, and ends only at its fields', async ({ page }) => {
  const far = lines(page).filter({ has: page.locator('.line') }), index = await far.evaluateAll(all => all.findIndex(g => g.querySelector('.line')!.getAttribute('d')!.split('M').length === 4 && !g.querySelector('path.end')));
  expect(index).toBeGreaterThanOrEqual(0);
  const relation = await far.nth(index).getAttribute('data-relation'), line = page.locator(`g[data-relation="${relation}"]`);
  await expect(line.locator('.end')).toHaveCount(2);
  const inside = async (e: Locator, ids: string[]) => {
    const p = (await e.boundingBox())!, x = p.x + p.width / 2;
    for (const id of ids) { const b = (await column(page, id).boundingBox())!; if (Math.min(Math.abs(b.x - x), Math.abs(b.x + b.width - x)) < 12) return true; }
    return false;
  };
  // No dot is beside a column that has no part in it.
  for (const end of await line.locator('.end').all()) expect(await inside(end, MIDDLE)).toBe(false);

  for (const gutter of [0, 1, 2]) {
    await field(page, 'output', 'resultGroup0').locator('.name').click();
    await mode(page, 'All');
    // In a dense mapping another line can be on top, so a point is looked for where this one is.
    const point = await line.evaluate((g, n) => {
      const hit = g.querySelector<SVGPathElement>('.hit')!, part = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      part.setAttribute('d', hit.getAttribute('d')!.split(/(?=M)/)[n]);
      const m = hit.getScreenCTM()!, long = part.getTotalLength();
      for (let i = 1; i < 200; i++) {
        const p = part.getPointAtLength(long * i / 200), x = p.x * m.a + m.e, y = p.y * m.d + m.f;
        if (document.elementFromPoint(x, y)?.closest('g') === g) return { x, y };
      }
    }, gutter);
    expect(point, `gutter ${gutter}`).toBeDefined();
    await page.mouse.click(point!.x, point!.y);
    await expect(page.locator('g.chosen')).toHaveAttribute('data-relation', relation!);
  }
  // The columns in between are not marked as part of it.
  for (const id of MIDDLE) await expect(column(page, id).locator('.related, [aria-selected="true"]')).toHaveCount(0);
  await expect(column(page, 'input:first').locator('.related')).toHaveCount(1);
});

test('the keyboard works as without lines', async ({ page }) => {
  const visit = async () => {
    await field(page, 'input:second', 'secondGroup0').focus();
    const keys: (string | null)[] = [];
    for (const k of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter', 'ArrowLeft', 'ArrowLeft', 'ArrowRight', 'End', 'Home']) {
      await page.keyboard.press(k);
      keys.push(await page.locator(':focus').getAttribute('data-key'));
    }
    return keys;
  };
  const withLines = await visit();
  await mode(page, 'Hide');
  expect(await visit()).toEqual(withLines);
  expect(new Set(withLines).size).toBeGreaterThan(4);
});
