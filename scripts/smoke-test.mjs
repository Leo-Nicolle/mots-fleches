// Live smoke test for a deployed environment (preprod). Plain fetch, no
// dependencies, deliberately NOT a vitest test and NOT under server/api/test/
// so it's never picked up by `turbo run test`/CI - it needs network access to
// a live deployed URL, which would make CI flaky/coupled to VPS uptime.
//
// Usage:
//   TEST_BASE_URL=https://dev.motsflex.com node scripts/smoke-test.mjs
//
// TEST_BASE_URL is required (no implicit default) so a misconfigured run can
// never silently hit production. It's also wired into `npm run deploy:preprod:test`
// (scripts/deploy.mjs's -t/--test flag), which runs this right after a
// preprod deploy.
//
// To manually reproduce the "429 after restart" bug this environment exists
// to catch: run this script once, then restart the preprod API container:
//   ssh leo@51.75.28.38 "cd motsflex-preprod/server && docker compose -p motsflex-preprod --env-file .env --profile preprod restart api"
// then rerun this script immediately - none of the requests should 429.

const BASE_URL = process.env.TEST_BASE_URL;
if (!BASE_URL) {
  console.error('TEST_BASE_URL is required, e.g. TEST_BASE_URL=https://dev.motsflex.com');
  process.exit(1);
}

const EMAIL = 'test@motsflex.com';
// Must match SEED_TEST_PASSWORD used by server/api/src/scripts/seed-preprod.ts.
const PASSWORD = process.env.SEED_TEST_PASSWORD || 'change-me-seed-password';

let failures = 0;

function check(label, condition) {
  if (condition) {
    console.log(`  ok - ${label}`);
  } else {
    console.error(`  FAIL - ${label}`);
    failures++;
  }
}

async function post(path, body, token) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON response, leave json null
  }
  return { status: res.status, body: json };
}

async function main() {
  console.log(`Smoke testing ${BASE_URL} as ${EMAIL}`);

  console.log('register (or reuse existing seeded user)');
  const join = await post('/api/auth/join', { email: EMAIL, password: PASSWORD });
  check('join returns 201 or 409 (already exists)', join.status === 201 || join.status === 409);

  console.log('login');
  const login = await post('/api/auth/login', { email: EMAIL, password: PASSWORD });
  check('login returns 200', login.status === 200);
  check('login returns an access token', Boolean(login.body?.accessToken));
  const token = login.body?.accessToken;

  console.log('change password (back to the same known value - idempotent)');
  const change = await post(
    '/api/auth/change-password',
    { currentPassword: PASSWORD, newPassword: PASSWORD },
    token
  );
  check('change-password returns 200', change.status === 200);

  console.log('login again to confirm the round-trip');
  const reLogin = await post('/api/auth/login', { email: EMAIL, password: PASSWORD });
  check('re-login returns 200', reLogin.status === 200);
  check('re-login was not rate-limited', reLogin.status !== 429);

  console.log('');
  if (failures > 0) {
    console.error(`${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('All checks passed.');
}

main().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
