import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { exampleFiles } from '../domain/examples';

const examples = path.resolve(import.meta.dirname, '../../../mapping_rules_format/bmdl-draft/invoice-integration');
const files = exampleFiles().filter(f => f.path.startsWith('bmdl-draft/invoice-integration/')).map(f => ({ path: f.path.replace('bmdl-draft/invoice-integration/', ''), text: f.text! }));

// The folder dialog cannot be automated. The browser's private file system gives the same kind of folder handle.
async function write(page: Page, list: { path: string; text: string }[]) {
  await page.evaluate(async all => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('shop', { create: true });
    for (const f of all) {
      let dir = root;
      const steps = f.path.split('/');
      for (const s of steps.slice(0, -1)) dir = await dir.getDirectoryHandle(s, { create: true });
      const out = await (await dir.getFileHandle(steps.at(-1)!, { create: true })).createWritable();
      await out.write(f.text);
      await out.close();
    }
  }, list);
}
const pick = (page: Page) => page.addInitScript(() => {
  Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('shop') });
});

test('a folder opens, shows outside changes after a reload, and can be reopened', async ({ page }) => {
  await pick(page);
  await page.goto('/');
  await write(page, [...files, { path: 'node_modules/x/integration.json', text: '{}' }]);
  await page.getByRole('button', { name: 'Open folder' }).click();
  const list = page.getByRole('tree', { name: 'Integrations' });
  await expect(list.getByRole('treeitem')).toHaveCount(1);
  await list.getByRole('treeitem').click();
  await expect(page.locator('footer')).toContainText('9 warnings');

  const doc = JSON.parse(files.find(f => f.path === 'integration.json')!.text);
  await write(page, [{ path: 'integration.json', text: JSON.stringify({ ...doc, name: 'Renamed outside' }) }]);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('tab')).toContainText('Renamed outside');

  await page.reload();
  await page.getByRole('button', { name: 'Reopen "shop"' }).click();
  await expect(page.getByRole('tab')).toContainText('Renamed outside');
});

test('broken files are listed as not valid and shown as text', async ({ page }) => {
  await pick(page);
  await page.goto('/');
  await write(page, files.map(f => f.path === 'mappings/crm.bmdl.json' ? { ...f, text: '{ "mappings": ' } : f));
  await page.getByRole('button', { name: 'Open folder' }).click();
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem').click();
  await expect(page.locator('footer')).toContainText(/[1-9]\d* error/);
  await page.getByRole('navigation').getByRole('button', { name: 'Mappings' }).click();
  await page.getByRole('treeitem', { name: /crm\.bmdl\.json, not valid/ }).click();
  await expect(page.getByRole('alert')).toContainText('This file is not valid');
});

test('without folder access, a read-only copy can be imported', async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker; });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Open folder' })).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import a read-only copy' }).click();
  await (await chooser).setFiles(examples);
  await page.getByRole('tree', { name: 'Integrations' }).getByRole('treeitem').click();
  await page.getByRole('radio', { name: 'Details' }).check({ force: true });
  await expect(page.locator('[data-column]')).toHaveCount(6);
  await expect(page.locator('footer')).toContainText('9 warnings');
});
