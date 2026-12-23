// T037: SC-005. Al revisar una copia de los datos almacenados y de los registros, no aparece ninguna contraseña,
// nombre, correo ni teléfono legible (FR-024, FR-025; principio IX, reglas 3 y 5).
import { meSchema } from '@spaceglobal/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, inject } from 'vitest';
import {
  accountPayload,
  currentLegalIds,
  register,
  sessionCookieFrom,
  startApp,
  type TestApp,
  uniqueEmail,
} from './app.js';

// Datos inventados y fáciles de buscar.
const NAME = 'Zoraida Quintanilla Ébano';
const PHONE = '+593987650123';
const PASSWORD = 'gato morado vuela sobre Quito 47';

/** Copia completa del esquema identidad, tal como la vería quien obtenga un respaldo de la base. */
async function dumpSchema(): Promise<string> {
  const db = inject('db');
  const client = new pg.Client({ connectionString: db.superuserUrl });
  await client.connect();
  try {
    const { rows: tables } = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'identidad'`,
    );
    const parts: string[] = [];
    for (const { table_name } of tables) {
      const { rows } = await client.query<{ row: string }>(
        `SELECT row_to_json(t)::text AS row FROM identidad.${client.escapeIdentifier(table_name)} t`,
      );
      parts.push(...rows.map((r) => r.row));
    }
    return parts.join('\n');
  } finally {
    await client.end();
  }
}

const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex');

describe('privacidad de los datos guardados y de los registros (SC-005)', () => {
  let t: TestApp;
  let dump: string;
  let ids: string[] = [];
  const emailA = uniqueEmail('zoraida');
  const emailB = uniqueEmail('quintanilla');
  const secrets = [NAME, PHONE, PASSWORD, emailA, emailB];

  beforeAll(async () => {
    t = await startApp({ logLevel: 'trace' });
    const legal = await currentLegalIds(t);
    // Dos cuentas con la misma contraseña (FR-024).
    const a = await register(t, accountPayload(legal, { fullName: NAME, email: emailA, phone: PHONE, password: PASSWORD })).expect(201);
    const b = await register(t, accountPayload(legal, { fullName: NAME, email: emailB, phone: PHONE, password: PASSWORD })).expect(201);
    ids = [meSchema.parse(a.body).id, meSchema.parse(b.body).id];
    // También errores, que suelen terminar en los registros.
    await register(t, accountPayload(legal, { fullName: NAME, email: emailA, phone: PHONE, password: PASSWORD })).expect(409);
    await register(t, accountPayload(legal, { fullName: NAME, email: `${emailA}x`, password: 'corta' })).expect(400);
    await t.http().get('/me').set('Cookie', sessionCookieFrom(a)).expect(200);
    dump = await dumpSchema();
  });

  afterAll(async () => {
    await t.close();
  });

  it('la copia de la base no contiene nombre, correo, teléfono ni contraseña legibles', () => {
    expect(dump.length).toBeGreaterThan(0);
    for (const value of secrets) {
      for (const variant of [value, value.toLowerCase(), value.toUpperCase()]) {
        expect(dump, `aparece "${variant}"`).not.toContain(variant);
        expect(dump, `aparece "${variant}" en hexadecimal`).not.toContain(hex(variant));
      }
    }
    expect(dump).not.toContain('Zoraida');
    expect(dump).not.toContain('987650123');
  });

  it('dos personas con la misma contraseña tienen hashes distintos (FR-024)', async () => {
    const db = inject('db');
    const client = new pg.Client({ connectionString: db.superuserUrl });
    await client.connect();
    const { rows } = await client.query<{ hash_contrasena: string }>(
      `SELECT hash_contrasena FROM identidad.credencial WHERE usuario_id = ANY($1::uuid[])`,
      [ids],
    );
    await client.end();
    expect(rows).toHaveLength(2);
    const [a, b] = rows.map((r) => r.hash_contrasena);
    expect(a).toMatch(/^\$argon2id\$/);
    expect(a).not.toBe(b);
  });

  it('los registros del servicio no contienen datos personales legibles', () => {
    const logs = t.logs();
    for (const value of secrets) {
      expect(logs, `aparece "${value}"`).not.toContain(value);
      expect(logs).not.toContain(value.toLowerCase());
    }
  });
});
