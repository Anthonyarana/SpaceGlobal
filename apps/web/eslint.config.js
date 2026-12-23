import reactHooks from 'eslint-plugin-react-hooks';
import { createConfig } from '@spaceglobal/config/eslint';

export default [
  ...createConfig({ tsconfigRootDir: import.meta.dirname, browser: true }),
  reactHooks.configs.flat['recommended-latest'] ?? reactHooks.configs['recommended-latest'],
];
