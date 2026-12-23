// La sesión vence 168 horas después de iniciarse, en cualquier zona horaria de la conexión (FR-011).
// Con INTERVAL '7 days', PostgreSQL suma días de calendario en la zona de la sesión: si la semana cruza un
// cambio de hora, el resultado se desplaza una hora y la restricción rechazaba sesiones correctas.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SESSION_TTL_MS } from '../src/sessions/session.service.js';
import { appClient, bytes } from './support.js';

// En Estados Unidos el horario de verano de 2027 empieza el domingo 14 de marzo a las 02:00 (hora local).
const CREATED_AT = new Date('2027-03-10T12:00:00.000Z'); // 07:00 EST
const EXPIRES_AT = new Date(CREATED_AT.getTime() + SESSION_TTL_MS); // 2027-03-17T12:00Z = 08:00 EDT
const SEVEN_CALENDAR_DAYS = new Date('2027-03-17T11:00:00.000Z'); // 07:00 EDT: "7 días" de calendario

describe('sesion_expira_en_ck en America/New_York, cruzando el cambio de hora', () => {
  let client: pg.Client;
  let userId: string;

  beforeAll(async () => {
    client = await appClient();
    await client.query('BEGIN');
    await client.query(`SET LOCAL TIME ZONE 'America/New_York'`);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO identidad.usuario (nombre_cifrado, correo_cifrado, correo_indice) VALUES ($1, $1, $2) RETURNING id`,
      [bytes(40), bytes(32)],
    );
    userId = (rows[0] as { id: string }).id;
  });

  afterAll(async () => {
    await client.query('ROLLBACK');
    await client.end();
  });

  async function insert(expiresAt: Date): Promise<string | null> {
    await client.query('SAVEPOINT s');
    try {
      await client.query(
        `INSERT INTO identidad.sesion (usuario_id, token_hash, creada_en, expira_en) VALUES ($1, $2, $3, $4)`,
        [userId, bytes(32), CREATED_AT, expiresAt],
      );
      await client.query('RELEASE SAVEPOINT s');
      return null;
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT s');
      return (error as { code?: string }).code ?? 'unknown';
    }
  }

  it('la conexión usa la zona America/New_York y la semana cruza el cambio de hora', async () => {
    const { rows } = await client.query<{ tz: string; offsets: string }>(
      `SELECT current_setting('TimeZone') AS tz,
              to_char($1::timestamptz, 'TZH') || '/' || to_char($2::timestamptz, 'TZH') AS offsets`,
      [CREATED_AT, EXPIRES_AT],
    );
    expect(rows[0]).toEqual({ tz: 'America/New_York', offsets: '-05/-04' });
  });

  it('acepta la sesión que vence 168 horas después, como la calcula el servicio', async () => {
    expect(await insert(EXPIRES_AT)).toBeNull();
  });

  it('rechaza una sesión que vence a los "7 días" de calendario (167 horas)', async () => {
    expect(await insert(SEVEN_CALENDAR_DAYS)).toBe('23514');
  });
});
