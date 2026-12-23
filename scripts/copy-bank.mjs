// Copies the frozen banks (content/bank/*.json) to public/bank/ so the app can
// lazy-load one category at a time and the service worker precaches them.
// public/bank/ is generated output (git-ignored); content/bank/ is the source.
import { copyFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'content', 'bank');
const dest = path.join(root, 'public', 'bank');
await mkdir(dest, { recursive: true });
const files = (await readdir(src)).filter((f) => f.endsWith('.json'));
for (const f of files) await copyFile(path.join(src, f), path.join(dest, f));
console.log(`copy-bank: ${files.length} files -> public/bank/`);
