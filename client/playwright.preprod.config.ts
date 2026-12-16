import { defineConfig, devices } from '@playwright/test';

// Targets the live, already-deployed preprod site (dev.motsflex.com) rather
// than a locally-started dev server - unlike playwright.config.ts, there is
// no webServer block here. Run via `npm run test:e2e:preprod` /
// `npm run test:e2e:preprod:restart` (see client/package.json).
//
// Required env vars:
//   PREPROD_BASIC_AUTH_USER / PREPROD_BASIC_AUTH_PASSWORD - htpasswd creds
//   SEED_TEST_PASSWORD - password for the seeded test@motsflex.com user
//   TURNSTILE_TEST_BYPASS_TOKEN - only needed by register.spec.ts
// Optional:
//   PREPROD_BASE_URL - defaults to https://dev.motsflex.com

export default defineConfig({
  testDir: './e2e/preprod',
  timeout: 30_000,
  // Tests share one live, real server (and its shared rate limiter) - no
  // reason to race them against each other.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.PREPROD_BASE_URL || 'https://dev.motsflex.com',
    httpCredentials: {
      username: process.env.PREPROD_BASIC_AUTH_USER || '',
      password: process.env.PREPROD_BASIC_AUTH_PASSWORD || '',
    },
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
