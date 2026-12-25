import { expect, test, type Page } from '@playwright/test';
import type { BmdlDocument, IntegrationDocument } from '../../src/domain/formats';
import { openProject, Schemas } from '../../src/domain/project';
import { exampleFiles } from '../domain/examples';
import { Author, button, footer, front, newMapping, openFolder, readFiles, saysOf, saysOfIntegration, writeIntegration } from './author';

// The scenarios of plan 4, from start to end: the examples are written again from their schemas, only with the
// application, and then say the same as the files that were written by hand.
const problems: string[] = [];
test.use({ viewport: { width: 2200, height: 2600 }, actionTimeout: 5000 });
test.beforeEach(({ page }) => { test.setTimeout(150_000); problems.length = 0; page.on('pageerror', e => problems.push(String(e))); page.on('console', m => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); }); });
test.afterEach(() => expect(problems).toEqual([]));

const files = (from: string) => exampleFiles().filter(f => f.path.startsWith(from)).map(f => ({ path: `work/${f.path.slice(from.length)}`, text: f.text! }));
const json = <T>(text: string) => JSON.parse(text) as T;
/** Undo takes back everything that was written, and redo brings all of it back. */
async function backAndForth(page: Page) {
  for (const name of [/^Undo/, /^Redo/]) {
    const step = button(page, name);
    let n = 0;
    for (; await step.isEnabled(); n++) await step.click();
    expect(n).toBeGreaterThan(5);
    if (String(name) === '/^Undo/') await expect(footer(page)).toContainText('Not saved');
  }
  await expect(footer(page)).toContainText('Saved');
}
const status = (text: string) => text.match(/\d+ errors?/)![0];

const row = (page: Page, column: string, name: string) => front(page).locator(`[data-column="${column}"]`).getByRole('treeitem', { name: new RegExp(`^${name}\\b`) }).first();
const expandAll = (page: Page) => front(page).getByRole('button', { name: /^Expand all of/ }).evaluateAll(all => all.forEach(b => (b as HTMLElement).click()));
const columnOf = async (page: Page, title: string) => (await front(page).locator('[data-column]').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).first().getAttribute('data-column'))!;
/** Each field says which of the two answers it comes from. */
async function origins(page: Page) {
  await expandAll(page);
  const billing = await columnOf(page, 'Billing System API');
  for (const [name, from] of [['firstName', 'CRM System API'], ['purchaseDate', 'Process API']]) {
    await row(page, billing, name).locator('.cell').getByRole('button').click();
    await expect(page.getByRole('dialog')).toContainText(from);
    await page.keyboard.press('Escape');
  }
}
/** A message queue answers with ACK or NACK, and a table does not answer. */
async function answers(page: Page) {
  const messaging = front(page).locator('[data-column]').filter({ hasText: 'Receive customer' }).first(), table = front(page).locator('[data-column]').filter({ hasText: 'Customer table' }).first();
  await expect(messaging).toContainText('Acknowledgement ACK');
  await expect(messaging).toContainText('Negative acknowledgement NACK');
  await expect(table).not.toContainText(/Response|cknowledgement|Error/);
}

for (const [scenario, folder, check, look] of [['A and B: REST with two inputs', 'bmdl-draft/invoice-integration/', origins, { colorScheme: 'light', width: 2200, height: 2600 }], ['D: messaging, REST and JDBC', 'bmdl-draft/customer-integration/', answers, { colorScheme: 'dark', width: 1366, height: 768 }]] as const) test(`${scenario}: a whole integration is written from its schemas`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: look.colorScheme });
  await page.setViewportSize({ width: look.width, height: look.height });
  const all = files(folder), doc = json<IntegrationDocument>(all.find(f => f.path === 'work/integration.json')!.text), before = all.filter(f => f.path.includes('/mappings/')).map(f => json<BmdlDocument>(f.text)), schemas = all.filter(f => f.path.includes('/schemas/'));
  await openFolder(page, schemas);
  await writeIntegration(page, doc, before, openProject(all), 'work');
  await expect(footer(page)).toContainText('0 errors');
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  const now = await readFiles(page), made = Object.entries(now).filter(([p]) => p.endsWith('.bmdl.json')).map(([, t]) => json<BmdlDocument>(t)), mappings = made.flatMap(d => d.mappings);
  for (const m of before.flatMap(d => d.mappings)) expect(saysOf(mappings.find(x => x.name === m.name)!, mappings)).toEqual(saysOf(m, before.flatMap(d => d.mappings)));
  expect(saysOfIntegration(json(now['work/integration.json']), mappings)).toEqual(saysOfIntegration(doc, before.flatMap(d => d.mappings)));
  for (const s of schemas) expect(now[s.path]).toBe(s.text);
  // The same after the project is read again, and nothing is written only by looking at it.
  await button(page, 'Reload').click();
  await expect(footer(page)).toContainText('0 errors');
  await front(page).getByText('Details', { exact: true }).click();
  await check(page);
  await expect(footer(page)).toContainText('Saved');
  expect(await readFiles(page)).toEqual(now);
});

for (const [scenario, from, names] of [
  ['C: rows, groups, loops, conditions and reuse', 'complex_example/', ['mapping.bmdl.json', 'order-batch.udm.json', 'warehouse-master.udm.json', 'dispatch-manifest.udm.json']],
  ['C: loops inside loops and values in them', 'bmdl-draft/', ['mapping.bmdl.json', 'source.udm.json', 'target.udm.json']],
] as const) test(`${scenario}: the mappings are written from their schemas`, async ({ page }) => {
  const all = files(from).filter(f => (names as readonly string[]).includes(f.path.slice(5))), before = json<BmdlDocument>(all.find(f => f.path.endsWith('bmdl.json'))!.text), schemas = all.filter(f => f.path.endsWith('.udm.json')), project = openProject(all);
  const pathOf = (id: string) => schemas.find(s => json<{ id: string }>(s.text).id === id)!.path;
  await openFolder(page, schemas);
  let file: string | undefined;
  // What another mapping uses has to be there first.
  for (const m of [...before.mappings].reverse()) {
    await newMapping(page, m, file, pathOf);
    file ??= (await footer(page).innerText()).match(/\S+\.bmdl\.json/)![0];
    await new Author(page, m, before.mappings, new Schemas(project, m.schemas, 'work')).all();
  }
  expect(status(await footer(page).innerText())).toBe('0 errors');
  await page.keyboard.press('Control+s');
  await expect(footer(page)).toContainText('Saved');
  const text = (await readFiles(page))[file!], now = json<BmdlDocument>(text).mappings;
  for (const m of before.mappings) expect(saysOf(now.find(x => x.name === m.name)!, now)).toEqual(saysOf(m, before.mappings));
  await backAndForth(page);
  await button(page, 'Reload').click();
  await expect(footer(page)).toContainText('0 errors');
  expect((await readFiles(page))[file!]).toBe(text);
});
