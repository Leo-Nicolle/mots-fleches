import { test, expect } from '@playwright/test';
import { stubTurnstile } from './helpers/turnstile-bypass';

const BYPASS_TOKEN = process.env.TURNSTILE_TEST_BYPASS_TOKEN || '';
const PASSWORD = 'e2e-register-test-password';

test('creates a new user through the real registration flow', async ({ page }) => {
  test.skip(!BYPASS_TOKEN, 'TURNSTILE_TEST_BYPASS_TOKEN is required for this test');

  // Unique per run so reruns never collide with a previously created user.
  const email = `pw-e2e-${Date.now()}@motsflex.com`;

  await stubTurnstile(page, BYPASS_TOKEN);
  await page.goto('/register');

  await page.getByPlaceholder('name@mail.com').fill(email);
  await page.getByPlaceholder('password').fill(PASSWORD);
  await page.getByPlaceholder('passwordcheck').fill(PASSWORD);
  await page.locator('.register-btn').click();

  // Register.vue redirects to "/" on success and auto-logs the new user in.
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  await expect(page).not.toHaveURL(/\/register/);
});
