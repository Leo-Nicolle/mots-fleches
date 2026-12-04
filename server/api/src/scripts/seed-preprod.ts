// Seeds the preprod database with a known test user and a bit of sample
// content, so preprod is never empty and QA/tests always have something to
// log into. Runs inside the built container (see scripts/deploy.mjs's
// seedPreprod()): `docker compose ... exec -T api node dist/scripts/seed-preprod.js`.
//
// Idempotent by design - every write is an upsert or a find-before-create -
// so redeploying preprod is always safe to rerun.
import prisma from '../prisma';
import { hashPassword } from '../services/auth';

const TEST_EMAIL = 'test@motsflex.com';
// Also read by the live smoke test (scripts/smoke-test.mjs), which must log
// in as this same user.
const TEST_PASSWORD = process.env.SEED_TEST_PASSWORD || 'change-me-seed-password';

const DEMO_GROUP_NAME = 'Preprod Demo Group';
const DEMO_BOOK_NAME = 'Preprod Demo Book';
const DEMO_WORDLIST_NAME = 'Preprod Demo Wordlist';
const DEMO_GRID_ID = 'preprod-demo-grid';

async function seed() {
  const user = await prisma.users.upsert({
    where: { email: TEST_EMAIL },
    // Reset the password hash on every run - self-heals if a smoke-test run
    // or manual QA poking left it in a different state.
    update: { password: await hashPassword(TEST_PASSWORD) },
    create: {
      email: TEST_EMAIL,
      password: await hashPassword(TEST_PASSWORD),
      pseudo: 'Preprod Test User',
      tier_id: 1,
    },
  });

  await prisma.groups.upsert({
    where: { name: DEMO_GROUP_NAME },
    update: {},
    create: {
      name: DEMO_GROUP_NAME,
      description: 'Sample group seeded for preprod testing',
      owner_id: user.id,
      tier_id: 1,
    },
  });

  const existingBook = await prisma.books.findFirst({
    where: { user_id: user.id, name: DEMO_BOOK_NAME },
  });
  if (!existingBook) {
    await prisma.books.create({
      data: { name: DEMO_BOOK_NAME, user_id: user.id, grid_ids: { grids: [DEMO_GRID_ID] } },
    });
  }

  const existingWordlist = await prisma.wordlists.findFirst({
    where: { user_id: user.id, name: DEMO_WORDLIST_NAME },
  });
  if (!existingWordlist) {
    await prisma.wordlists.create({
      data: {
        name: DEMO_WORDLIST_NAME,
        user_id: user.id,
        words: ['MOTSFLEX', 'PREPROD', 'TEST'],
      },
    });
  }

  const existingGrid = await prisma.$queryRaw<{ id: number }[]>`
    SELECT id FROM crosswords
    WHERE user_id = ${user.id} AND content::jsonb->>'id' = ${DEMO_GRID_ID}
  `;
  if (!existingGrid.length) {
    await prisma.crosswords.create({
      data: {
        user_id: user.id,
        content: JSON.stringify({ id: DEMO_GRID_ID, rows: 3, cols: 3, cells: [] }),
      },
    });
  }

  console.log(`[seed-preprod] ready: ${TEST_EMAIL}`);
}

seed()
  .catch((err) => {
    console.error('[seed-preprod] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
