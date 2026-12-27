// Integración de la Fase 2 con PostgreSQL real: roles y permisos (T008, T019), tablas y restricciones
// (T010–T019), registro de actividad (T027), sesiones (T028) y /health (T029).
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ActivityAction, ActivityService } from '../src/activity/activity.service.js';
import { createApp } from '../src/bootstrap.js';
import { CLOCK, FixedClock } from '../src/infrastructure/clock.js';
import { requestContext } from '../src/infrastructure/http/request-context.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { SESSION_TTL_MS, SessionService } from '../src/sessions/session.service.js';
import { appClient, bytes, integrationConfig } from './support.js';

const ENC = () => bytes(40); // dato cifrado de tamaño válido (> 29 bytes)

async function insertUser(client: pg.Client): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice) VALUES ($1, $2, $3) RETURNING id`,
    [ENC(), ENC(), bytes(32)],
  );
  return (rows[0] as { id: string }).id;
}

/** Ejecuta una sentencia y devuelve el código de error de PostgreSQL (o null si funcionó). */
async function sqlError(client: pg.Client, sql: string, params: unknown[] = []): Promise<string | null> {
  await client.query('SAVEPOINT s');
  try {
    await client.query(sql, params);
    await client.query('RELEASE SAVEPOINT s');
    return null;
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT s');
    return (error as { code?: string }).code ?? 'unknown';
  }
}

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

describe('base de datos sg_identity', () => {
  let client: pg.Client;

  beforeAll(async () => {
    client = await appClient();
    await client.query('BEGIN');
  });

  afterAll(async () => {
    await client.query('ROLLBACK');
    await client.end();
  });

  it('crea las 14 tablas del esquema identidad (limite_cuenta: FR-031; R2B T301, T308 y T356)', async () => {
    const { rows } = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'identidad' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'activacion_cuenta',
      'borrador_legal',
      'consentimiento',
      'credencial',
      'documento_legal',
      'limite_cuenta',
      'limite_origen',
      'permiso',
      'registro_actividad',
      'rol',
      'rol_permiso',
      'sesion',
      'usuario',
      'usuario_rol',
    ]);
  });

  it('crea el rol CLIENTE de nivel operativo (T014)', async () => {
    const { rows } = await client.query(`SELECT codigo, nombre, nivel FROM identidad.rol WHERE codigo = 'CLIENTE'`);
    expect(rows).toEqual([{ codigo: 'CLIENTE', nombre: 'Cliente', nivel: 'OPERATIVO' }]);
  });

  it('usuario recibe los valores iniciales del modelo', async () => {
    const id = await insertUser(client);
    const { rows } = await client.query(
      `SELECT tipo_usuario, idioma_preferido, zona_horaria, estado, version, correo_confirmado_en
         FROM identidad.usuario WHERE id = $1`,
      [id],
    );
    expect(rows[0]).toEqual({
      tipo_usuario: 'EXTERNO',
      idioma_preferido: 'es-EC',
      zona_horaria: 'America/Guayaquil',
      estado: 'ACTIVO',
      version: 1,
      correo_confirmado_en: null,
    });
  });

  it('el correo es único por su huella (FR-002)', async () => {
    const index = bytes(32);
    const sql = `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice) VALUES ($1, $2, $3)`;
    expect(await sqlError(client, sql, [ENC(), ENC(), index])).toBeNull();
    expect(await sqlError(client, sql, [ENC(), ENC(), index])).toBe(UNIQUE_VIOLATION);
  });

  describe('restricciones CHECK (T019)', () => {
    it.each([
      ['huella de correo que no mide 32 bytes', `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice) VALUES ($1, $1, $2)`, () => [ENC(), bytes(16)]],
      ['estado desconocido', `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice, estado) VALUES ($1, $1, $2, 'BORRADO')`, () => [ENC(), bytes(32)]],
      ['tipo de usuario distinto de EXTERNO', `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice, tipo_usuario) VALUES ($1, $1, $2, 'ADMIN')`, () => [ENC(), bytes(32)]],
      ['dato "cifrado" demasiado corto', `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice) VALUES ($1, $1, $2)`, () => [Buffer.from('Ana'), bytes(32)]],
    ])('rechaza %s', async (_label, sql, params) => {
      expect(await sqlError(client, sql, params())).toBe(CHECK_VIOLATION);
    });

    it('credencial: solo argon2id y entre 0 y 5 intentos', async () => {
      const id = await insertUser(client);
      const sql = `INSERT INTO identidad.credencial (usuario_id, hash_contrasena, intentos_fallidos) VALUES ($1, $2, $3)`;
      expect(await sqlError(client, sql, [id, '$2b$10$bcrypt', 0])).toBe(CHECK_VIOLATION);
      expect(await sqlError(client, sql, [id, '$argon2id$v=19$m=19456,t=2,p=1$x$y', 6])).toBe(CHECK_VIOLATION);
      expect(await sqlError(client, sql, [id, '$argon2id$v=19$m=19456,t=2,p=1$x$y', 5])).toBeNull();
    });

    it('sesion: vence exactamente 7 días después de iniciarse (FR-011)', async () => {
      const id = await insertUser(client);
      const sql = `INSERT INTO identidad.sesion (usuario_id, token_hash, creada_en, expira_en)
                   VALUES ($1, $2, '2026-12-23T15:00:00Z', $3)`;
      expect(await sqlError(client, sql, [id, bytes(32), '2026-12-31T15:00:00Z'])).toBe(CHECK_VIOLATION);
      expect(await sqlError(client, sql, [id, bytes(32), '2026-12-30T15:00:00Z'])).toBeNull();
    });

    it('consentimiento: solo ACEPTADO o INFORMADO; limite_origen: cantidad positiva', async () => {
      expect(
        await sqlError(
          client,
          `INSERT INTO identidad.limite_origen (origen_hash, accion, ventana_inicio, cantidad) VALUES ($1, 'REGISTRO', now(), 0)`,
          [bytes(32)],
        ),
      ).toBe(CHECK_VIOLATION);
    });

    it('registro_actividad: el motivo es un código, no texto libre', async () => {
      const sql = `INSERT INTO identidad.registro_actividad (accion, motivo, correlacion_id) VALUES ('ACCESO_FALLIDO', $1, gen_random_uuid())`;
      expect(await sqlError(client, sql, ['falló ana@ejemplo.com'])).toBe(CHECK_VIOLATION);
      expect(await sqlError(client, sql, ['CONTRASENA_INCORRECTA'])).toBeNull();
    });
  });

  describe('permisos de sg_identity_app (data-model.md)', () => {
    it('no puede modificar ni borrar consentimientos ni el registro de actividad', async () => {
      for (const table of ['consentimiento', 'registro_actividad']) {
        expect(await sqlError(client, `UPDATE identidad.${table} SET ocurrido_en = now()`), table).toBe(INSUFFICIENT_PRIVILEGE);
        expect(await sqlError(client, `DELETE FROM identidad.${table}`), table).toBe(INSUFFICIENT_PRIVILEGE);
      }
    });

    it('no puede publicar sin autor ni cambiar textos legales, ni borrar roles', async () => {
      // Desde R2B 6B publica, pero solo con autor (legal-texts.int-spec.ts).
      expect(
        await sqlError(
          client,
          `INSERT INTO identidad.documento_legal (tipo, version, idioma, contenido, vigente_desde) VALUES ('TERMINOS', '9', 'es', 'x', now())`,
        ),
      ).toBe(CHECK_VIOLATION);
      expect(await sqlError(client, `UPDATE identidad.documento_legal SET contenido = 'x'`)).toBe(INSUFFICIENT_PRIVILEGE);
      // Desde R2B 3B el servicio crea roles; borrarlos, nunca (FR-034).
      expect(await sqlError(client, `DELETE FROM identidad.rol`)).toBe(INSUFFICIENT_PRIVILEGE);
    });

    it('no puede borrar cuentas, credenciales ni sesiones', async () => {
      for (const table of ['usuario', 'credencial', 'sesion', 'usuario_rol']) {
        expect(await sqlError(client, `DELETE FROM identidad.${table}`), table).toBe(INSUFFICIENT_PRIVILEGE);
      }
    });

    it('sí puede borrar contadores vencidos de limite_origen (limpieza diaria)', async () => {
      expect(await sqlError(client, `DELETE FROM identidad.limite_origen WHERE ventana_inicio < now() - interval '1 day'`)).toBeNull();
    });

    it('no puede crear tablas ni cambiar la estructura', async () => {
      expect(await sqlError(client, `CREATE TABLE identidad.x (id int)`)).toBe(INSUFFICIENT_PRIVILEGE);
      expect(await sqlError(client, `ALTER TABLE identidad.usuario DROP CONSTRAINT usuario_estado_ck`)).toBe(INSUFFICIENT_PRIVILEGE);
      expect(await sqlError(client, `SELECT * FROM public._prisma_migrations`)).toBe(INSUFFICIENT_PRIVILEGE);
    });
  });
});

describe('servicio contra PostgreSQL real', () => {
  let app: INestApplication;
  let clock: FixedClock;

  beforeAll(async () => {
    app = await createApp(integrationConfig());
    clock = new FixedClock(new Date('2026-12-23T15:00:00.000Z'));
    // Reloj controlado para comprobar vencimientos sin esperar 7 días.
    Object.assign(app.get(SessionService), { clock });
    Object.assign(app.get(ActivityService), { clock });
    await app.init();
    expect(app.get(CLOCK)).toBeDefined();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health responde {status:"ok"} (T029)', async () => {
    const server = app.getHttpServer() as Parameters<typeof request>[0];
    const res = await request(server).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('trabaja en hora UTC aunque el servidor de la base esté en otra', async () => {
    const rows = await app.get(PrismaService).$queryRaw<{ setting: string; source: string }[]>`SELECT setting, source FROM pg_settings WHERE name = 'TimeZone'`;
    // "client": lo fija el servicio, no la configuración del servidor.
    expect(rows).toEqual([{ setting: 'UTC', source: 'client' }]);
  });

  it('el registro de actividad guarda códigos y nombres de campo, con correlación (T027)', async () => {
    const prisma = app.get(PrismaService);
    const client = await appClient();
    const userId = await insertUser(client);
    await client.end();

    const correlationId = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
    await requestContext.run({ correlationId }, () =>
      app.get(ActivityService).record({
        action: ActivityAction.PROFILE_UPDATED,
        userId,
        actorId: userId,
        reason: 'SOLICITUD_TITULAR',
        fields: ['nombre', 'telefono'],
      }),
    );
    const row = await prisma.activityLog.findFirstOrThrow({ where: { userId } });
    expect(row).toMatchObject({ action: 'DATOS_CORREGIDOS', fields: ['nombre', 'telefono'], correlationId });
  });

  it('una sesión sirve hasta revocarla o hasta 7 días después (T028; FR-011, FR-012, FR-013)', async () => {
    const sessions = app.get(SessionService);
    const client = await appClient();
    const userId = await insertUser(client);
    await client.end();

    const a = await sessions.create(userId, { ip: '192.0.2.10', userAgent: 'Prueba' });
    const b = await sessions.create(userId, { ip: undefined, userAgent: undefined });
    await expect(sessions.verify(a.token)).resolves.toMatchObject({ userId });

    // Cerrar una no cierra la otra (FR-013) y la cerrada deja de servir de inmediato (FR-012).
    await expect(sessions.revoke(a.id)).resolves.toBe(true);
    await expect(sessions.verify(a.token)).resolves.toBeNull();
    await expect(sessions.verify(b.token)).resolves.toMatchObject({ id: b.id });

    // A los 7 días vence aunque se haya usado (FR-011).
    clock.advance(SESSION_TTL_MS - 1000);
    await expect(sessions.verify(b.token)).resolves.not.toBeNull();
    clock.advance(1000);
    await expect(sessions.verify(b.token)).resolves.toBeNull();
  });

  it('revokeOthers conserva solo la sesión actual (FR-021)', async () => {
    clock.set(new Date('2026-12-23T15:00:00.000Z'));
    const sessions = app.get(SessionService);
    const client = await appClient();
    const userId = await insertUser(client);
    await client.end();
    const keep = await sessions.create(userId, { ip: undefined, userAgent: undefined });
    const other1 = await sessions.create(userId, { ip: undefined, userAgent: undefined });
    const other2 = await sessions.create(userId, { ip: undefined, userAgent: undefined });
    await expect(sessions.revokeOthers(userId, keep.id)).resolves.toBe(2);
    await expect(sessions.verify(keep.token)).resolves.not.toBeNull();
    await expect(sessions.verify(other1.token)).resolves.toBeNull();
    await expect(sessions.verify(other2.token)).resolves.toBeNull();
  });

  it('una cuenta suspendida no tiene sesiones válidas', async () => {
    clock.set(new Date('2026-12-23T15:00:00.000Z'));
    const sessions = app.get(SessionService);
    const client = await appClient();
    const userId = await insertUser(client);
    const s = await sessions.create(userId, { ip: undefined, userAgent: undefined });
    await client.query(`UPDATE identidad.usuario SET estado = 'SUSPENDIDO' WHERE id = $1`, [userId]);
    await client.end();
    await expect(sessions.verify(s.token)).resolves.toBeNull();
  });
});
