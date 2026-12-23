// Regenerates content/bank/<category>.json from the seeded generators.
// Usage: node scripts/build-bank.mjs [category ...]
// With no arguments, or with 'assessment', it also rebuilds content/bank/assessment.json (forms A, B, C).
// It bundles src/domain/bank/build.ts with esbuild (resolving the @/ alias) and runs it.
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const outFile = path.join(root, '.sw-build', 'bank-builder.mjs');

await build({
  stdin: {
    contents: "export { buildCategory } from './build';\nexport { buildAssessmentForms } from './assessment';",
    resolveDir: path.join(root, 'src/domain/bank'),
    loader: 'ts',
  },
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  tsconfig: path.join(root, 'tsconfig.json'),
  logLevel: 'warning',
});

const { buildCategory, buildAssessmentForms } = await import(pathToFileURL(outFile).href);
const args = process.argv.slice(2);
const wantForms = args.length === 0 || args.includes('assessment');
const named = args.filter((a) => a !== 'assessment');
const categories = args.length ? named : ['logical', 'numerical', 'pattern', 'memory', 'spatial', 'verbal', 'attention', 'math', 'critical', 'speed'];
await mkdir(path.join(root, 'content', 'bank'), { recursive: true });

let failed = false;
for (const category of categories) {
  const started = Date.now();
  const { puzzles, report } = buildCategory(category);
  const file = path.join(root, 'content', 'bank', `${category}.json`);
  await writeFile(file, JSON.stringify({ format: 'brainforge-bank', version: 1, category, puzzles }, null, 1) + '\n');
  console.log(
    `${category}: ${report.puzzles} puzzles, ${report.signatures} distinct signatures, per level ${JSON.stringify(report.perLevel)} (${Date.now() - started} ms)`,
  );
  for (const f of report.failures) {
    console.log(`  FAILED ${f}`);
    failed = true;
  }
}
if (wantForms) {
  const started = Date.now();
  const { forms, failures } = buildAssessmentForms();
  await writeFile(path.join(root, 'content', 'bank', 'assessment.json'), JSON.stringify(forms, null, 1) + '\n');
  console.log(`assessment: forms A/B/C, ${forms.slots.length} slots each (${Date.now() - started} ms)`);
  for (const f of failures) {
    console.log(`  FAILED ${f}`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
