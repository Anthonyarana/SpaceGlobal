import js from '@eslint/js';
import globals from 'globals';
import { plugin } from './eslint/index.js';

export default [
  js.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    plugins: { spaceglobal: plugin },
    rules: { 'spaceglobal/no-cross-project-imports': 'error' },
  },
];
