// Configuración ESLint común (flat config). Cada proyecto la usa así:
//   import { createConfig } from '@spaceglobal/config/eslint';
//   export default createConfig({ tsconfigRootDir: import.meta.dirname, browser: false });
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { noCrossProjectImports } from './no-cross-project-imports.js';

export const plugin = {
  meta: { name: '@spaceglobal/eslint-plugin' },
  rules: { 'no-cross-project-imports': noCrossProjectImports },
};

/**
 * @param {{ tsconfigRootDir: string, browser?: boolean, ignores?: string[] }} options
 */
export function createConfig({ tsconfigRootDir, browser = false, ignores = [] }) {
  return tseslint.config(
    {
      ignores: [
        '**/dist/**',
        '**/build/**',
        '**/coverage/**',
        '**/node_modules/**',
        '**/src/generated/**',
        '**/*.min.js',
        ...ignores,
      ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: {
        globals: browser ? globals.browser : globals.node,
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      plugins: { spaceglobal: plugin },
      rules: {
        'spaceglobal/no-cross-project-imports': 'error',
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
        'no-console': 'error',
        eqeqeq: ['error', 'always', { null: 'ignore' }],
      },
    },
    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
      ...tseslint.configs.disableTypeChecked,
    },
  );
}
