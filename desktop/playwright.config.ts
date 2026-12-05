import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests: the web build of the app against a real WordPress with this checkout's plugin.
 * Prepare the site once with e2e/site/setup.sh, then `npm run e2e`. CI: .github/workflows/e2e.yml.
 */
const wpPath = process.env.E2E_WP_PATH || '/tmp/pressdock-e2e-wp';
const siteUrl = new URL(process.env.E2E_SITE_URL || 'http://127.0.0.1:8098');

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      // The same build as the hosted web app, Content-Security-Policy included.
      command: 'npx vite build --mode web --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 4173 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:4173',
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `php -S ${siteUrl.host} -t "${wpPath}" e2e/site/router.php`,
      url: `${siteUrl.origin}/wp-login.php`,
      reuseExistingServer: !process.env.CI,
      env: { PHP_CLI_SERVER_WORKERS: '4' },
      stderr: 'ignore', // one log line per request
    },
  ],
});
