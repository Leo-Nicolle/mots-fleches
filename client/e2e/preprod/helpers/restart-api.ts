import { execSync } from 'child_process';
// Single source of truth for the VPS address - same constant scripts/deploy.mjs
// derives its own REMOTE_HOST/REMOTE_DIR from.
import { REMOTE_ADDRESS } from '../../../../scripts/api-key.mjs';

const REMOTE_HOST = REMOTE_ADDRESS.slice(0, REMOTE_ADDRESS.lastIndexOf(':'));
const REMOTE_DIR = REMOTE_ADDRESS.slice(REMOTE_ADDRESS.lastIndexOf(':') + 1);

// Restarts the live preprod API container over SSH - the same command
// documented in scripts/smoke-test.mjs's header. `docker compose restart`
// returning doesn't guarantee the Node process inside has finished booting,
// so callers should wait a moment before exercising the app again.
export function restartPreprodApi() {
  execSync(
    `ssh ${REMOTE_HOST} "cd ${REMOTE_DIR}-preprod/server && docker compose -p motsflex-preprod --env-file .env --profile preprod restart api"`,
    { stdio: 'inherit' }
  );
}
