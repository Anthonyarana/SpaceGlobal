// T050: los 5 criterios de la historia 2 contra el contrato identity-api.yaml (createSession y
// deleteCurrentSession), con el vencimiento a los 7 días y varios dispositivos (SC-006; FR-009 a FR-014, FR-027).
// El criterio 5 (volver a la página pedida) es de la web: aquí se comprueba su parte de la API, que una página
// privada sin sesión responde 401; el recorrido completo está en tests/e2e/specs/login.spec.ts.
import { meSchema, problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FixedClock } from '../src/infrastructure/clock.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { SESSION_TTL_MS } from '../src/sessions/session.service.js';
import {
  createAccount,
  getMe,
  login,
  logout,
  ORIGIN,
  sessionCookieFrom,
  startApp,
  type TestApp,
} from './app.js';

const problem = (res: { text: string }) => problemSchema.parse(JSON.parse(res.text));
const setCookies = (res: { headers: Record<string, unknown> }) => {
  const raw = res.headers['set-cookie'];
  return Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
};

describe('Historia 2: iniciar y cerrar sesión', () => {
  let t: TestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
  });

  afterAll(async () => {
    await t.close();
  });

  describe('Escenario 1: correo y contraseña correctos', () => {
    it('abre sesión, responde con los datos propios y "Mi cuenta" los muestra', async () => {
      const account = await createAccount(t);
      const res = await login(t, { email: account.email, password: account.password }).expect(200);

      const me = meSchema.parse(res.body);
      expect(me).toMatchObject({ id: account.userId, fullName: 'Ana Pérez', email: account.email });
      expect(res.headers['cache-control']).toBe('no-store');

      const [cookie] = setCookies(res);
      expect(cookie).toMatch(/^__Host-sg_session=[A-Za-z0-9_-]{43}; /);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/');
      expect(cookie).toContain(`Max-Age=${SESSION_TTL_MS / 1000}`);

      const mine = await getMe(t, sessionCookieFrom(res)).expect(200);
      expect(meSchema.parse(mine.body).id).toBe(account.userId);
    });

    it('acepta el correo sin distinguir mayúsculas ni espacios al inicio o al final', async () => {
      const account = await createAccount(t);
      await login(t, { email: `  ${account.email.toUpperCase()} `, password: account.password }).expect(200);
    });

    it('usa la contraseña exactamente como se escribió: con espacios de más no entra', async () => {
      const account = await createAccount(t, { password: '  ñandú 🏖️ en la playa  ' });
      await login(t, { email: account.email, password: '  ñandú 🏖️ en la playa  ' }).expect(200);
      await login(t, { email: account.email, password: 'ñandú 🏖️ en la playa' }).expect(401);
    });

    it('registra el acceso correcto, sin datos personales (FR-027)', async () => {
      const account = await createAccount(t);
      await login(t, { email: account.email, password: account.password }).expect(200);
      const entries = await prisma.activityLog.findMany({
        where: { userId: account.userId, action: 'ACCESO_CORRECTO' },
        orderBy: { occurredAt: 'asc' },
      });
      // El primero es el del registro; el segundo, el inicio de sesión.
      expect(entries.map((e) => e.reason)).toEqual(['REGISTRO', 'CONTRASENA_CORRECTA']);
      expect(entries[1]?.actorId).toBe(account.userId);
      expect(JSON.stringify(entries)).not.toContain(account.email);
    });
  });

  describe('Escenario 3: al cerrar sesión deja de servir de inmediato (FR-012)', () => {
    it('responde 204, borra la cookie y la misma cookie copiada ya no sirve', async () => {
      const account = await createAccount(t);
      const cookie = sessionCookieFrom(await login(t, { email: account.email, password: account.password }));
      await getMe(t, cookie).expect(200);

      const res = await logout(t, cookie).expect(204);
      expect(setCookies(res)[0]).toMatch(/^__Host-sg_session=; Path=\/; Max-Age=0; HttpOnly; Secure; SameSite=Lax/);

      // Quien copió el valor de la cookie antes del cierre tampoco puede usarlo.
      const after = await getMe(t, cookie).expect(401);
      expect(problem(after).code).toBe('UNAUTHENTICATED');
      await logout(t, cookie).expect(401);

      const session = await prisma.session.findMany({ where: { userId: account.userId, revokedAt: { not: null } } });
      expect(session).toHaveLength(1);
      expect(
        await prisma.activityLog.count({ where: { userId: account.userId, action: 'SESION_CERRADA' } }),
      ).toBe(1);
    });

    it('sin sesión, cerrar sesión responde 401', async () => {
      await t.http().delete('/sessions/current').set('Origin', ORIGIN).expect(401);
      await logout(t, '__Host-sg_session=valor-que-no-existe-en-la-base-0000000000000').expect(401);
    });

    it('cerrar sesión exige el encabezado Origin permitido (research.md §5)', async () => {
      const account = await createAccount(t);
      const cookie = sessionCookieFrom(await login(t, { email: account.email, password: account.password }));
      await t.http().delete('/sessions/current').set('Cookie', cookie).expect(403);
      await t.http().delete('/sessions/current').set('Origin', 'https://evil.example').set('Cookie', cookie).expect(403);
      await getMe(t, cookie).expect(200);
    });
  });

  describe('Varios dispositivos (FR-013, SC-006)', () => {
    it('cada acceso abre su propia sesión y cerrar una no cierra las demás', async () => {
      const account = await createAccount(t);
      const credentials = { email: account.email, password: account.password };
      const phone = sessionCookieFrom(await login(t, credentials));
      const laptop = sessionCookieFrom(await login(t, credentials));
      expect(phone).not.toBe(laptop);

      await logout(t, phone).expect(204);
      await getMe(t, phone).expect(401);
      await getMe(t, laptop).expect(200);
    });
  });

  describe('Datos no válidos', () => {
    it.each([
      ['sin correo', { password: 'una contraseña cualquiera' }, 'email'],
      ['correo sin formato', { email: 'sin-arroba', password: 'una contraseña cualquiera' }, 'email'],
      ['sin contraseña', { email: 'ana@ejemplo.com' }, 'password'],
      ['contraseña vacía', { email: 'ana@ejemplo.com', password: '' }, 'password'],
    ])('responde 400 %s', async (_label, body, field) => {
      const res = await login(t, body).expect(400);
      expect(problem(res).errors?.map((e) => e.field)).toContain(field);
    });

    it('rechaza campos que no están en el contrato', async () => {
      await login(t, { email: 'ana@ejemplo.com', password: 'x', remember: true }).expect(400);
    });

    it('iniciar sesión exige el encabezado Origin permitido', async () => {
      await t.http().post('/sessions').send({ email: 'ana@ejemplo.com', password: 'x' }).expect(403);
    });
  });

  describe('Escenario 5: una página privada sin sesión (FR-014)', () => {
    it('GET /me sin cookie responde 401 con formato RFC 9457', async () => {
      const res = await t.http().get('/me').expect(401);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(problem(res).code).toBe('UNAUTHENTICATED');
    });
  });
});

describe('Escenario 4: la sesión vence a los 7 días, aunque se use (FR-011, SC-006)', () => {
  const clock = new FixedClock(new Date('2027-01-04T15:00:00.000Z'));
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp({}, { clock });
  });

  afterAll(async () => {
    await t.close();
  });

  it('sirve hasta un instante antes de cumplir 7 días y después exige entrar otra vez', async () => {
    const account = await createAccount(t);
    clock.set(new Date('2027-01-05T09:30:00.000Z'));
    const started = clock.now();
    const res = await login(t, { email: account.email, password: account.password }).expect(200);
    const cookie = sessionCookieFrom(res);

    // Usarla durante la semana no la prolonga.
    clock.set(new Date(started.getTime() + 3 * 24 * 3600 * 1000));
    await getMe(t, cookie).expect(200);
    clock.set(new Date(started.getTime() + SESSION_TTL_MS - 1000));
    await getMe(t, cookie).expect(200);

    clock.set(new Date(started.getTime() + SESSION_TTL_MS));
    const expired = await getMe(t, cookie).expect(401);
    expect(problem(expired).code).toBe('UNAUTHENTICATED');
    // Una sesión vencida tampoco se puede cerrar ni volver a usar.
    await logout(t, cookie).expect(401);

    // Entrar otra vez abre una sesión nueva, de otros 7 días.
    const again = sessionCookieFrom(await login(t, { email: account.email, password: account.password }).expect(200));
    expect(again).not.toBe(cookie);
    await getMe(t, again).expect(200);
  });
});
