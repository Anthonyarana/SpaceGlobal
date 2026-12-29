// R4 T527 (FR-010, FR-030, FR-031, SC-005): un guardado por persona, 10 por hora y «Mis reservas», en PostgreSQL real.
import { randomUUID } from 'node:crypto';
import type { Booking, BookingDetail, BookingList, CurrentBooking, Problem } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { day, expire, history, publish, stored, type App } from './booking-support.js';
import { appClient, startReservationsApp } from './reservations-app.js';
import { connectAs } from './support.js';

let t: App;
let db: pg.Client;
let owner: pg.Client;
beforeAll(async () => {
  t = await startReservationsApp();
  db = await appClient();
  const connected = await connectAs(inject('db').migrator, 'sg_reservations');
  if (!connected.ok) throw new Error(connected.code);
  owner = connected.client;
});
afterAll(async () => {
  await owner.end();
  await db.end();
  await t.close();
});

const code = (res: { body: unknown }) => (res.body as Problem).code;
const booking = (res: { body: unknown }) => res.body as Booking;
const list = (res: { body: unknown }) => res.body as BookingList;
const current = (res: { body: unknown }) => (res.body as CurrentBooking).booking;

const rowsOfUser = async (userId: string) =>
  (
    await db.query<{ id: string; estado: string; vence_en: Date }>(
      'SELECT id, estado, vence_en FROM reservas.reserva WHERE usuario_id = $1 ORDER BY creada_en, id',
      [userId],
    )
  ).rows;
const heldOf = async (userId: string) => (await rowsOfUser(userId)).filter((r) => r.estado === 'HELD');

describe('un solo horario guardado por persona', () => {
  it('20 pedidos a la vez de la misma persona dejan uno solo guardado, y no más de 10 en la hora', async () => {
    const rooms = await Promise.all(Array.from({ length: 20 }, () => publish(t, db)));
    const person = t.person();
    const responses = await Promise.all(rooms.map((p) => person.book(p.request(day(10), '10:00', '11:00'))));
    expect(responses.map((r) => r.status).sort()).toEqual([...Array<number>(10).fill(201), ...Array<number>(10).fill(429)]);
    expect(await heldOf(person.userId)).toHaveLength(1);
    expect(await rowsOfUser(person.userId)).toHaveLength(10);
  });

  it('lo impide la base aunque alguien se salte el servicio', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const first = p.request(day(10), '10:00', '11:00');
    await person.book(first).expect(201);
    await expect(
      db.query(
        `INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
           inicio, fin, cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais, zona_horaria, vence_en)
         SELECT $2, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo, inicio + interval '1 day',
           fin + interval '1 day', cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais,
           zona_horaria, vence_en FROM reservas.reserva WHERE id = $1`,
        [first.id, randomUUID()],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'reserva_un_guardado' });
  });

  it('elegir otro suelta el anterior, con su historial', async () => {
    const [a, b] = [await publish(t, db), await publish(t, db)];
    const person = t.person();
    const first = a.request(day(10), '10:00', '11:00');
    await person.book(first).expect(201);
    const second = b.request(day(10), '10:00', '11:00');
    await person.book(second).expect(201);
    expect((await heldOf(person.userId)).map((r) => r.id)).toEqual([second.id]);
    expect(await history(db, first.id)).toEqual(['HELD', 'EXPIRED']);
    expect((await stored(db, a.offer.resourceId))[0]!.activas).toBe(0);
    // Lo soltado vuelve a estar libre.
    await t.person().book(a.request(day(10), '10:00', '11:00')).expect(201);
  });

  it.each([
    ['otra persona lo tomó', 409, 'TAKEN'],
    ['el total cambió', 409, 'PRICE_CHANGED'],
    ['es demasiado pronto', 422, 'TOO_SOON'],
    ['otro servicio no responde', 503, 'SERVICE_UNAVAILABLE'],
  ] as const)('si no se consigue el nuevo (%s), el anterior sigue con su tiempo', async (_, status, expected) => {
    const [a, b] = [await publish(t, db), await publish(t, db)];
    const person = t.person();
    await person.book(a.request(day(10), '10:00', '11:00')).expect(201);
    const before = await heldOf(person.userId);
    let wanted = b.request(day(10), '10:00', '11:00');
    if (expected === 'TAKEN') await t.person().book(b.request(day(10), '10:00', '11:00')).expect(201);
    if (expected === 'PRICE_CHANGED') wanted = { ...wanted, expectedTotal: '1.00' };
    if (expected === 'TOO_SOON') wanted = b.request(day(0), '10:00', '11:00');
    t.organizations.down = expected === 'SERVICE_UNAVAILABLE';
    try {
      const res = await person.book(wanted);
      expect([res.status, code(res)]).toEqual([status, expected]);
    } finally {
      t.organizations.down = false;
    }
    expect(await heldOf(person.userId)).toEqual(before);
    expect((await stored(db, a.offer.resourceId))[0]!.activas).toBe(1);
  });

  it('en la misma sala, el nuevo puede pisar el suyo, también por el tiempo libre', async () => {
    const p = await publish(t, db, { gap: 60 });
    const person = t.person();
    const date = day(10);
    await person.book(p.request(date, '10:00', '12:00')).expect(201);
    await person.book(p.request(date, '11:00', '13:00')).expect(201);
    await person.book(p.request(date, '13:30', '14:30')).expect(201);
    expect((await stored(db, p.offer.resourceId)).map((r) => [r.estado, r.activas])).toEqual([
      ['EXPIRED', 0],
      ['EXPIRED', 0],
      ['HELD', 1],
    ]);
    // Si además lo pisa lo de otra persona, se queda con el que tenía.
    await t.person().book(p.request(date, '08:00', '09:00')).expect(201);
    await person.book(p.request(date, '09:00', '14:00')).expect(409);
    expect(await heldOf(person.userId)).toHaveLength(1);
    expect((await stored(db, p.offer.resourceId)).filter((r) => r.activas === 1)).toHaveLength(2);
  });

  it('dos personas que se cambian a la vez entre las mismas dos salas no se traban', async () => {
    const [a, b] = [await publish(t, db), await publish(t, db)];
    for (let round = 0; round < 8; round += 1) {
      const date = day(10 + round);
      const [x, y] = [t.person(), t.person()];
      await x.book(a.request(date, '10:00', '11:00')).expect(201);
      await y.book(b.request(date, '10:00', '11:00')).expect(201);
      // Horas libres en la otra sala: entran las dos.
      const free = await Promise.all([
        x.book(b.request(date, '12:00', '13:00')),
        y.book(a.request(date, '12:00', '13:00')),
      ]);
      expect(free.map((r) => r.status)).toEqual([201, 201]);
      // Cada una quiere justo lo de la otra: según el orden entra una o ninguna, nunca un error de la base.
      const crossed = await Promise.all([
        x.book(a.request(date, '12:00', '13:00')),
        y.book(b.request(date, '12:00', '13:00')),
      ]);
      for (const res of crossed) expect([201, 409]).toContain(res.status);
      for (const person of [x, y]) expect(await heldOf(person.userId)).toHaveLength(1);
    }
  });

  it('si el precio bajó, pedir lo mismo lo guarda con el total que acaba de ver', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const first = p.request(day(10), '10:00', '11:00');
    await person.book(first).expect(201);
    p.offer.price = '4.00';
    const second = { ...p.request(day(10), '10:00', '11:00'), expectedTotal: '4.00' };
    expect(booking(await person.book(second).expect(201))).toMatchObject({ id: second.id, total: '4.00' });
    expect((await heldOf(person.userId)).map((r) => r.id)).toEqual([second.id]);
  });

  it('pedir otra vez lo mismo que ya tiene no reinicia sus 15 minutos ni cuenta', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const first = booking(await person.book(p.request(day(10), '10:00', '11:00')).expect(201));
    const again = booking(await person.book(p.request(day(10), '10:00', '11:00')).expect(201));
    expect([again.id, again.expiresAt]).toEqual([first.id, first.expiresAt]);
    expect(await rowsOfUser(person.userId)).toHaveLength(1);
  });
});

describe('10 por hora', () => {
  it('el 11.º dice cuánto falta, repetir un id no cuenta, y pasada la hora se puede', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const sent = Array.from({ length: 10 }, (_, i) => p.request(day(10 + i), '10:00', '11:00'));
    for (const body of sent) await person.book(body).expect(201);
    await person.book(sent[9]!).expect(201);
    await person.book(sent[0]!).expect(201);
    const oldest = (minutes: number) =>
      owner.query(`UPDATE reservas.reserva SET creada_en = clock_timestamp() - make_interval(mins => $2) WHERE id = $1`, [
        sent[0]!.id,
        minutes,
      ]);
    await oldest(50);
    const eleventh = p.request(day(30), '10:00', '11:00');
    const res = await person.book(eleventh).expect(429);
    expect(code(res)).toBe('HOLD_LIMIT');
    const wait = (res.body as { current: { retryAfterSeconds: number } }).current.retryAfterSeconds;
    expect(wait).toBeGreaterThan(590);
    expect(wait).toBeLessThanOrEqual(600);
    expect(Number(res.headers['retry-after'])).toBe(wait);
    // El que tenía sigue guardado.
    expect((await heldOf(person.userId)).map((r) => r.id)).toEqual([sent[9]!.id]);
    await oldest(61);
    await person.book(eleventh).expect(201);
  });

  it('lo que no se consigue no cuenta', async () => {
    const p = await publish(t, db);
    const person = t.person();
    await t.person().book(p.request(day(9), '10:00', '11:00')).expect(201);
    for (let i = 0; i < 12; i += 1) await person.book(p.request(day(9), '10:00', '11:00')).expect(409);
    await person.book(p.request(day(10), '10:00', '11:00')).expect(201);
  });
});

/** Una reserva ya pasada, escrita directamente: sirve para llenar la lista. */
async function old(userId: string, start: string, status = 'EXPIRED') {
  const id = randomUUID();
  await db.query(
    `INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
       inicio, fin, cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais, zona_horaria, vence_en)
     VALUES ($1, $2, $2, $2, $2, $3, $4, 'Sala antigua', $5::timestamptz, $5::timestamptz + interval '1 hour', 1, 10, 10,
       '[{"hours":1,"discountPercent":0,"amount":"10.00"}]', 'USD', 'FLEXIBLE', 0, 'EC', 'Pacific/Galapagos', clock_timestamp())`,
    [id, randomUUID(), userId, status, start],
  );
  return id;
}

describe('Mis reservas', () => {
  it('pide sesión; sin nada, listas vacías y ningún horario guardado', async () => {
    await t.anonymous().get('/bookings').expect(401);
    await t.anonymous().get('/bookings/current').expect(401);
    await t.anonymous().get(`/bookings/${randomUUID()}`).expect(401);
    const person = t.person();
    expect(list(await person.mine().expect(200))).toEqual({ items: [] });
    expect(list(await person.mine('?when=past').expect(200))).toEqual({ items: [] });
    expect(current(await person.current().expect(200))).toBeNull();
  });

  it('próximas y pasadas; lo vencido sale Vencida aunque el barrido no haya pasado', async () => {
    const p = await publish(t, db);
    const person = t.person();
    const body = p.request(day(10), '10:00', '11:00');
    await person.book(body).expect(201);
    expect(list(await person.mine().expect(200)).items.map((b) => [b.id, b.status])).toEqual([[body.id, 'HELD']]);
    expect(current(await person.current().expect(200))).toMatchObject({ id: body.id, offerId: p.offer.offerId, gapMinutes: 0 });
    await expire(db, body.id);
    expect((await stored(db, p.offer.resourceId))[0]!.estado).toBe('HELD');
    expect(list(await person.mine().expect(200)).items).toEqual([]);
    expect(list(await person.mine('?when=past').expect(200)).items.map((b) => [b.id, b.status])).toEqual([
      [body.id, 'EXPIRED'],
    ]);
    expect(current(await person.current().expect(200))).toBeNull();
    const detail = (await person.detail(body.id).expect(200)).body as BookingDetail;
    expect(detail.status).toBe('EXPIRED');
    expect(detail.history.map((h) => h.status)).toEqual(['HELD', 'EXPIRED']);
    expect(detail.expiresInSeconds).toBeUndefined();
  });

  it('20 por parte, sin saltar ni repetir, también con la misma hora de inicio', async () => {
    const person = t.person();
    const ids: string[] = [];
    for (let i = 0; i < 45; i += 1) ids.push(await old(person.userId, `2026-01-0${1 + (i % 3)}T16:00:00Z`));
    const seen: string[] = [];
    const starts: string[] = [];
    let cursor: string | undefined;
    const sizes: number[] = [];
    do {
      const page = list(await person.mine(`?when=past${cursor ? `&cursor=${cursor}` : ''}`).expect(200));
      sizes.push(page.items.length);
      seen.push(...page.items.map((b) => b.id));
      starts.push(...page.items.map((b) => b.from));
      cursor = page.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([20, 20, 5]);
    expect([...seen].sort()).toEqual([...ids].sort());
    expect(starts).toEqual([...starts].sort().reverse());
    expect(list(await person.mine('?when=past').expect(200)).items[0]!.timeZone).toBe('Pacific/Galapagos');
  });

  it('un cursor que no es, o de la otra lista, responde 400', async () => {
    const person = t.person();
    for (let i = 0; i < 21; i += 1) await old(person.userId, '2026-02-01T16:00:00Z');
    const { nextCursor } = list(await person.mine('?when=past').expect(200));
    await person.mine(`?when=upcoming&cursor=${nextCursor}`).expect(400);
    await person.mine('?cursor=nada').expect(400);
    await person.mine('?when=todas').expect(400);
  });

  it('lo ajeno responde 404, igual que lo que no existe', async () => {
    const p = await publish(t, db);
    const body = p.request(day(10), '10:00', '11:00');
    await t.person().book(body).expect(201);
    const other = t.person();
    for (const id of [body.id, randomUUID(), 'no-es-un-id']) await other.detail(id).expect(404);
    expect(list(await other.mine().expect(200)).items).toEqual([]);
    expect(current(await other.current().expect(200))).toBeNull();
    // Tampoco quien ofrece: «Reservas recibidas» llega después.
    await p.business.admin.detail(body.id).expect(404);
  });
});
