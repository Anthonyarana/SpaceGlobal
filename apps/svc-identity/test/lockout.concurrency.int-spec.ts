// T059: 50 intentos simultáneos contra la misma cuenta: como máximo 5 llegan a verificar la contraseña guardada
// (FR-015; research.md §7; principio IV, PostgreSQL decide). El intento se reserva en la base antes de verificar,
// así las peticiones que llegan a la vez no pueden probar contraseñas antes de que el contador suba.
import { problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordHasher } from '../src/infrastructure/crypto/password-hasher.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { createAccount, login, randomIp, startApp, type TestApp } from './app.js';

describe('bloqueo ante intentos simultáneos', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let hasher: PasswordHasher;
  let original: PasswordHasher['verify'];
  const verified: string[] = [];

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
    hasher = t.app.get(PasswordHasher);
    original = hasher.verify.bind(hasher);
    hasher.verify = (hash: string, password: string) => {
      verified.push(hash);
      return original(hash, password);
    };
  });

  afterAll(async () => {
    hasher.verify = original;
    await t.close();
  });

  const storedHash = async (userId: string) =>
    (await prisma.credential.findUniqueOrThrow({ where: { userId } })).passwordHash;

  it('de 50 intentos equivocados a la vez, solo 5 verifican la contraseña y la cuenta queda bloqueada', async () => {
    const account = await createAccount(t);
    const hash = await storedHash(account.userId);
    verified.length = 0;

    // Direcciones distintas: el límite por origen no interviene, solo el bloqueo de la cuenta.
    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        login(t, { email: account.email, password: `contraseña equivocada ${i}` }, randomIp()),
      ),
    );

    expect(responses.map((r) => r.status)).toEqual(Array.from({ length: 50 }, () => 401));
    // Todas responden lo mismo (FR-010): las que verificaron y las que encontraron la cuenta bloqueada.
    const codes = new Set(responses.map((r) => problemSchema.parse(JSON.parse(r.text)).code));
    expect([...codes]).toEqual(['INVALID_CREDENTIALS']);

    expect(verified.filter((h) => h === hash)).toHaveLength(5);
    // Las demás hicieron el cálculo equivalente con el hash ficticio, para que el tiempo no las delate.
    expect(verified).toHaveLength(50);

    const credential = await prisma.credential.findUniqueOrThrow({ where: { userId: account.userId } });
    expect(credential.failedAttempts).toBe(5);
    expect(credential.lockedUntil).not.toBeNull();
    expect(await prisma.activityLog.count({ where: { userId: account.userId, action: 'CUENTA_BLOQUEADA' } })).toBe(1);
  });

  it('con 4 fallos previos, de 20 intentos simultáneos solo uno llega a verificar', async () => {
    const account = await createAccount(t);
    const hash = await storedHash(account.userId);
    for (let i = 0; i < 4; i += 1) {
      await login(t, { email: account.email, password: 'contraseña equivocada' }).expect(401);
    }
    verified.length = 0;

    // Solo queda un intento antes del bloqueo: lo reserva una petición y las otras 19 encuentran la cuenta bloqueada.
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        login(t, { email: account.email, password: `equivocada ${i}` }, randomIp()),
      ),
    );
    expect(verified.filter((h) => h === hash)).toHaveLength(1);
    expect((await prisma.credential.findUniqueOrThrow({ where: { userId: account.userId } })).lockedUntil).not.toBeNull();
  });
});
