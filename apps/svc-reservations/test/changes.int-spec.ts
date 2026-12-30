// R4 T532 (FR-011, FR-024, plan §3): pedir permiso antes de cambiar. PostgreSQL real.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { day, expire, publish, stored, type App } from './booking-support.js';
import { changes, control, endVeto, insertBooking, read } from './changes-support.js';
import { appClient, CATALOG_TOKEN, ORGANIZATIONS_TOKEN, startReservationsApp } from './reservations-app.js';

let t: App;
let db: pg.Client;
let other: pg.Client;
let c: ReturnType<typeof changes>;
beforeAll(async () => {
  t = await startReservationsApp();
  db = await appClient();
  other = await appClient();
  c = changes(t);
});
afterEach(() => {
  delete t.catalog.hooks.afterOffer;
});
afterAll(async () => {
  await db.end();
  await other.end();
  await t.close();
});

/** Un horario guardado de 10:00 a 12:00 dentro de diez días. */
async function hold(p: Awaited<ReturnType<typeof publish>>, quantity = 1, from = '10:00', to = '12:00') {
  const person = t.person();
  const body = p.request(day(10), from, to, quantity);
  const response = await person.book(body);
  expect(response.status).toBe(201);
  return { person, id: body.id };
}

describe('quién puede pedir permiso', () => {
  it('catálogo pide por recursos y organizaciones por establecimientos; nadie más', async () => {
    const id = randomUUID();
    const room = { scope: { resourceId: id }, kind: 'ARCHIVE' };
    const place = { scope: { establishmentId: id }, kind: 'DEACTIVATE' };
    expect((await t.internal().post('/internal/changes/prepare').send(room)).status).toBe(403);
    expect((await c.post('prepare', room, 'otro-token-cualquiera-0123456789-0123456789')).status).toBe(403);
    expect((await c.post('prepare', room, ORGANIZATIONS_TOKEN)).status).toBe(403);
    expect((await c.post('prepare', place, CATALOG_TOKEN)).status).toBe(403);
    expect((await c.post('version', { scope: { resourceId: id } }, ORGANIZATIONS_TOKEN)).status).toBe(403);
    expect((await t.internal().post('/internal/changes/finish').send({ changeId: id, applied: true })).status).toBe(
      403,
    );
    expect((await t.public().post('/internal/changes/prepare').send(room)).status).toBe(404);
  });

  it('el token de organizaciones no abre lo que es del catálogo', async () => {
    const response = await t
      .internal()
      .post('/internal/schedules/summary')
      .set('Authorization', `Bearer ${ORGANIZATIONS_TOKEN}`)
      .send({ resourceId: randomUUID() });
    expect(response.status).toBe(403);
  });
});

describe('qué estorba', () => {
  it('mover o archivar con un horario guardado: no, con la lista sin datos de quien reservó', async () => {
    const p = await publish(t, db);
    const { id } = await hold(p);
    for (const kind of ['MOVE', 'ARCHIVE'] as const) {
      const response = await c.resource(p.offer.resourceId, kind);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'BOOKED' });
      expect(read(response).current).toEqual({
        total: 1,
        bookings: [{ id, from: `${day(10)}T10:00`, to: `${day(10)}T12:00`, quantity: 1 }],
      });
    }
    // Lo rechazado no deja veda.
    expect((await control(db, p.offer.resourceId))?.left ?? null).toBeNull();
  });

  it('confirmada estorba; vencida y terminada no', async () => {
    const p = await publish(t, db);
    const { id } = await hold(p);
    await expire(db, id);
    const place = { resourceId: p.offer.resourceId, establishmentId: p.offer.establishmentId };
    await insertBooking(db, { id: randomUUID(), ...place, fromHours: -3, toHours: -1 });
    const free = await c.resource(p.offer.resourceId, 'ARCHIVE');
    expect(free.status).toBe(200);
    await c.finish(read(free).changeId, false);
    await insertBooking(db, { id: randomUUID(), ...place, fromHours: -1, toHours: 1 });
    expect((await c.resource(p.offer.resourceId, 'ARCHIVE')).status).toBe(409);
  });

  it('el aforo puede bajar hasta las personas reservadas y no menos', async () => {
    const p = await publish(t, db, { capacity: 10 });
    await hold(p, 8);
    expect((await c.resource(p.offer.resourceId, 'CAPACITY', 7)).status).toBe(409);
    expect((await c.resource(p.offer.resourceId, 'CAPACITY', 8)).status).toBe(200);
  });

  it('desactivar el establecimiento o cambiar su zona: solo estorban sus reservas', async () => {
    const p = await publish(t, db);
    const { id } = await hold(p);
    for (const kind of ['DEACTIVATE', 'TIME_ZONE'] as const) {
      const response = await c.establishment(p.offer.establishmentId, kind);
      expect(response.status).toBe(409);
      expect(read(response).current.bookings).toEqual([expect.objectContaining({ id })]);
    }
    expect((await c.establishment(randomUUID())).status).toBe(200);
  });
});

describe('la veda', () => {
  it('dura 60 segundos, no deja guardar y finish la quita; repetido no cambia nada', async () => {
    const p = await publish(t, db);
    const prepared = await c.resource(p.offer.resourceId, 'ARCHIVE');
    expect(prepared.status).toBe(200);
    const during = await control(db, p.offer.resourceId);
    expect(during!.left).toBeGreaterThan(55);
    expect(during!.left).toBeLessThanOrEqual(60);
    expect((await t.person().book(p.request(day(10), '10:00', '12:00'))).status).toBe(503);

    expect((await c.finish(read(prepared).changeId)).status).toBe(204);
    const after = await control(db, p.offer.resourceId);
    expect(after).toEqual({ version: during!.version + 1, left: null });
    expect((await c.finish(read(prepared).changeId)).status).toBe(204);
    expect((await c.finish(randomUUID())).status).toBe(204);
    expect(await control(db, p.offer.resourceId)).toEqual(after);
    await hold(p);
  });

  it('vence sola si quien pidió no vuelve', async () => {
    const p = await publish(t, db);
    expect((await c.resource(p.offer.resourceId, 'ARCHIVE')).status).toBe(200);
    await endVeto(db, p.offer.resourceId);
    await hold(p);
  });

  it('un solo cambio en curso por recurso; vencida la veda, entra otro', async () => {
    const id = randomUUID();
    const first = await c.resource(id, 'ARCHIVE');
    expect((await c.resource(id, 'MOVE')).status).toBe(503);
    expect((await c.post('version', { scope: { resourceId: id } })).status).toBe(503);
    await endVeto(db, id);
    const second = await c.resource(id, 'MOVE');
    expect(second.status).toBe(200);
    // Terminar el viejo no quita la veda del nuevo.
    await c.finish(read(first).changeId);
    expect((await control(db, id))!.left).toBeGreaterThan(0);
  });

  it('lo leído antes de otro cambio ya no vale', async () => {
    const id = randomUUID();
    const seen = await c.version(id);
    const first = await c.resource(id, 'ARCHIVE');
    await c.finish(read(first).changeId);
    const stale = await c.post('prepare', { scope: { resourceId: id }, kind: 'QUANTITY', value: 1, seenVersion: seen });
    expect(stale.status).toBe(503);
  });
});

describe('un cambio y un guardado a la vez, en los dos órdenes', () => {
  const scopes = [
    ['un recurso', (p: Awaited<ReturnType<typeof publish>>) => c.resource(p.offer.resourceId, 'ARCHIVE')],
    ['un establecimiento', (p: Awaited<ReturnType<typeof publish>>) => c.establishment(p.offer.establishmentId)],
  ] as const;

  describe.each(scopes)('sobre %s', (_name, prepare) => {
    it('primero el permiso: el guardado no entra', async () => {
      const p = await publish(t, db);
      expect((await prepare(p)).status).toBe(200);
      expect((await t.person().book(p.request(day(10), '10:00', '12:00'))).status).toBe(503);
    });

    it('primero el guardado: el permiso no se da', async () => {
      const p = await publish(t, db);
      await hold(p);
      expect((await prepare(p)).status).toBe(409);
    });

    it('a la vez, muchas veces: nunca salen bien los dos', async () => {
      for (let round = 0; round < 25; round += 1) {
        const p = await publish(t, db);
        const delayed = () =>
          new Promise<Awaited<ReturnType<typeof prepare>>>((resolve, reject) => {
            setTimeout(() => {
              void prepare(p).then(resolve, reject);
            }, round % 8);
          });
        const [book, change] = await Promise.all([t.person().book(p.request(day(10), '10:00', '12:00')), delayed()]);
        // Ganó el guardado (no hay permiso) o ganó el permiso (no se guarda).
        expect(['201/409', '503/200']).toContain(`${book.status}/${change.status}`);
      }
    });
  });

  it('el cambio entero pasa mientras reservas pregunta al catálogo: se vuelve a preguntar', async () => {
    const p = await publish(t, db, { capacity: 10 });
    t.catalog.hooks.afterOffer = async () => {
      delete t.catalog.hooks.afterOffer;
      const prepared = await c.resource(p.offer.resourceId, 'CAPACITY', 2);
      t.catalog.offers.set(p.offer.offerId, { ...p.offer, total: 2 });
      await c.finish(read(prepared).changeId);
    };
    const response = await t.person().book(p.request(day(10), '10:00', '12:00', 5));
    expect(response.status).toBe(422);
    expect(read(response).code).toBe('OVER_CAPACITY');
  });
});

describe('turnos', () => {
  const lock = (key: string, shared = false) =>
    other.query(`SELECT pg_advisory_xact_lock${shared ? '_shared' : ''}(hashtextextended($1, 0))`, [key]);
  const soon = <T>(promise: PromiseLike<T>, ms = 400) =>
    Promise.race([
      Promise.resolve(promise).then(() => true),
      new Promise<false>((r) => setTimeout(() => r(false), ms)),
    ]);

  it('el de un recurso no hace esperar a otro recurso', async () => {
    const [busy, free] = [randomUUID(), randomUUID()];
    await other.query('BEGIN');
    await lock(busy);
    const waiting = c.resource(busy, 'ARCHIVE').then((r) => r.status);
    expect((await c.resource(free, 'ARCHIVE')).status).toBe(200);
    expect(await soon(waiting)).toBe(false);
    await other.query('COMMIT');
    expect(await waiting).toBe(200);
  });

  it('el de un establecimiento se toma para él solo: espera a quienes están guardando en él', async () => {
    const id = randomUUID();
    await other.query('BEGIN');
    await lock(`establecimiento:${id}`, true);
    const waiting = c.establishment(id).then((r) => r.status);
    expect((await c.establishment(randomUUID())).status).toBe(200);
    expect(await soon(waiting)).toBe(false);
    await other.query('COMMIT');
    expect(await waiting).toBe(200);
  });

  it('muchos guardados y permisos a la vez en el mismo lugar no se traban', async () => {
    const rooms = await Promise.all(Array.from({ length: 6 }, () => publish(t, db)));
    const establishmentId = randomUUID();
    for (const room of rooms) t.catalog.offers.set(room.offer.offerId, { ...room.offer, establishmentId });
    const all = rooms.flatMap((room, i) => [
      ...Array.from({ length: 4 }, (_, n) =>
        t
          .person()
          .book(room.request(day(11 + n), '10:00', '11:00'))
          .then((r) => r.status),
      ),
      ...(i % 2 ? [c.resource(room.offer.resourceId, 'ARCHIVE').then((r) => r.status)] : []),
    ]);
    all.push(c.establishment(establishmentId).then((r) => r.status));
    for (const status of await Promise.all(all)) expect([200, 201, 409, 503]).toContain(status);
  });
});

describe('lo guardado de un recurso no se toca al rechazar', () => {
  it('sigue igual', async () => {
    const p = await publish(t, db);
    const { id } = await hold(p);
    await c.resource(p.offer.resourceId, 'ARCHIVE');
    expect(await stored(db, p.offer.resourceId)).toEqual([expect.objectContaining({ id, estado: 'HELD', activas: 1 })]);
  });
});
