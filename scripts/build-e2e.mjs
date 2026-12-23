// Builds the three static exports the browser tests serve:
//   out-e2e-hooks/  test build with migration hooks (NEXT_PUBLIC_TEST_HOOKS=1)
//   out-pages/Brain-Checking-Game/  GitHub Pages build (BASE_PATH sub-path)
//   out/            normal production build
// All three folders are generated build output; nothing else is touched.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';

const run = (cmd, env = {}) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });

run('node scripts/copy-bank.mjs');
if (existsSync('out-e2e-hooks')) rmSync('out-e2e-hooks', { recursive: true, force: true });
run('npx next build', { NEXT_PUBLIC_TEST_HOOKS: '1' });
run('node scripts/build-sw.mjs');
renameSync('out', 'out-e2e-hooks');

if (existsSync('out-pages')) rmSync('out-pages', { recursive: true, force: true });
run('npx next build', { NEXT_PUBLIC_TEST_HOOKS: '', BASE_PATH: '/Brain-Checking-Game' });
run('node scripts/build-sw.mjs');
mkdirSync('out-pages');
renameSync('out', 'out-pages/Brain-Checking-Game');

run('npx next build', { NEXT_PUBLIC_TEST_HOOKS: '', BASE_PATH: '' });
run('node scripts/build-sw.mjs');
console.log('build-e2e: out/ (production), out-e2e-hooks/ (test hooks) and out-pages/ (sub-path) ready');
