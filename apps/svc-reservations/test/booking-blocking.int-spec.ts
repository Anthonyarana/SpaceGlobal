// R4 T528 (FR-024): no se bloquea ni se quita del horario una hora reservada o guardada, y se dice cuáles estorban.
import { randomUUID } from 'node:crypto';
import type { Blocking, Problem, ScheduleRange } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { day, expire, publish, type App, type Options } from './booking-support.js';
import { appClient, startReservationsApp } from './reservations-app.js';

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

const listed = (res: { body: unknown }) => (res.body as Problem).current as Blocking;
const allDay = (days = [1, 2, 3, 4, 5, 6, 7]): ScheduleRange[] =>
  days.map((d) => ({ day: d, start: '00:00', durationMinutes: 1440 }));

/** Una oferta sobre un recurso que además tiene quien lo administra. */
async function owned(options: Options = {}, timeZone = 'America/Guayaquil') {
  const units = options.units ? Array.from({ length: options.units }, () => randomUUID()) : [];
  const r = t.resource({ unitIds: units, timeZone });
  const p = await publish(t, db, {
    ...options,
    timeZone,
    offer: { resourceId: r.id, ...(units.length ? { unitIds: units } : {}) },
  });
  const block = (date: string, from: string, to: string, unitIds: string[] = []) =>
    r.admin.block(r.id, { id: randomUUID(), from: `${date}T${from}`, to: `${date}T${to}`, type: 'OTHER', unitIds });
  const put = (ranges: ScheduleRange[], version = 1) => r.admin.putSchedule(r.id, { ranges, version });
  return { ...p, r, units, block, put };
}

/** El día de la semana de una fecha: 1 es lunes. */
const weekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

describe('bloquear', () => {
  it('lo guardado no se bloquea y se dice cuál, sin datos de la persona', async () => {
    const o = await owned({ units: 3 });
    const date = day(10);
    const body = o.request(date, '10:00', '12:00', 2);
    await t.person().book(body).expect(201);
    const res = await o.block(date, '11:00', '14:00').expect(409);
    expect((res.body as Problem).code).toBe('BOOKED');
    expect(listed(res)).toEqual({
      bookings: [{ id: body.id, from: `${date}T10:00`, to: `${date}T12:00`, quantity: 2 }],
      total: 1,
    });
  });

  it('un bloqueo de unas unidades solo choca con quien usa esas', async () => {
    const o = await owned({ units: 3 });
    const date = day(10);
    await t.person().book(o.request(date, '10:00', '12:00', 1)).expect(201);
    const { rows } = await db.query<{ unidad_id: string }>(
      'SELECT unidad_id FROM reservas.asignacion_recurso WHERE recurso_id = $1 AND activa',
      [o.r.id],
    );
    const used = rows[0]!.unidad_id;
    const spare = o.units.find((u) => u !== used)!;
    await o.block(date, '10:00', '12:00', [spare]).expect(201);
    expect(listed(await o.block(date, '10:00', '12:00', [used]).expect(409)).total).toBe(1);
  });

  it('el tiempo libre no cuenta, y lo vencido no estorba', async () => {
    const o = await owned({ gap: 60 });
    const date = day(10);
    const body = o.request(date, '10:00', '12:00');
    await t.person().book(body).expect(201);
    await o.block(date, '12:00', '13:00').expect(201);
    await o.block(date, '09:00', '10:00').expect(201);
    await expire(db, body.id);
    await o.block(date, '10:00', '12:00').expect(201);
  });
});

describe('quitar del horario semanal', () => {
  it('no se quita una hora guardada y se dice cuál; las demás sí', async () => {
    const o = await owned({ gap: 60 }, 'Pacific/Galapagos');
    const date = day(10, 'Pacific/Galapagos');
    const d = weekday(date);
    const body = o.request(date, '10:00', '12:00');
    await t.person().book(body).expect(201);
    const others = allDay([1, 2, 3, 4, 5, 6, 7].filter((n) => n !== d));
    const res = await o.put([...others, { day: d, start: '10:30', durationMinutes: 600 }]).expect(409);
    expect((res.body as Problem).code).toBe('BOOKED');
    expect(listed(res)).toEqual({
      bookings: [{ id: body.id, from: `${date}T10:00`, to: `${date}T12:00`, quantity: 1 }],
      total: 1,
    });
    await o.put(others).expect(409);
    await o.put([]).expect(409);
    // Justo lo reservado basta: el tiempo libre no necesita estar en el horario.
    await o.put([...others, { day: d, start: '10:00', durationMinutes: 120 }]).expect(200);
  });

  it('lo vencido no estorba', async () => {
    const o = await owned();
    const body = o.request(day(10), '10:00', '12:00');
    await t.person().book(body).expect(201);
    await expire(db, body.id);
    await o.put([]).expect(200);
  });

  it('quitar el horario y guardar a la vez: entra uno solo', async () => {
    for (let round = 0; round < 8; round += 1) {
      const o = await owned();
      const [booked, saved] = await Promise.all([
        t.person().book(o.request(day(10), '10:00', '12:00')),
        o.put([]),
      ]);
      expect([`${booked.status}`, `${saved.status}`].join()).toMatch(/^(201,409|422,200)$/);
    }
  });
});
