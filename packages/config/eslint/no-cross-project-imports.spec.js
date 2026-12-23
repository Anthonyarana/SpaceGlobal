import path from 'node:path';
import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import { noCrossProjectImports } from './no-cross-project-imports.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const root = path.resolve(import.meta.dirname, '../../..');
const inIdentity = path.join(root, 'apps/svc-identity/src/app.module.ts');
const inWeb = path.join(root, 'apps/web/src/main.tsx');

const tester = new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } });

tester.run('no-cross-project-imports', noCrossProjectImports, {
  valid: [
    { filename: inIdentity, code: "import { x } from './health/health.controller.js';" },
    { filename: inIdentity, code: "import { x } from '../prisma/seed.js';" },
    { filename: inIdentity, code: "import { x } from '@spaceglobal/contracts';" },
    { filename: inIdentity, code: "import { x } from '@spaceglobal/contracts/identity';" },
    { filename: inIdentity, code: "import { Module } from '@nestjs/common';" },
    { filename: inWeb, code: "import { x } from '@spaceglobal/contracts';" },
  ],
  invalid: [
    { filename: inIdentity, code: "import { x } from '../../web/src/main.js';", errors: [{ messageId: 'relative' }] },
    {
      filename: inIdentity,
      code: "import { x } from '../../../packages/contracts/src/index.js';",
      errors: [{ messageId: 'relative' }],
    },
    { filename: inIdentity, code: "export * from '../../svc-other/src/a.js';", errors: [{ messageId: 'relative' }] },
    { filename: inIdentity, code: "const m = import('../../web/src/x.js');", errors: [{ messageId: 'relative' }] },
    { filename: inWeb, code: "import { x } from '@spaceglobal/svc-identity';", errors: [{ messageId: 'app' }] },
    { filename: inIdentity, code: "import { x } from '@spaceglobal/web/src/a';", errors: [{ messageId: 'app' }] },
  ],
});
