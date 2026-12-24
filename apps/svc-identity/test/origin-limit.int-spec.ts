// T060: como máximo 20 accesos fallidos cada 15 minutos desde un mismo origen, y un acceso correcto no cuenta
// (FR-017; research.md §8). Al superarlo se responde 429 con Retry-After. Con los mismos límites que producción.
// Cada prueba usa su propia dirección de red y su propio reloj, para no depender de las demás.
import { problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FixedClock } from '../src/infrastructure/clock.js';
import { createAccount, login, randomIp, startApp, type TestApp, uniqueEmail } from './app.js';

// 10:31:00: faltan 14 minutos para la siguiente ventana fija de 15 minutos (10:45).
const START = new Date('2027-03-01T10:31:00.000Z');

describe('FR-017: límite de accesos fallidos por origen', () => {
  const clock = new FixedClock(START);
  let t: TestApp;
  let ip: string;

  beforeAll(async () => {
    t = await startApp({}, { clock });
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(() => {
    clock.set(START);
    ip = randomIp();
  });

  const unknown = (from = ip) => login(t, { email: uniqueEmail('nadie'), password: 'contraseña cualquiera' }, from);

  it('permite 20 accesos fallidos; el 21 responde 429 con el tiempo de espera', async () => {
    for (let i = 0; i < 20; i += 1) await unknown().expect(401);

    const limited = await unknown().expect(429);
    expect(problemSchema.parse(JSON.parse(limited.text)).code).toBe('TOO_MANY_REQUESTS');
    expect(limited.headers['retry-after']).toBe(String(14 * 60));

    // Desde otra dirección se puede seguir intentando.
    await unknown(randomIp()).expect(401);
  });

  it('cuentan los fallos de cualquier tipo: correo inexistente y contraseña equivocada', async () => {
    const account = await createAccount(t);
    for (let i = 0; i < 10; i += 1) await unknown().expect(401);
    // La cuenta se bloquea tras 5; los fallos siguientes también cuentan para el origen.
    for (let i = 0; i < 10; i += 1) await login(t, { email: account.email, password: 'equivocada' }, ip).expect(401);
    await unknown().expect(429);
  });

  it('un acceso correcto no cuenta', async () => {
    const account = await createAccount(t);
    for (let i = 0; i < 25; i += 1) {
      await login(t, { email: account.email, password: account.password }, ip).expect(200);
    }
    for (let i = 0; i < 20; i += 1) await unknown().expect(401);
    await unknown().expect(429);
  });

  it('con el límite alcanzado tampoco se puede entrar con la contraseña correcta hasta la ventana siguiente', async () => {
    const account = await createAccount(t);
    for (let i = 0; i < 20; i += 1) await unknown().expect(401);
    await login(t, { email: account.email, password: account.password }, ip).expect(429);

    clock.advance(14 * 60 * 1000);
    await login(t, { email: account.email, password: account.password }, ip).expect(200);
  });

  it('los datos no válidos no cuentan (400 antes de consultar el límite)', async () => {
    for (let i = 0; i < 25; i += 1) await login(t, { email: 'sin-arroba', password: 'x' }, ip).expect(400);
    await unknown().expect(401);
  });

  it.each([30, 40])(
    'con %i cuentas distintas entrando bien a la vez desde un origen, ninguna recibe 429 (un acceso correcto no cuenta)',
    async (count) => {
      // Muchas personas detrás de la misma dirección (una oficina, una red móvil) que entran a la vez. Mientras se
      // comprueban sus contraseñas, sus reservas ocupan el cupo; quien lo encuentra lleno espera a que se devuelvan.
      const accounts = await Promise.all(Array.from({ length: count }, () => createAccount(t)));
      const responses = await Promise.all(
        accounts.map((a) => login(t, { email: a.email, password: a.password }, ip)),
      );
      expect(responses.map((r) => r.status)).toEqual(accounts.map(() => 200));

      // Al terminar no queda nada contado: siguen disponibles los 20 fallos.
      for (let i = 0; i < 20; i += 1) await unknown().expect(401);
      await unknown().expect(429);
    },
  );

  it('con el cupo lleno de fallos, un acceso correcto espera como máximo unos 2 segundos antes del 429', async () => {
    const account = await createAccount(t);
    for (let i = 0; i < 20; i += 1) await unknown().expect(401);
    const start = performance.now();
    await login(t, { email: account.email, password: account.password }, ip).expect(429);
    const waited = performance.now() - start;
    expect(waited).toBeGreaterThanOrEqual(1900);
    expect(waited).toBeLessThan(3500);
  });

  it('con 50 fallos simultáneos desde un origen, como máximo 20 llegan a comprobarse', async () => {
    const responses = await Promise.all(Array.from({ length: 50 }, () => unknown()));
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429)).toHaveLength(30);
  });
});
