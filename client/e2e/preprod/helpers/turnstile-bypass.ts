import { Page } from '@playwright/test';

// Stubs the Cloudflare Turnstile widget before the page loads, so
// Register.vue / Login.vue's `if ((window as any).turnstile)` check finds it
// already defined and skips injecting the real challenges.cloudflare.com
// script entirely - no real Cloudflare traffic, no app code changes needed.
// The server must have TURNSTILE_TEST_BYPASS_TOKEN set to this same value
// (preprod-only, see verifyTurnstile in server/api/src/routes/auth.ts).
export async function stubTurnstile(page: Page, bypassToken: string) {
  await page.addInitScript((token) => {
    (window as unknown as { turnstile: unknown }).turnstile = {
      render: (
        _el: HTMLElement,
        opts: { callback: (token: string) => void }
      ) => {
        opts.callback(token);
        return 'stub-widget-id';
      },
      reset: () => {},
      remove: () => {},
    };
  }, bypassToken);
}
