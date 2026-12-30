// R4 T529: la migración del guardado único sobre datos como los que dejó la fase 4A, con varios guardados por persona.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { connectAs } from './support.js';

const DIR = path.resolve(import.meta.dirname, '../prisma/migrations');
const NAME = `sg_reservations_antes_${randomUUID().slice(0, 8)}`;
const all = readdirSync(DIR)
  .filter((n) => !n.endsWith('.toml'))
  .sort();
const sql = (name: string) => readFileSync(path.join(DIR, name, 'migration.sql'), 'utf8');

let admin: pg.Client;
let db: pg.Client;

beforeAll(async () => {
  const connected = await connectAs(inject('db').superuser, 'postgres');
  if (!connected.ok) throw new Error(connected.code);
  admin = connected.client;
  await admin.query(`CREATE DATABASE ${NAME} OWNER sg_reservations_migrator`);
  const own = await connectAs(inject('db').migrator, NAME);
  if (!own.ok) throw new Error(own.code);
  db = own.client;
});
afterAll(async () => {
  await db?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await admin.end();
});

async function hold(userId: string, createdMinutesAgo: number, expiresInMinutes: number) {
  const id = randomUUID();
  const resource = randomUUID();
  await db.query(
    `INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
       inicio, fin, cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais, zona_horaria,
       vence_en, creada_en)
     VALUES ($1, $2, $2, $2, $2, $3, 'HELD', 'Sala', now() + interval '1 day', now() + interval '1 day 1 hour', 1, 10, 10,
       '[]', 'USD', 'FLEXIBLE', 0, 'EC', 'America/Guayaquil', now() + make_interval(mins => $5),
       now() - make_interval(mins => $4))`,
    [id, resource, userId, createdMinutesAgo, expiresInMinutes],
  );
  await db.query(
    `INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
     SELECT id, recurso_id, recurso_id, tstzrange(inicio, fin) FROM reservas.reserva WHERE id = $1`,
    [id],
  );
  await db.query(`INSERT INTO reservas.reserva_historial (reserva_id, estado) VALUES ($1, 'HELD')`, [id]);
  return id;
}

describe('la migración del guardado único', () => {
  it('deja el más nuevo de cada persona, vence los demás sin borrar nada y crea el índice', async () => {
    const before = all.filter((n) => n < '20270125');
    for (const name of before) await db.query(sql(name));
    const [several, one, overdue] = [randomUUID(), randomUUID(), randomUUID()];
    const older = await hold(several, 10, 5);
    const gone = await hold(several, 20, -5);
    const newest = await hold(several, 2, 13);
    const only = await hold(one, 3, 12);
    const lapsed = await hold(overdue, 30, -15);

    // De una sola vez, como la aplica Prisma.
    for (const name of all.filter((n) => n >= '20270125')) await db.query(sql(name));

    const { rows } = await db.query<{ id: string; estado: string; activas: number; pasos: string }>(
      `SELECT r.id, r.estado,
              (SELECT count(*)::int FROM reservas.asignacion_recurso a WHERE a.reserva_id = r.id AND a.activa) AS activas,
              (SELECT string_agg(h.estado, ',' ORDER BY h.en) FROM reservas.reserva_historial h WHERE h.reserva_id = r.id) AS pasos
         FROM reservas.reserva r`,
    );
    const by = Object.fromEntries(rows.map((r) => [r.id, [r.estado, r.activas, r.pasos]]));
    expect(rows).toHaveLength(5);
    expect(by[newest]).toEqual(['HELD', 1, 'HELD']);
    expect(by[only]).toEqual(['HELD', 1, 'HELD']);
    for (const id of [older, gone, lapsed]) expect(by[id]).toEqual(['EXPIRED', 0, 'HELD,EXPIRED']);
    // R4 6B: lo anotado antes dice después quién fue.
    const who = await db.query<{ estado: string; por: string }>(
      'SELECT DISTINCT estado, por FROM reservas.reserva_historial ORDER BY estado',
    );
    expect(who.rows).toEqual([
      { estado: 'EXPIRED', por: 'SYSTEM' },
      { estado: 'HELD', por: 'PERSON' },
    ]);
    await expect(hold(one, 0, 15)).rejects.toMatchObject({ code: '23505' });
  });
});
