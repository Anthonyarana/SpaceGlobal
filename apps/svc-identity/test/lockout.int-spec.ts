// T058: los 5 criterios de la historia 3 con un reloj controlado (SC-004; FR-015, FR-016, FR-010, FR-027).
// Cada intento usa una dirección de red distinta, para que el límite por origen (T060) no intervenga.
import { problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FixedClock } from '../src/infrastructure/clock.js';
import { PasswordHasher } from '../src/infrastructure/crypto/password-hasher.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { createAccount, getMe, login, sessionCookieFrom, startApp, type TestApp } from './app.js';

const MINUTE = 60_000;
const LOCK_MS = 15 * MINUTE;
const WRONG = 'una contraseña equivocada';
const START = new Date('2027-02-01T10:00:00.000Z');

const body = (res: { text: string }) => {
  const { correlationId: _ignored, ...rest } = problemSchema.parse(JSON.parse(res.text));
  return rest;
};

describe('Historia 3: bloqueo por intentos fallidos', () => {
  const clock = new FixedClock(START);
  let t: TestApp;
  let prisma: PrismaService;
  let account: { email: string; password: string; userId: string };

  const credential = () =>
    prisma.credential.findUniqueOrThrow({
      where: { userId: account.userId },
      select: { failedAttempts: true, lockedUntil: true },
    });
  const fail = async (times = 1) => {
    for (let i = 0; i < times; i += 1) await login(t, { email: account.email, password: WRONG }).expect(401);
  };
  const correct = () => login(t, { email: account.email, password: account.password });

  beforeAll(async () => {
    t = await startApp({}, { clock });
    prisma = t.app.get(PrismaService);
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(async () => {
    clock.set(START);
    account = await createAccount(t);
  });

  it('escenario 1: con 4 fallos seguidos, el quinto bloquea la cuenta 15 minutos', async () => {
    await fail(4);
    expect(await credential()).toEqual({ failedAttempts: 4, lockedUntil: null });

    clock.advance(MINUTE);
    const lockedAt = clock.now();
    await fail();
    expect(await credential()).toEqual({ failedAttempts: 5, lockedUntil: new Date(lockedAt.getTime() + LOCK_MS) });

    // Se registra el bloqueo una sola vez, sin datos personales (FR-027).
    const locks = await prisma.activityLog.findMany({ where: { userId: account.userId, action: 'CUENTA_BLOQUEADA' } });
    expect(locks).toHaveLength(1);
    expect(JSON.stringify(locks)).not.toContain(account.email);
  });

  it('escenario 2: bloqueada, la contraseña correcta se rechaza con el mismo mensaje general', async () => {
    await fail(4);
    const wrong = await login(t, { email: account.email, password: WRONG }).expect(401);

    clock.advance(LOCK_MS - 1000);
    const blocked = await correct().expect(401);
    expect(blocked.headers['set-cookie']).toBeUndefined();
    expect(body(blocked)).toEqual(body(wrong));
    expect(body(blocked).code).toBe('INVALID_CREDENTIALS');
  });

  it('los intentos durante el bloqueo no lo alargan ni se cuentan (FR-015)', async () => {
    await fail(5);
    const { lockedUntil } = await credential();
    clock.advance(10 * MINUTE);
    await fail(3);
    await correct().expect(401);
    expect(await credential()).toEqual({ failedAttempts: 5, lockedUntil });
  });

  it('escenario 3: pasados los 15 minutos, la contraseña correcta entra y los intentos vuelven a cero', async () => {
    await fail(5);
    clock.advance(LOCK_MS);
    await correct().expect(200);
    expect(await credential()).toEqual({ failedAttempts: 0, lockedUntil: null });
  });

  it('al terminar el bloqueo se cuenta desde cero: hacen falta otros 5 fallos para volver a bloquear (FR-016)', async () => {
    await fail(5);
    clock.advance(LOCK_MS);
    await fail(4);
    expect(await credential()).toEqual({ failedAttempts: 4, lockedUntil: null });
    await fail();
    expect((await credential()).lockedUntil).toEqual(new Date(clock.now().getTime() + LOCK_MS));
  });

  it('escenario 4: con 3 fallos, un acceso correcto vuelve a cero la cuenta de intentos', async () => {
    await fail(3);
    await correct().expect(200);
    expect(await credential()).toEqual({ failedAttempts: 0, lockedUntil: null });
    // Los fallos tienen que ser seguidos: 4 más no bloquean.
    await fail(4);
    expect((await credential()).lockedUntil).toBeNull();
  });

  it('escenario 5: la sesión ya abierta sigue funcionando aunque otra persona bloquee la cuenta', async () => {
    const cookie = sessionCookieFrom(await correct().expect(200));
    await fail(5);
    expect((await credential()).lockedUntil).not.toBeNull();
    await getMe(t, cookie).expect(200);
  });

  it('bloqueada, no se verifica la contraseña guardada, pero la respuesta tarda lo mismo (research.md §7)', async () => {
    await fail(5);
    const { passwordHash } = await prisma.credential.findUniqueOrThrow({ where: { userId: account.userId } });
    const hasher = t.app.get(PasswordHasher);
    const calls: string[] = [];
    const original = hasher.verify.bind(hasher);
    hasher.verify = (hash: string, password: string) => {
      calls.push(hash);
      return original(hash, password);
    };
    try {
      await correct().expect(401);
    } finally {
      hasher.verify = original;
    }
    // Se hace un cálculo equivalente con el hash ficticio, nunca con el de la cuenta.
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toBe(passwordHash);
  });
});
