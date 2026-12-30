// R4 T533 (FR-011, FR-024): quitar unidades o bajar la cantidad pasa lo reservado a otra libre, o no se hace.
import { randomUUID } from 'node:crypto';
import { placeIds } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { day, history, publish, stored, type App } from './booking-support.js';
import { changes, control, read } from './changes-support.js';
import { appClient, startReservationsApp } from './reservations-app.js';

let t: App;
let db: pg.Client;
let c: ReturnType<typeof changes>;
beforeAll(async () => {
  t = await startReservationsApp();
  db = await appClient();
  c = changes(t);
});
afterAll(async () => {
  await db.end();
  await t.close();
});

type Published = Awaited<ReturnType<typeof publish>>;
const date = () => day(10);

async function hold(p: Published, from = '10:00', to = '12:00', quantity = 1) {
  const person = t.person();
  const body = p.request(date(), from, to, quantity);
  const response = await person.book(body);
  expect(response.status).toBe(201);
  return { person, id: body.id };
}

/** Las unidades que hoy aparta cada reserva. */
async function active(resourceId: string) {
  const { rows } = await db.query<{ id: string; unit: string }>(
    `SELECT reserva_id AS id, unidad_id::text AS unit FROM reservas.asignacion_recurso
      WHERE recurso_id = $1 AND activa ORDER BY unidad_id`,
    [resourceId],
  );
  const found = new Map<string, string[]>();
  for (const { id, unit } of rows) found.set(id, [...(found.get(id) ?? []), unit]);
  return found;
}

/** Quita unidades y confirma el cambio, como el catálogo. */
async function remove(p: Published, removed: string[], remaining: string[]) {
  const response = await c.units(p.offer.resourceId, removed, remaining);
  if (response.status === 200) await c.finish(read(response).changeId);
  return response;
}

async function blockUnit(p: Published, unitId: string, from: string, to: string) {
  const data = { canEdit: true, timeZone: p.offer.timeZone, published: false, minimumHours: null };
  t.catalog.resources.set(`${p.offer.resourceId}:${p.business.admin.userId}`, {
    ...data,
    role: 'ADMINISTRATOR',
    unitIds: p.offer.unitIds,
  });
  const block = {
    id: randomUUID(),
    from: `${date()}T${from}`,
    to: `${date()}T${to}`,
    type: 'OTHER',
    unitIds: [unitId],
  };
  expect((await p.business.admin.block(p.offer.resourceId, block)).status).toBe(201);
}

describe('unidades que dejan de estar', () => {
  it('con otra libre, la reserva pasa a ella y queda en su historial', async () => {
    const p = await publish(t, db, { units: 3 });
    const [first, second, third] = p.offer.unitIds as [string, string, string];
    const booking = await hold(p);
    expect((await active(p.offer.resourceId)).get(booking.id)).toEqual([first]);

    expect((await remove(p, [first], [second, third])).status).toBe(200);
    const [unit] = (await active(p.offer.resourceId)).get(booking.id)!;
    expect([second, third]).toContain(unit);
    expect(await history(db, booking.id)).toEqual(['HELD', 'REASSIGNED']);
    const detail = await booking.person.detail(booking.id);
    expect((read(detail).history as { status: string; by: string }[]).map((s) => [s.status, s.by])).toEqual([
      ['HELD', 'PERSON'],
      ['REASSIGNED', 'BUSINESS'],
    ]);
    expect(read(detail).status).toBe('HELD');
  });

  it('sin otra libre no se hace, se muestra y nada cambia', async () => {
    const p = await publish(t, db, { units: 2 });
    const [first, second] = p.offer.unitIds as [string, string];
    const one = await hold(p);
    const two = await hold(p);
    const before = await stored(db, p.offer.resourceId);
    const response = await remove(p, [first], [second]);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: 'BOOKED', current: { total: 1 } });
    expect(read(response).current.bookings[0]?.id).toBe(one.id);
    expect(await stored(db, p.offer.resourceId)).toEqual(before);
    expect(await history(db, two.id)).toEqual(['HELD']);
    expect((await control(db, p.offer.resourceId))?.left ?? null).toBeNull();
  });

  it('una libre solo parte del tiempo no sirve, contando el tiempo libre', async () => {
    const p = await publish(t, db, { units: 2, gap: 60 });
    const [first, second] = p.offer.unitIds as [string, string];
    await hold(p, '10:00', '12:00');
    // Empieza antes de que termine el tiempo libre de la primera, así que se lleva la segunda unidad.
    await hold(p, '12:30', '14:00');
    expect((await remove(p, [first], [second])).status).toBe(409);
  });

  it('una unidad bloqueada a esa hora no cuenta como libre', async () => {
    const p = await publish(t, db, { units: 3 });
    const [first, second, third] = p.offer.unitIds as [string, string, string];
    const booking = await hold(p);
    await blockUnit(p, second, '11:00', '12:00');
    expect((await remove(p, [first], [second])).status).toBe(409);
    expect((await remove(p, [first], [second, third])).status).toBe(200);
    expect((await active(p.offer.resourceId)).get(booking.id)).toEqual([third]);
  });

  it('varias a la vez, y de vuelta a una que ya tuvo', async () => {
    const p = await publish(t, db, { units: 4 });
    const [a, b, x, y] = p.offer.unitIds as [string, string, string, string];
    const booking = await hold(p, '10:00', '12:00', 2);
    expect((await remove(p, [a, b], [x, y])).status).toBe(200);
    expect((await active(p.offer.resourceId)).get(booking.id)).toEqual([x, y].sort());
    expect((await remove(p, [x, y], [a, b])).status).toBe(200);
    expect((await active(p.offer.resourceId)).get(booking.id)).toEqual([a, b].sort());
    expect(await history(db, booking.id)).toEqual(['HELD', 'REASSIGNED', 'REASSIGNED']);
  });

  it('cada una va a la que le sirve', async () => {
    const p = await publish(t, db, { units: 4 });
    const [a, b, x, y] = p.offer.unitIds as [string, string, string, string];
    const one = await hold(p, '10:00', '12:00');
    await blockUnit(p, a, '12:00', '14:00');
    const two = await hold(p, '12:00', '14:00');
    // La segunda quedó en `b`, y `x` no le sirve.
    await blockUnit(p, x, '13:00', '14:00');
    const response = await remove(p, [a, b], [x, y]);
    expect(response.status).toBe(200);
    const after = await active(p.offer.resourceId);
    expect(after.get(two.id)).toEqual([y]);
    expect([x, y]).toContain(after.get(one.id)![0]);
  });

  it('cientos de unidades con muchas reservas: pasan todas a tiempo', async () => {
    const p = await publish(t, db, { units: 600 });
    const units = p.offer.unitIds;
    // 30 días con 100 sillas reservadas, siempre las mismas: las que se van.
    await db.query(
      `WITH nuevas AS (
         INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
           inicio, fin, cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais, zona_horaria)
         SELECT gen_random_uuid(), $1::uuid, $1, $1, $1, gen_random_uuid(), 'CONFIRMED', 'Sillas', d, d + interval '2 hours',
           100, 10, 10, '[]', 'USD', 'FLEXIBLE', 0, 'EC', 'America/Guayaquil'
           FROM generate_series(now() + interval '1 day', now() + interval '30 days', interval '1 day') d
         RETURNING id, inicio, fin)
       SELECT count(*) FROM nuevas`,
      [p.offer.resourceId],
    );
    await db.query(
      `INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
       SELECT r.id, r.recurso_id, u, tstzrange(r.inicio, r.fin) FROM reservas.reserva r, unnest($2::uuid[]) u
        WHERE r.recurso_id = $1`,
      [p.offer.resourceId, units.slice(0, 100)],
    );
    const res = await c.units(p.offer.resourceId, units.slice(0, 100), units.slice(100));
    expect(res.status).toBe(200);
    const { rows } = await db.query<{ total: number; quedan: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE unidad_id = ANY($2::uuid[]))::int AS quedan
         FROM reservas.asignacion_recurso WHERE recurso_id = $1 AND activa`,
      [p.offer.resourceId, units.slice(0, 100)],
    );
    expect(rows[0]).toEqual({ total: 3000, quedan: 0 });
  }, 60_000);

  it('sin reservas en ellas, no se toca nada', async () => {
    const p = await publish(t, db, { units: 2 });
    const [first, second] = p.offer.unitIds as [string, string];
    const booking = await hold(p);
    expect((await remove(p, [second], [first])).status).toBe(200);
    expect(await history(db, booking.id)).toEqual(['HELD']);
  });

  it('a la vez con un guardado: nunca queda apartada una unidad que se quitó', async () => {
    for (let round = 0; round < 25; round += 1) {
      const p = await publish(t, db, { units: 2 });
      const [first, second] = p.offer.unitIds as [string, string];
      const version = await c.version(p.offer.resourceId);
      const change = () =>
        new Promise<Awaited<ReturnType<typeof c.post>>>((resolve, reject) => {
          setTimeout(() => {
            c.post('prepare', {
              scope: { resourceId: p.offer.resourceId },
              kind: 'UNITS_REMOVED',
              unitIds: [first],
              remainingUnitIds: [second],
              seenVersion: version,
            }).then(resolve, reject);
          }, round % 8);
        });
      const [book, prepared] = await Promise.all([t.person().book(p.request(date(), '10:00', '12:00')), change()]);
      expect(prepared.status).toBe(200);
      expect([201, 503]).toContain(book.status);
      for (const units of (await active(p.offer.resourceId)).values()) expect(units).toEqual([second]);
    }
  });
});

describe('cantidad de un servicio', () => {
  /** Un servicio que atiende a tres a la vez: sus lugares salen del id del recurso. */
  async function service(count: number) {
    const resourceId = randomUUID();
    const unitIds = placeIds(resourceId, count);
    const p = await publish(t, db, { units: count, offer: { resourceId, unitIds, total: count } });
    return { p, unitIds };
  }

  it('lo reservado en un lugar que desaparece pasa a otro libre; con menos de lo reservado, no', async () => {
    const { p, unitIds } = await service(3);
    await hold(p, '10:00', '12:00');
    await hold(p, '08:00', '09:00');
    const booking = await hold(p, '10:00', '12:00');
    expect((await active(p.offer.resourceId)).get(booking.id)).toEqual([unitIds[1]]);

    const tooFew = await c.quantity(p.offer.resourceId, 1);
    expect(tooFew.status).toBe(409);
    expect(read(tooFew).current.total).toBe(1);

    const enough = await c.quantity(p.offer.resourceId, 2);
    expect(enough.status).toBe(200);
    expect((await active(p.offer.resourceId)).get(booking.id)).toEqual([unitIds[1]]);
  });

  it('del tercer lugar al primero', async () => {
    const { p, unitIds } = await service(3);
    const first = await hold(p, '10:00', '11:00', 2);
    const third = await hold(p, '10:00', '11:00');
    await db.query(
      "UPDATE reservas.reserva SET vence_en = clock_timestamp() - interval '1 second', estado = 'EXPIRED' WHERE id = $1",
      [first.id],
    );
    expect((await c.quantity(p.offer.resourceId, 1)).status).toBe(200);
    expect((await active(p.offer.resourceId)).get(third.id)).toEqual([unitIds[0]]);
  });
});
