// R2B fase 1 (T302, T305, T306, T307): roles y permisos de las cuentas internas (spec 003, FR-001 a FR-012).
// Datos inventados.
import { Controller, Get, UseGuards } from '@nestjs/common';
import { RequirePermission } from '@spaceglobal/service-kit';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InternalListener } from '../src/internal/internal-listener.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { SessionGuard } from '../src/sessions/session.guard.js';
import {
  accountPayload,
  createAccount,
  currentLegalIds,
  getMe,
  login,
  logout,
  ORIGIN,
  register,
  sessionCookieFrom,
  startApp,
  type TestApp,
} from './app.js';
import { createStaff, giveRole, removeRole, signInStaff } from './staff.js';

const SERVICE_TOKEN = 'token-de-servicio-solo-para-pruebas-0123456789';
const ROLES = ['ADMIN_GENERAL', 'AGENTE_PROVEEDOR', 'GERENTE_PROVEEDOR'] as const;
type RoleCode = (typeof ROLES)[number];

/** La tabla de FR-002, fila por fila. El orden de las columnas es el de ROLES. */
const TABLE = [
  ['Crear, activar y desactivar cuentas internas', 'CUENTAS_ADMINISTRAR', [true, false, false]],
  ['Dar y quitar roles', 'CUENTAS_ADMINISTRAR', [true, false, false]],
  ['Crear, cambiar y desactivar roles', 'ROLES_ADMINISTRAR', [true, false, false]],
  ['Publicar textos legales', 'TEXTOS_LEGALES_ADMINISTRAR', [true, false, false]],
  ['Ver el historial interno', 'HISTORIAL_VER', [true, false, false]],
  ['Buscar por correo, bloquear y desbloquear cuentas de clientes', 'CLIENTES_BLOQUEAR', [true, false, false]],
  ['Ver datos y documentos de negocios en revisión', 'NEGOCIOS_VER', [false, true, true]],
  ['Aceptar u observar documentos', 'DOCUMENTOS_REVISAR', [false, true, false]],
  ['Aprobar, rechazar, suspender y reactivar negocios', 'NEGOCIOS_DECIDIR', [false, false, true]],
] as const;

const permissionsOfRole = (role: RoleCode) =>
  [...new Set(TABLE.filter(([, , allowed]) => allowed[ROLES.indexOf(role)]).map(([, code]) => code))].sort();

@Controller('probe')
@UseGuards(SessionGuard)
class ProbeController {
  @Get('CUENTAS_ADMINISTRAR') @RequirePermission('CUENTAS_ADMINISTRAR') a() { return {}; }
  @Get('ROLES_ADMINISTRAR') @RequirePermission('ROLES_ADMINISTRAR') g() { return {}; }
  @Get('TEXTOS_LEGALES_ADMINISTRAR') @RequirePermission('TEXTOS_LEGALES_ADMINISTRAR') h() { return {}; }
  @Get('HISTORIAL_VER') @RequirePermission('HISTORIAL_VER') b() { return {}; }
  @Get('CLIENTES_BLOQUEAR') @RequirePermission('CLIENTES_BLOQUEAR') c() { return {}; }
  @Get('NEGOCIOS_VER') @RequirePermission('NEGOCIOS_VER') d() { return {}; }
  @Get('DOCUMENTOS_REVISAR') @RequirePermission('DOCUMENTOS_REVISAR') e() { return {}; }
  @Get('NEGOCIOS_DECIDIR') @RequirePermission('NEGOCIOS_DECIDIR') f() { return {}; }
}

let t: TestApp;
let internalUrl: string;
const clients: pg.Client[] = [];

beforeAll(async () => {
  t = await startApp({ organizationsToken: SERVICE_TOKEN }, { probes: [ProbeController] });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await Promise.all(clients.map((c) => c.end()));
  await t.close();
});

const probe = (cookie: string, permission: string) => t.http().get(`/probe/${permission}`).set('Cookie', cookie);
const verify = (sessionToken: string) =>
  request(internalUrl)
    .post('/internal/sessions/verify')
    .set('Authorization', `Bearer ${SERVICE_TOKEN}`)
    .send({ sessionToken });

/** Conexión con el rol del servicio, para comprobar lo que decide la base. */
async function asService() {
  const db = inject('db');
  const client = new pg.Client({
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.appUser,
    password: db.appPassword,
  });
  await client.connect();
  clients.push(client);
  return client;
}
const sqlState = (client: pg.Client, sql: string, values: unknown[] = []) =>
  client.query(sql, values).then(
    () => 'sin error',
    (error: unknown) => (error as { code: string }).code,
  );
const CHECK_VIOLATION = '23514';
const NO_PRIVILEGE = '42501';

describe('migración de roles y permisos (T302)', () => {
  it('crea los roles de FR-001 con su nivel', async () => {
    const rows = await t.app.get(PrismaService)
      .role.findMany({ where: { code: { in: [...ROLES, 'CLIENTE'] } }, orderBy: { code: 'asc' } });
    expect(rows.map((r) => [r.code, r.level])).toEqual([
      ['ADMIN_GENERAL', 'OPERATIVO'],
      ['AGENTE_PROVEEDOR', 'OPERATIVO'],
      ['CLIENTE', 'OPERATIVO'],
      ['GERENTE_PROVEEDOR', 'TACTICO'],
    ]);
  });

  it('da a cada rol exactamente los permisos de la tabla, y al cliente ninguno', async () => {
    const rows = await t.app
      .get(PrismaService)
      .role.findMany({
        where: { code: { in: [...ROLES, 'CLIENTE'] } },
        include: { permissions: { include: { permission: true } } },
      });
    const got = Object.fromEntries(rows.map((r) => [r.code, r.permissions.map((p) => p.permission.code).sort()]));
    expect(got).toEqual({ CLIENTE: [], ...Object.fromEntries(ROLES.map((r) => [r, permissionsOfRole(r)])) });
  });

  it('el servicio no puede cambiar los permisos que existen, borrar roles ni cambiar su código', async () => {
    const client = await asService();
    for (const sql of [
      `INSERT INTO identidad.permiso (codigo, descripcion) VALUES ('OTRO', 'x')`,
      `UPDATE identidad.permiso SET descripcion = 'x'`,
      `DELETE FROM identidad.permiso`,
      `DELETE FROM identidad.rol`,
      `UPDATE identidad.rol SET codigo = 'OTRO'`,
    ]) {
      expect(await sqlState(client, sql), sql).toBe(NO_PRIVILEGE);
    }
  });

  it('la base impide dar un rol interno a un cliente, el rol CLIENTE a un interno y cambiar el tipo de cuenta', async () => {
    const client = await asService();
    const customer = await createAccount(t);
    const staff = await createStaff(t, ['AGENTE_PROVEEDOR']);
    const give = `INSERT INTO identidad.usuario_rol (usuario_id, rol_id, asignado_por)
      SELECT $1, id, $1 FROM identidad.rol WHERE codigo = $2`;
    for (const role of ROLES) expect(await sqlState(client, give, [customer.userId, role])).toBe(CHECK_VIOLATION);
    expect(await sqlState(client, give, [staff.userId, 'CLIENTE'])).toBe(CHECK_VIOLATION);
    // Tampoco reasignando una fila existente.
    expect(
      await sqlState(
        client,
        `UPDATE identidad.usuario_rol SET rol_id = (SELECT id FROM identidad.rol WHERE codigo = 'ADMIN_GENERAL')
         WHERE usuario_id = $1`,
        [customer.userId],
      ),
    ).toBe(CHECK_VIOLATION);
    for (const [id, type] of [
      [customer.userId, 'INTERNO'],
      [staff.userId, 'EXTERNO'],
    ]) {
      expect(await sqlState(client, `UPDATE identidad.usuario SET tipo_usuario = $2 WHERE id = $1`, [id, type])).toBe(
        CHECK_VIOLATION,
      );
    }
  });

  it('la base exige 8 horas para una sesión interna y 168 para una de cliente (FR-012)', async () => {
    const client = await asService();
    const customer = await createAccount(t);
    const staff = await createStaff(t, []);
    const open = (userId: string, hours: number) =>
      sqlState(
        client,
        `INSERT INTO identidad.sesion (usuario_id, token_hash, creada_en, expira_en)
         VALUES ($1, sha256(gen_random_uuid()::text::bytea), '2026-12-27T00:00:00Z',
                 timestamptz '2026-12-27T00:00:00Z' + make_interval(hours => $2))`,
        [userId, hours],
      );
    expect(await open(staff.userId, 8)).toBe('sin error');
    expect(await open(staff.userId, 168)).toBe(CHECK_VIOLATION);
    expect(await open(customer.userId, 168)).toBe('sin error');
    expect(await open(customer.userId, 8)).toBe(CHECK_VIOLATION);
  });
});

describe('tabla de permisos, fila por fila (FR-002)', () => {
  const sessions = new Map<RoleCode, Awaited<ReturnType<typeof signInStaff>>>();
  beforeAll(async () => {
    for (const role of ROLES) sessions.set(role, await signInStaff(t, [role]));
  });

  it.each(TABLE)('%s', async (_row, permission, allowed) => {
    for (const [i, role] of ROLES.entries()) {
      const { cookie, token } = sessions.get(role)!;
      await probe(cookie, permission).expect(allowed[i] ? 200 : 404);
      const res = await verify(token).expect(200);
      expect((res.body as { permissions: string[] }).permissions.includes(permission), role).toBe(allowed[i]);
    }
  });

  it('sin permiso responde igual que una ruta que no existe (FR-005)', async () => {
    const customer = await createAccount(t);
    const cookie = sessionCookieFrom(await login(t, { email: customer.email, password: customer.password }).expect(200));
    const hidden = await probe(cookie, 'CUENTAS_ADMINISTRAR').expect(404);
    const missing = await t.http().get('/probe/no-existe').set('Cookie', cookie).expect(404);
    const shape = (body: Record<string, unknown>) => ({ ...body, correlationId: undefined });
    expect(shape(hidden.body as Record<string, unknown>)).toEqual(shape(missing.body as Record<string, unknown>));
    // Con la sesión de un interno sin el permiso, lo mismo.
    const other = sessions.get('AGENTE_PROVEEDOR')!;
    const denied = await probe(other.cookie, 'CUENTAS_ADMINISTRAR').expect(404);
    expect(shape(denied.body as Record<string, unknown>)).toEqual(shape(missing.body as Record<string, unknown>));
  });

  it('dos roles suman sus permisos (FR-003)', async () => {
    const both = await signInStaff(t, ['AGENTE_PROVEEDOR', 'GERENTE_PROVEEDOR']);
    const res = await verify(both.token).expect(200);
    expect(res.body).toMatchObject({
      accountType: 'INTERNAL',
      countryRequired: false,
      permissions: ['DOCUMENTOS_REVISAR', 'NEGOCIOS_DECIDIR', 'NEGOCIOS_VER'],
    });
  });
});

describe('quitar un rol rige en la siguiente petición (FR-004)', () => {
  it('en la protección, en GET /me y en lo que recibe el otro servicio', async () => {
    const staff = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    await probe(staff.cookie, 'DOCUMENTOS_REVISAR').expect(200);
    await removeRole(t, staff.userId, 'AGENTE_PROVEEDOR');
    await probe(staff.cookie, 'DOCUMENTOS_REVISAR').expect(404);
    expect((await verify(staff.token).expect(200)).body).toMatchObject({ accountType: 'INTERNAL', permissions: [] });
    expect((await getMe(t, staff.cookie).expect(200)).body).toMatchObject({ roles: [], permissions: [] });
    await giveRole(t, staff.userId, 'GERENTE_PROVEEDOR');
    await probe(staff.cookie, 'NEGOCIOS_DECIDIR').expect(200);
  });

  it('desactivar la cuenta corta la sesión', async () => {
    const staff = await signInStaff(t, ['ADMIN_GENERAL']);
    await t.app.get(PrismaService).user.update({ where: { id: staff.userId }, data: { status: 'SUSPENDIDO' } });
    // La sesión ya no vale: en una ruta con permiso se responde como si no existiera (FR-005).
    await probe(staff.cookie, 'CUENTAS_ADMINISTRAR').expect(404);
    await getMe(t, staff.cookie).expect(401);
    await verify(staff.token).expect(401);
  });
});

describe('sesión de una cuenta interna (FR-012)', () => {
  it('dura 8 horas; la de un cliente sigue en 7 días', async () => {
    const staff = await signInStaff(t, ['ADMIN_GENERAL']);
    expect(String(staff.response.headers['set-cookie'])).toContain('Max-Age=28800');
    const row = await t.app.get(PrismaService).session.findFirstOrThrow({ where: { userId: staff.userId } });
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(8 * 3600_000);

    const customer = await createAccount(t);
    const res = await login(t, { email: customer.email, password: customer.password }).expect(200);
    expect(String(res.headers['set-cookie'])).toContain('Max-Age=604800');
  });
});

describe('cuentas internas y operaciones de clientes (FR-006, FR-007)', () => {
  const send = (cookie: string, method: 'patch' | 'put', path: string, body: object) =>
    t.http()[method](path).set('Origin', ORIGIN).set('Cookie', cookie).send(body);

  it('entra, ve sus datos sin país, cambia su contraseña y sale', async () => {
    const staff = await signInStaff(t, ['ADMIN_GENERAL']);
    expect((await getMe(t, staff.cookie).expect(200)).body).toMatchObject({
      accountType: 'INTERNAL',
      roles: ['ADMIN_GENERAL'],
      permissions: permissionsOfRole('ADMIN_GENERAL'),
      location: null,
      countryRequired: false,
    });
    await send(staff.cookie, 'put', '/me/password', {
      currentPassword: staff.password,
      newPassword: 'otra contraseña larga y distinta',
    }).expect(204);
    await logout(t, staff.cookie).expect(204);
  });

  it('ninguna otra operación de "Mi cuenta" la acepta: son de clientes', async () => {
    const staff = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    const { privacyDocumentId } = await currentLegalIds(t);
    const row = () => t.app.get(PrismaService).user.findUniqueOrThrow({ where: { id: staff.userId } });
    const before = await row();
    await send(staff.cookie, 'patch', '/me', { fullName: 'Nombre Corregido', version: 1 }).expect(404);
    await send(staff.cookie, 'put', '/me/location', {
      location: { country: 'EC' },
      version: 1,
      privacyDocumentId,
    }).expect(404);
    await send(staff.cookie, 'put', '/me/email', {
      newEmail: `nuevo.${staff.email}`,
      currentPassword: staff.password,
    }).expect(404);
    await t.http().get('/me/consents').set('Cookie', staff.cookie).expect(404);
    expect(await row()).toEqual(before);
  });

  it('un cliente no tiene permisos y el registro público no crea cuentas ni roles internos', async () => {
    const legal = await currentLegalIds(t);
    for (const extra of [{ roles: ['ADMIN_GENERAL'] }, { accountType: 'INTERNAL' }, { userType: 'INTERNO' }]) {
      await register(t, { ...accountPayload(legal), ...extra }).expect(400);
    }
    const res = await register(t, accountPayload(legal)).expect(201);
    expect(res.body).toMatchObject({ accountType: 'CUSTOMER', roles: ['CLIENTE'], permissions: [] });
    const row = await t.app
      .get(PrismaService)
      .user.findUniqueOrThrow({ where: { id: (res.body as { id: string }).id } });
    expect(row.userType).toBe('EXTERNO');
  });
});
