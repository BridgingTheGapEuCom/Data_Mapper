import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Uses the Chromium of the system when there is one; otherwise run "npx playwright install chromium" first.
const chromium = process.env.CHROMIUM ?? '/usr/bin/chromium';
export default defineConfig({
  testDir: 'tests/ui',
  fullyParallel: true,
  use: { baseURL: 'http://localhost:4179', viewport: { width: 1440, height: 860 }, launchOptions: { ...existsSync(chromium) && { executablePath: chromium } } },
  // The built application, so that a running development server is not in the way.
  // A server that is still there would show an older build, so the tests do not start then.
  webServer: { command: 'npx vite build && npx vite preview --port 4179 --strictPort', env: { VITE_LISTED_EXAMPLES: '1' }, url: 'http://localhost:4179', reuseExistingServer: false },
});
