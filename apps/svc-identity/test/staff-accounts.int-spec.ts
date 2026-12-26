// R2B fase 3 (T315 a T319): cuentas internas. Datos inventados.
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { ActivationService } from '../src/activations/activation.service.js';
import { firstAdmin } from '../src/commands/first-admin.js';
import { SessionService } from '../src/sessions/session.service.js';
import { createAccount, getMe, login, ORIGIN, randomIp, sessionCookieFrom, startApp, type TestApp, uniqueEmail } from './app.js';
import { createStaff, signInStaff } from './staff.js';

const NEW_PASSWORD = 'barco azul sobre una colina quieta';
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
beforeEach(async () => {
  // Cada prueba empieza sin ningún administrador de las anteriores.
  await db.query(`UPDATE identidad.usuario SET estado = 'SUSPENDIDO' WHERE tipo_usuario = 'INTERNO'`);
});

const admin = () => signInStaff(t, ['ADMIN_GENERAL']);
const enter = ({ email, password }: { email: string; password: string }) => login(t, { email, password });
type Session = { cookie: string };

const send = (s: Session, method: 'post' | 'put', path: string, body: object = {}) =>
  t.http()[method](path).set('Origin', ORIGIN).set('Cookie', s.cookie).send(body);
const list = (s: Session) => t.http().get('/staff').set('Cookie', s.cookie);
const tokenOf = (link: string) => /\/activar#t=([A-Za-z0-9_-]{43})$/.exec(link)?.[1] ?? '';
const activate = (token: string, password = NEW_PASSWORD) =>
  t.http().post('/activations').set('Origin', ORIGIN).set('X-Forwarded-For', randomIp()).send({ token, password });
const create = (s: Session, over: object = {}) =>
  send(s, 'post', '/staff', { fullName: 'Persona Agente', email: uniqueEmail('agente'), roles: ['AGENTE_PROVEEDOR'], ...over });
const deactivate = (s: Session, id: string) =>
  send(s, 'post', `/staff/${id}/deactivate`, { reason: 'YA_NO_TRABAJA_AQUI' });

async function rows<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

/** Lo que ve otro servicio al preguntar por una sesión. */
const verify = (token: string) => t.app.get(SessionService).verify(token);

/** Administradores generales que pueden entrar ahora mismo. */
async function activeAdmins(): Promise<number> {
  const [r] = await rows<{ n: string }>(`
    SELECT count(*) AS n FROM identidad.usuario u
      JOIN identidad.credencial c ON c.usuario_id = u.id AND c.invalidada_en IS NULL
      JOIN identidad.usuario_rol ur ON ur.usuario_id = u.id AND ur.vigente_hasta IS NULL
      JOIN identidad.rol r ON r.id = ur.rol_id AND r.codigo = 'ADMIN_GENERAL'
     WHERE u.estado = 'ACTIVO' AND u.tipo_usuario = 'INTERNO'`);
  return Number(r?.n);
}

describe('crear y listar (T317, FR-008, FR-009, FR-014)', () => {
  it('crea la cuenta con un enlace de 48 horas que sirve una vez, y queda quién lo hizo', async () => {
    const a = await admin();
    const email = uniqueEmail('agente');
    const res = await create(a, { email }).expect(201);
    const { id, link, expiresAt } = res.body as { id: string; link: string; expiresAt: string };
    expect(link.startsWith(`${ORIGIN}/activar#t=`)).toBe(true);
    expect(new Date(expiresAt).getTime() - Date.now()).toBeGreaterThan(47 * 3600_000);
    expect(res.headers['cache-control']).toBe('no-store');

    const before = (await list(a).expect(200)).body as { accounts: { id: string; status: string; roles: string[] }[] };
    expect(before.accounts.find((x) => x.id === id)).toMatchObject({ status: 'PENDING', roles: ['AGENTE_PROVEEDOR'] });

    await activate(tokenOf(link)).expect(204);
    await activate(tokenOf(link)).expect(404);
    await login(t, { email, password: NEW_PASSWORD }).expect(200);

    const after = (await list(a).expect(200)).body as { accounts: Record<string, unknown>[] };
    const row = after.accounts.find((x) => x['id'] === id);
    expect(row).toMatchObject({ status: 'ACTIVE', email, fullName: 'Persona Agente', self: false });
    expect(row?.['lastAccessAt']).toEqual(expect.any(String));
    expect(after.accounts.find((x) => x['id'] === a.userId)).toMatchObject({ self: true });

    const log = await rows<{ accion: string; actor_id: string }>(
      `SELECT accion, actor_id FROM identidad.registro_actividad WHERE usuario_id = $1`,
      [id],
    );
    for (const action of ['CUENTA_INTERNA_CREADA', 'ROL_ASIGNADO', 'ENLACE_DE_ACTIVACION_GENERADO']) {
      expect(log).toContainEqual({ accion: action, actor_id: a.userId });
    }
  });

  it('la lista queda registrada con quién la pidió y cuántas cuentas vio', async () => {
    const a = await admin();
    const res = await list(a).expect(200);
    const [entry] = await rows<{ actor_id: string; detalle: { cantidad: number } }>(
      `SELECT actor_id, detalle FROM identidad.registro_actividad
        WHERE accion = 'DATOS_PERSONALES_CONSULTADOS' AND actor_id = $1`,
      [a.userId],
    );
    expect(entry?.detalle).toEqual({ cantidad: (res.body as { accounts: unknown[] }).accounts.length });
  });

  it('rechaza un correo que ya tiene cuenta, sin roles o un rol de cliente', async () => {
    const a = await admin();
    const customer = await createAccount(t);
    const taken = await create(a, { email: customer.email }).expect(409);
    expect((taken.body as { code: string }).code).toBe('EMAIL_ALREADY_REGISTERED');
    await create(a, { roles: [] }).expect(400);
    await create(a, { roles: ['CLIENTE'] }).expect(400);
  });

  it('el enlace no queda en la base ni en los registros', async () => {
    const a = await admin();
    const { id, link } = (await create(a).expect(201)).body as { id: string; link: string };
    const second = (await send(a, 'post', `/staff/${id}/activation-link`).expect(201)).body as { link: string };
    const tables = await rows<{ t: string }>(
      `SELECT format('identidad.%I', tablename) AS t FROM pg_tables WHERE schemaname = 'identidad'`,
    );
    let dump = '';
    for (const { t: table } of tables) dump += JSON.stringify(await rows(`SELECT x::text FROM ${table} x`));
    for (const value of [tokenOf(link), tokenOf(second.link)]) {
      expect(value).toHaveLength(43);
      expect(dump).not.toContain(value);
      expect(t.logs()).not.toContain(value);
    }
  });

  it('sin el permiso, sin sesión o sin Origin responde 404', async () => {
    const a = await admin();
    const agent = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    const customer = await createAccount(t);
    const cookie = sessionCookieFrom(await enter(customer).expect(200));
    for (const s of [agent, { cookie }, { cookie: '' }]) {
      await list(s).expect(404);
      await create(s).expect(404);
      await send(s, 'put', `/staff/${a.userId}/roles`, { roles: ['AGENTE_PROVEEDOR'] }).expect(404);
      await send(s, 'post', `/staff/${a.userId}/activation-link`).expect(404);
      await deactivate(s, a.userId).expect(404);
      await send(s, 'post', `/staff/${a.userId}/reactivate`).expect(404);
    }
    await t.http().post('/staff').set('Cookie', a.cookie).send({}).expect(404);
    await deactivate(a, 'no-es-un-id').expect(404);
    await deactivate(a, customer.userId).expect(404);
  });
});

describe('olvidé mi contraseña (FR-009)', () => {
  it('el enlace nuevo anula la contraseña y las sesiones; al usarlo cambia la contraseña y quita el bloqueo', async () => {
    const a = await admin();
    const person = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    for (let i = 0; i < 5; i++) await login(t, { email: person.email, password: 'esta no es la clave' }).expect(401);

    const { link } = (await send(a, 'post', `/staff/${person.userId}/activation-link`).expect(201)).body as {
      link: string;
    };
    await getMe(t, person.cookie).expect(401);
    expect(await verify(person.token)).toBeNull();
    await db.query(`UPDATE identidad.credencial SET bloqueado_hasta = NULL WHERE usuario_id = $1`, [person.userId]);
    // La anterior ya no sirve, con el mismo mensaje que una equivocada.
    await enter(person).expect(401);
    await db.query(`UPDATE identidad.credencial SET bloqueado_hasta = now() + interval '10 minutes' WHERE usuario_id = $1`, [
      person.userId,
    ]);

    await activate(tokenOf(link)).expect(204);
    await enter(person).expect(401);
    await login(t, { email: person.email, password: NEW_PASSWORD }).expect(200);
    await getMe(t, person.cookie).expect(401);
    const [c] = await rows(
      `SELECT intentos_fallidos, bloqueado_hasta, invalidada_en FROM identidad.credencial WHERE usuario_id = $1`,
      [person.userId],
    );
    expect(c).toEqual({ intentos_fallidos: 0, bloqueado_hasta: null, invalidada_en: null });
  });

  it('nadie genera su propio enlace, ni el de una cuenta desactivada', async () => {
    const a = await admin();
    const own = await send(a, 'post', `/staff/${a.userId}/activation-link`).expect(409);
    expect((own.body as { code: string }).code).toBe('OWN_ACCOUNT');
    const other = await createStaff(t, ['AGENTE_PROVEEDOR']);
    await deactivate(a, other.userId).expect(204);
    await send(a, 'post', `/staff/${other.userId}/activation-link`).expect(409);
  });

  it('el comando recupera al único administrador, y solo a un administrador general', async () => {
    const a = await admin();
    const agent = await createStaff(t, ['AGENTE_PROVEEDOR']);
    const run = async (args: string[]) => {
      const out: string[] = [];
      const code = await firstAdmin(args, t.app.get(ActivationService), ORIGIN, {
        out: (l) => out.push(l),
        error: (l) => out.push(l),
      });
      return { code, output: out.join('\n') };
    };
    expect((await run(['--recuperar', '--correo', agent.email])).code).toBe(1);
    expect((await run(['--recuperar', '--correo', uniqueEmail('nadie')])).code).toBe(1);
    await getMe(t, a.cookie).expect(200);

    const ok = await run(['--recuperar', '--correo', a.email]);
    expect(ok.code).toBe(0);
    await getMe(t, a.cookie).expect(401);
    await enter(a).expect(401);
    // Mientras no abra el enlace cuenta como pendiente: no se puede crear otro "primero" con otro correo.
    expect((await run(['--nombre', 'Otra Persona', '--correo', uniqueEmail('otra')])).code).toBe(1);
    await activate(/#t=(\S{43})/.exec(ok.output)?.[1] ?? '').expect(204);
    await login(t, { email: a.email, password: NEW_PASSWORD }).expect(200);
  });
});

describe('roles, desactivar y reactivar (T316, T318, FR-004, FR-011, FR-031)', () => {
  it('quitar un rol rige en la siguiente petición, con la hora de la base y sin borrar nada', async () => {
    const a = await admin();
    const person = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    await send(a, 'put', `/staff/${person.userId}/roles`, { roles: ['GERENTE_PROVEEDOR'] }).expect(204);
    expect((await verify(person.token))?.permissions).toEqual(['NEGOCIOS_DECIDIR', 'NEGOCIOS_VER']);
    const history = await rows<{ codigo: string; ended: boolean; recent: boolean | null }>(
      `SELECT r.codigo, ur.vigente_hasta IS NOT NULL AS ended,
              ur.vigente_hasta BETWEEN now() - interval '1 minute' AND now() AS recent
         FROM identidad.usuario_rol ur JOIN identidad.rol r ON r.id = ur.rol_id
        WHERE ur.usuario_id = $1 ORDER BY r.codigo`,
      [person.userId],
    );
    expect(history).toEqual([
      { codigo: 'AGENTE_PROVEEDOR', ended: true, recent: true },
      { codigo: 'GERENTE_PROVEEDOR', ended: false, recent: null },
    ]);
  });

  it('quitar el rol de administrador quita el panel de cuentas en la siguiente petición', async () => {
    const a = await admin();
    const b = await admin();
    await send(a, 'put', `/staff/${b.userId}/roles`, { roles: ['AGENTE_PROVEEDOR'] }).expect(204);
    await list(b).expect(404);
  });

  it('desactivar cierra sesiones y el enlace, pide un motivo de la lista; reactivar deja todo como estaba', async () => {
    const a = await admin();
    const person = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    await send(a, 'post', `/staff/${person.userId}/deactivate`, {}).expect(400);
    await send(a, 'post', `/staff/${person.userId}/deactivate`, { reason: 'texto libre' }).expect(400);
    await deactivate(a, person.userId).expect(204);
    await getMe(t, person.cookie).expect(401);
    expect(await verify(person.token)).toBeNull();
    await enter(person).expect(401);
    const [log] = await rows(
      `SELECT motivo, actor_id FROM identidad.registro_actividad WHERE accion = 'CUENTA_DESACTIVADA' AND usuario_id = $1`,
      [person.userId],
    );
    expect(log).toEqual({ motivo: 'YA_NO_TRABAJA_AQUI', actor_id: a.userId });

    await send(a, 'post', `/staff/${person.userId}/reactivate`).expect(204);
    // La sesión vieja no revive.
    await getMe(t, person.cookie).expect(401);
    const res = await enter(person).expect(200);
    expect((res.body as { roles: string[] }).roles).toEqual(['AGENTE_PROVEEDOR']);
  });

  it('el enlace de una cuenta desactivada no revive al reactivarla', async () => {
    const a = await admin();
    const { id, link } = (await create(a).expect(201)).body as { id: string; link: string };
    await deactivate(a, id).expect(204);
    await activate(tokenOf(link)).expect(404);
    await send(a, 'post', `/staff/${id}/reactivate`).expect(204);
    await activate(tokenOf(link)).expect(404);
  });

  it('nadie cambia sus propios roles ni se desactiva', async () => {
    const a = await admin();
    await admin();
    for (const res of [
      await send(a, 'put', `/staff/${a.userId}/roles`, { roles: ['ADMIN_GENERAL', 'AGENTE_PROVEEDOR'] }),
      await deactivate(a, a.userId),
    ]) {
      expect(res.status).toBe(409);
      expect((res.body as { code: string }).code).toBe('OWN_ACCOUNT');
    }
  });
});

describe('siempre queda un administrador general activo (T315, FR-010, SC-004)', () => {
  const actions = {
    'se desactivan': (s: Session, id: string) => deactivate(s, id),
    'se quitan el rol': (s: Session, id: string) => send(s, 'put', `/staff/${id}/roles`, { roles: ['AGENTE_PROVEEDOR'] }),
    'se anulan la contraseña': (s: Session, id: string) => send(s, 'post', `/staff/${id}/activation-link`),
  };

  for (const [name, action] of Object.entries(actions)) {
    it(`dos administradores ${name} entre sí a la vez: solo uno lo logra`, async () => {
      for (let round = 0; round < 3; round++) {
        await db.query(`UPDATE identidad.usuario SET estado = 'SUSPENDIDO' WHERE tipo_usuario = 'INTERNO'`);
        const a = await admin();
        const b = await admin();
        const results = await Promise.all([action(a, b.userId), action(b, a.userId)]);
        expect(results.filter((r) => r.status < 300)).toHaveLength(1);
        // El otro ya no tiene sesión o ya no es administrador cuando le toca.
        for (const r of results.filter((r) => r.status >= 300)) expect([401, 404]).toContain(r.status);
        expect(await activeAdmins()).toBe(1);
      }
    });
  }

  it('desactivarse y quitar el rol a la vez, entre tres, nunca deja el sistema sin administrador', async () => {
    const [a, b, c] = [await admin(), await admin(), await admin()];
    await Promise.all([deactivate(a, b.userId), deactivate(b, c.userId), deactivate(c, a.userId)]);
    expect(await activeAdmins()).toBeGreaterThanOrEqual(1);
  });

  it('un administrador que nunca abrió su enlace no cuenta: el comando aún permite recuperar y no hay otro activo', async () => {
    const a = await admin();
    const pending = (await create(a, { roles: ['ADMIN_GENERAL'] }).expect(201)).body as { id: string };
    await deactivate(a, a.userId).expect(409);
    expect(await activeAdmins()).toBe(1);
    await deactivate(a, pending.id).expect(204);
    expect(await activeAdmins()).toBe(1);
  });

  it('un acceso que coincide con la desactivación no deja una sesión viva', async () => {
    const a = await admin();
    const person = await createStaff(t, ['AGENTE_PROVEEDOR']);
    const [res] = await Promise.all([enter(person), deactivate(a, person.userId)]);
    await send(a, 'post', `/staff/${person.userId}/reactivate`).expect(204);
    if (res.status === 200) await getMe(t, sessionCookieFrom(res)).expect(401);
  });
});
