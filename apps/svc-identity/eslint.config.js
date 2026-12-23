import { createConfig } from '@spaceglobal/config/eslint';

export default createConfig({ tsconfigRootDir: import.meta.dirname, ignores: ['prisma/migrations/**'] });
