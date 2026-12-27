// R2B fase 6 (T342; spec 003, US5, FR-026 y FR-027): historial de cuentas. Cada prueba filtra por sus propias personas,
// así no depende de lo que hayan dejado otras. Datos inventados.
import { activityListSchema, type ActivityList, IDENTITY_ACTIONS } from '@spaceglobal/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ActivityAction } from '../src/activity/activity.service.js';
import { createAccount, ORIGIN, startApp, type TestApp } from './app.js';
import { signInStaff } from './staff.js';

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
const admin = () => signInStaff(t, ['ADMIN_GENERAL']);
const post = (s: Session, path: string, body: object = {}) =>
  t.http().post(path).set('Origin', ORIGIN).set('Cookie', s.cookie).send(body);
const get = (s: Session, query = '') => t.http().get(`/staff-activity${query}`).set('Cookie', s.cookie);
const history = async (s: Session, query = ''): Promise<ActivityList> =>
  activityListSchema.parse((await get(s, query).expect(200)).body);

describe('historial de cuentas', () => {
  it('las acciones del servicio son las de los contratos, que tienen texto en la web', () => {
    expect(Object.values(ActivityAction).sort()).toEqual([...IDENTITY_ACTIONS].sort());
  });

  it('muestra persona, acción, sobre quién y motivo, de la más reciente a la más antigua, sin correos', async () => {
    const [viewer, actor] = [await admin(), await admin()];
    const c = await createAccount(t, { fullName: 'Cliente Inventada' });
    const found = (await post(actor, '/customers/search', { email: c.email }).expect(200)).body as { account: { version: number } };
    await post(actor, `/customers/${c.userId}/block`, {
      reason: 'SOSPECHA_DE_FRAUDE',
      version: found.account.version,
    }).expect(200);
    const role = (await post(actor, '/roles', {
      name: `Rol inventado ${c.userId.slice(0, 8)}`,
      level: 'OPERATIVO',
      description: '',
      permissions: ['HISTORIAL_VER'],
    }).expect(201)).body as { id: string };
    expect(role.id).toBeTruthy();

    const list = await history(viewer, `?person=${actor.userId}`);
    expect(list.items.map((i) => i.action)).toEqual(['ROL_CREADO', 'SESIONES_REVOCADAS', 'CLIENTE_BLOQUEADO', 'CLIENTE_BUSCADO', 'ACCESO_CORRECTO']);
    expect(list.items.every((i) => i.person === 'Persona Interna')).toBe(true);
    expect(list.items[2]).toMatchObject({ subject: 'Cliente Inventada', reason: 'SOSPECHA_DE_FRAUDE' });
    expect(list.items[0]).toMatchObject({ reason: null, added: ['HISTORIAL_VER'], removed: [] });
    expect(list.items[0]?.role).toMatch(/^Rol inventado/);
    expect(list.people.map((p) => p.id)).toContain(actor.userId);
    expect(list.people.map((p) => p.id)).not.toContain(c.userId);
    const text = JSON.stringify(list);
    expect(text).not.toContain(c.email);
    expect(text).not.toContain(actor.email);
    expect(text).not.toContain(actor.password);
  });

  it('filtra por acción y fechas, pagina y no acepta otros parámetros', async () => {
    const [viewer, actor] = [await admin(), await admin()];
    for (let i = 0; i < 22; i += 1) await get(actor).expect(200);
    const by = `?person=${actor.userId}&action=HISTORIAL_CONSULTADO`;
    const first = await history(viewer, by);
    expect([first.total, first.items.length]).toEqual([22, 20]);
    expect((await history(viewer, `${by}&page=2`)).items).toHaveLength(2);
    const times = first.items.map((i) => i.occurredAt);
    expect(times).toEqual([...times].sort().reverse());

    const now = Date.now();
    const iso = (offset: number) => new Date(now + offset).toISOString();
    expect((await history(viewer, `${by}&from=${iso(-3600_000)}&to=${iso(3600_000)}`)).total).toBe(22);
    expect((await history(viewer, `${by}&from=${iso(3600_000)}`)).total).toBe(0);
    expect((await history(viewer, `${by}&to=${iso(-3600_000)}`)).total).toBe(0);

    for (const bad of ['?person=x', '?page=0', '?from=ayer', '?email=a@ejemplo.com']) await get(viewer, bad).expect(400);
  });

  it('ver el historial queda registrado, no se puede cambiar y sin permiso no existe', async () => {
    const viewer = await admin();
    await history(viewer);
    const { rows } = await db.query(
      `SELECT motivo FROM identidad.registro_actividad WHERE actor_id = $1 AND accion = 'HISTORIAL_CONSULTADO'`,
      [viewer.userId],
    );
    expect(rows).toEqual([{ motivo: 'HISTORIAL_DE_CUENTAS' }]);

    const agent = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    await get(agent).expect(404);
    await t.http().get('/staff-activity').expect(404);
    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      await t.http()[method]('/staff-activity').set('Origin', ORIGIN).set('Cookie', viewer.cookie).expect(404);
    }
  });
});
