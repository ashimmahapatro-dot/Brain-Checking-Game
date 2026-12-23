import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Independence rule (PLAN.md §5): validators may read shared data formats
    // but must never import generator code.
    files: ['src/domain/validation/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(@/domain/puzzles|\\.\\./puzzles|\\.\\./\\.\\./puzzles)(?!/formats/)',
              message: 'Validation code must not import generator code (only @/domain/puzzles/formats/*).',
            },
          ],
        },
      ],
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'out-e2e-hooks/**',
    'out-pages/**',
    'node_modules/**',
    'next-env.d.ts',
    '.sw-build/**',
    'test-results/**',
    'playwright-report/**',
  ]),
]);
