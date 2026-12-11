import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const baseURL = 'http://127.0.0.1:5178';

export default defineConfig({
  testDir: './test/e2e',
  globalSetup: './test/e2e/globalSetup.js',
  outputDir: path.join(os.tmpdir(), 'nutricare-playwright-results'),
  reporter: 'list',
  workers: 1,
  timeout: 30_000,
  use: { baseURL, browserName: 'chromium', headless: true, trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'node src/index.js',
      cwd: path.resolve('server'),
      url: 'http://127.0.0.1:4000/api/health',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        DATABASE_URL: process.env.E2E_TEST_DATABASE_URL || '',
        JWT_SECRET: process.env.E2E_TEST_JWT_SECRET || '',
        PORT: '4000',
        CORS_ORIGIN: baseURL,
        COOKIE_SECURE: 'false',
        ATTACHMENT_DIR: path.join(os.tmpdir(), 'nutricare-playwright-uploads'),
      },
    },
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5178 --strictPort --bypass-lock',
      cwd: path.resolve('.'),
      url: baseURL,
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
