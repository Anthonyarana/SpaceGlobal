// R4 T545 (FR-017, FR-030, FR-031, SC-005): la dirección exacta, «Completada» y el historial, contra PostgreSQL real.
import { randomUUID } from 'node:crypto';
import type { Booking, BookingDetail, BookingList } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { HoldsService } from '../src/booking/holds.service.js';
import { day, expire, publish, type App } from './booking-support.js';
import { appClient, startReservationsApp } from './reservations-app.js';
import { STUB_ADDRESS } from './stubs.js';
import { connectAs } from './support.js';

let t: App;
let db: pg.Client;
/** Solo para mover al pasado una reserva ya confirmada o anularla: el servicio no puede. */
let owner: pg.Client;
beforeAll(async () => {
  t = await startReservationsApp();
  db = await appClient();
  const connected = await connectAs(inject('db').superuser, 'sg_reservations');
  if (!connected.ok) throw new Error(connected.code);
  owner = connected.client;
});
afterAll(async () => {
  await db.end();
  await owner.end();
  await t.close();
});
afterEach(() => {
  t.organizations.down = false;
});

const sweep = () => t.app.get(HoldsService).sweep();
const steps = async (id: string) =>
  (
    await db.query<{ estado: string; por: string; en: Date }>(
      'SELECT estado, por, en FROM reservas.reserva_historial WHERE reserva_id = $1 ORDER BY en, id',
      [id],
    )
  ).rows;
const byOf = async (id: string) => (await steps(id)).map((s) => `${s.estado}:${s.por}`);
const state = async (id: string) =>
  (await db.query<{ estado: string }>('SELECT estado FROM reservas.reserva WHERE id = $1', [id])).rows[0]!.estado;
/** Como si el horario hubiera pasado; los pasos ya anotados se corren antes, como habrían quedado. */
const finish = async (id: string) => {
  await owner.query(`UPDATE reservas.reserva_historial SET en = en - interval '1 day' WHERE reserva_id = $1`, [id]);
  await owner.query(
    `UPDATE reservas.reserva SET inicio = clock_timestamp() - interval '3 hours', fin = clock_timestamp() - interval '1 hour'
      WHERE id = $1`,
    [id],
  );
};

async function held(days = 10) {
  const p = await publish(t, db);
  const person = t.person();
  const body = p.request(day(days), '13:00', '15:00');
  await person.book(body).expect(201);
  return { p, person, id: body.id };
}

async function confirmed(days = 10) {
  const made = await held(days);
  await made.person.pay(made.id, { attemptId: randomUUID(), acceptedRules: true, simulate: 'APPROVE' }).expect(200);
  return made;
}

const detail = async (person: ReturnType<App['person']>, id: string) =>
  (await person.detail(id).expect(200)).body as BookingDetail;
const asksOf = (id: string) => t.organizations.addressAsks.filter((a) => a.bookingId === id);

describe('la dirección exacta (FR-017)', () => {
  it('guardada o vencida no la trae y ni se pide', async () => {
    const { person, id } = await held();
    expect(await detail(person, id)).not.toHaveProperty('address');
    await expire(db, id);
    expect(await detail(person, id)).not.toHaveProperty('address');
    expect(asksOf(id)).toEqual([]);
  });

  it('confirmada la trae; se pide cada vez, diciendo quién y por cuál reserva, y no se copia', async () => {
    const { p, person, id } = await confirmed();
    expect((await detail(person, id)).address).toBe(STUB_ADDRESS);
    await detail(person, id);
    const ask = {
      userId: person.userId,
      companyId: p.offer.companyId,
      establishmentId: p.offer.establishmentId,
      bookingId: id,
    };
    expect(asksOf(id)).toEqual([ask, ask]);
    // Ni en la reserva ni en el historial ni en lo que sale a otros servicios.
    const { rows } = await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM (
         SELECT to_jsonb(r)::text AS t FROM reservas.reserva r
         UNION ALL SELECT to_jsonb(h)::text FROM reservas.reserva_historial h
         UNION ALL SELECT to_jsonb(e)::text FROM reservas.evento_outbox e) x
       WHERE x.t LIKE '%Calle Inventada%'`,
    );
    expect(rows[0]!.n).toBe(0);
    // Las listas tampoco la llevan.
    const list = (await person.mine().expect(200)).body as BookingList;
    expect(JSON.stringify(list)).not.toContain('Calle Inventada');
  });

  it('de otra persona o anulada, nada (SC-005)', async () => {
    const { person, id } = await confirmed();
    const res = await t.person().detail(id).expect(404);
    expect(JSON.stringify(res.body)).not.toContain('Calle');
    await owner.query(`UPDATE reservas.reserva SET estado = 'ANNULLED' WHERE id = $1`, [id]);
    expect(await detail(person, id)).not.toHaveProperty('address');
    expect(asksOf(id)).toEqual([]);
  });

  it('si organizaciones no responde, el detalle sale igual y avisa que falta la dirección', async () => {
    const { person, id } = await confirmed();
    t.organizations.down = true;
    const found = await detail(person, id);
    expect(found).toMatchObject({ status: 'CONFIRMED', addressUnavailable: true });
    expect(found).not.toHaveProperty('address');
  });
});

describe('«Completada» (FR-030)', () => {
  it('al terminar se lee así aunque el barrido no haya pasado, y sigue con su dirección', async () => {
    const { person, id } = await confirmed();
    await finish(id);
    const found = await detail(person, id);
    expect(found.status).toBe('COMPLETED');
    expect(found.address).toBe(STUB_ADDRESS);
    expect(found.history.at(-1)).toEqual({ status: 'COMPLETED', at: found.to, by: 'SYSTEM' });
  });

  it('el barrido la anota una sola vez, también si dos pasan a la vez', async () => {
    const { person, id } = await confirmed();
    await finish(id);
    await Promise.all([sweep(), sweep(), sweep()]);
    await sweep();
    expect(await state(id)).toBe('COMPLETED');
    expect(await byOf(id)).toEqual(['HELD:PERSON', 'CONFIRMED:PERSON', 'COMPLETED:SYSTEM']);
    const found = await detail(person, id);
    expect(found.history.filter((s) => s.status === 'COMPLETED')).toHaveLength(1);
    expect(found.history.at(-1)!.at).toBe(found.to);
    const past = (await person.mine('?when=past').expect(200)).body as BookingList;
    expect(past.items.map((b) => [b.id, b.status])).toEqual([[id, 'COMPLETED']]);
    expect(((await person.mine().expect(200)).body as BookingList).items).toEqual([]);
    // Repetir el pago no la cambia.
    const again = await person.pay(id, { attemptId: randomUUID(), acceptedRules: true, simulate: 'APPROVE' }).expect(200);
    expect((again.body as Booking).status).toBe('COMPLETED');
  });

  it('la que no ha terminado no se completa', async () => {
    const { id } = await confirmed();
    await sweep();
    expect(await state(id)).toBe('CONFIRMED');
  });
});

describe('el historial (FR-030, FR-031, RN-014)', () => {
  it('cada paso con su fecha y quién', async () => {
    const { person, id } = await confirmed();
    const found = await detail(person, id);
    expect(found.history.map((s) => [s.status, s.by])).toEqual([
      ['HELD', 'PERSON'],
      ['CONFIRMED', 'PERSON'],
    ]);
  });

  it('vencer por tiempo es automático; soltarlo al elegir otro lo hizo la persona', async () => {
    const byTime = await held();
    await expire(db, byTime.id);
    // Antes del barrido y después, dice lo mismo.
    expect((await detail(byTime.person, byTime.id)).history.at(-1)).toMatchObject({ status: 'EXPIRED', by: 'SYSTEM' });
    await sweep();
    expect(await byOf(byTime.id)).toEqual(['HELD:PERSON', 'EXPIRED:SYSTEM']);

    const { p, person, id } = await held();
    await person.book(p.request(day(11), '13:00', '15:00')).expect(201);
    expect(await byOf(id)).toEqual(['HELD:PERSON', 'EXPIRED:PERSON']);
  });

  it('el servicio no puede editarlo ni borrarlo', async () => {
    const { id } = await held();
    for (const sql of [
      `UPDATE reservas.reserva_historial SET por = 'SYSTEM' WHERE reserva_id = $1`,
      'DELETE FROM reservas.reserva_historial WHERE reserva_id = $1',
    ]) {
      await expect(db.query(sql, [id])).rejects.toMatchObject({ code: '42501' });
    }
  });
});
