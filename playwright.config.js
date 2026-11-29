import { defineConfig, devices } from '@playwright/test';

const url = 'http://127.0.0.1:8788';
const executablePath = process.env.POSTER_TEST_CHROMIUM_PATH;

export default defineConfig({
  testDir: './tests/browser',
  use: {
    ...devices['Pixel 7'],
    baseURL: url,
    launchOptions: { executablePath },
  },
  webServer: {
    command: 'npm run build && node tests/browser/serve.js',
    url,
  },
});
