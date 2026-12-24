// T060: como máximo 20 accesos fallidos cada 15 minutos desde un mismo origen, y un acceso correcto no cuenta
// (FR-017; research.md §8). Al superarlo se responde 429 con Retry-After. Con los mismos límites que producción.
// Cada prueba usa su propia dirección de red y su propio reloj, para no depender de las demás.
import { Agent } from 'node:http';
import { problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../src/infrastructure/clock.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { createAccount, login, ORIGIN, randomIp, startApp, type TestApp, uniqueEmail } from './app.js';

// 10:31:00: faltan 14 minutos para la siguiente ventana fija de 15 minutos (10:45).
const START = new Date('2027-03-01T10:31:00.000Z');

/** Cuántas respuestas hubo de cada estado, p. ej. { 200: 98, 429: 2 }. */
const tally = (responses: Array<{ status: number }>) =>
  responses.reduce<Record<number, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});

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

  it('con los 20 fallos ya usados y nada en curso, 400 peticiones a la vez reciben 429 sin esperar ni consultar más', async () => {
    const legit = await createAccount(t);
    for (let i = 0; i < 20; i += 1) await unknown().expect(401);

    // Se cuentan las consultas al límite por origen: la versión anterior consultaba la base cada 40-80 ms durante
    // 2 s por cada petición bloqueada (unas 30 cada una), y esas consultas ocupaban las conexiones de los demás.
    // El tiempo de reloj no sirve aquí: los 400 clientes corren en el mismo proceso que el servicio. La latencia real
    // del acceso legítimo se mide contra el entorno completo (docs/adr/0004-medicion-memoria-y-acceso.md).
    const prisma = t.app.get(PrismaService);
    const queryRaw = vi.spyOn(prisma, '$queryRaw');
    const limitQueries = () =>
      queryRaw.mock.calls.filter((call) => (call[0] as unknown as string[]).join('?').includes('limite_origen')).length;

    // Windows rechaza más de unas 200 conexiones pendientes a la vez en un puerto local: las 400 peticiones salen
    // seguidas por 100 conexiones del cliente.
    const agent = new Agent({ keepAlive: true, maxSockets: 100 });
    const blocked = Array.from({ length: 400 }, () =>
      t
        .http()
        .post('/sessions')
        .agent(agent)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', ip)
        .send({ email: uniqueEmail('nadie'), password: 'contraseña cualquiera' }),
    );
    // Mientras tanto, alguien desde otra dirección entra normalmente, por su propia conexión.
    const other = login(t, { email: legit.email, password: legit.password }, randomIp());
    const [results, legitimate] = await Promise.all([Promise.all(blocked), other]);
    agent.destroy();

    expect(tally(results)).toEqual({ 429: 400 });
    expect(legitimate.status).toBe(200);
    // Como mucho una consulta por petición bloqueada (más la del acceso legítimo y su devolución).
    expect(limitQueries()).toBeLessThanOrEqual(400 + 5);

    // Ya sabido que la ventana está llena y sin nada en curso, las siguientes ni siquiera consultan.
    queryRaw.mockClear();
    for (let i = 0; i < 50; i += 1) await unknown().expect(429);
    expect(limitQueries()).toBe(0);
    queryRaw.mockRestore();
  });


  it.each([30, 40, 100])(
    'con %i cuentas distintas entrando bien a la vez desde un origen, ninguna recibe 429 (un acceso correcto no cuenta)',
    async (count) => {
      // Muchas personas detrás de la misma dirección (una oficina, una red móvil) que entran a la vez. Mientras se
      // comprueban sus contraseñas, sus reservas ocupan el cupo; quien lo encuentra lleno espera a que se devuelvan.
      const accounts = await Promise.all(Array.from({ length: count }, () => createAccount(t)));
      const responses = await Promise.all(
        accounts.map((a) => login(t, { email: a.email, password: a.password }, ip)),
      );
      expect(tally(responses)).toEqual({ 200: accounts.length });

      // Al terminar no queda nada contado: siguen disponibles los 20 fallos.
      for (let i = 0; i < 20; i += 1) await unknown().expect(401);
      await unknown().expect(429);
    },
  );

  it('con el cupo lleno de fallos y nada en curso, un acceso correcto recibe 429 sin esperar', async () => {
    const account = await createAccount(t);
    for (let i = 0; i < 20; i += 1) await unknown().expect(401);
    const start = performance.now();
    await login(t, { email: account.email, password: account.password }, ip).expect(429);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('con el cupo ocupado por accesos en curso, espera a que se devuelvan y entra', async () => {
    const accounts = await Promise.all(Array.from({ length: 21 }, () => createAccount(t)));
    // 21 a la vez: los 20 primeros ocupan el cupo mientras se comprueban; el último espera y entra.
    const responses = await Promise.all(accounts.map((a) => login(t, { email: a.email, password: a.password }, ip)));
    expect(tally(responses)).toEqual({ 200: accounts.length });
  });

  it('con 50 fallos simultáneos desde un origen, como máximo 20 llegan a comprobarse', async () => {
    const responses = await Promise.all(Array.from({ length: 50 }, () => unknown()));
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429)).toHaveLength(30);
  });
});
