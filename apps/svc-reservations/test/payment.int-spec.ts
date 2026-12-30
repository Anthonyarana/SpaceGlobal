// R4 T540 (FR-010, FR-012, FR-013, FR-015, FR-026, SC-002): pagar y confirmar, contra PostgreSQL real. Finanzas es un
// servidor falso con sus mismas reglas.
import { randomUUID } from 'node:crypto';
import type { Availability, Booking, BookingDetail, BookingList, CurrentBooking } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import { HoldsService } from '../src/booking/holds.service.js';
import { day, expire, history, publish, type App } from './booking-support.js';
import { changes } from './changes-support.js';
import { appClient, CATALOG_TOKEN, startReservationsApp } from './reservations-app.js';
import { connectAs } from './support.js';

let t: App;
let db: pg.Client;
/** Solo para mover al pasado una reserva ya confirmada: el servicio no puede. */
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
  t.finance.down = false;
  t.finance.hooks.lose = false;
  delete t.finance.hooks.beforeCharge;
  delete t.finance.hooks.afterCharge;
  delete t.catalog.hooks.beforeOffer;
  delete t.catalog.hooks.afterOffer;
  t.catalog.down = false;
});

const code = (res: { body: unknown }) => (res.body as { code: string }).code;
const booking = (res: { body: unknown }) => res.body as Booking;
const pay = (simulate: 'APPROVE' | 'REJECT' = 'APPROVE', attemptId: string = randomUUID()) => ({
  attemptId,
  acceptedRules: true,
  simulate,
});
const sweep = () => t.app.get(HoldsService).sweep();
const row = async (id: string) =>
  (
    await db.query<{
      estado: string;
      pago_desde: Date | null;
      condiciones_aceptadas: string | null;
      aceptadas_en: Date | null;
    }>('SELECT estado, pago_desde, condiciones_aceptadas, aceptadas_en FROM reservas.reserva WHERE id = $1', [id])
  ).rows[0]!;
const refunds = async (id: string) =>
  (
    await db.query<{ tipo: string; datos: unknown }>(
      'SELECT tipo, datos FROM reservas.evento_outbox WHERE reserva_id = $1',
      [id],
    )
  ).rows;
/** Como si el pago llevara rato sin respuesta: el barrido ya puede preguntar. */
const stale = (id: string) =>
  db.query(`UPDATE reservas.reserva SET pago_desde = clock_timestamp() - interval '1 minute' WHERE id = $1`, [id]);

/** Una oferta publicada y alguien con su horario guardado en ella. */
async function held(options: Parameters<typeof publish>[2] = {}, days = 10) {
  const p = await publish(t, db, options);
  const person = t.person();
  const date = day(days);
  const body = p.request(date, '13:00', '15:00', 1);
  await person.book(body).expect(201);
  return { p, person, date, id: body.id, body };
}

/** Lo que ve otra persona: las medias horas ocupadas de ese día. */
async function busy(p: Awaited<ReturnType<typeof publish>>, date: string) {
  const { resourceId, companyId, timeZone } = p.offer;
  const res = await t
    .internal()
    .post('/internal/availability')
    .set('Authorization', `Bearer ${CATALOG_TOKEN}`)
    .send({ resources: [{ resourceId, companyId, timeZone }], from: `${date}T00:00`, to: `${date}T23:30` });
  return (res.body as Availability).resources[0]!.busy.length;
}

function block(p: Awaited<ReturnType<typeof publish>>, date: string) {
  t.catalog.resources.set(`${p.offer.resourceId}:${p.business.admin.userId}`, {
    role: 'ADMINISTRATOR',
    canEdit: true,
    timeZone: p.offer.timeZone,
    published: true,
    minimumHours: 1,
    unitIds: [],
  });
  return p.business.admin.block(p.offer.resourceId, {
    id: randomUUID(),
    from: `${date}T13:00`,
    to: `${date}T15:00`,
    type: 'OTHER',
    unitIds: [],
  });
}

/** Una puerta: `entered` avisa que alguien llegó; `open` lo deja seguir. */
function gate() {
  let open!: () => void;
  let arrived!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  const entered = new Promise<void>((resolve) => (arrived = resolve));
  return {
    entered,
    open,
    wait: () => {
      arrived();
      return opened;
    },
  };
}

describe('pagar y confirmar', () => {
  it('queda Confirmada, con el monto guardado y las condiciones que aceptó', async () => {
    const h = await held({ price: '12.50' });
    const res = await h.person.pay(h.id, pay()).expect(200);
    expect(booking(res)).toMatchObject({ id: h.id, status: 'CONFIRMED', total: '25.00' });
    expect(booking(res).expiresAt).toBeUndefined();
    expect(t.finance.orders.at(-1)).toMatchObject({
      bookingId: h.id,
      amount: '25.00',
      currency: 'USD',
      country: 'EC',
      timeZone: 'America/Guayaquil',
    });
    expect(await row(h.id)).toMatchObject({
      estado: 'CONFIRMED',
      pago_desde: null,
      condiciones_aceptadas: 'Dejar todo en orden.',
    });
    expect((await row(h.id)).aceptadas_en).toBeInstanceOf(Date);
    expect(await history(db, h.id)).toEqual(['HELD', 'CONFIRMED']);
    const detail = (await h.person.detail(h.id)).body as BookingDetail;
    expect(detail.history.map((x) => x.status)).toEqual(['HELD', 'CONFIRMED']);
  });

  it('no acepta un monto del navegador, sin aceptar las reglas, sin sesión, de otra web ni lo ajeno', async () => {
    const h = await held();
    expect((await h.person.pay(h.id, { ...pay(), amount: '0.01' })).status).toBe(400);
    expect((await h.person.pay(h.id, { ...pay(), acceptedRules: false })).status).toBe(400);
    expect((await h.person.pay(h.id, pay(), 'https://otra.example')).status).toBe(403);
    expect((await t.anonymous().post(`/bookings/${h.id}/payment`).set('Origin', 'https://localhost').send(pay())).status).toBe(401);
    expect((await t.person().pay(h.id, pay())).status).toBe(404);
    expect((await h.person.pay('no-es-un-id', pay())).status).toBe(404);
    expect(t.finance.approved(h.id)).toHaveLength(0);
    expect((await row(h.id)).aceptadas_en).toBeNull();
  });

  it.each(['el mismo intento', 'intentos distintos'])(
    'pagar 10 veces a la vez con %s deja una reserva confirmada y un cobro',
    async (kind) => {
      const h = await held();
      const same = pay();
      const answers = await Promise.all(
        Array.from({ length: 10 }, () => h.person.pay(h.id, kind === 'el mismo intento' ? same : pay())),
      );
      const statuses = answers.map((r) => (r.status === 200 ? booking(r).status : code(r)));
      expect(statuses).toContain('CONFIRMED');
      expect(statuses.filter((s) => s !== 'CONFIRMED' && s !== 'PAYMENT_IN_PROGRESS')).toEqual([]);
      // Y 10 veces más, una tras otra.
      for (let i = 0; i < 10; i += 1) expect(booking(await h.person.pay(h.id, pay()).expect(200)).status).toBe('CONFIRMED');
      expect(t.finance.approved(h.id)).toHaveLength(1);
      expect(await history(db, h.id)).toEqual(['HELD', 'CONFIRMED']);
      expect(await refunds(h.id)).toEqual([]);
    },
  );

  it('rechazado sigue guardado, el mismo intento repite el rechazo y con otro se puede', async () => {
    const h = await held();
    const first = pay('REJECT');
    const rejected = await h.person.pay(h.id, first).expect(402);
    expect(code(rejected)).toBe('PAYMENT_REJECTED');
    expect(await row(h.id)).toMatchObject({ estado: 'HELD', pago_desde: null });
    expect((await h.person.current().expect(200)).body).toMatchObject({ booking: { id: h.id, status: 'HELD' } });
    expect((await h.person.pay(h.id, { ...first, simulate: 'APPROVE' })).status).toBe(402);
    expect(booking(await h.person.pay(h.id, pay()).expect(200)).status).toBe('CONFIRMED');
    expect(t.finance.approved(h.id)).toHaveLength(1);
  });

  it('vencido no se cobra', async () => {
    const h = await held();
    await expire(db, h.id);
    const before = t.finance.orders.length;
    expect(code(await h.person.pay(h.id, pay()).expect(409))).toBe('EXPIRED');
    expect(t.finance.orders.length).toBe(before);
    expect((await row(h.id)).estado).toBe('EXPIRED');
  });

  it('una confirmada ya no vence, ocupa, no estorba a guardar otra y sale en próximas', async () => {
    const h = await held();
    await h.person.pay(h.id, pay()).expect(200);
    await expire(db, h.id);
    await sweep();
    expect((await row(h.id)).estado).toBe('CONFIRMED');
    expect(await busy(h.p, h.date)).toBe(1);
    expect(code(await block(h.p, h.date).expect(409))).toBe('BOOKED');
    expect(code(await changes(t).establishment(h.p.offer.establishmentId).expect(409))).toBe('BOOKED');
    expect(((await h.person.mine()).body as BookingList).items.map((b) => b.status)).toEqual(['CONFIRMED']);
    expect(((await h.person.current()).body as CurrentBooking).booking).toBeNull();
    // Guardar otra cosa no suelta lo confirmado.
    await h.person.book(h.p.request(day(11), '13:00', '15:00', 1)).expect(201);
    expect((await row(h.id)).estado).toBe('CONFIRMED');

    // Ya terminada: no estorba a bloquear ni a cambiar, y pasa a las anteriores.
    await owner.query(
      `UPDATE reservas.reserva SET inicio = now() - interval '3 hours', fin = now() - interval '1 hour' WHERE id = $1`,
      [h.id],
    );
    await owner.query(
      `UPDATE reservas.asignacion_recurso SET periodo = tstzrange(now() - interval '3 hours', now() - interval '1 hour')
        WHERE reserva_id = $1`,
      [h.id],
    );
    expect(((await h.person.mine('?when=past')).body as BookingList).items.map((b) => b.id)).toContain(h.id);
    // Desde la fase 6B, el barrido la pasa a «Completada».
    await t.app.get(HoldsService).sweep();
    expect((await row(h.id)).estado).toBe('COMPLETED');
  });
});

describe('cuando no se sabe qué pasó', () => {
  it('respuesta perdida: responde 503, «comprobar pago» pregunta a finanzas y termina', async () => {
    const h = await held();
    t.finance.hooks.lose = true;
    expect((await h.person.pay(h.id, pay())).status).toBe(503);
    expect(await row(h.id)).toMatchObject({ estado: 'HELD' });
    expect((await row(h.id)).pago_desde).not.toBeNull();
    t.finance.hooks.lose = false;
    expect((await h.person.detail(h.id).expect(200)).body).toMatchObject({ status: 'CONFIRMED' });
    expect(t.finance.approved(h.id)).toHaveLength(1);
  });

  it('respuesta perdida y nadie pregunta: el barrido la termina', async () => {
    const h = await held();
    t.finance.hooks.lose = true;
    await h.person.pay(h.id, pay()).expect(503);
    t.finance.hooks.lose = false;
    await stale(h.id);
    await sweep();
    expect((await row(h.id)).estado).toBe('CONFIRMED');
  });

  it('sin finanzas el horario sigue apartado, aun pasada su hora, hasta que el barrido lo termina', async () => {
    const h = await held();
    t.finance.down = true;
    expect(code(await h.person.pay(h.id, pay()).expect(503))).toBe('SERVICE_UNAVAILABLE');
    await expire(db, h.id);
    await stale(h.id);
    await sweep();
    expect((await row(h.id)).estado).toBe('HELD');
    const shown = (await h.person.detail(h.id).expect(200)).body as BookingDetail;
    expect(shown).toMatchObject({ status: 'HELD', paymentPending: true, expiresInSeconds: 0 });
    expect(shown.history.map((x) => x.status)).toEqual(['HELD']);
    // Sigue ocupado para los demás, también para bloquear y para cambiar.
    expect(await busy(h.p, h.date)).toBe(1);
    expect(code(await t.person().book(h.p.request(h.date, '13:00', '15:00', 10)).expect(409))).toBe('TAKEN');
    expect(code(await block(h.p, h.date).expect(409))).toBe('BOOKED');
    expect(code(await changes(t).establishment(h.p.offer.establishmentId).expect(409))).toBe('BOOKED');
    expect(((await h.person.mine()).body as BookingList).items.map((b) => b.id)).toEqual([h.id]);
    expect(((await h.person.current()).body as CurrentBooking).booking).toMatchObject({ id: h.id, paymentPending: true });

    t.finance.down = false;
    await sweep();
    expect((await row(h.id)).estado).toBe('EXPIRED');
    expect(t.finance.approved(h.id)).toHaveLength(0);
    expect(await history(db, h.id)).toEqual(['HELD', 'EXPIRED']);
  });

  it('si finanzas nunca recibió el intento y aún hay tiempo, lo da por no cobrado y se puede volver a pagar', async () => {
    const h = await held();
    t.finance.down = true;
    const lost = pay();
    await h.person.pay(h.id, lost).expect(503);
    t.finance.down = false;
    // Recién enviado, todavía puede estar de camino: no se toca y otro intento espera.
    await sweep();
    expect((await row(h.id)).pago_desde).not.toBeNull();
    expect(code(await h.person.pay(h.id, pay()).expect(409))).toBe('PAYMENT_IN_PROGRESS');
    await stale(h.id);
    await sweep();
    expect(await row(h.id)).toMatchObject({ estado: 'HELD', pago_desde: null });
    // El pedido perdido, si apareciera ahora, ya está rechazado.
    expect((await h.person.pay(h.id, lost)).status).toBe(402);
    expect(booking(await h.person.pay(h.id, pay()).expect(200)).status).toBe('CONFIRMED');
    expect(t.finance.approved(h.id)).toHaveLength(1);
  });

  it('con un pago en curso, elegir otro horario no suelta el anterior', async () => {
    const h = await held();
    t.finance.down = true;
    await h.person.pay(h.id, pay()).expect(503);
    const other = await publish(t, db);
    expect(code(await h.person.book(other.request(day(12), '10:00', '11:00', 1)).expect(409))).toBe('PAYMENT_IN_PROGRESS');
    expect((await row(h.id)).estado).toBe('HELD');
    // Repetir el mismo guardado sigue diciendo cómo está.
    expect(booking(await h.person.book(h.body).expect(201))).toMatchObject({ id: h.id, paymentPending: true });
  });

  it('tras un rechazo, elegir otro horario sí suelta el anterior', async () => {
    const h = await held();
    await h.person.pay(h.id, pay('REJECT')).expect(402);
    await h.person.book(h.p.request(day(12), '10:00', '11:00', 1)).expect(201);
    expect((await row(h.id)).estado).toBe('EXPIRED');
  });
});

describe('el cobro que llega tarde contra el vencimiento', () => {
  async function paying(where: 'beforeCharge' | 'afterCharge') {
    const h = await held();
    const door = gate();
    t.finance.hooks[where] = () => door.wait();
    const answer = h.person.pay(h.id, pay()).then((r) => r);
    await door.entered;
    delete t.finance.hooks[where];
    await expire(db, h.id);
    await stale(h.id);
    await sweep();
    door.open();
    return { h, answer: await answer };
  }

  it('primero el cierre: el cobro se rechaza y el horario vence sin cobrar', async () => {
    const { h, answer } = await paying('beforeCharge');
    expect([answer.status, code(answer)]).toEqual([409, 'EXPIRED']);
    expect((await row(h.id)).estado).toBe('EXPIRED');
    expect(t.finance.approved(h.id)).toHaveLength(0);
    expect(await refunds(h.id)).toEqual([]);
  });

  it('primero el cobro: el cierre lo encuentra aprobado y se confirma', async () => {
    const { h, answer } = await paying('afterCharge');
    expect([answer.status, booking(answer).status]).toEqual([200, 'CONFIRMED']);
    expect(await history(db, h.id)).toEqual(['HELD', 'CONFIRMED']);
    expect(t.finance.approved(h.id)).toHaveLength(1);
    expect(await refunds(h.id)).toEqual([]);
  });
});

describe('si deja de poder reservarse', () => {
  type Held = Awaited<ReturnType<typeof held>>;
  // Pausada, negocio no verificado o establecimiento inactivo: para reservas es lo mismo, el catálogo ya no la da (lo que
  // hace que no la dé se prueba en svc-catalog y svc-organizations).
  const withdraw = (h: Held) => t.catalog.offers.delete(h.p.offer.offerId);

  it('antes de cobrar: no se cobra y se suelta', async () => {
    const h = await held();
    withdraw(h);
    const before = t.finance.orders.length;
    expect(code(await h.person.pay(h.id, pay()).expect(409))).toBe('NOT_BOOKABLE');
    expect(t.finance.orders.length).toBe(before);
    expect((await row(h.id)).estado).toBe('EXPIRED');
    expect(await refunds(h.id)).toEqual([]);
  });

  it('durante el cobro: la devolución queda anotada en la misma operación', async () => {
    const h = await held();
    t.finance.hooks.afterCharge = () => Promise.resolve().then(() => void withdraw(h));
    expect(code(await h.person.pay(h.id, pay()).expect(409))).toBe('NOT_BOOKABLE');
    expect((await row(h.id)).estado).toBe('EXPIRED');
    expect(await refunds(h.id)).toEqual([
      { tipo: 'booking.refund-due', datos: { bookingId: h.id, reason: 'BUSINESS_UNAVAILABLE' } },
    ]);
    // Repetir no anota otra ni cobra otra vez.
    delete t.finance.hooks.afterCharge;
    await h.person.pay(h.id, pay()).expect(409);
    await sweep();
    expect(await refunds(h.id)).toHaveLength(1);
    expect(t.finance.approved(h.id)).toHaveLength(1);
  });

  it('cobrado y la reserva ya no está guardada: la devolución queda anotada', async () => {
    const h = await held();
    t.finance.hooks.afterCharge = async () => {
      await db.query(`UPDATE reservas.reserva SET estado = 'EXPIRED', pago_desde = NULL WHERE id = $1`, [h.id]);
    };
    expect(code(await h.person.pay(h.id, pay()).expect(409))).toBe('EXPIRED');
    expect(await refunds(h.id)).toEqual([
      { tipo: 'booking.refund-due', datos: { bookingId: h.id, reason: 'NOT_CONFIRMABLE' } },
    ]);
  });

  it('cobrado, pero no se supo hasta después de la hora de inicio: no se confirma y queda la devolución', async () => {
    const h = await held();
    t.finance.hooks.lose = true;
    await h.person.pay(h.id, pay()).expect(503);
    t.finance.hooks.lose = false;
    await owner.query(
      `UPDATE reservas.reserva SET inicio = clock_timestamp() - interval '1 hour', fin = clock_timestamp() + interval '1 hour',
              vence_en = clock_timestamp() - interval '3 hours', pago_desde = clock_timestamp() - interval '3 hours' WHERE id = $1`,
      [h.id],
    );
    await sweep();
    expect(await row(h.id)).toMatchObject({ estado: 'EXPIRED', pago_desde: null });
    expect((await refunds(h.id)).map((r) => r.datos)).toEqual([{ bookingId: h.id, reason: 'NOT_CONFIRMABLE' }]);
  });

  it('cobrado y sin poder comprobar la oferta: no dice nada hasta saberlo', async () => {
    const h = await held();
    t.finance.hooks.afterCharge = () => {
      t.catalog.down = true;
      return Promise.resolve();
    };
    await h.person.pay(h.id, pay()).expect(503);
    expect((await row(h.id)).estado).toBe('HELD');
    delete t.finance.hooks.afterCharge;
    t.catalog.down = false;
    expect((await h.person.detail(h.id)).body).toMatchObject({ status: 'CONFIRMED' });
  });
});

describe('la veda de un cambio en curso', () => {
  const close = (resourceId: string) =>
    db.query(
      `INSERT INTO reservas.control (ambito_id, version, vedado_hasta) VALUES ($1, 1, clock_timestamp() + interval '60 seconds')`,
      [resourceId],
    );
  const lift = (resourceId: string) =>
    db.query('UPDATE reservas.control SET vedado_hasta = NULL, cambiado_en = clock_timestamp() WHERE ambito_id = $1', [
      resourceId,
    ]);

  it('antes de cobrar: no cobra mientras dura', async () => {
    const h = await held();
    await close(h.p.offer.resourceId);
    const before = t.finance.orders.length;
    await h.person.pay(h.id, pay()).expect(503);
    expect(t.finance.orders.length).toBe(before);
    expect(await row(h.id)).toMatchObject({ estado: 'HELD', pago_desde: null });
    await lift(h.p.offer.resourceId);
    await h.person.pay(h.id, pay()).expect(200);
  });

  it('cobrado mientras empieza un cambio: confirma cuando termina', async () => {
    const h = await held();
    t.finance.hooks.afterCharge = async () => {
      await close(h.p.offer.resourceId);
    };
    await h.person.pay(h.id, pay()).expect(503);
    expect((await row(h.id)).estado).toBe('HELD');
    delete t.finance.hooks.afterCharge;
    await lift(h.p.offer.resourceId);
    await stale(h.id);
    await sweep();
    expect((await row(h.id)).estado).toBe('CONFIRMED');
  });
});

// R4 fase 10 (FR-013; decidido por Anthony el 2026-12-30): 10 pagos rechazados y ese guardado no admite más.
describe('el límite de pagos rechazados', () => {
  const detail = async (h: Awaited<ReturnType<typeof held>>) => (await h.person.detail(h.id)).body as BookingDetail;
  const reject = async (h: Awaited<ReturnType<typeof held>>, times: number) => {
    for (let i = 0; i < times; i += 1) expect(code(await h.person.pay(h.id, pay('REJECT')).expect(402))).toBe('PAYMENT_REJECTED');
  };

  it('el décimo rechazo ya lo dice; después no se cobra ni aprobando, y sigue guardada', async () => {
    const h = await held();
    await reject(h, 9);
    expect((await detail(h)).paymentsExhausted).toBeUndefined();
    expect(code(await h.person.pay(h.id, pay('REJECT')).expect(409))).toBe('PAYMENT_LIMIT');
    const before = t.finance.orders.length;
    expect(code(await h.person.pay(h.id, pay()).expect(409))).toBe('PAYMENT_LIMIT');
    expect(t.finance.orders.length).toBe(before);
    expect(await detail(h)).toMatchObject({ status: 'HELD', paymentsExhausted: true });
    expect(await row(h.id)).toMatchObject({ estado: 'HELD', pago_desde: null });
    expect(await busy(h.p, h.date)).toBe(1);
  });

  it('repetir el mismo intento rechazado no gasta intentos', async () => {
    const h = await held();
    const first = pay('REJECT');
    for (let i = 0; i < 12; i += 1) await h.person.pay(h.id, first).expect(402);
    await reject(h, 8);
    expect(booking(await h.person.pay(h.id, pay()).expect(200)).status).toBe('CONFIRMED');
  });

  it('con 9, diez a la vez dejan llegar uno solo a finanzas', async () => {
    const h = await held();
    await reject(h, 9);
    const before = t.finance.orders.length;
    const answers = await Promise.all(Array.from({ length: 10 }, () => h.person.pay(h.id, pay('REJECT'))));
    expect(answers.every((r) => ['PAYMENT_LIMIT', 'PAYMENT_IN_PROGRESS'].includes(code(r)))).toBe(true);
    expect(t.finance.orders.length).toBe(before + 1);
  });

  it('cuando vence, se suelta y el mismo horario guardado otra vez empieza de cero', async () => {
    const h = await held();
    await reject(h, 9);
    await h.person.pay(h.id, pay('REJECT')).expect(409);
    await expire(db, h.id);
    await sweep();
    expect((await row(h.id)).estado).toBe('EXPIRED');
    expect((await detail(h)).paymentsExhausted).toBeUndefined();
    const again = { ...h.body, id: randomUUID() };
    await h.person.book(again).expect(201);
    expect(booking(await h.person.pay(again.id, pay()).expect(200)).status).toBe('CONFIRMED');
  });
});
