// T064: los 4 criterios de la historia 4 contra el contrato identity-api.yaml (updateMe, changeEmail,
// changePassword, listConsents), el aviso por cambios simultáneos y el aislamiento entre personas
// (FR-018 a FR-021, FR-023, FR-026, FR-027).
import { consentsSchema, meSchema, problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import {
  createAccount,
  getMe,
  login,
  ORIGIN,
  sessionCookieFrom,
  startApp,
  type TestApp,
  uniqueEmail,
} from './app.js';

const problem = (res: { text: string }) => problemSchema.parse(JSON.parse(res.text));
const NEW_PASSWORD = 'otra frase larga para mi cuenta';

describe('Historia 4: ver y corregir mis datos', () => {
  let t: TestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
  });

  afterAll(async () => {
    await t.close();
  });

  /** Una cuenta con su sesión abierta. */
  async function signedIn(overrides: Record<string, unknown> = {}) {
    const account = await createAccount(t, overrides);
    const cookie = sessionCookieFrom(await login(t, { email: account.email, password: account.password }).expect(200));
    return { ...account, cookie };
  }
  const patchMe = (cookie: string, body: object) =>
    t.http().patch('/me').set('Origin', ORIGIN).set('Cookie', cookie).send(body);
  const putEmail = (cookie: string, body: object) =>
    t.http().put('/me/email').set('Origin', ORIGIN).set('Cookie', cookie).send(body);
  const putPassword = (cookie: string, body: object) =>
    t.http().put('/me/password').set('Origin', ORIGIN).set('Cookie', cookie).send(body);
  const currentVersion = async (cookie: string) => meSchema.parse((await getMe(t, cookie).expect(200)).body).version;

  describe('Escenario 1: "Mi cuenta" muestra los datos y los consentimientos, con su fecha', () => {
    it('GET /me/consents devuelve lo aceptado e informado al registrarse, con versión y fecha', async () => {
      const a = await signedIn();
      const res = await t.http().get('/me/consents').set('Cookie', a.cookie).expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
      const consents = consentsSchema.parse(res.body);
      expect(consents.map((c) => `${c.type}:${c.action}`).sort()).toEqual([
        'ADULTHOOD:ACCEPTED',
        'PRIVACY:INFORMED',
        'TERMS:ACCEPTED',
      ]);
      const terms = consents.find((c) => c.type === 'TERMS');
      expect(terms?.documentVersion).toBe('0.2');
      expect(Date.now() - new Date(terms?.occurredAt ?? 0).getTime()).toBeLessThan(60_000);
    });

    it('sin sesión, /me/consents responde 401', async () => {
      await t.http().get('/me/consents').expect(401);
    });
  });

  describe('Escenario 2: corregir nombre, teléfono, idioma y zona horaria', () => {
    it('guarda los cambios, los devuelve y sube la versión', async () => {
      const a = await signedIn();
      const version = await currentVersion(a.cookie);
      const res = await patchMe(a.cookie, {
        fullName: '  Ana María Pérez ',
        phone: '+593987654321',
        locale: 'en-US',
        timeZone: 'America/New_York',
        version,
      }).expect(200);
      expect(meSchema.parse(res.body)).toMatchObject({
        fullName: 'Ana María Pérez',
        phone: '+593987654321',
        locale: 'en-US',
        timeZone: 'America/New_York',
        version: version + 1,
      });
      expect(meSchema.parse((await getMe(t, a.cookie)).body).fullName).toBe('Ana María Pérez');
    });

    it('un solo campo cambia solo ese campo; phone: null quita el teléfono', async () => {
      const a = await signedIn({ phone: '+593991234567' });
      const res = await patchMe(a.cookie, { phone: null, version: await currentVersion(a.cookie) }).expect(200);
      expect(meSchema.parse(res.body)).toMatchObject({ phone: null, fullName: 'Ana Pérez' });
    });

    it('registra qué campos cambiaron, sin los valores (FR-027) y los guarda cifrados (FR-025)', async () => {
      const a = await signedIn();
      await patchMe(a.cookie, { fullName: 'Nombre Nuevo Secreto', version: await currentVersion(a.cookie) }).expect(200);
      const entry = await prisma.activityLog.findFirstOrThrow({ where: { userId: a.userId, action: 'DATOS_CORREGIDOS' } });
      expect(entry.fields).toEqual(['nombre']);
      expect(entry.actorId).toBe(a.userId);
      expect(JSON.stringify(entry)).not.toContain('Nombre Nuevo Secreto');
      const row = await prisma.user.findUniqueOrThrow({ where: { id: a.userId } });
      expect(Buffer.from(row.nameEncrypted).toString('utf8')).not.toContain('Nombre Nuevo Secreto');
    });

    it.each([
      ['sin versión', { fullName: 'Ana' }, 'version'],
      ['solo la versión', { version: 1 }, '$'],
      ['nombre muy corto', { fullName: 'A', version: 1 }, 'fullName'],
      ['teléfono sin código de país', { phone: '0991234567', version: 1 }, 'phone'],
      ['idioma no válido', { locale: 'no válido', version: 1 }, 'locale'],
      ['zona horaria no válida', { timeZone: 'Marte/Olimpo', version: 1 }, 'timeZone'],
      ['el correo, que tiene su propia operación', { email: 'otro@ejemplo.com', version: 1 }, '$'],
    ])('responde 400 %s', async (_label, body, field) => {
      const a = await signedIn();
      const res = await patchMe(a.cookie, body).expect(400);
      expect(problem(res).errors?.map((e) => e.field)).toContain(field);
    });

    it('exige el encabezado Origin permitido', async () => {
      const a = await signedIn();
      await t.http().patch('/me').set('Cookie', a.cookie).send({ fullName: 'Otro Nombre', version: 1 }).expect(403);
    });
  });

  describe('Cambios simultáneos: la segunda ventana recibe un aviso y no sobrescribe (edge case)', () => {
    it('con una versión anterior responde 409 y deja los datos de la primera', async () => {
      const a = await signedIn();
      const version = await currentVersion(a.cookie);
      await patchMe(a.cookie, { fullName: 'Primera Ventana', version }).expect(200);
      const res = await patchMe(a.cookie, { fullName: 'Segunda Ventana', version }).expect(409);
      expect(problem(res).code).toBe('VERSION_CONFLICT');
      expect(meSchema.parse((await getMe(t, a.cookie)).body).fullName).toBe('Primera Ventana');
    });

    it('de 10 correcciones simultáneas con la misma versión, solo una se guarda', async () => {
      const a = await signedIn();
      const version = await currentVersion(a.cookie);
      const responses = await Promise.all(
        Array.from({ length: 10 }, (_, i) => patchMe(a.cookie, { fullName: `Ventana ${i}`, version })),
      );
      expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
      expect(responses.filter((r) => r.status === 409)).toHaveLength(9);
      expect(await currentVersion(a.cookie)).toBe(version + 1);
    });
  });

  describe('Escenario 3: cambiar el correo exige la contraseña actual y un correo libre', () => {
    it('con la contraseña actual cambia el correo; se entra con el nuevo y no con el anterior', async () => {
      const a = await signedIn();
      const newEmail = uniqueEmail('nuevo');
      const res = await putEmail(a.cookie, { newEmail: `  ${newEmail.toUpperCase()} `, currentPassword: a.password });
      expect(res.status).toBe(200);
      expect(meSchema.parse(res.body)).toMatchObject({ email: newEmail.toUpperCase(), emailConfirmed: false });

      await login(t, { email: newEmail, password: a.password }).expect(200);
      await login(t, { email: a.email, password: a.password }).expect(401);
      expect(await prisma.activityLog.count({ where: { userId: a.userId, action: 'CORREO_CAMBIADO' } })).toBe(1);
    });

    it('con una contraseña actual equivocada responde 401 y no cambia nada', async () => {
      const a = await signedIn();
      const res = await putEmail(a.cookie, { newEmail: uniqueEmail('nuevo'), currentPassword: 'no es la mía' });
      expect(res.status).toBe(401);
      expect(problem(res).code).toBe('CURRENT_PASSWORD_INCORRECT');
      // La sesión sigue abierta: el 401 se refiere a la contraseña, no a la sesión.
      expect(meSchema.parse((await getMe(t, a.cookie).expect(200)).body).email).toBe(a.email);
    });

    it('un correo que ya usa otra cuenta responde 409, también con otras mayúsculas', async () => {
      const other = await createAccount(t);
      const a = await signedIn();
      const res = await putEmail(a.cookie, { newEmail: ` ${other.email.toUpperCase()}`, currentPassword: a.password });
      expect(res.status).toBe(409);
      expect(problem(res).code).toBe('EMAIL_ALREADY_REGISTERED');
      expect(meSchema.parse((await getMe(t, a.cookie)).body).email).toBe(a.email);
    });

    it('sin contraseña actual o con un correo no válido responde 400', async () => {
      const a = await signedIn();
      await putEmail(a.cookie, { newEmail: uniqueEmail('nuevo') }).expect(400);
      await putEmail(a.cookie, { newEmail: 'sin-arroba', currentPassword: a.password }).expect(400);
    });
  });

  describe('Escenario 4: cambiar la contraseña exige la actual y cierra las demás sesiones (FR-020, FR-021)', () => {
    it('cambia la contraseña, mantiene esta sesión y cierra las de otros dispositivos', async () => {
      const a = await signedIn();
      const otherDevice = sessionCookieFrom(await login(t, { email: a.email, password: a.password }).expect(200));

      await putPassword(a.cookie, { currentPassword: a.password, newPassword: NEW_PASSWORD }).expect(204);

      await getMe(t, a.cookie).expect(200);
      await getMe(t, otherDevice).expect(401);
      await login(t, { email: a.email, password: a.password }).expect(401);
      await login(t, { email: a.email, password: NEW_PASSWORD }).expect(200);

      const actions = (await prisma.activityLog.findMany({ where: { userId: a.userId } })).map((e) => e.action);
      expect(actions).toContain('CONTRASENA_CAMBIADA');
      expect(actions).toContain('SESIONES_REVOCADAS');
    });

    it('con la contraseña actual equivocada responde 401 y no cierra ninguna sesión', async () => {
      const a = await signedIn();
      const otherDevice = sessionCookieFrom(await login(t, { email: a.email, password: a.password }).expect(200));
      const res = await putPassword(a.cookie, { currentPassword: 'no es la mía', newPassword: NEW_PASSWORD });
      expect(res.status).toBe(401);
      expect(problem(res).code).toBe('CURRENT_PASSWORD_INCORRECT');
      await getMe(t, otherDevice).expect(200);
      await login(t, { email: a.email, password: a.password }).expect(200);
    });

    it('la contraseña nueva sigue la política (FR-003, FR-004)', async () => {
      const a = await signedIn();
      for (const [newPassword, code] of [
        ['corta123', 'PASSWORD_TOO_SHORT'],
        ['qwerty123456', 'PASSWORD_TOO_COMMON'],
        ['mi spaceglobal segura', 'PASSWORD_CONTAINS_PLATFORM_NAME'],
      ] as const) {
        const res = await putPassword(a.cookie, { currentPassword: a.password, newPassword }).expect(400);
        expect(problem(res).errors).toContainEqual({ field: 'newPassword', code });
      }
    });

    it('la contraseña actual fallida cuenta para el bloqueo: tras 5, se responde 429 y no se verifica (T068)', async () => {
      const a = await signedIn();
      for (let i = 0; i < 5; i += 1) {
        await putPassword(a.cookie, { currentPassword: `equivocada ${i}`, newPassword: NEW_PASSWORD }).expect(401);
      }
      const locked = await putPassword(a.cookie, { currentPassword: a.password, newPassword: NEW_PASSWORD });
      expect(locked.status).toBe(429);
      expect(problem(locked).code).toBe('ACCOUNT_LOCKED');
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(14 * 60);
      // El bloqueo es de la cuenta: también impide entrar, pero la sesión abierta sigue sirviendo (historia 3).
      await login(t, { email: a.email, password: a.password }).expect(401);
      await getMe(t, a.cookie).expect(200);
      await putEmail(a.cookie, { newEmail: uniqueEmail('nuevo'), currentPassword: a.password }).expect(429);
    });

    it('dos cambios simultáneos desde dos sesiones: solo uno se guarda y la otra sesión queda cerrada', async () => {
      for (let round = 0; round < 5; round += 1) {
        const a = await signedIn();
        const other = sessionCookieFrom(await login(t, { email: a.email, password: a.password }).expect(200));
        const [first, second] = await Promise.all([
          putPassword(a.cookie, { currentPassword: a.password, newPassword: 'primera frase nueva y larga' }),
          putPassword(other, { currentPassword: a.password, newPassword: 'segunda frase nueva y larga' }),
        ]);
        const statuses = [first.status, second.status].sort();
        expect(statuses, `ronda ${round}`).toEqual([204, 401]);

        // La sesión que ganó sigue abierta; la otra la cerró el cambio, y su contraseña no se guardó.
        const [winner, winnerPassword] =
          first.status === 204 ? [a.cookie, 'primera frase nueva y larga'] : [other, 'segunda frase nueva y larga'];
        const loser = first.status === 204 ? other : a.cookie;
        await getMe(t, winner).expect(200);
        await getMe(t, loser).expect(401);
        await login(t, { email: a.email, password: winnerPassword }).expect(200);
        await login(t, { email: a.email, password: a.password }).expect(401);
        expect(await prisma.activityLog.count({ where: { userId: a.userId, action: 'CONTRASENA_CAMBIADA' } })).toBe(1);
      }
    });

    it('un cambio correcto vuelve a cero los intentos fallidos', async () => {
      const a = await signedIn();
      for (let i = 0; i < 3; i += 1) {
        await putEmail(a.cookie, { newEmail: uniqueEmail('x'), currentPassword: 'equivocada' }).expect(401);
      }
      await putPassword(a.cookie, { currentPassword: a.password, newPassword: NEW_PASSWORD }).expect(204);
      const credential = await prisma.credential.findUniqueOrThrow({ where: { userId: a.userId } });
      expect(credential.failedAttempts).toBe(0);
    });
  });

  describe('Aislamiento entre personas (FR-023)', () => {
    it('cada operación actúa solo sobre la cuenta de la sesión; no se puede indicar otra', async () => {
      const ana = await signedIn();
      const luis = await signedIn({ fullName: 'Luis Gómez' });

      // No hay forma de nombrar a otra persona: un id en el cuerpo se rechaza.
      const res = await patchMe(ana.cookie, { id: luis.userId, fullName: 'Intruso', version: 1 }).expect(400);
      expect(problem(res).errors?.map((e) => e.field)).toContain('$');

      await patchMe(ana.cookie, { fullName: 'Ana Cambiada', version: await currentVersion(ana.cookie) }).expect(200);
      await putPassword(ana.cookie, { currentPassword: ana.password, newPassword: NEW_PASSWORD }).expect(204);

      // Los datos, la sesión y la contraseña de Luis no cambian.
      const luisMe = meSchema.parse((await getMe(t, luis.cookie).expect(200)).body);
      expect(luisMe.fullName).toBe('Luis Gómez');
      await login(t, { email: luis.email, password: luis.password }).expect(200);

      const luisConsents = consentsSchema.parse((await t.http().get('/me/consents').set('Cookie', luis.cookie)).body);
      const anaConsents = consentsSchema.parse((await t.http().get('/me/consents').set('Cookie', ana.cookie)).body);
      expect(luisConsents).toHaveLength(3);
      expect(anaConsents).toHaveLength(3);
    });
  });
});
