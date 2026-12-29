// R4 T520 (FR-002, FR-011, SC-001): muchas peticiones a la vez contra PostgreSQL real, sin imitaciones de la base.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { day, publish, stored, type App } from './booking-support.js';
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

/** Cuántas respuestas hubo de cada clase: "201", "409 TAKEN"... */
function tally(responses: Array<{ status: number; body: unknown }>) {
  const counts: Record<string, number> = {};
  for (const { status, body } of responses) {
    const key = status === 201 ? '201' : `${status} ${(body as { code?: string }).code}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Unidades con dos reservas activas que se cruzan: no puede haber ninguna. */
async function crossings(resourceId: string) {
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM reservas.asignacion_recurso a JOIN reservas.asignacion_recurso b
        ON a.unidad_id = b.unidad_id AND a.reserva_id < b.reserva_id AND a.periodo && b.periodo AND a.activa AND b.activa
      WHERE a.recurso_id = $1`,
    [resourceId],
  );
  return rows[0]!.n;
}

describe('a la vez', () => {
  it('50 personas sobre el mismo horario: se guarda exactamente una, las cinco veces', async () => {
    const p = await publish(t, db);
    for (let round = 0; round < 5; round += 1) {
      const date = day(10 + round);
      // Personas nuevas: quien ganara dos veces soltaría su horario anterior.
      const people = Array.from({ length: 50 }, () => t.person());
      const responses = await Promise.all(people.map((person) => person.book(p.request(date, '10:00', '12:00'))));
      expect(tally(responses)).toEqual({ '201': 1, '409 TAKEN': 49 });
    }
    expect((await stored(db, p.offer.resourceId)).map((r) => r.activas)).toEqual([1, 1, 1, 1, 1]);
  });

  it('5 proyectores y dos pedidos de 3: solo entra uno', async () => {
    const p = await publish(t, db, { units: 5 });
    for (let round = 0; round < 10; round += 1) {
      const date = day(10 + round);
      const responses = await Promise.all([1, 2].map(() => t.person().book(p.request(date, '10:00', '12:00', 3))));
      expect(tally(responses)).toEqual({ '201': 1, '409 TAKEN': 1 });
    }
    expect((await stored(db, p.offer.resourceId)).every((r) => r.unidades.length === 3)).toBe(true);
  });

  it('pedidos que se pisan en unidades y horas: nadie queda trabado y ninguna unidad se aparta dos veces', async () => {
    const p = await publish(t, db, { units: 4 });
    const date = day(12);
    const hours = ['08:00', '09:00', '10:00', '11:00'];
    const requests = Array.from({ length: 40 }, (_, i) => {
      const from = hours[i % 4]!;
      const to = `${String(Number(from.slice(0, 2)) + 2).padStart(2, '0')}:00`;
      return t.person().book(p.request(date, from, to, 1 + (i % 3)));
    });
    const counts = tally(await Promise.all(requests));
    expect(Object.keys(counts).sort()).toEqual(['201', '409 TAKEN']);
    expect(await crossings(p.offer.resourceId)).toBe(0);
  });

  it('el mismo envío repetido a la vez crea una sola reserva', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const body = p.request(day(10), '10:00', '11:00');
    const responses = await Promise.all(Array.from({ length: 8 }, () => person.book(body)));
    expect(tally(responses)).toEqual({ '201': 8 });
    expect(await stored(db, p.offer.resourceId)).toHaveLength(1);
  });

  it('un bloqueo y un guardado a la vez: entra uno solo', async () => {
    const units = [randomUUID()];
    const p = await publish(t, db);
    const r = t.resource({ unitIds: units });
    // El mismo recurso, con quien lo administra para bloquear.
    p.offer.resourceId = r.id;
    await db.query('INSERT INTO reservas.horario (recurso_id, version, actualizado_por) VALUES ($1, 1, $2)', [r.id, r.id]);
    for (let d = 1; d <= 7; d += 1) await db.query('INSERT INTO reservas.horario_semanal VALUES ($1, $2, 0, 1440)', [r.id, d]);
    for (let round = 0; round < 10; round += 1) {
      const date = day(10 + round);
      const block = { id: randomUUID(), from: `${date}T11:00`, to: `${date}T12:00`, type: 'OTHER', unitIds: [] };
      const [booked, blocked] = await Promise.all([
        t.person().book(p.request(date, '10:00', '12:00')),
        r.admin.block(r.id, block),
      ]);
      expect([tally([booked]), blocked.status]).toSatisfy(
        ([b, status]: [Record<string, number>, number]) =>
          (b['201'] === 1 && status === 409) || (b['409 TAKEN'] === 1 && status === 201),
      );
    }
  });
});
