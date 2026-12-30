// R4 T558 (FR-013, FR-025, SC-005): la entrega de las devoluciones anotadas (también desde la 6A), el número antes de
// suspender y el motivo que se muestra. Contra PostgreSQL y Redis reales; finanzas y organizaciones son falsas.
import { randomUUID } from 'node:crypto';
import { type Booking, type BookingDetail, refundDueSchema, RESERVATIONS_STREAM } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { RefundsRelay } from '../src/refunds/refunds-relay.js';
import { SuspensionsService } from '../src/suspensions/suspensions.service.js';
import { day, publish, type App } from './booking-support.js';
import { startRedis } from './redis.js';
import { appClient, startReservationsApp } from './reservations-app.js';
import { connectAs } from './support.js';

let redis: Awaited<ReturnType<typeof startRedis>>;
let t: App;
let db: pg.Client;
/** Para lo que el servicio no puede: mover fechas y dejar avisos como los dejó la fase 6A. */
let owner: pg.Client;

beforeAll(async () => {
  redis = await startRedis();
  t = await startReservationsApp({ events: { url: redis.url, password: redis.password } });
  db = await appClient();
  const connected = await connectAs(inject('db').superuser, 'sg_reservations');
  if (!connected.ok) throw new Error(connected.code);
  owner = connected.client;
});
afterAll(async () => {
  await db.end();
  await owner.end();
  await t?.close();
  await redis.close();
});
afterEach(() => {
  redis.up();
  delete t.finance.hooks.afterCharge;
  t.finance.hooks.refundsDown = false;
});

const pay = () => ({ attemptId: randomUUID(), acceptedRules: true, simulate: 'APPROVE' });
type Published = Awaited<ReturnType<typeof publish>>;

async function held(p: Published, days = 10) {
  const person = t.person();
  const body = p.request(day(days), '13:00', '15:00');
  await person.book(body).expect(201);
  return { person, id: body.id };
}
async function confirmed(p: Published, days = 10) {
  const found = await held(p, days);
  await found.person.pay(found.id, pay()).expect(200);
  return found;
}
const suspend = (companyId: string) =>
  t.app.get(SuspensionsService).apply({ eventId: randomUUID(), companyId, occurredAt: new Date().toISOString() });

interface Outbox {
  id: string;
  enviado_en: Date | null;
  confirmado_en: Date | null;
}
const outbox = async (bookingId: string) =>
  (
    await db.query<Outbox>(
      `SELECT id, enviado_en, confirmado_en FROM reservas.evento_outbox
       WHERE reserva_id = $1 AND tipo = 'booking.refund-due'`,
      [bookingId],
    )
  ).rows;
const published = async (bookingId: string) =>
  (await redis.direct.xrange(RESERVATIONS_STREAM, '-', '+'))
    .map(([, fields]) => refundDueSchema.parse(JSON.parse(fields[1]!)))
    .filter((e) => e.data.bookingId === bookingId);
const until = (check: () => Promise<void> | void) => vi.waitFor(check, { timeout: 15_000, interval: 100 });
const relay = () => t.app.get(RefundsRelay);
/** Como si hubiera salido (o se hubiera anotado) hace un minuto. */
const age = (bookingId: string) =>
  owner.query(
    `UPDATE reservas.evento_outbox SET ocurrido_en = ocurrido_en - interval '1 minute',
       enviado_en = enviado_en - interval '1 minute' WHERE reserva_id = $1`,
    [bookingId],
  );

describe('la entrega de las devoluciones', () => {
  it('publica cada una una vez, también las anotadas antes de esta fase', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    // Como la dejaba la 6A: anotada y sin enviar, sin ninguna suspensión.
    await db.query(
      `INSERT INTO reservas.evento_outbox (tipo, version, reserva_id, datos)
       VALUES ('booking.refund-due', 1, $1, $2)`,
      [a.id, { bookingId: a.id, reason: 'NOT_CONFIRMABLE' }],
    );
    await until(async () => expect((await outbox(a.id))[0]!.enviado_en).not.toBeNull());
    await relay().publish();
    const events = await published(a.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventId: (await outbox(a.id))[0]!.id,
      type: 'booking.refund-due',
      version: 1,
      data: { bookingId: a.id, reason: 'NOT_CONFIRMABLE' },
    });
  });

  it('con Redis caído esperan y salen al volver', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    redis.down();
    await suspend(p.offer.companyId);
    await relay().publish();
    expect((await outbox(a.id))[0]!.enviado_en).toBeNull();
    redis.up();
    await until(async () => expect((await outbox(a.id))[0]!.enviado_en).not.toBeNull());
    expect(await published(a.id)).toHaveLength(1);
  });

  it('el repaso las pide a finanzas pasados 30 s y no las vuelve a pedir una vez confirmadas', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    await suspend(p.offer.companyId);
    // Recién anotada: se le da tiempo al camino de Redis.
    await relay().review();
    expect(t.finance.refunds.get(a.id)).toBeUndefined();
    await age(a.id);
    await relay().review();
    expect(t.finance.refunds.get(a.id)).toBe(1);
    expect((await outbox(a.id))[0]!.confirmado_en).not.toBeNull();
    await relay().review();
    expect(t.finance.refunds.get(a.id)).toBe(1);
  });

  it('sin Redis y con finanzas caída se sigue intentando', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    redis.down();
    await suspend(p.offer.companyId);
    await age(a.id);
    t.finance.hooks.refundsDown = true;
    await relay().review();
    expect((await outbox(a.id))[0]!.confirmado_en).toBeNull();
    t.finance.hooks.refundsDown = false;
    await relay().review();
    expect((await outbox(a.id))[0]!.confirmado_en).not.toBeNull();
    expect(t.finance.refunds.get(a.id)).toBe(1);
  });

  it('una sin cobro no traba a las demás', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p, 10);
    const b = await confirmed(p, 12);
    await suspend(p.offer.companyId);
    t.finance.forget(a.id);
    await age(a.id);
    await age(b.id);
    await relay().review();
    expect((await outbox(a.id))[0]!.confirmado_en).toBeNull();
    expect((await outbox(b.id))[0]!.confirmado_en).not.toBeNull();
  });
});

describe('cuántas se anularán', () => {
  const staff = (permissions = ['NEGOCIOS_DECIDIR']) => t.person({ accountType: 'INTERNAL', permissions });

  it('solo el número: las confirmadas que no empezaron, de ese negocio', async () => {
    const p = await publish(t, db);
    const other = await publish(t, db);
    await confirmed(p, 10);
    await confirmed(p, 12);
    await held(p, 14);
    const started = await confirmed(p, 16);
    await owner.query(
      `UPDATE reservas.reserva SET inicio = clock_timestamp() - interval '1 hour',
         fin = clock_timestamp() + interval '1 hour' WHERE id = $1`,
      [started.id],
    );
    await confirmed(other, 10);
    const res = await staff().annulmentPreview(p.offer.companyId).expect(200);
    expect(res.body).toEqual({ count: 2 });
    expect(res.headers['cache-control']).toBe('no-store');
    await staff().annulmentPreview(randomUUID()).expect(200, { count: 0 });
  });

  it('exige el permiso de suspender; para los demás, no existe', async () => {
    const p = await publish(t, db);
    await p.business.admin.annulmentPreview(p.offer.companyId).expect(404);
    await staff(['NEGOCIOS_VER']).annulmentPreview(p.offer.companyId).expect(404);
    await t.anonymous().get(`/staff/companies/${p.offer.companyId}/annulment-preview`).expect(404);
    await staff().annulmentPreview('no-es-un-id').expect(404);
  });
});

describe('el motivo que se muestra', () => {
  const detail = async (person: ReturnType<App['person']>, id: string) =>
    (await person.detail(id).expect(200)).body as BookingDetail;

  it('en la anulada: el negocio no está disponible y cuánto se devuelve', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    await suspend(p.offer.companyId);
    expect(await detail(a.person, a.id)).toMatchObject({
      status: 'ANNULLED',
      annulReason: 'BUSINESS_UNAVAILABLE',
      refund: { amount: '20.00' },
    });
    const list = (await a.person.mine('?when=past').expect(200)).body as { items: Booking[] };
    expect(list.items.find((i) => i.id === a.id)).toMatchObject({ annulReason: 'BUSINESS_UNAVAILABLE' });
  });

  it('en lo guardado que se soltó por la suspensión, sin devolución porque no se cobró', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    await suspend(p.offer.companyId);
    const found = await detail(a.person, a.id);
    expect(found).toMatchObject({ status: 'EXPIRED', annulReason: 'BUSINESS_UNAVAILABLE' });
    expect(found.refund).toBeUndefined();
  });

  it('también si se estaba pagando, y entonces con devolución', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    t.finance.hooks.afterCharge = () => suspend(p.offer.companyId);
    await a.person.pay(a.id, pay()).expect(409);
    expect(await detail(a.person, a.id)).toMatchObject({
      status: 'EXPIRED',
      annulReason: 'BUSINESS_UNAVAILABLE',
      refund: { amount: '20.00' },
    });
  });

  it('también si el aviso aún no llegó al tocar «Pagar»', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    t.catalog.offers.delete(p.offer.offerId);
    t.organizations.suspensions.push({
      eventId: randomUUID(),
      companyId: p.offer.companyId,
      occurredAt: new Date().toISOString(),
    });
    await a.person.pay(a.id, pay()).expect(409);
    expect(await detail(a.person, a.id)).toMatchObject({ annulReason: 'BUSINESS_UNAVAILABLE' });
  });

  it('lo que venció por tiempo no lo lleva, aunque después suspendan al negocio', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    await owner.query(
      `UPDATE reservas.reserva SET creada_en = clock_timestamp() - interval '1 hour',
         vence_en = clock_timestamp() - interval '45 minutes' WHERE id = $1`,
      [a.id],
    );
    await suspend(p.offer.companyId);
    const found = await detail(a.person, a.id);
    expect(found.status).toBe('EXPIRED');
    expect(found.annulReason).toBeUndefined();
  });
});
