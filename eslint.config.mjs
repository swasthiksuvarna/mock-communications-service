import js from '@eslint/js';
import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

/** Dependency rule: each layer lists the layers it must not import. */
const boundary = (layer, forbidden) => ({
  files: [`src/${layer}/**/*.ts`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { group: forbidden, message: `${layer} must not depend on an outer layer or a framework` },
        ],
      },
    ],
  },
});

const FRAMEWORKS = ['express', 'ioredis', 'typeorm', 'bullmq', 'ws', '@aws-sdk/*', 'pino', 'zod'];

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'eslint.config.mjs'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  security.configs.recommended,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Style only: `return void` is used for early exits.
      '@typescript-eslint/no-confusing-void-expression': 'off',
      // Flags every computed property access; keys here are typed unions.
      'security/detect-object-injection': 'off',
    },
  },
  // TypeORM types EntitySchema options as a class although plain objects are the documented usage.
  {
    files: ['src/infrastructure/database/entities/*.ts'],
    rules: { '@typescript-eslint/no-unsafe-class-instance-assignment': 'off' },
  },
  // supertest response bodies are untyped by design.
  { files: ['test/**/*.ts'], rules: { '@typescript-eslint/no-unsafe-member-access': 'off' } },
  boundary('domain', [
    '**/application/**',
    '**/infrastructure/**',
    '**/interfaces/**',
    '**/main/**',
    ...FRAMEWORKS,
  ]),
  boundary('application', ['**/infrastructure/**', '**/interfaces/**', '**/main/**', ...FRAMEWORKS]),
  boundary('infrastructure', ['**/interfaces/**', '**/main/**']),
);
