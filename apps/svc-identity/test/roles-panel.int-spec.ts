// R2B fase 3B (T350 a T352; spec 003, US7, FR-033 a FR-038, SC-009): roles creados desde el panel. Datos inventados.
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InternalListener } from '../src/internal/internal-listener.js';
import { ORIGIN, startApp, type TestApp, uniqueEmail } from './app.js';
import { createStaff, signInStaff } from './staff.js';

const SERVICE_TOKEN = 'token-de-servicio-solo-para-pruebas-0123456789';
const CHECK_VIOLATION = '23514';
const NO_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';

let t: TestApp;
let internalUrl: string;
let service: pg.Client;
let owner: pg.Client;

beforeAll(async () => {
  t = await startApp({ organizationsToken: SERVICE_TOKEN });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
  const db = inject('db');
  service = new pg.Client({
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.appUser,
    password: db.appPassword,
  });
  owner = new pg.Client({ connectionString: db.superuserUrl.replace(/\/postgres$/, `/${db.database}`) });
  await Promise.all([service.connect(), owner.connect()]);
});
afterAll(async () => {
  await Promise.all([service.end(), owner.end()]);
  await t.close();
});

type Session = { cookie: string };
const admin = () => signInStaff(t, ['ADMIN_GENERAL']);
const send = (s: Session, method: 'post' | 'patch' | 'put', path: string, body: object = {}) =>
  t.http()[method](path).set('Origin', ORIGIN).set('Cookie', s.cookie).send(body);

interface Listed {
  id: string;
  code: string;
  name: string;
  level: string;
  permissions: string[];
  people: number;
  version: number;
  active: boolean;
  protected: boolean;
}
const roles = async (s: Session) =>
  ((await t.http().get('/roles').set('Cookie', s.cookie).expect(200)).body as { roles: Listed[] }).roles;
const find = async (s: Session, id: string) => {
  const role = (await roles(s)).find((r) => r.id === id);
  if (!role) throw new Error('El rol no está en la lista');
  return role;
};

let counter = 0;
const newRole = (over: object = {}) => ({
  name: `Supervisor ${++counter}`,
  description: 'Revisa el trabajo del equipo.',
  level: 'TACTICO',
  permissions: ['NEGOCIOS_VER', 'HISTORIAL_VER'],
  ...over,
});
async function createRole(s: Session, over: object = {}) {
  const res = await send(s, 'post', '/roles', newRole(over)).expect(201);
  return find(s, (res.body as { id: string }).id);
}
const update = (s: Session, role: Listed, over: object = {}) =>
  send(s, 'patch', `/roles/${role.id}`, {
    name: role.name,
    description: 'Cambiado.',
    level: role.level,
    permissions: role.permissions,
    version: role.version,
    ...over,
  });
const deactivate = (s: Session, role: { id: string; version: number }) =>
  send(s, 'post', `/roles/${role.id}/deactivate`, { version: role.version });

/** Los permisos que ve otro servicio. */
const seenByOrganizations = async (sessionToken: string) =>
  (
    (
      await request(internalUrl)
        .post('/internal/sessions/verify')
        .set('Authorization', `Bearer ${SERVICE_TOKEN}`)
        .send({ sessionToken })
        .expect(200)
    ).body as { permissions: string[] }
  ).permissions;

const sqlState = (client: pg.Client, sql: string, values: unknown[] = []) =>
  client.query(sql, values).then(
    () => 'sin error',
    (error: unknown) => (error as { code: string }).code,
  );

describe('reglas de la base (T350, FR-034, FR-035, FR-037, SC-009)', () => {
  it('los roles de administrador general y de cliente no se cambian ni se desactivan, ni sus permisos', async () => {
    for (const client of [service, owner]) {
      for (const code of ['ADMIN_GENERAL', 'CLIENTE']) {
        for (const set of [`activo = FALSE`, `nombre = 'Otro nombre'`, `nivel = 'TACTICO'`]) {
          const sql = `UPDATE identidad.rol SET ${set} WHERE codigo = '${code}'`;
          expect(await sqlState(client, sql), sql).toBe(CHECK_VIOLATION);
        }
        const give = `INSERT INTO identidad.rol_permiso (rol_id, permiso_id)
          SELECT r.id, p.id FROM identidad.rol r, identidad.permiso p WHERE r.codigo = $1 AND p.codigo = 'NEGOCIOS_VER'`;
        expect(await sqlState(client, give, [code])).toBe(CHECK_VIOLATION);
      }
      const take = `DELETE FROM identidad.rol_permiso
        WHERE rol_id = (SELECT id FROM identidad.rol WHERE codigo = 'ADMIN_GENERAL')`;
      expect(await sqlState(client, take)).toBe(CHECK_VIOLATION);
    }
  });

  it('administrar cuentas y roles no puede pasar a otro rol, ni al crearlo ni al cambiar una fila', async () => {
    const role = await createRole(await admin());
    for (const client of [service, owner]) {
      for (const permission of ['CUENTAS_ADMINISTRAR', 'ROLES_ADMINISTRAR']) {
        const give = `INSERT INTO identidad.rol_permiso (rol_id, permiso_id)
          SELECT $1, id FROM identidad.permiso WHERE codigo = $2`;
        expect(await sqlState(client, give, [role.id, permission])).toBe(CHECK_VIOLATION);
      }
    }
    expect(
      await sqlState(
        owner,
        `UPDATE identidad.rol_permiso SET permiso_id = (SELECT id FROM identidad.permiso WHERE codigo = 'ROLES_ADMINISTRAR')
          WHERE rol_id = $1 AND permiso_id = (SELECT id FROM identidad.permiso WHERE codigo = 'NEGOCIOS_VER')`,
        [role.id],
      ),
    ).toBe(CHECK_VIOLATION);
  });

  it('ningún rol se borra, el código no cambia y el nombre no se repite ni con otras mayúsculas', async () => {
    const a = await admin();
    const role = await createRole(a);
    expect(await sqlState(service, `DELETE FROM identidad.rol WHERE id = $1`, [role.id])).toBe(NO_PRIVILEGE);
    expect(await sqlState(owner, `DELETE FROM identidad.rol WHERE id = $1`, [role.id])).toBe(CHECK_VIOLATION);
    expect(await sqlState(owner, `UPDATE identidad.rol SET codigo = 'OTRO' WHERE id = $1`, [role.id])).toBe(
      CHECK_VIOLATION,
    );
    expect(
      await sqlState(
        service,
        `INSERT INTO identidad.rol (codigo, nombre, nivel) VALUES ('OTRO_ROL', upper($1), 'OPERATIVO')`,
        [role.name],
      ),
    ).toBe(UNIQUE_VIOLATION);
  });

  it('un rol desactivado no se asigna a nadie más', async () => {
    const a = await admin();
    const role = await createRole(a);
    await deactivate(a, role).expect(204);
    const person = await createStaff(t, []);
    expect(
      await sqlState(
        service,
        `INSERT INTO identidad.usuario_rol (usuario_id, rol_id, asignado_por) SELECT $1, $2, $1`,
        [person.userId, role.id],
      ),
    ).toBe(CHECK_VIOLATION);
  });
});

describe('crear y cambiar roles (T352, FR-033, FR-036, FR-037)', () => {
  it('crea un rol que se puede asignar, y quien lo tiene puede solo eso', async () => {
    const a = await admin();
    const role = await createRole(a, { name: 'Supervisor de prueba' });
    expect(role).toMatchObject({ level: 'TACTICO', active: true, protected: false, people: 0, version: 1 });
    expect(role.permissions).toEqual(['HISTORIAL_VER', 'NEGOCIOS_VER']);

    await send(a, 'post', '/staff', { fullName: 'Persona Nueva', email: uniqueEmail('sup'), roles: [role.code] }).expect(
      201,
    );
    expect((await find(a, role.id)).people).toBe(1);

    const person = await signInStaff(t, [role.code]);
    expect(await seenByOrganizations(person.token)).toEqual(['HISTORIAL_VER', 'NEGOCIOS_VER']);
    const panel = (await t.http().get('/panel').set('Cookie', person.cookie).expect(200)).body as object;
    expect(panel).toEqual({
      roles: [{ code: role.code, name: 'Supervisor de prueba' }],
      permissions: ['HISTORIAL_VER', 'NEGOCIOS_VER'],
      activeAccounts: null,
    });
    for (const path of ['/roles', '/staff']) await t.http().get(path).set('Cookie', person.cookie).expect(404);
    await send(person, 'post', '/roles', newRole()).expect(404);
  });

  it('rechaza sin permisos, con un permiso reservado o inventado, sin nivel o con un nombre repetido', async () => {
    const a = await admin();
    for (const over of [
      { permissions: [] },
      { permissions: ['CUENTAS_ADMINISTRAR'] },
      { permissions: ['ROLES_ADMINISTRAR'] },
      { permissions: ['BORRAR_TODO'] },
      { level: 'OTRO' },
      { name: '  ' },
      { name: 'Nulo\u0000 rol' },
      { name: 'Administrador general\u200B' },
      { description: 'Con\u0000nulo' },
    ]) {
      await send(a, 'post', '/roles', newRole(over)).expect(400);
    }
    const role = await createRole(a);
    for (const name of [role.name, role.name.toUpperCase(), 'Administrador general']) {
      const res = await send(a, 'post', '/roles', newRole({ name })).expect(409);
      expect((res.body as { code: string }).code).toBe('ROLE_NAME_TAKEN');
    }
  });

  it('en el nombre, "_", "%" y "\\" son letras como las demás', async () => {
    const a = await admin();
    await createRole(a, { name: 'Turno A1' });
    for (const name of ['Turno_A1', 'Turno %', '100 %', 'Noche \\ tarde']) {
      await send(a, 'post', '/roles', newRole({ name })).expect(201);
      const res = await send(a, 'post', '/roles', newRole({ name: name.toUpperCase() })).expect(409);
      expect((res.body as { code: string }).code).toBe('ROLE_NAME_TAKEN');
    }
  });

  it('el cambio de permisos rige en la siguiente acción, en los dos servicios, y queda qué se puso y quitó', async () => {
    const a = await admin();
    const role = await createRole(a);
    const person = await signInStaff(t, [role.code]);
    expect(await seenByOrganizations(person.token)).toEqual(['HISTORIAL_VER', 'NEGOCIOS_VER']);
    await update(a, role, { permissions: ['NEGOCIOS_VER', 'CLIENTES_BLOQUEAR'] }).expect(204);
    expect(await seenByOrganizations(person.token)).toEqual(['CLIENTES_BLOQUEAR', 'NEGOCIOS_VER']);
    const panel = (await t.http().get('/panel').set('Cookie', person.cookie).expect(200)).body as {
      permissions: string[];
    };
    expect(panel.permissions).toEqual(['CLIENTES_BLOQUEAR', 'NEGOCIOS_VER']);

    const { rows } = await owner.query<{ accion: string; actor_id: string; detalle: object }>(
      `SELECT accion, actor_id, detalle FROM identidad.registro_actividad WHERE motivo = $1 ORDER BY ocurrido_en`,
      [role.code],
    );
    expect(rows.filter((r) => r.accion.startsWith('ROL_C'))).toEqual([
      {
        accion: 'ROL_CREADO',
        actor_id: a.userId,
        detalle: { agregados: ['NEGOCIOS_VER', 'HISTORIAL_VER'], quitados: [] },
      },
      {
        accion: 'ROL_CAMBIADO',
        actor_id: a.userId,
        detalle: { agregados: ['CLIENTES_BLOQUEAR'], quitados: ['HISTORIAL_VER'] },
      },
    ]);
  });

  it('de dos cambios a la vez sobre el mismo rol vale el primero', async () => {
    const [a, b] = [await admin(), await admin()];
    const role = await createRole(a);
    const results = await Promise.all([
      update(a, role, { permissions: ['CLIENTES_BLOQUEAR'] }),
      update(b, role, { permissions: ['DOCUMENTOS_REVISAR'] }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((results.find((r) => r.status === 409)?.body as { code: string }).code).toBe('ROLE_CHANGED');
    const now = await find(a, role.id);
    expect(now.version).toBe(2);
    expect(now.permissions).toHaveLength(1);
  });

  it('el de administrador general no se toca y el de cliente no aparece', async () => {
    const a = await admin();
    const all = await roles(a);
    expect(all.map((r) => r.code)).not.toContain('CLIENTE');
    const general = all.find((r) => r.code === 'ADMIN_GENERAL');
    if (!general) throw new Error('falta el administrador general');
    expect(general.protected).toBe(true);
    for (const res of [
      await update(a, general, { permissions: ['NEGOCIOS_VER'] }),
      await deactivate(a, general),
    ]) {
      expect(res.status).toBe(409);
      expect((res.body as { code: string }).code).toBe('ROLE_PROTECTED');
    }
  });

  it('desactivado no se da a nadie más; quien lo tiene lo conserva y se le puede quitar; luego se reactiva', async () => {
    const a = await admin();
    const role = await createRole(a);
    const holder = await signInStaff(t, [role.code]);
    const other = await createStaff(t, []);
    await deactivate(a, role).expect(204);
    expect(await find(a, role.id)).toMatchObject({ active: false, people: 1, version: 2 });
    expect(await seenByOrganizations(holder.token)).toEqual(['HISTORIAL_VER', 'NEGOCIOS_VER']);

    const refused = await send(a, 'put', `/staff/${other.userId}/roles`, { roles: [role.code] }).expect(409);
    expect((refused.body as { code: string }).code).toBe('ROLE_UNAVAILABLE');
    await send(a, 'post', '/staff', { fullName: 'Otra Nueva', email: uniqueEmail('sup'), roles: [role.code] }).expect(
      409,
    );
    // Quien ya lo tiene puede ganar otro rol sin perderlo.
    await send(a, 'put', `/staff/${holder.userId}/roles`, { roles: [role.code, 'AGENTE_PROVEEDOR'] }).expect(204);
    await send(a, 'put', `/staff/${holder.userId}/roles`, { roles: ['AGENTE_PROVEEDOR'] }).expect(204);
    expect((await find(a, role.id)).people).toBe(0);

    await send(a, 'post', `/roles/${role.id}/reactivate`, { version: 2 }).expect(204);
    await send(a, 'put', `/staff/${other.userId}/roles`, { roles: [role.code] }).expect(204);
  });

  it('el resumen da al administrador cuántas cuentas internas están activas, y nada más (FR-038)', async () => {
    const a = await admin();
    const count = async () =>
      ((await t.http().get('/panel').set('Cookie', a.cookie).expect(200)).body as { activeAccounts: number })
        .activeAccounts;
    const before = await count();
    const person = await createStaff(t, []);
    expect(await count()).toBe(before + 1);
    await send(a, 'post', `/staff/${person.userId}/deactivate`, { reason: 'YA_NO_TRABAJA_AQUI' }).expect(204);
    expect(await count()).toBe(before);
  });
});
