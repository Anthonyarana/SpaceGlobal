// R4 T545: la migración del aviso de las reservas publica la versión que sigue a la vigente en la base, sobre su texto.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { describe, expect, inject, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');
const sql = () => read('prisma/migrations/20270128000100_privacidad_reservas/migration.sql');
const LATEST = `SELECT version, contenido, es_borrador FROM identidad.documento_legal
                 WHERE tipo = 'PRIVACIDAD' AND vigente_desde <= now() ORDER BY vigente_desde DESC, id LIMIT 1`;

async function inTransaction(work: (client: pg.Client) => Promise<void>) {
  const client = new pg.Client({ connectionString: inject('db').superuserUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    await work(client);
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}

describe('aviso de privacidad de las reservas', () => {
  it('en una base nueva el 0.5 es el texto de privacidad-0.5.md', () =>
    inTransaction(async (client) => {
      const { rows } = await client.query<{ contenido: string; es_borrador: boolean }>(
        `SELECT contenido, es_borrador FROM identidad.documento_legal WHERE tipo = 'PRIVACIDAD' AND version = '0.5'`,
      );
      expect(rows[0]).toEqual({ contenido: read('prisma/legal/es/privacidad-0.5.md'), es_borrador: true });
    }));

  it('si desde el panel se publicó otro, sigue su número y conserva su texto', () =>
    inTransaction(async (client) => {
      await client.query(
        `INSERT INTO identidad.documento_legal (tipo, version, idioma, contenido, es_borrador, vigente_desde)
         VALUES ('PRIVACIDAD', '0.9', 'es', $1, true, now())`,
        ['# Aviso propio\n\n**Borrador 0.9.** Texto escrito desde el panel.'],
      );
      await client.query("SELECT pg_sleep(0.01)");
      // now() no avanza dentro de una transacción: se usa el reloj para que el nuevo quede después.
      await client.query(sql().replaceAll('now()', 'clock_timestamp()'));
      const { rows } = await client.query<{ version: string; contenido: string }>(
        LATEST.replace('now()', 'clock_timestamp()'),
      );
      expect(rows[0]?.version).toBe('0.10');
      expect(rows[0]?.contenido).toContain('**Borrador 0.10.** Texto escrito desde el panel.');
      expect(rows[0]?.contenido).toContain('### Cuando reservas');
    }));
});

// R4 T554: lo que ve el negocio que ofrece y que quienes administran un negocio ven quién reservó a su nombre.
describe('aviso de privacidad de las reservas recibidas', () => {
  const received = () => read('prisma/migrations/20270131000100_privacidad_recibidas/migration.sql');

  it('en una base nueva queda vigente el 0.6, con el texto de privacidad.md', () =>
    inTransaction(async (client) => {
      const { rows } = await client.query<{ version: string; contenido: string; es_borrador: boolean }>(LATEST);
      expect(rows[0]).toEqual({ version: '0.6', contenido: read('prisma/legal/es/privacidad.md'), es_borrador: true });
    }));

  it('si desde el panel se publicó otro, sigue su número y conserva su texto', () =>
    inTransaction(async (client) => {
      await client.query(
        `INSERT INTO identidad.documento_legal (tipo, version, idioma, contenido, es_borrador, vigente_desde)
         VALUES ('PRIVACIDAD', '0.9', 'es', $1, true, clock_timestamp())`,
        ['# Aviso propio\n\n**Borrador 0.9.** Texto escrito desde el panel.'],
      );
      await client.query('SELECT pg_sleep(0.01)');
      await client.query(received().replaceAll('now()', 'clock_timestamp()'));
      const { rows } = await client.query<{ version: string; contenido: string }>(
        LATEST.replace('now()', 'clock_timestamp()'),
      );
      expect(rows[0]?.version).toBe('0.10');
      expect(rows[0]?.contenido).toContain('**Borrador 0.10.** Texto escrito desde el panel.');
      expect(rows[0]?.contenido).toContain('### Quién ve tus reservas');
    }));
});
