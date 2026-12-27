// R2B fase 2 (T309, T310, T311, T313): primer administrador, activación por enlace y entrada al panel.
// Datos inventados.
import { createHash } from 'node:crypto';
import { Controller, Post, UseGuards } from '@nestjs/common';
import { RequirePermission } from '@spaceglobal/service-kit';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import pg from 'pg';
import { ActivationService } from '../src/activations/activation.service.js';
import { firstAdmin } from '../src/commands/first-admin.js';
import type { Clock } from '../src/infrastructure/clock.js';
import { CleanupService } from '../src/infrastructure/persistence/cleanup.service.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { SessionGuard } from '../src/sessions/session.guard.js';
import {
  createAccount,
  getMe,
  login,
  ORIGIN,
  randomIp,
  sessionCookieFrom,
  startApp,
  type TestApp,
  uniqueEmail,
} from './app.js';
import { signInStaff } from './staff.js';

const HOUR = 3600_000;
const PASSWORD = 'mapa lento de una tarde violeta';
let offset = 0;
const clock: Clock = { now: () => new Date(Date.now() + offset) };

@Controller('probe')
@UseGuards(SessionGuard)
class ProbeController {
  @Post()
  @RequirePermission('CUENTAS_ADMINISTRAR')
  change() {
    return {};
  }
}

let t: TestApp;
let db: pg.Client;

beforeAll(async () => {
  t = await startApp({}, { clock, probes: [ProbeController] });
  const c = inject('db');
  db = new pg.Client({ connectionString: c.superuserUrl.replace(/\/postgres$/, `/${c.database}`) });
  await db.connect();
});
afterAll(async () => {
  await db.end();
  await t.close();
});
beforeEach(async () => {
  offset = 0;
  // Cada prueba empieza sin ningún administrador activo: se dan por terminados los de las anteriores.
  await db.query(`UPDATE identidad.usuario SET estado = 'SUSPENDIDO' WHERE tipo_usuario = 'INTERNO'`);
});

/** Ejecuta el comando y devuelve el código de salida, lo escrito y el valor del enlace si lo hubo. */
async function command(email = uniqueEmail('admin'), name = 'Persona Administradora') {
  const out: string[] = [];
  const error: string[] = [];
  const code = await firstAdmin(['--nombre', name, '--correo', email], t.app.get(ActivationService), ORIGIN, {
    out: (l) => out.push(l),
    error: (l) => error.push(l),
  });
  const token = /\/activar#t=([A-Za-z0-9_-]{43})$/m.exec(out.join('\n'))?.[1] ?? '';
  return { code, token, email, output: out.join('\n'), error: error.join('\n') };
}

const post = (path: string, body: object, ip = randomIp()) =>
  t.http().post(path).set('Origin', ORIGIN).set('X-Forwarded-For', ip).send(body);
const check = (token: string) => post('/activations/check', { token });
const activate = (token: string, password = PASSWORD) => post('/activations', { token, password });

/** Todo el contenido de todas las tablas, como texto. */
async function dump(): Promise<string> {
  const tables = await db.query<{ t: string }>(
    `SELECT format('identidad.%I', tablename) AS t FROM pg_tables WHERE schemaname = 'identidad'`,
  );
  let text = '';
  for (const { t: table } of tables.rows) {
    text += JSON.stringify((await db.query(`SELECT x::text FROM ${table} x`)).rows);
  }
  return text;
}

describe('comando del primer administrador (T311, FR-007)', () => {
  it('crea la cuenta y muestra el enlace una vez, sin dejarlo en registros ni en la base', async () => {
    const run = await command();
    expect(run.code).toBe(0);
    expect(run.token).toHaveLength(43);
    expect(run.output.split(run.token)).toHaveLength(2);
    expect((await check(run.token).expect(200)).body).toEqual({ fullName: 'Persona Administradora', email: run.email });
    await activate(run.token).expect(204);

    const hex = Buffer.from(run.token).toString('hex');
    const everything = await dump();
    for (const value of [run.token, hex, Buffer.from(run.token, 'base64url').toString('hex')]) {
      expect(everything).not.toContain(value);
      expect(t.logs()).not.toContain(value);
    }
    expect(everything).toContain(createHash('sha256').update(run.token).digest('hex'));
    expect(t.logs()).not.toContain(PASSWORD);
  });

  it('se niega si ya hay un administrador activo', async () => {
    const first = await command();
    await activate(first.token).expect(204);
    for (const email of [uniqueEmail('otra'), first.email]) {
      const again = await command(email);
      expect(again).toMatchObject({ code: 1, token: '', output: '' });
      expect(again.error).toContain('desde el panel');
    }
  });

  it('sin activar: con el mismo correo da un enlace nuevo que anula el anterior; con otro, se niega', async () => {
    const first = await command();
    const other = await command(uniqueEmail('otra'));
    expect(other.code).toBe(1);
    expect(other.error).not.toContain(first.email);
    const again = await command(first.email.toUpperCase());
    expect(again.code).toBe(0);
    await check(first.token).expect(404);
    await check(again.token).expect(200);
  });

  it('rechaza un correo que ya tiene cuenta y los datos que faltan', async () => {
    const customer = await createAccount(t);
    expect((await command(customer.email)).error).toContain('ya tiene una cuenta');
    expect((await command('no-es-un-correo')).code).toBe(1);
    expect((await command(uniqueEmail(), ' ')).code).toBe(1);
  });

  it('dos ejecuciones a la vez crean un solo administrador', async () => {
    const runs = await Promise.all([command(), command()]);
    expect(runs.map((r) => r.code).sort()).toEqual([0, 1]);
  });
});

describe('activación (T309, T310, FR-009)', () => {
  it('sirve una sola vez, no abre sesión y después se entra con esa contraseña por 8 horas', async () => {
    const { token, email } = await command();
    const res = await activate(token).expect(204);
    expect(res.headers['set-cookie']).toBeUndefined();
    await check(token).expect(404);
    await activate(token, 'otra contraseña larga y distinta').expect(404);
    const session = await login(t, { email, password: PASSWORD }).expect(200);
    expect(session.body).toMatchObject({ accountType: 'INTERNAL', roles: ['ADMIN_GENERAL'] });
    expect(String(session.headers['set-cookie'])).toContain('Max-Age=28800');
  });

  it('dos envíos a la vez: solo uno activa', async () => {
    const { token } = await command();
    const results = await Promise.all([activate(token), activate(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 404]);
  });

  it('vence a las 48 horas', async () => {
    const { token } = await command();
    offset = 48 * HOUR - 60_000;
    await check(token).expect(200);
    offset = 48 * HOUR + 1000;
    await check(token).expect(404);
    await activate(token).expect(404);
  });

  it('un enlace inexistente, mal formado o usado no muestra ningún dato', async () => {
    const shape = (b: Record<string, unknown>) => ({ ...b, correlationId: undefined });
    const unknown = await check('A'.repeat(43)).expect(404);
    const broken = await check('corto').expect(404);
    expect(shape(broken.body as Record<string, unknown>)).toEqual(shape(unknown.body as Record<string, unknown>));
  });

  it('pide una contraseña que cumpla la política, sin gastar el enlace', async () => {
    const { token } = await command();
    for (const password of ['corta', 'spaceglobal2026']) await activate(token, password).expect(400);
    await activate(token).expect(204);
  });

  it('limita los intentos por origen: 30 cada 15 minutos', async () => {
    const ip = randomIp();
    const probe = () => post('/activations/check', { token: 'A'.repeat(43) }, ip);
    for (let i = 0; i < 30; i++) await probe().expect(404);
    await probe().expect(429);
    await post('/activations', { token: 'A'.repeat(43), password: PASSWORD }, ip).expect(429);
  });

  it('exige Origin', async () => {
    await t.http().post('/activations/check').send({ token: 'A'.repeat(43) }).expect(403);
  });

  it('la base no deja activar a un cliente ni cambiar el vencimiento, y la limpieza borra las viejas', async () => {
    const customer = await createAccount(t);
    const insert = db.query(
      `INSERT INTO identidad.activacion_cuenta (usuario_id, token_hash, creada_en, vence_en)
       VALUES ($1, sha256('x'), now(), now() + interval '48 hours')`,
      [customer.userId],
    );
    await expect(insert).rejects.toMatchObject({ code: '23514' });

    await command();
    const app = inject('db');
    const service = new pg.Client({ ...app, user: app.appUser, password: app.appPassword });
    await service.connect();
    await expect(
      service.query(`UPDATE identidad.activacion_cuenta SET vence_en = now()`),
    ).rejects.toMatchObject({ code: '42501' });
    await service.end();

    const cleanup = t.app.get(CleanupService);
    const count = () => t.app.get(PrismaService).accountActivation.count();
    const before = await count();
    offset = 31 * 24 * HOUR;
    expect(await cleanup.removeOldActivations()).toBe(0);
    offset = 33 * 24 * HOUR;
    expect(await cleanup.removeOldActivations()).toBe(before);
  });
});

describe('entrada al panel (T313, FR-005)', () => {
  const panel = (cookie: string) => t.http().get('/panel').set('Cookie', cookie);

  it('responde sus roles y permisos a una cuenta interna, también sin roles', async () => {
    const admin = await signInStaff(t, ['ADMIN_GENERAL']);
    expect((await panel(admin.cookie).expect(200)).body).toEqual({
      roles: [{ code: 'ADMIN_GENERAL', name: 'Administrador general' }],
      permissions: ['CLIENTES_BLOQUEAR', 'CUENTAS_ADMINISTRAR', 'HISTORIAL_VER', 'ROLES_ADMINISTRAR', 'TEXTOS_LEGALES_ADMINISTRAR'],
      activeAccounts: expect.any(Number) as number,
    });
    const none = await signInStaff(t, []);
    expect((await panel(none.cookie).expect(200)).body).toEqual({ roles: [], permissions: [], activeAccounts: null });
  });

  it('a un cliente y a quien no tiene sesión les responde 404, como una ruta que no existe', async () => {
    const customer = await createAccount(t);
    const cookie = sessionCookieFrom(await login(t, { email: customer.email, password: customer.password }).expect(200));
    const hidden = await panel(cookie).expect(404);
    const missing = await t.http().get('/panel/no-existe').set('Cookie', cookie).expect(404);
    expect(hidden.body).toMatchObject({ code: 'NOT_FOUND' });
    expect(Object.keys(hidden.body as object).sort()).toEqual(Object.keys(missing.body as object).sort());
    await panel('').expect(404);
    await getMe(t, cookie).expect(200);
  });

  it('en una ruta con permiso, una petición sin Origin o con otro responde 404, no 403', async () => {
    const admin = await signInStaff(t, ['ADMIN_GENERAL']);
    const send = () => t.http().post('/probe').set('Cookie', admin.cookie);
    await send().expect(404);
    await send().set('Origin', 'https://otro.sitio').expect(404);
    await send().set('Origin', ORIGIN).expect(201);
    await t.http().post('/probe').expect(404);
  });
});
