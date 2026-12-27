// T051: un correo inexistente y una contraseña equivocada dan la misma respuesta (FR-010; historia 2, escenario 2).
// "La misma" incluye el estado, las cabeceras, el cuerpo (salvo el identificador de correlación), que no se abra
// sesión y que en ambos casos se haga un cálculo de Argon2id, para que el tiempo no delate qué dato falló
// (research.md §7). Una cuenta bloqueada desde el panel responde igual salvo con la contraseña correcta (spec 003, US6;
// customers.int-spec.ts). El bloqueo por intentos, que también responde igual, es de la historia 3 (T058).
import { problemSchema } from '@spaceglobal/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../src/infrastructure/crypto/password-hasher.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { createAccount, login, startApp, type TestApp, uniqueEmail } from './app.js';

type Res = Awaited<ReturnType<typeof login>>;

/** Cabeceras que deben coincidir; se excluyen las que cambian en cada respuesta. */
const VARYING = new Set(['date', 'x-correlation-id', 'etag', 'content-length']);
const stableHeaders = (res: Res) =>
  Object.fromEntries(Object.entries(res.headers).filter(([name]) => !VARYING.has(name.toLowerCase())));
const bodyWithoutCorrelation = (res: Res) => {
  const { correlationId, ...rest } = problemSchema.parse(JSON.parse(res.text));
  expect(correlationId).toMatch(/^[0-9a-f-]{36}$/);
  return rest;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

describe('FR-010: respuesta uniforme ante un acceso fallido', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let account: { email: string; password: string; userId: string };

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
    account = await createAccount(t);
  });

  afterAll(async () => {
    await t.close();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const unknownEmail = () => login(t, { email: uniqueEmail('nadie'), password: account.password });
  const wrongPassword = () => login(t, { email: account.email, password: 'otra contraseña equivocada' });

  it('el correo inexistente y la contraseña equivocada dan el mismo estado, cabeceras y cuerpo', async () => {
    const a = await unknownEmail();
    const b = await wrongPassword();

    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(stableHeaders(a)).toEqual(stableHeaders(b));
    expect(a.headers['set-cookie']).toBeUndefined();
    expect(b.headers['set-cookie']).toBeUndefined();
    expect(bodyWithoutCorrelation(a)).toEqual(bodyWithoutCorrelation(b));
    expect(bodyWithoutCorrelation(a)).toEqual({
      type: '/problems/invalid-credentials',
      title: 'Correo o contraseña incorrectos',
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });
  });

  it('una cuenta bloqueada con la contraseña equivocada responde igual y con el mismo cálculo (R2B, FR-030)', async () => {
    const suspended = await createAccount(t);
    await prisma.user.update({ where: { id: suspended.userId }, data: { status: 'SUSPENDIDO' } });

    const verify = vi.spyOn(t.app.get(PasswordHasher), 'verify');
    const a = await login(t, { email: suspended.email, password: 'otra contraseña equivocada' });
    expect(verify).toHaveBeenCalledTimes(1);
    const b = await wrongPassword();
    expect(a.status).toBe(401);
    expect(stableHeaders(a)).toEqual(stableHeaders(b));
    expect(bodyWithoutCorrelation(a)).toEqual(bodyWithoutCorrelation(b));
    expect(await prisma.session.count({ where: { userId: suspended.userId } })).toBe(1); // solo la del registro
  });

  it('en ambos casos se verifica una contraseña con Argon2id una sola vez', async () => {
    const verify = vi.spyOn(t.app.get(PasswordHasher), 'verify');
    await unknownEmail();
    expect(verify).toHaveBeenCalledTimes(1);
    verify.mockClear();
    await wrongPassword();
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('el tiempo de respuesta no distingue los dos casos', async () => {
    // Se alternan para que el estado de la máquina afecte por igual a ambos. Argon2id domina el tiempo; sin el
    // cálculo equivalente, el correo inexistente respondería en una fracción del tiempo de la otra.
    const unknown: number[] = [];
    const wrong: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      let start = performance.now();
      await unknownEmail();
      unknown.push(performance.now() - start);
      start = performance.now();
      await wrongPassword();
      wrong.push(performance.now() - start);
    }
    const ratio = median(unknown) / median(wrong);
    expect(ratio).toBeGreaterThan(0.5);
    expect(ratio).toBeLessThan(2);
  });

  it('una cuenta bloqueada responde igual, aunque la contraseña sea correcta (historia 3)', async () => {
    const locked = await createAccount(t);
    for (let i = 0; i < 5; i += 1) await login(t, { email: locked.email, password: 'equivocada' }).expect(401);

    const a = await login(t, { email: locked.email, password: locked.password });
    const b = await unknownEmail();
    expect(a.status).toBe(401);
    expect(stableHeaders(a)).toEqual(stableHeaders(b));
    expect(bodyWithoutCorrelation(a)).toEqual(bodyWithoutCorrelation(b));
    expect(a.headers['set-cookie']).toBeUndefined();
  });

  it('registra cada fallo con su motivo interno, sin el correo ni la contraseña (FR-027)', async () => {
    // Cuenta propia: la compartida ya acumuló fallos y está bloqueada.
    const own = await createAccount(t);
    const before = new Date();
    const email = uniqueEmail('nadie');
    await login(t, { email, password: 'contraseña de prueba' }).expect(401);
    await login(t, { email: own.email, password: 'otra contraseña equivocada' }).expect(401);
    // Cuatro fallos más bloquean la cuenta; el siguiente intento la encuentra bloqueada.
    for (let i = 0; i < 5; i += 1) await login(t, { email: own.email, password: 'equivocada' }).expect(401);

    const entries = await prisma.activityLog.findMany({
      where: { action: 'ACCESO_FALLIDO', occurredAt: { gte: before } },
      orderBy: { occurredAt: 'asc' },
    });
    expect(entries.find((e) => e.reason === 'CORREO_DESCONOCIDO')?.userId).toBeNull();
    expect(entries.find((e) => e.reason === 'CONTRASENA_INCORRECTA')?.userId).toBe(own.userId);
    expect(entries.find((e) => e.reason === 'CUENTA_BLOQUEADA')?.userId).toBe(own.userId);
    const text = JSON.stringify(entries);
    expect(text).not.toContain(email);
    expect(text).not.toContain(own.email);
    expect(text).not.toContain('contraseña');
    expect(t.logs()).not.toContain(email);
    expect(t.logs()).not.toContain('otra contraseña equivocada');
  });
});
