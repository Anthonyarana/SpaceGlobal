// R4 T520 (FR-011, FR-030): el cruce lo impide la base aunque alguien se salte el servicio, y lo mismo entre una reserva y
// un bloqueo. Todo con el rol del servicio, escribiendo directamente en las tablas.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient } from './reservations-app.js';

let db: pg.Client;
let other: pg.Client;
beforeAll(async () => {
  db = await appClient();
  other = await appClient();
});
afterAll(async () => {
  await db.end();
  await other.end();
});

/** Muy adelante: lo que ya terminó no estorba, y estas pruebas no deben depender del día en que se corran. */
const LATER = '2099-03-02';
const at = (time: string, date = LATER) => `${date}T${time}:00Z`;
interface Booked {
  resource: string;
  unit: string;
  from?: string;
  to?: string;
  /** Con el tiempo libre incluido. */
  until?: string;
  date?: string;
  status?: string;
  expires?: string;
}

/** Inserta una reserva y su asignación, como lo haría el servicio. */
async function insert(client: pg.Client, b: Booked) {
  const id = randomUUID();
  const { from = '10:00', to = '11:00', date } = b;
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
         inicio, fin, cantidad, precio_hora, total, desglose, moneda, comision_porcentaje, cancelacion,
         tiempo_libre_minutos, pais, zona_horaria, vence_en)
       VALUES ($1, $2, $3, $3, $3, $3, $4, 'x', $5, $6, 1, 1, 1, '[]', 'USD', 10, 'FLEXIBLE', 0, 'EC', 'America/Guayaquil',
         now() + $7::interval)`,
      [id, b.resource, randomUUID(), b.status ?? 'HELD', at(from, date), at(to, date), b.expires ?? '15 minutes'],
    );
    await client.query(
      `INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
       VALUES ($1, $2, $3, tstzrange($4, $5))`,
      [id, b.resource, b.unit, at(from, date), at(b.until ?? to, date)],
    );
    await client.query('COMMIT');
    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function block(
  client: pg.Client,
  resource: string,
  from: string,
  to: string,
  units: string[] = [],
  since = LATER,
) {
  const id = randomUUID();
  await client.query('BEGIN');
  try {
    await client.query(
      `INSERT INTO reservas.bloqueo (id, recurso_id, inicio, fin, tipo, creado_por) VALUES ($1, $2, $3, $4, 'OTHER', $2)`,
      [id, resource, at(from, since), at(to)],
    );
    for (const unit of units) await client.query('INSERT INTO reservas.bloqueo_unidad VALUES ($1, $2)', [id, unit]);
    await client.query('COMMIT');
    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

const CROSSED = { code: '23P01' };
const place = () => ({ resource: randomUUID(), unit: randomUUID() });

describe('la base impide el cruce', () => {
  it('dos reservas activas de la misma unidad no se cruzan; seguidas, sí', async () => {
    const p = place();
    await insert(db, p);
    await expect(insert(db, { ...p, from: '10:30', to: '11:30' })).rejects.toMatchObject(CROSSED);
    await insert(db, { ...p, from: '11:00', to: '12:00' });
    await insert(db, { resource: p.resource, unit: randomUUID() });
  });

  it('otro recurso no estorba, aunque sus lugares tengan los mismos ids', async () => {
    const unit = randomUUID();
    await insert(db, { resource: randomUUID(), unit });
    await expect(insert(db, { resource: randomUUID(), unit })).resolves.toBeTruthy();
  });

  it('el tiempo libre forma parte de lo apartado, también para la que llega antes', async () => {
    const p = place();
    await insert(db, { ...p, from: '12:00', to: '13:00', until: '14:00' });
    await expect(insert(db, { ...p, from: '13:30', to: '14:30' })).rejects.toMatchObject(CROSSED);
    await expect(insert(db, { ...p, from: '10:30', to: '11:30', until: '12:30' })).rejects.toMatchObject(CROSSED);
    await insert(db, { ...p, from: '10:00', to: '11:00', until: '12:00' });
  });

  it('a la vez, por dos conexiones, entra una', async () => {
    for (let round = 0; round < 10; round += 1) {
      const p = place();
      const results = await Promise.allSettled([insert(db, p), insert(other, p)]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    }
  });

  it('al vencer o anularse deja de apartar', async () => {
    for (const status of ['EXPIRED', 'ANNULLED']) {
      const p = place();
      const id = await insert(db, p);
      await db.query('UPDATE reservas.reserva SET estado = $2 WHERE id = $1', [id, status]);
      await insert(db, p);
    }
  });

  it('no se bloquea lo reservado ni se reserva lo bloqueado', async () => {
    const p = place();
    await insert(db, { ...p, status: 'CONFIRMED', from: '10:00', to: '11:00', until: '12:00' });
    await expect(block(db, p.resource, '10:30', '11:30')).rejects.toMatchObject(CROSSED);
    await expect(block(db, p.resource, '09:00', '10:30', [p.unit])).rejects.toMatchObject(CROSSED);
    // Otra unidad, o solo sobre el tiempo libre, sí.
    await block(db, p.resource, '10:00', '11:00', [randomUUID()]);
    await block(db, p.resource, '11:00', '12:00');
    const q = place();
    await block(db, q.resource, '10:00', '11:00');
    await expect(insert(db, q)).rejects.toMatchObject(CROSSED);
    // El tiempo libre de una reserva tampoco choca con un bloqueo posterior.
    await insert(db, { ...q, from: '09:00', to: '10:00', until: '11:00' });
    const u = place();
    await block(db, u.resource, '10:00', '11:00', [u.unit]);
    await expect(insert(db, u)).rejects.toMatchObject(CROSSED);
    await insert(db, { resource: u.resource, unit: randomUUID() });
  });

  it('una reserva que ya terminó no impide bloquear, aunque el bloqueo empiece antes de ahora', async () => {
    const p = place();
    await insert(db, { ...p, status: 'CONFIRMED', date: '2020-01-02' });
    await block(db, p.resource, '08:00', '09:00', [], '2020-01-02');
    // La que falta, sí.
    const q = place();
    await insert(db, { ...q, status: 'CONFIRMED' });
    await expect(block(db, q.resource, '08:00', '11:00', [], '2020-01-02')).rejects.toMatchObject(CROSSED);
  });

  it('sumar una unidad a un bloqueo que ya existe tampoco pisa una reserva', async () => {
    const p = place();
    await insert(db, p);
    const id = await block(db, p.resource, '10:00', '11:00', [randomUUID()]);
    await expect(db.query('INSERT INTO reservas.bloqueo_unidad VALUES ($1, $2)', [id, p.unit])).rejects.toMatchObject(CROSSED);
  });

  it('un guardado vencido o un bloqueo anulado no estorban', async () => {
    const p = place();
    await insert(db, { ...p, expires: '-1 second' });
    await block(db, p.resource, '10:00', '11:00');
    const q = place();
    const id = await block(db, q.resource, '10:00', '11:00');
    await db.query('UPDATE reservas.bloqueo SET anulado_en = now(), anulado_por = $2 WHERE id = $1', [id, randomUUID()]);
    await insert(db, q);
    // Y volver a activarlo encima no se puede.
    await expect(
      db.query('UPDATE reservas.bloqueo SET anulado_en = NULL, anulado_por = NULL WHERE id = $1', [id]),
    ).rejects.toMatchObject(CROSSED);
  });

  it('bloqueo y reserva a la vez, por dos conexiones: entra uno', async () => {
    for (let round = 0; round < 20; round += 1) {
      const p = place();
      const results = await Promise.allSettled([insert(db, p), block(other, p.resource, '10:00', '11:00')]);
      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    }
  });

  it('el rol del servicio no borra reservas ni cambia lo guardado; el historial solo se agrega', async () => {
    const id = await insert(db, place());
    await db.query('INSERT INTO reservas.reserva_historial (reserva_id, estado) VALUES ($1, $2)', [id, 'HELD']);
    for (const statement of [
      'DELETE FROM reservas.reserva',
      'DELETE FROM reservas.reserva_historial',
      'DELETE FROM reservas.asignacion_recurso',
      'UPDATE reservas.reserva SET total = 0',
      'UPDATE reservas.reserva SET comision_porcentaje = 0',
      "UPDATE reservas.reserva_historial SET estado = 'CONFIRMED'",
      'UPDATE reservas.asignacion_recurso SET periodo = periodo',
    ]) {
      await expect(db.query(statement), statement).rejects.toMatchObject({ code: '42501' });
    }
  });
});
