
import { REMOTE_ADDRESS } from "./api-key.mjs";
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const ADMIN_SERVER_API = path.resolve(REPO_ROOT, '..', 'mots-fleches-admin', 'server-api');

const REMOTE_HOST = REMOTE_ADDRESS.slice(0, REMOTE_ADDRESS.lastIndexOf(':'));
const REMOTE_DIR = REMOTE_ADDRESS.slice(REMOTE_ADDRESS.lastIndexOf(':') + 1);

function run(cmd) {
  return new Promise(function (resolve, reject) {
    const sp = spawn(cmd, { shell: true, stdio: 'inherit' });
    sp.on('close', (code) => {
      if (code === 0) return resolve(0);
      reject(new Error(`Command failed with exit code ${code}: ${cmd}`));
    });
    sp.on('error', (err) => {
      reject(err);
    });
  });
}

// Admin routes live in the sibling `mots-fleches-admin` repo. Locally they are
// symlinked into server/api/src, so before shipping we materialize them as real
// files, then restore the symlinks afterwards.
const ADMIN_FILES = [
  'routes/admin.ts',
  'routes/plausible.ts',
  'middleware/admin.ts',
  'services/grid-progress.ts',
];

async function withAdminSources(fn) {
  const srcDir = path.join(REPO_ROOT, 'server', 'api', 'src');
  const backupDir = fs.mkdtempSync(path.join(REPO_ROOT, '.deploy-admin-backup-'));
  const backups = [];
  try {
    for (const rel of ADMIN_FILES) {
      const target = path.join(srcDir, rel);
      const source = path.join(ADMIN_SERVER_API, rel);
      if (!fs.existsSync(source)) {
        throw new Error(`Admin source not found: ${source}`);
      }
      if (fs.existsSync(target)) {
        const backup = path.join(backupDir, rel.replace(/[\/\\]/g, '_'));
        fs.renameSync(target, backup);
        backups.push([target, backup]);
      }
      fs.copyFileSync(source, target);
    }
    return await fn();
  } finally {
    for (const [target, backup] of backups) {
      fs.rmSync(target, { force: true });
      fs.renameSync(backup, target);
    }
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
}

const help = `
Deploy utility script:
 -h --help: print help
 -w --fast -f deploy only the client (uploads only the changed files)
 -s --server Deploy the server only
 -c --config Deploy the nginx config and reload nginx
 -a --all deploy client + server folder, then refresh the API container
 -p --preprod target the preprod stack (dev.motsflex.com) instead of production.
              Combine with -w/-s/-a (or none of them, e.g. just -p) - preprod
              always deploys client + server together regardless of which of
              those is passed, and also seeds the preprod DB.
 -t --test    after a preprod deploy, run the live smoke test against
              https://dev.motsflex.com
 -r --remote-build  build the API image on the VPS (old method) instead of
              building it locally and streaming it over ssh
`;

// Preprod is a second, fully separate Compose project on the same VPS
// (explicit -p so its network/containers never collide with prod's implicit
// "server" project), deployed into a sibling remote directory.
function remoteDirFor(target) {
  return target === 'preprod' ? `${REMOTE_DIR}-preprod` : REMOTE_DIR;
}
function remoteAddressFor(target) {
  return target === 'preprod' ? `${REMOTE_ADDRESS}-preprod` : REMOTE_ADDRESS;
}
function composeArgsFor(target) {
  return target === 'preprod'
    ? '-p motsflex-preprod --env-file .env --profile preprod'
    : '--env-file .env --profile production';
}

// Only ships the files whose content changed: most of the ~190MB build is word
// vectors and dictionaries that rarely do.
// - --checksum: every build rewrites all the mtimes, so they can't tell what changed.
// - no -t/-a: unchanged files keep their remote mtime, hence their nginx ETag,
//   so browsers don't download them again.
// - --delay-updates/--delete-after: the new files are swapped in together once
//   all are uploaded, then stale ones are removed, so the site stays up.
async function deployClient(target = 'production') {
  const remoteAddress = remoteAddressFor(target);
  // An empty build would make --delete wipe the live site.
  if (!fs.existsSync(path.join(REPO_ROOT, 'client', 'dist', 'index.html'))) {
    throw new Error('client/dist/index.html not found: build the client first');
  }
  await run(`rsync -rlz --checksum --delay-updates --delete-after --mkpath --stats --human-readable client/dist/ ${remoteAddress}/public/`);
}

// The Docker build context is scoped to server/api, so it can't reach the
// monorepo's tsconfig.base.json two levels up. Stage a deploy-only copy
// inside server/api and point tsconfig.json's `extends` at it, so `COPY . .`
// in the Dockerfile picks it up; restore both files afterwards.
async function withDeployTsconfig(fn) {
  const apiDir = path.join(REPO_ROOT, 'server', 'api');
  const tsconfigPath = path.join(apiDir, 'tsconfig.json');
  const baseCopyPath = path.join(apiDir, 'tsconfig.base.json');
  const original = fs.readFileSync(tsconfigPath, 'utf8');
  try {
    fs.copyFileSync(path.join(REPO_ROOT, 'tsconfig.base.json'), baseCopyPath);
    fs.writeFileSync(tsconfigPath, original.replace('../../tsconfig.base.json', './tsconfig.base.json'));
    return await fn();
  } finally {
    fs.writeFileSync(tsconfigPath, original);
    fs.rmSync(baseCopyPath, { force: true });
  }
}

// The api service has no `image:` key, so Compose names its image
// `<project>-api`: the prod project is implicitly "server" (its directory),
// preprod's is set explicitly in composeArgsFor. Tagging the locally built
// image with that name lets `up --no-build` pick it up as-is.
function apiImageFor(target) {
  return target === 'preprod' ? 'motsflex-preprod-api:latest' : 'server-api:latest';
}

// By default the API image is built here and streamed to the VPS: the VPS
// (1 CPU, 2GB RAM, no swap) runs out of memory during `npm install`, which
// takes minutes and gets other services OOM-killed. --remote-build keeps the
// old behaviour of shipping the sources and building on the VPS.
async function deployServer(target = 'production', { remoteBuild = false } = {}) {
  const remoteDir = remoteDirFor(target);
  const remoteAddress = remoteAddressFor(target);
  const composeArgs = composeArgsFor(target);
  const image = apiImageFor(target);
  await withAdminSources(() => withDeployTsconfig(async () => {
    // Build before touching the remote, so a failed build leaves it intact.
    if (!remoteBuild) {
      await run(`docker build --platform linux/amd64 -t ${image} server/api`);
    }
    await run(`ssh ${REMOTE_HOST} "rm -rf ${remoteDir}/server/api ${remoteDir}/server/db && mkdir -p ${remoteDir}/server/api ${remoteDir}/server/db"`);
    if (remoteBuild) {
      await run(`scp -r server/api/src server/api/prisma server/api/test ${remoteAddress}/server/api/`);
      await run(`scp server/api/Dockerfile server/api/.dockerignore server/api/.npmrc server/api/esbuild.config.js server/api/eslint.config.mjs server/api/nodemon.json server/api/package.json server/api/tsconfig.json server/api/tsconfig.base.json ${remoteAddress}/server/api/`);
    }
    await run(`scp -r server/db/init-scripts ${remoteAddress}/server/db/`);
    await run(`scp server/docker-compose.yml ${remoteAddress}/server/`);
    if (remoteBuild) {
      await run(`ssh ${REMOTE_HOST} "cd ${remoteDir}/server && docker compose ${composeArgs} up -d --build"`);
    } else {
      await run(`set -o pipefail && docker save ${image} | gzip | ssh ${REMOTE_HOST} "gunzip | docker load"`);
      // Compose recreates the api container because its image changed; the
      // previous image is left untagged, so drop dangling images to keep the
      // small VPS disk from filling up.
      await run(`ssh ${REMOTE_HOST} "cd ${remoteDir}/server && docker compose ${composeArgs} up -d --no-build --pull never && docker image prune -f"`);
    }
  }));
  if (target === 'preprod') {
    await seedPreprod();
  }
}

// Reseeds the preprod DB (idempotent - see src/scripts/seed-preprod.ts) right
// after (re)deploying the preprod API container.
async function seedPreprod() {
  const remoteDir = remoteDirFor('preprod');
  const composeArgs = composeArgsFor('preprod');
  await run(`ssh ${REMOTE_HOST} "cd ${remoteDir}/server && docker compose ${composeArgs} exec -T api node dist/scripts/seed-preprod.js"`);
}

// Runs the live smoke test (scripts/smoke-test.mjs) against the deployed
// preprod URL. Requires TEST_BASE_URL to be set here rather than defaulted,
// so a misconfigured run can never silently hit production.
async function smokeTestPreprod() {
  await run(`TEST_BASE_URL=https://dev.motsflex.com node scripts/smoke-test.mjs`);
}

async function deployNginx() {
  await run(`scp nginx-proxy.conf ${REMOTE_HOST}:motsflex.conf`);
  // -t allocates a TTY so sudo can prompt for the password interactively
  // (direct non-interactive sudo over SSH is disabled on the server).
  await run(`ssh -t ${REMOTE_HOST} "sudo cp ~/motsflex.conf /etc/nginx/sites-available/motsflex.conf && sudo nginx -t && sudo systemctl reload nginx && rm ~/motsflex.conf"`);
}

async function main() {

  const argSet = new Set(process.argv);
  const has = (...flags) => flags.some((f) => argSet.has(f));

  const args = {
    website: ['-w', '--fast', '-f'],
    server: ['-s', '--server'],
    config: ['-c', '--config'],
    all: ['-a', '--all']
  };
  // No action flag (and no -p) means "help", same as always. But a bare -p
  // with no -w/-s/-c/-a should still deploy - see deployBoth below.
  const action = Object.entries(args)
    .reduce((acc, [key, value]) => {
      const vset = new Set(value);
      if (!process.argv.some(arg => vset.has(arg))) return acc;
      return key;
    }, 'help');

  // -p/--preprod and -t/--test are orthogonal to the action above: they pick
  // the deploy target and whether to smoke-test afterwards.
  const target = has('-p', '--preprod') ? 'preprod' : 'production';
  const runSmokeTest = has('-t', '--test');
  const serverOptions = { remoteBuild: has('-r', '--remote-build') };
  const wantsHelp = has('-h', '--help');
  // Preprod is small enough, and redeployed often enough, that there's no
  // value in shipping client/server independently there - always ship both
  // together (even from a bare -p, with no -w/-s/-a) so preprod never sits
  // with a mismatched client/API pair.
  const deployBoth = target === 'preprod' && action !== 'config' && !wantsHelp;

  if (wantsHelp || (action === 'help' && !deployBoth)) {
    return console.log(help);
  } else if (action === 'config') {
    return deployNginx();
  } else if (deployBoth) {
    await deployClient(target);
    await deployServer(target, serverOptions);
  } else if (action === 'website') {
    await deployClient(target);
  } else if (action === 'server') {
    await deployServer(target, serverOptions);
  } else if (action === 'all') {
    await deployClient(target);
    await deployServer(target, serverOptions);
  }

  if (target === 'preprod' && runSmokeTest && deployBoth) {
    await smokeTestPreprod();
  }
}

main();
