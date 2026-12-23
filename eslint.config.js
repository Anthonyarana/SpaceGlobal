// Archivos sueltos de la raíz (scripts/). Cada proyecto tiene su propio eslint.config.js.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['apps/**', 'packages/**', 'tests/**', 'node_modules/**', '.nx/**', '.secrets/**'] },
  js.configs.recommended,
  { languageOptions: { globals: globals.node } },
];
