// R2 T156: API interna de svc-identity (identity-api-r2.yaml, /internal/*). FR-007, FR-010, FR-039 y principio IX.
import { randomUUID } from 'node:crypto';
import { staffRolesSchema } from '@spaceglobal/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InternalListener } from '../src/internal/internal-listener.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { createAccount, login, logout, sessionCookieFrom, startApp, type TestApp } from './app.js';
import { signInStaff } from './staff.js';

const TOKEN = 'token-de-servicio-solo-para-pruebas-0123456789';
const CATALOG_TOKEN = 'token-del-catalogo-solo-para-pruebas-987654321';
const RESERVATIONS_TOKEN = 'token-de-reservas-solo-para-pruebas-1122334455';
const NAME = 'Valeria Internamente Única';
const PHONE = '+593998877665';

let t: TestApp;
let internalUrl: string;

beforeAll(async () => {
  t = await startApp({ organizationsToken: TOKEN, catalogToken: CATALOG_TOKEN, reservationsToken: RESERVATIONS_TOKEN });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
});
afterAll(() => t.close());

const internal = (path: string, body: object, token: string | null = TOKEN) => {
  const req = request(internalUrl).post(path);
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

async function signedIn() {
  const account = await createAccount(t, { fullName: NAME, phone: PHONE });
  const res = await login(t, { email: account.email, password: account.password }).expect(200);
  const cookie = sessionCookieFrom(res);
  return { ...account, cookie, token: cookie.slice(cookie.indexOf('=') + 1) };
}

const readsOf = (actorId: string) =>
  t.app.get(PrismaService).activityLog.findMany({ where: { actorId, action: 'DATOS_PERSONALES_CONSULTADOS' } });

describe('puerto interno', () => {
  it.each(['/internal/sessions/verify', '/internal/users/display', '/internal/users/privacy-notice', '/internal/users/staff-roles'])('%s exige el token de servicio', async (path) => {
    await internal(path, {}, null).expect(403);
    await internal(path, {}, 'otro-token').expect(403);
    await internal(path, {}, `${TOKEN}x`).expect(403);
  });

  it('las rutas internas no existen en el puerto público, ni con el token', async () => {
    for (const path of ['/internal/sessions/verify', '/INTERNAL/Sessions/verify', '/internal/users/display', '/internal/users/privacy-notice', '/internal/users/staff-roles']) {
      await t.http().post(path).set('Authorization', `Bearer ${TOKEN}`).set('Origin', 'https://localhost').send({}).expect(404);
    }
  });

  it('el puerto interno no sirve nada de la API pública', async () => {
    await request(internalUrl).get('/legal-documents').expect(404);
    await request(internalUrl).get('/health').expect(404);
    await request(internalUrl).post('/accounts').send({}).expect(404);
  });
});

describe('POST /internal/sessions/verify', () => {
  const verify = (sessionToken: string) => internal('/internal/sessions/verify', { sessionToken });

  it('devuelve el usuario, el vencimiento y si le falta el país', async () => {
    const user = await signedIn();
    const res = await verify(user.token).expect(200);
    expect(res.body).toEqual({
      userId: user.userId,
      countryRequired: false,
      expiresAt: expect.any(String) as string,
      accountType: 'CUSTOMER',
      permissions: [],
      legalPending: false,
    });
    expect(res.headers['cache-control']).toBe('no-store');

    await t.app.get(PrismaService).user.update({
      where: { id: user.userId },
      data: { countryCode: null, divisionCode: null, cityCode: null },
    });
    const later = await verify(user.token).expect(200);
    expect(later.body).toMatchObject({ countryRequired: true });
  });

  it('una sesión cerrada o inventada responde 401 de inmediato', async () => {
    const user = await signedIn();
    await logout(t, user.cookie).expect(204);
    await verify(user.token).expect(401);
    await verify('no-existe').expect(401);
  });

  it('rechaza cuerpos no válidos y nunca registra el valor de la sesión', async () => {
    const user = await signedIn();
    await verify(user.token).expect(200);
    await internal('/internal/sessions/verify', { sessionToken: user.token, extra: 1 }).expect(400);
    await verify('x'.repeat(65)).expect(400);
    expect(t.logs()).not.toContain(user.token);
    expect(t.logs()).not.toContain(TOKEN);
  });
});

describe('POST /internal/users/display', () => {
  const display = (body: object) => internal('/internal/users/display', body);

  it('entrega solo lo pedido, nunca el teléfono, y omite las cuentas que no existen', async () => {
    const user = await signedIn();
    const base = { purpose: 'TEAM', userIds: [user.userId, randomUUID()] };
    const onlyName = await display({ ...base, fields: ['name'] }).expect(200);
    expect(onlyName.body).toEqual([{ userId: user.userId, name: NAME }]);
    const both = await display({ ...base, fields: ['name', 'email'] }).expect(200);
    expect(both.body).toEqual([{ userId: user.userId, name: NAME, email: user.email }]);
    expect(both.text).not.toContain(PHONE);
    await display({ ...base, fields: ['phone'] }).expect(400);
    await display({ ...base, fields: [] }).expect(400);
  });

  it('acepta hasta 200 cuentas', async () => {
    const ids = Array.from({ length: 201 }, () => randomUUID());
    await display({ purpose: 'TEAM', fields: ['name'], userIds: ids.slice(0, 200) }).expect(200, []);
    await display({ purpose: 'TEAM', fields: ['name'], userIds: ids }).expect(400);
    await display({ purpose: 'OTRA', fields: ['name'], userIds: ids.slice(0, 1) }).expect(400);
  });

  it('cada llamada queda registrada con finalidad, cantidad y campos, sin valores', async () => {
    const asker = await signedIn();
    const other = await signedIn();
    await display({
      requesterUserId: asker.userId,
      purpose: 'INVITATION_PREVIEW',
      fields: ['name', 'email'],
      userIds: [other.userId],
    }).expect(200);
    const entries = await readsOf(asker.userId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      reason: 'VISTA_PREVIA_INVITACION',
      fields: ['nombre', 'correo'],
      detail: { servicio: 'svc-organizations', cantidad: 1 },
    });
    const written = JSON.stringify(entries) + t.logs();
    expect(written).not.toContain(NAME);
    expect(written).not.toContain(other.email);
    expect(written).not.toContain(PHONE);
  });
});

describe('POST /internal/users/staff-roles', () => {
  it('da los cargos del personal con identificadores y fechas, sin nombres ni correos de nadie', async () => {
    const staff = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    const roles = staffRolesSchema.parse((await internal('/internal/users/staff-roles', {}).expect(200)).body);
    const agent = roles.find((r) => r.code === 'AGENTE_PROVEEDOR');
    expect(agent?.terms).toContainEqual({ userId: staff.userId, from: expect.any(String) as string, until: null });
    expect(roles.map((r) => r.code)).not.toContain('CLIENTE');
    expect(JSON.stringify(roles)).not.toContain('Persona Interna');
    expect(JSON.stringify(roles)).not.toContain('@');
  });
});

describe('constancia del aviso de privacidad (spec 003, FR-019)', () => {
  const shown = async (userId: string) =>
    (await internal('/internal/users/privacy-notice', { userId }).expect(200)).body as { shown: boolean };
  const userOf = async (token: string) =>
    ((await internal('/internal/sessions/verify', { sessionToken: token }).expect(200)).body as { userId: string }).userId;
  const acknowledge = (cookie: string, privacyDocumentId: string) =>
    t.http().post('/me/privacy-notice').set('Origin', 'https://localhost').set('Cookie', cookie).send({ privacyDocumentId });
  const notice = async (version: string) =>
    (await t.app.get(PrismaService).legalDocument.findFirstOrThrow({ where: { type: 'PRIVACIDAD', version } })).id;

  it('una cuenta nueva ya lo vio al registrarse; una que no, lo ve y queda constancia una sola vez', async () => {
    const account = await signedIn();
    const userId = await userOf(account.token);
    expect(await shown(userId)).toEqual({ shown: true });

    // Una cuenta de antes de la versión vigente solo tiene la constancia de un aviso anterior.
    const prisma = t.app.get(PrismaService);
    const older = await signedIn();
    const olderId = await userOf(older.token);
    const current = await notice('0.6');
    const client = new pg.Client({ connectionString: inject('db').superuserUrl });
    await client.connect();
    // Una constancia no se puede borrar; solo así, como superusuario y sin disparadores, se imita una cuenta antigua.
    await client.query('SET session_replication_role = replica');
    await client.query('DELETE FROM identidad.consentimiento WHERE usuario_id = $1 AND documento_id = $2', [olderId, current]);
    await client.end();
    expect(await shown(olderId)).toEqual({ shown: false });
    const before = await prisma.consent.count({ where: { userId: olderId } });
    expect((await acknowledge(older.cookie, await notice('0.5'))).status).toBe(409);
    await acknowledge(older.cookie, current).expect(204);
    await acknowledge(older.cookie, current).expect(204);
    expect(await prisma.consent.count({ where: { userId: olderId } })).toBe(before + 1);
    expect(await shown(olderId)).toEqual({ shown: true });
    expect(await shown(randomUUID())).toEqual({ shown: false });
  });

  it('exige sesión y un origen permitido', async () => {
    const id = await notice('0.6');
    await t
      .http()
      .post('/me/privacy-notice')
      .set('Origin', 'https://localhost')
      .send({ privacyDocumentId: id })
      .expect(401);
    await t.http().post('/me/privacy-notice').send({ privacyDocumentId: id }).expect(403);
  });
});

// R3 T401: el token del catálogo solo sirve para la sesión y para nombres sin correo (plan de R3, "Servicios").
describe('token interno del catálogo', () => {
  const names = (token: string, body: object) => internal('/internal/users/display', body, token);

  it('verifica sesiones', async () => {
    const user = await signedIn();
    await internal('/internal/sessions/verify', { sessionToken: user.token }, CATALOG_TOKEN).expect(200);
  });

  it('pide nombres solo para el historial de inventario, sin correo', async () => {
    const user = await signedIn();
    const userId = user.userId;
    const body = { requesterUserId: userId, purpose: 'INVENTORY_HISTORY', fields: ['name'], userIds: [userId] };
    const res = await names(CATALOG_TOKEN, body).expect(200);
    expect(res.body).toEqual([{ userId, name: NAME }]);
    await names(CATALOG_TOKEN, { ...body, fields: ['name', 'email'] }).expect(403);
    await names(CATALOG_TOKEN, { ...body, purpose: 'TEAM' }).expect(403);
    await names(TOKEN, body).expect(403);
  });

  it.each(['/internal/users/privacy-notice', '/internal/users/staff-roles'])('%s no lo admite', async (path) => {
    await internal(path, { userId: randomUUID() }, CATALOG_TOKEN).expect(403);
  });
});

// R3 T434 y R4 fase 7: el token de reservas sirve para la sesión y para el nombre de quien reservó por un negocio.
describe('token interno de reservas', () => {
  const names = (token: string, body: object) => internal('/internal/users/display', body, token);

  it('verifica sesiones; no pide los cargos del personal', async () => {
    const user = await signedIn();
    await internal('/internal/sessions/verify', { sessionToken: user.token }, RESERVATIONS_TOKEN).expect(200);
    await internal('/internal/users/staff-roles', { userId: randomUUID() }, RESERVATIONS_TOKEN).expect(403);
  });

  it('pide nombres solo para las reservas del negocio, sin correo, y esa finalidad es solo suya', async () => {
    const { userId } = await signedIn();
    const body = { requesterUserId: userId, purpose: 'COMPANY_BOOKINGS', fields: ['name'], userIds: [userId] };
    const res = await names(RESERVATIONS_TOKEN, body).expect(200);
    expect(res.body).toEqual([{ userId, name: NAME }]);
    await names(RESERVATIONS_TOKEN, { ...body, fields: ['name', 'email'] }).expect(403);
    for (const purpose of ['TEAM', 'INVENTORY_HISTORY']) {
      await names(RESERVATIONS_TOKEN, { ...body, purpose }).expect(403);
    }
    await names(TOKEN, body).expect(403);
    await names(CATALOG_TOKEN, body).expect(403);
  });

  // R4 T553: para las reservas recibidas, nombre y correo (nunca teléfono), con su propia finalidad y registrado.
  it('pide nombre y correo para las reservas recibidas, solo él, y queda registrado', async () => {
    const { userId } = await signedIn();
    const { userId: admin } = await signedIn();
    const body = {
      requesterUserId: admin,
      purpose: 'RESERVATION_RECEIVED',
      fields: ['name', 'email'],
      userIds: [userId],
    };
    const res = await names(RESERVATIONS_TOKEN, body).expect(200);
    expect(res.body).toEqual([{ userId, name: NAME, email: expect.stringContaining('@') as string }]);
    await names(RESERVATIONS_TOKEN, { ...body, fields: ['name', 'phone'] }).expect(400);
    await names(TOKEN, body).expect(403);
    await names(CATALOG_TOKEN, body).expect(403);
    const logged = await t.app
      .get(PrismaService)
      .activityLog.findMany({ where: { actorId: admin, action: 'DATOS_PERSONALES_CONSULTADOS' } });
    expect(logged).toEqual([expect.objectContaining({ reason: 'RESERVAS_RECIBIDAS', fields: ['nombre', 'correo'] })]);
  });
});
