// R4 T558 (FR-013, FR-025): una sola devolución total por cobro, llegue el aviso las veces que llegue y por el camino que
// sea (Redis o la ruta interna del repaso). PostgreSQL y Redis reales; datos inventados.
import { randomUUID } from 'node:crypto';
import { REFUND_DUE, RESERVATIONS_STREAM } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { startRedis } from './redis.js';
import { connectAs, startFinanceApp } from './support.js';

let redis: Awaited<ReturnType<typeof startRedis>>;
let t: Awaited<ReturnType<typeof startFinanceApp>>;
let db: pg.Client;
const start = () => startFinanceApp({ events: { url: redis.url, password: redis.password } });

beforeAll(async () => {
  redis = await startRedis();
  t = await start();
  const connected = await connectAs(inject('db').app, 'sg_finance');
  if (!connected.ok) throw new Error(connected.code);
  db = connected.client;
});
afterAll(async () => {
  await db.end();
  await t?.stop();
  await redis.close();
});
afterEach(() => redis.up());

async function charged(simulate: 'APPROVE' | 'REJECT' = 'APPROVE') {
  const bookingId = randomUUID();
  await t
    .charge({
      attemptId: randomUUID(),
      bookingId,
      amount: '25.50',
      currency: 'USD',
      country: 'EC',
      timeZone: 'America/Guayaquil',
      simulate,
    })
    .expect(200);
  return bookingId;
}
const notice = (bookingId: string, reason = 'BUSINESS_UNAVAILABLE') => ({
  eventId: randomUUID(),
  type: REFUND_DUE,
  version: 1,
  occurredAt: new Date().toISOString(),
  data: { bookingId, reason },
});
const send = (event: object | string) =>
  redis.direct.xadd(RESERVATIONS_STREAM, '*', 'event', typeof event === 'string' ? event : JSON.stringify(event));
/** Lo leído se quita del Stream: cuando está vacío, todo se procesó. */
const drained = () =>
  vi.waitFor(async () => expect(await redis.direct.xlen(RESERVATIONS_STREAM)).toBe(0), {
    timeout: 15_000,
    interval: 50,
  });
const refunds = async (bookingId: string) =>
  (
    await db.query<{ monto: string; moneda: string; motivo: string }>(
      'SELECT monto, moneda, motivo FROM pagos.devolucion WHERE reserva_id = $1',
      [bookingId],
    )
  ).rows;

describe('el aviso por Redis', () => {
  it('devuelve todo lo cobrado, una sola vez aunque se repita', async () => {
    const id = await charged();
    const event = notice(id);
    await send(event);
    await send(event);
    await send(notice(id, 'NOT_CONFIRMABLE'));
    await drained();
    expect(await refunds(id)).toEqual([{ monto: '25.50', moneda: 'USD', motivo: 'BUSINESS_UNAVAILABLE' }]);
  });

  it('sin un cobro aprobado no devuelve nada, y lo que no se entiende no traba a los demás', async () => {
    const rejected = await charged('REJECT');
    const closed = randomUUID();
    await t.close(closed).expect(200);
    const unknown = randomUUID();
    await send('no es un aviso');
    for (const id of [rejected, closed, unknown]) await send(notice(id));
    const good = await charged();
    await send(notice(good));
    await drained();
    for (const id of [rejected, closed, unknown]) expect(await refunds(id)).toEqual([]);
    expect(await refunds(good)).toHaveLength(1);
  });

  it('con Redis caído, y con finanzas apagada, al volver lo lee', async () => {
    const id = await charged();
    redis.down();
    await send(notice(id));
    redis.up();
    await drained();
    expect(await refunds(id)).toHaveLength(1);

    const other = await charged();
    await t.stop();
    await send(notice(other));
    t = await start();
    await drained();
    expect(await refunds(other)).toHaveLength(1);
  });
});

describe('la ruta del repaso', () => {
  const body = (bookingId: string) => ({ bookingId, reason: 'BUSINESS_UNAVAILABLE' });

  it('10 a la vez dejan una sola', async () => {
    const id = await charged();
    const answers = await Promise.all(Array.from({ length: 10 }, () => t.refund(body(id))));
    expect(answers.map((r) => [r.status, r.body] as unknown)).toEqual(
      Array.from({ length: 10 }, () => [200, { status: 'REFUNDED' }]),
    );
    expect(await refunds(id)).toHaveLength(1);
  });

  it('sin cobro, 404; sin el token de reservas, no se entra', async () => {
    await t.refund(body(randomUUID())).expect(404);
    await t.internal().post('/internal/refunds').send(body(randomUUID())).expect(403);
    await t.public().post('/internal/refunds').send(body(randomUUID())).expect(404);
  });

  it('una devolución no se cambia ni se borra', async () => {
    const id = await charged();
    await t.refund(body(id)).expect(200);
    await expect(db.query('DELETE FROM pagos.devolucion WHERE reserva_id = $1', [id])).rejects.toMatchObject({
      code: '42501',
    });
    await expect(db.query('UPDATE pagos.devolucion SET monto = 0 WHERE reserva_id = $1', [id])).rejects.toMatchObject({
      code: '42501',
    });
  });
});
