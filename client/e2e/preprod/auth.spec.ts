import { test, expect, Page } from '@playwright/test';

const EMAIL = 'test@motsflex.com';
const PASSWORD = process.env.SEED_TEST_PASSWORD || '';

async function fillLoginForm(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByPlaceholder('name@mail.com').fill(email);
  await page.getByPlaceholder('password').fill(password);
  // The Login/Register/Local-mode buttons all share the .login-btn class -
  // Login is the first one rendered (see Login.vue's footer template).
  await page.locator('.login-btn').first().click();
}

test('logs in with the seeded test user', async ({ page }) => {
  await fillLoginForm(page, EMAIL, PASSWORD);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
});

test('rejects a wrong password', async ({ page }) => {
  await fillLoginForm(page, EMAIL, 'definitely-wrong-password');
  await expect(page).toHaveURL(/\/login/);
});
