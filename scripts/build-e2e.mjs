// Builds the two static exports the browser tests serve:
//   out-e2e-hooks/  test build with migration hooks (NEXT_PUBLIC_TEST_HOOKS=1)
//   out/            normal production build
// Both folders are generated build output; nothing else is touched.
import { execSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';

const run = (cmd, env = {}) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });

run('node scripts/copy-bank.mjs');
if (existsSync('out-e2e-hooks')) rmSync('out-e2e-hooks', { recursive: true, force: true });
run('npx next build', { NEXT_PUBLIC_TEST_HOOKS: '1' });
run('node scripts/build-sw.mjs');
renameSync('out', 'out-e2e-hooks');

run('npx next build', { NEXT_PUBLIC_TEST_HOOKS: '' });
run('node scripts/build-sw.mjs');
console.log('build-e2e: out/ (production) and out-e2e-hooks/ (test hooks) ready');
