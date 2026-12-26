// Con todas las conexiones ocupadas, una operación espera su turno hasta 5 s; no falla a los 2 s (RNF-004).
import { afterAll, beforeAll, expect, it } from 'vitest';
import { APP_CONFIG, type AppConfig } from '../src/config/config.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { startApp, type TestApp } from './app.js';

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(() => t.close());

it('una transacción espera más de 2 segundos por una conexión y termina bien', async () => {
  const prisma = t.app.get(PrismaService);
  const config = t.app.get<AppConfig>(APP_CONFIG);
  const busy = Promise.all(Array.from({ length: config.database.max }, () => prisma.$queryRaw`SELECT 1 AS uno FROM pg_sleep(3)`));
  // Que esas consultas tomen antes todas las conexiones del grupo.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const start = performance.now();
  await expect(prisma.$transaction((tx) => tx.role.count({ where: { code: 'CLIENTE' } }))).resolves.toBe(1);
  expect(performance.now() - start).toBeGreaterThan(2_000);
  await busy;
});
