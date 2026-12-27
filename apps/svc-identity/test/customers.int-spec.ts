// R2B fase 6 (T340; spec 003, US6, FR-029 a FR-032): buscar por correo exacto, bloquear y desbloquear. Datos inventados.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SessionService } from '../src/sessions/session.service.js';
import { createAccount, getMe, login, ORIGIN, sessionCookieFrom, startApp, type TestApp, uniqueEmail } from './app.js';
import { createStaff, signInStaff } from './staff.js';

const REASON = 'INCUMPLIMIENTO_DE_TERMINOS';
let t: TestApp;
let db: pg.Client;

beforeAll(async () => {
  t = await startApp();
  const c = inject('db');
  db = new pg.Client({ connectionString: c.superuserUrl.replace(/\/postgres$/, `/${c.database}`) });
  await db.connect();
});
afterAll(async () => {
  await db.end();
  await t.close();
});

type Session = { cookie: string };
type Found = { id: string; fullName: string; status: string; createdAt: string; version: number };

const admin = () => signInStaff(t, ['ADMIN_GENERAL']);
const post = (s: Session, path: string, body: object = {}) =>
  t.http().post(path).set('Origin', ORIGIN).set('Cookie', s.cookie).send(body);
const search = (s: Session, email: string) => post(s, '/customers/search', { email });
const found = async (s: Session, email: string) => ((await search(s, email).expect(200)).body as { account: Found }).account;
const signIn = (email: string, password: string) => login(t, { email, password });

async function rows<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

/** Cuántas filas tiene la persona en cada tabla: bloquear no borra ninguna. */
const owned = async (userId: string) =>
  (
    await rows(
      `SELECT (SELECT count(*) FROM identidad.usuario WHERE id = $1) AS usuario,
              (SELECT count(*) FROM identidad.credencial WHERE usuario_id = $1) AS credencial,
              (SELECT count(*) FROM identidad.sesion WHERE usuario_id = $1) AS sesion,
              (SELECT count(*) FROM identidad.usuario_rol WHERE usuario_id = $1) AS rol,
              (SELECT count(*) FROM identidad.consentimiento WHERE usuario_id = $1) AS consentimiento`,
      [userId],
    )
  )[0];

async function customer() {
  const account = await createAccount(t, { fullName: 'Cliente Inventada' });
  const cookie = sessionCookieFrom(await signIn(account.email, account.password).expect(200));
  return { ...account, cookie, token: cookie.slice(cookie.indexOf('=') + 1) };
}

describe('buscar una cuenta (FR-029)', () => {
  it('por correo exacto da nombre, estado, fecha y versión; queda registrada sin el correo', async () => {
    const a = await admin();
    const c = await customer();
    const account = await found(a, c.email.toUpperCase());
    expect(account).toMatchObject({ id: c.userId, fullName: 'Cliente Inventada', status: 'ACTIVE' });
    expect(Object.keys(account).sort()).toEqual(['createdAt', 'fullName', 'id', 'status', 'version']);

    expect(await found(a, c.email.slice(1))).toBeNull();
    const missing = uniqueEmail('nadie');
    expect(await found(a, missing)).toBeNull();

    const log = await rows<{ usuario_id: string | null; fila: string }>(
      `SELECT usuario_id, row_to_json(r)::text AS fila FROM identidad.registro_actividad r
        WHERE actor_id = $1 AND accion = 'CLIENTE_BUSCADO' ORDER BY ocurrido_en`,
      [a.userId],
    );
    expect(log.map((l) => l.usuario_id)).toEqual([c.userId, null, null]);
    for (const email of [c.email, missing]) {
      expect(log.map((l) => l.fila).join('')).not.toContain(email);
      expect(t.logs()).not.toContain(email);
    }
  });

  it('una cuenta interna responde como si no existiera, también al bloquear', async () => {
    const a = await admin();
    const other = await createStaff(t, ['AGENTE_PROVEEDOR']);
    expect(await found(a, other.email)).toBeNull();
    const missing = await post(a, `/customers/00000000-0000-4000-8000-000000000000/block`, { reason: REASON, version: 1 }).expect(404);
    const internal = await post(a, `/customers/${other.userId}/block`, { reason: REASON, version: 1 }).expect(404);
    expect({ ...internal.body, correlationId: null }).toEqual({ ...missing.body, correlationId: null });
    await post(a, `/customers/${other.userId}/unblock`, { version: 1 }).expect(404);
    await signIn(other.email, other.password).expect(200);
  });

  it('solo con CLIENTES_BLOQUEAR; a los demás, 404', async () => {
    const agent = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    const c = await customer();
    for (const s of [agent, c]) {
      await search(s, c.email).expect(404);
      await post(s, `/customers/${c.userId}/block`, { reason: REASON, version: 1 }).expect(404);
      await post(s, `/customers/${c.userId}/unblock`, { version: 1 }).expect(404);
    }
    await t.http().post('/customers/search').set('Origin', ORIGIN).send({ email: c.email }).expect(404);
    await getMe(t, c.cookie).expect(200);
  });
});

describe('bloquear y desbloquear (FR-030 a FR-032)', () => {
  it('cierra las sesiones desde la siguiente acción, no borra nada y deja constancia; al desbloquear entra igual', async () => {
    const a = await admin();
    const c = await customer();
    const second = sessionCookieFrom(await signIn(c.email, c.password).expect(200));
    const before = await owned(c.userId);
    const { version } = await found(a, c.email);

    await post(a, `/customers/${c.userId}/block`, { reason: 'PORQUE_SI', version }).expect(400);
    const res = await post(a, `/customers/${c.userId}/block`, { reason: REASON, version }).expect(200);
    expect(res.body).toMatchObject({ status: 'BLOCKED', version: version + 1 });

    await getMe(t, c.cookie).expect(401);
    await getMe(t, second).expect(401);
    // Lo mismo que pregunta svc-organizations en cada petición.
    expect(await t.app.get(SessionService).verify(c.token)).toBeNull();
    expect(await owned(c.userId)).toEqual(before);
    expect(
      await rows(
        `SELECT motivo FROM identidad.registro_actividad WHERE usuario_id = $1 AND actor_id = $2 AND accion = 'CLIENTE_BLOQUEADO'`,
        [c.userId, a.userId],
      ),
    ).toEqual([{ motivo: REASON }]);

    await post(a, `/customers/${c.userId}/unblock`, { version: version + 1 }).expect(200);
    await getMe(t, c.cookie).expect(401);
    await signIn(c.email, c.password).expect(200);
  });

  it('con la contraseña correcta dice que está bloqueada; con otra, lo de siempre', async () => {
    const a = await admin();
    const c = await customer();
    const active = await customer();
    const { version } = await found(a, c.email);
    await post(a, `/customers/${c.userId}/block`, { reason: REASON, version }).expect(200);

    const blocked = await signIn(c.email, c.password).expect(403);
    expect(blocked.body).toMatchObject({ code: 'ACCOUNT_BLOCKED' });
    expect(blocked.headers['set-cookie']).toBeUndefined();

    const bodies = [];
    for (const email of [c.email, active.email, uniqueEmail('nadie')]) {
      const res = await signIn(email, 'otra contraseña distinta').expect(401);
      bodies.push({ ...res.body, correlationId: null });
    }
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);

    // La contraseña correcta no cuenta como intento fallido: después de muchas veces sigue diciendo lo mismo.
    for (let i = 0; i < 7; i += 1) await signIn(c.email, c.password).expect(403);
  });

  it('dos a la vez, o sobre una versión vieja: solo vale el primero', async () => {
    const [a, b] = [await admin(), await admin()];
    const c = await customer();
    const { version } = await found(a, c.email);
    const answers = await Promise.all([
      post(a, `/customers/${c.userId}/block`, { reason: REASON, version }),
      post(b, `/customers/${c.userId}/block`, { reason: 'SOSPECHA_DE_FRAUDE', version }),
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(answers.find((r) => r.status === 409)?.body).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(
      await rows(`SELECT 1 FROM identidad.registro_actividad WHERE usuario_id = $1 AND accion = 'CLIENTE_BLOQUEADO'`, [c.userId]),
    ).toHaveLength(1);

    await post(a, `/customers/${c.userId}/unblock`, { version }).expect(409);
    await post(a, `/customers/${c.userId}/unblock`, { version: version + 1 }).expect(200);
  });
});
