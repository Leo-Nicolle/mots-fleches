import { test, expect } from '@playwright/test';
import { restartPreprodApi } from './helpers/restart-api';

const EMAIL = 'test@motsflex.com';
const PASSWORD = process.env.SEED_TEST_PASSWORD || '';

// Tagged @restart so it can be run separately from the rest of the preprod
// suite (npm run test:e2e:preprod:restart) - it actually restarts the live
// preprod API container over SSH, unlike the other tests here.
test('restarts the api mid-session and the logged-in user keeps working @restart', async ({ page }) => {
  await page.goto('/login');
  await page.getByPlaceholder('name@mail.com').fill(EMAIL);
  await page.getByPlaceholder('password').fill(PASSWORD);
  await page.locator('.login-btn').first().click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

  await page.goto('/grids');
  await expect(page).toHaveURL(/\/grids/);
  await expect(page).not.toHaveURL(/\/login/);

  restartPreprodApi();
  // `docker compose restart` returning doesn't guarantee the Node process
  // inside has finished booting yet.
  await page.waitForTimeout(2_000);

  await page.reload();

  // The router's auth guard makes a real, authenticated GET /profile call on
  // every navigation (see database/src/remote/index.ts's isSignedIn()) - if
  // the restart broke the session or tripped the rate limiter, this would
  // bounce back to /login instead.
  await expect(page).toHaveURL(/\/grids/, { timeout: 15_000 });
  await expect(page).not.toHaveURL(/\/login/);
});
