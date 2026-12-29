// R4 T521 (FR-004, FR-010, FR-014, FR-016, FR-020, FR-021): guardar un horario 15 minutos, contra PostgreSQL real.
import { randomUUID } from 'node:crypto';
import { addMinutes, type Availability, type Booking, type Quote } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HoldsService } from '../src/booking/holds.service.js';
import { day, expire, history, nextDay, publish, stored, type App } from './booking-support.js';
import { appClient, CATALOG_TOKEN, startReservationsApp } from './reservations-app.js';

let t: App;
let db: pg.Client;
beforeAll(async () => {
  t = await startReservationsApp();
  db = await appClient();
});
afterAll(async () => {
  await db.end();
  await t.close();
});

interface Problem {
  code: string;
  current?: Quote;
}
const code = (res: { body: unknown }) => (res.body as Problem).code;
const booking = (res: { body: unknown }) => res.body as Booking;
const rowsOf = async (id: string) =>
  (await db.query<Record<string, unknown>>('SELECT * FROM reservas.reserva WHERE id = $1', [id])).rows;

async function busy(p: Awaited<ReturnType<typeof publish>>, from: string, to: string) {
  const { resourceId, companyId, timeZone } = p.offer;
  const res = await t
    .internal()
    .post('/internal/availability')
    .set('Authorization', `Bearer ${CATALOG_TOKEN}`)
    .send({ resources: [{ resourceId, companyId, timeZone }], from, to });
  expect(res.status).toBe(200);
  return (res.body as Availability).resources[0]!.busy;
}

describe('guardar un horario', () => {
  it('lo guarda 15 minutos, con el total y lo que valía en ese momento', async () => {
    const p = await publish(t, db, {
      gap: 30,
      offer: { discount: { percent: 30, days: [1, 2, 3, 4, 5, 6, 7], start: '14:00', durationMinutes: 120 } },
    });
    const person = t.person();
    const date = day(10);
    const body = p.request(date, '13:00', '15:00', 4);
    const res = await person.book(body).expect(201);
    expect(booking(res)).toMatchObject({
      id: body.id,
      status: 'HELD',
      title: 'Sala de pruebas',
      from: `${date}T18:00:00.000Z`,
      to: `${date}T20:00:00.000Z`,
      timeZone: 'America/Guayaquil',
      quantity: 4,
      total: '17.00',
      currency: 'USD',
      cancellation: 'FLEXIBLE',
      conditions: 'Dejar todo en orden.',
    });
    expect(booking(res).expiresInSeconds).toBeGreaterThan(890);
    expect(booking(res).expiresInSeconds).toBeLessThanOrEqual(900);
    expect(booking(res).breakdown).toEqual([
      { hours: 1, discountPercent: 0, amount: '10.00' },
      { hours: 1, discountPercent: 30, amount: '7.00' },
    ]);
    expect((await rowsOf(body.id))[0]).toMatchObject({
      usuario_id: person.userId,
      empresa_solicitante_id: null,
      empresa_id: p.offer.companyId,
      oferta_id: p.offer.offerId,
      comision_porcentaje: '10.00',
      precio_hora: '10.00',
      total: '17.00',
      moneda: 'USD',
      pais: 'EC',
      zona_horaria: 'America/Guayaquil',
      cancelacion: 'FLEXIBLE',
      condiciones: 'Dejar todo en orden.',
      tiempo_libre_minutos: 30,
    });
    expect(await history(db, body.id)).toEqual(['HELD']);
  });

  it('lo guardado no cambia si después cambian la oferta o el ajuste, y repetir el envío lo devuelve igual', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const body = p.request(day(10), '10:00', '11:00');
    const first = booking(await person.book(body).expect(201));
    const before = await rowsOf(body.id);
    Object.assign(p.offer, { price: '99.00', cancellation: 'STRICT', conditions: 'Otras.' });
    await db.query(
      `INSERT INTO reservas.ajuste_negocio (empresa_id, anticipacion_horas, tiempo_libre_minutos, version, actualizado_por)
       VALUES ($1, 48, 60, 1, $2)`,
      [p.offer.companyId, person.userId],
    );
    const again = booking(await person.book(body).expect(201));
    expect({ ...again, expiresInSeconds: 0 }).toEqual({ ...first, expiresInSeconds: 0 });
    expect(await rowsOf(body.id)).toEqual(before);
    // Ni la oferta pausada impide confirmar que ese envío ya se guardó.
    t.catalog.offers.delete(p.offer.offerId);
    await person.book(body).expect(201);
  });

  it('el mismo id con otros datos no se acepta; el de otra persona no existe', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const body = p.request(day(10), '10:00', '11:00');
    await person.book(body).expect(201);
    const other = await person.book({ ...p.request(day(10), '11:00', '12:00'), id: body.id });
    expect([other.status, code(other)]).toEqual([409, 'BOOKING_MISMATCH']);
    await t.person().book(body).expect(404);
    expect(await stored(db, p.offer.resourceId)).toHaveLength(1);
  });

  it('si el total cambió desde que se vio, no guarda y da el nuevo', async () => {
    const p = await publish(t, db);
    const body = p.request(day(10), '10:00', '11:00');
    p.offer.price = '12.00';
    const res = await t.person().book(body);
    expect([res.status, code(res)]).toEqual([409, 'PRICE_CHANGED']);
    expect((res.body as Problem).current).toMatchObject({ total: '12.00', currency: 'USD', available: true });
    expect(await rowsOf(body.id)).toEqual([]);
  });

  it.each([
    ['OVER_CAPACITY', {}, '10:00', '11:00', 11],
    ['OUT_OF_STOCK', { units: 3 }, '10:00', '11:00', 4],
    ['BELOW_MINIMUM', { offer: { minimumHours: 3 } }, '10:00', '11:00', 1],
    ['OUT_OF_SCHEDULE', { ranges: [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, start: 480, duration: 600 })) }, '17:00', '19:00', 1],
  ])('422 %s, sin guardar', async (expected, options, from, to, quantity) => {
    const p = await publish(t, db, options);
    const res = await t.person().book(p.request(day(10), from, to, quantity));
    expect([res.status, code(res)]).toEqual([422, expected]);
    expect(await stored(db, p.offer.resourceId)).toEqual([]);
  });

  it('respeta la anticipación y los 90 días', async () => {
    const p = await publish(t, db);
    for (const [days, expected] of [
      [0, 'TOO_SOON'],
      [92, 'TOO_FAR'],
    ] as const) {
      const res = await t.person().book(p.request(day(days), '10:00', '11:00'));
      expect([res.status, code(res)]).toEqual([422, expected]);
    }
  });

  it('nadie del negocio que ofrece lo reserva; una cuenta interna tampoco', async () => {
    const p = await publish(t, db);
    for (const person of [p.business.admin, p.business.member]) {
      const res = await person.book(p.request(day(10), '10:00', '11:00'));
      expect([res.status, code(res)]).toEqual([403, 'OWN_COMPANY']);
    }
    const internal = await t.person({ accountType: 'INTERNAL' }).book(p.request(day(10), '10:00', '11:00'));
    expect([internal.status, code(internal)]).toEqual([403, 'INTERNAL_ACCOUNT']);
    expect(await stored(db, p.offer.resourceId)).toEqual([]);
  });

  it('lo que el catálogo no muestra (pausada o negocio suspendido) no se reserva', async () => {
    const p = await publish(t, db);
    const body = p.request(day(10), '10:00', '11:00');
    t.catalog.offers.delete(p.offer.offerId);
    const res = await t.person().book(body);
    expect([res.status, code(res)]).toEqual([422, 'NOT_BOOKABLE']);
  });

  it('pide sesión, el origen de la web y datos completos', async () => {
    const p = await publish(t, db);
    const body = p.request(day(10), '10:00', '11:00');
    await t.public().post('/bookings').set('Origin', 'https://localhost').send(body).expect(401);
    await t.person().book(body, 'https://otro.example').expect(403);
    for (const bad of [
      { ...body, expectedTotal: undefined },
      { ...body, to: body.from },
      { ...body, from: `${day(10)}T10:15` },
      { ...body, to: `${day(12)}T10:00` },
      { ...body, quantity: 0 },
      { ...body, userId: randomUUID() },
    ]) {
      await t.person().book(bad).expect(400);
    }
  });

  it.each(['catalog', 'organizations'] as const)('sin %s responde 503 y no guarda nada', async (service) => {
    const p = await publish(t, db);
    const body = p.request(day(10), '10:00', '11:00');
    const person = t.person();
    t[service].down = true;
    try {
      const res = await person.book(body);
      expect([res.status, code(res)]).toEqual([503, 'SERVICE_UNAVAILABLE']);
    } finally {
      t[service].down = false;
    }
    expect(await rowsOf(body.id)).toEqual([]);
  });

  it('no deja ninguna transacción abierta mientras espera a otro servicio', async () => {
    const p = await publish(t, db);
    let open: number | undefined;
    t.catalog.hooks.beforeOffer = async () => {
      const { rows } = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND state LIKE 'idle in transaction%'`,
      );
      open = rows[0]!.n;
    };
    await t.person().book(p.request(day(10), '10:00', '11:00')).expect(201);
    delete t.catalog.hooks.beforeOffer;
    expect(open).toBe(0);
  });

  it.each(['resourceId', 'establishmentId', 'companyId'] as const)(
    'con una veda de cambio sobre su %s no guarda; vencida la veda, sí',
    async (scope) => {
      const p = await publish(t, db);
      const body = p.request(day(10), '10:00', '11:00');
      await db.query(
        `INSERT INTO reservas.control (ambito_id, version, vedado_hasta) VALUES ($1, 1, clock_timestamp() + interval '60 s')`,
        [p.offer[scope]],
      );
      await t.person().book(body).expect(503);
      expect(await rowsOf(body.id)).toEqual([]);
      await db.query(
        `UPDATE reservas.control SET vedado_hasta = clock_timestamp() - interval '1 s', cambiado_en = clock_timestamp() - interval '1 s'
          WHERE ambito_id = $1`,
        [p.offer[scope]],
      );
      await t.person().book(body).expect(201);
    },
  );

  it('si algo cambia mientras pregunta, vuelve a preguntar antes de guardar', async () => {
    const p = await publish(t, db);
    let calls = 0;
    t.catalog.hooks.beforeOffer = async () => {
      calls += 1;
      if (calls === 1) {
        await db.query('INSERT INTO reservas.control (ambito_id, version, cambiado_en) VALUES ($1, 2, clock_timestamp())', [
          p.offer.resourceId,
        ]);
      }
    };
    await t.person().book(p.request(day(10), '10:00', '11:00')).expect(201);
    delete t.catalog.hooks.beforeOffer;
    expect(calls).toBe(2);
  });
});

describe('vencer a los 15 minutos', () => {
  it('lo vencido cuenta como libre antes del barrido, y al guardar encima queda Vencida', async () => {
    const p = await publish(t, db);
    const date = day(10);
    const first = p.request(date, '10:00', '12:00');
    const person = t.person();
    await person.book(first).expect(201);
    await expire(db, first.id);
    expect(await busy(p, `${date}T00:00`, `${date}T23:30`)).toEqual([]);
    await t.person().book(p.request(date, '11:00', '13:00')).expect(201);
    expect((await stored(db, p.offer.resourceId)).map((r) => [r.estado, r.activas])).toEqual([
      ['EXPIRED', 0],
      ['HELD', 1],
    ]);
    expect(await history(db, first.id)).toEqual(['HELD', 'EXPIRED']);
    // Repetir aquel envío no la revive: dice cómo quedó.
    const again = booking(await person.book(first).expect(201));
    expect(again.status).toBe('EXPIRED');
    expect(again.expiresInSeconds).toBeUndefined();
  });

  it('el barrido vence lo que pasó de su hora, una sola vez, y no toca lo demás', async () => {
    const p = await publish(t, db);
    const old = p.request(day(10), '10:00', '11:00');
    const live = p.request(day(10), '14:00', '15:00');
    await t.person().book(old).expect(201);
    await t.person().book(live).expect(201);
    await expire(db, old.id);
    const holds = t.app.get(HoldsService);
    await Promise.all([holds.sweep(), holds.sweep()]);
    expect((await stored(db, p.offer.resourceId)).map((r) => r.estado)).toEqual(['EXPIRED', 'HELD']);
    expect(await history(db, old.id)).toEqual(['HELD', 'EXPIRED']);
    expect(await history(db, live.id)).toEqual(['HELD']);
  });
});

describe('lo que reservas da por ocupado', () => {
  it('el tiempo libre cuenta por detrás y por delante, y solo entre reservas', async () => {
    const p = await publish(t, db, { gap: 60 });
    const date = day(10);
    await t.person().book(p.request(date, '12:00', '14:00')).expect(201);
    expect(await busy(p, `${date}T00:00`, `${date}T23:30`)).toEqual([
      { from: `${date}T11:00`, to: `${date}T15:00`, unitIds: p.offer.unitIds },
    ]);
    // La que llega antes deja su propia hora libre; la que llega después espera la de la anterior.
    for (const [from, to, status] of [
      ['10:00', '11:30', 409],
      ['14:30', '16:00', 409],
      ['10:00', '11:00', 201],
      ['15:00', '16:00', 201],
    ] as const) {
      await t.person().book(p.request(date, from, to)).expect(status);
    }
  });

  it('cruzando la medianoche', async () => {
    const p = await publish(t, db);
    const date = day(10);
    await t.person().book(p.request(date, '23:00', '01:00')).expect(201);
    await t.person().book(p.request(nextDay(date), '00:30', '02:00')).expect(409);
    await t.person().book(p.request(date, '22:00', '23:30')).expect(409);
    await t.person().book(p.request(nextDay(date), '01:00', '02:00')).expect(201);
  });

  it('en la hora de cada lugar, Galápagos incluida', async () => {
    const p = await publish(t, db, { timeZone: 'Pacific/Galapagos' });
    const date = day(10, 'Pacific/Galapagos');
    const res = await t.person().book(p.request(date, '10:00', '11:00')).expect(201);
    expect(booking(res).from).toBe(`${date}T16:00:00.000Z`);
    expect(await busy(p, `${date}T09:00`, `${date}T12:00`)).toEqual([
      { from: `${date}T10:00`, to: `${date}T11:00`, unitIds: p.offer.unitIds },
    ]);
  });

  it('cada reserva lleva las mismas unidades de principio a fin, las primeras libres', async () => {
    const p = await publish(t, db, { units: 3 });
    const date = day(10);
    const [a, b, c] = p.offer.unitIds;
    await t.person().book(p.request(date, '10:00', '11:00')).expect(201);
    await t.person().book(p.request(date, '11:00', '12:00', 2)).expect(201);
    // De 10 a 12 solo la tercera está libre todo el tiempo.
    const whole = p.request(date, '10:00', '12:00');
    await t.person().book(whole).expect(201);
    await t.person().book(p.request(date, '10:30', '11:30')).expect(409);
    const units = Object.fromEntries((await stored(db, p.offer.resourceId)).map((r) => [r.id, r.unidades]));
    expect(units[whole.id]).toEqual([c]);
    expect(Object.values(units).map((u) => [...u].sort())).toEqual([[a], [a, b].sort(), [c]]);
  });

  it('un horario guardado justo hasta el final no estorba al siguiente', async () => {
    const p = await publish(t, db);
    const date = day(10);
    await t.person().book(p.request(date, '10:00', '11:00')).expect(201);
    await t.person().book(p.request(date, '11:00', '12:00')).expect(201);
    await t.person().book(p.request(date, addMinutes(`${date}T12:00`, 0).slice(11), '13:00')).expect(201);
  });
});
