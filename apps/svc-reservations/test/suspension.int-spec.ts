// R4 T557 (FR-012, FR-025, FR-026): el aviso de que un negocio fue suspendido, contra PostgreSQL y Redis reales.
// Organizaciones es un servidor falso: sus pruebas comprueban lo que publica y lo que guarda.
import { randomUUID } from 'node:crypto';
import {
  type Booking,
  COMPANY_SUSPENDED,
  type CompanySuspended,
  ORGANIZATIONS_STREAM,
} from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { SuspensionsService } from '../src/suspensions/suspensions.service.js';
import { day, history, publish, type App } from './booking-support.js';
import { startRedis } from './redis.js';
import { appClient, ORGANIZATIONS_TOKEN, startReservationsApp } from './reservations-app.js';
import { connectAs } from './support.js';

let redis: Awaited<ReturnType<typeof startRedis>>;
let t: App;
let db: pg.Client;
/** Solo para mover fechas al pasado: el servicio no puede. */
let owner: pg.Client;

const start = () => startReservationsApp({ events: { url: redis.url, password: redis.password } });

beforeAll(async () => {
  redis = await startRedis();
  t = await start();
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
});

const booking = (res: { body: unknown }) => res.body as Booking;
const code = (res: { body: unknown }) => (res.body as { code: string }).code;
const pay = () => ({ attemptId: randomUUID(), acceptedRules: true, simulate: 'APPROVE' });

const notice = (companyId: string, occurredAt = new Date()): CompanySuspended => ({
  eventId: randomUUID(),
  type: COMPANY_SUSPENDED,
  version: 1,
  occurredAt: occurredAt.toISOString(),
  data: { companyId },
});
const send = (event: object | string) =>
  redis.direct.xadd(ORGANIZATIONS_STREAM, '*', 'event', typeof event === 'string' ? event : JSON.stringify(event));
/** Como lo guarda organizaciones, para el repaso. */
const keep = ({ eventId, data, occurredAt }: CompanySuspended) =>
  t.organizations.suspensions.push({ eventId, companyId: data.companyId, occurredAt });

const processed = async (eventId: string) =>
  (await db.query('SELECT 1 FROM reservas.evento_procesado WHERE evento_id = $1', [eventId])).rowCount === 1;
const until = (check: () => Promise<boolean>) =>
  vi.waitFor(async () => expect(await check()).toBe(true), { timeout: 15_000, interval: 50 });
const deliver = async (event: CompanySuspended) => {
  await send(event);
  await until(() => processed(event.eventId));
};

const status = async (id: string) =>
  (await db.query<{ estado: string }>('SELECT estado FROM reservas.reserva WHERE id = $1', [id])).rows[0]!.estado;
const refunds = async (id: string) =>
  (
    await db.query<{ tipo: string; datos: { reason: string } }>(
      'SELECT tipo, datos FROM reservas.evento_outbox WHERE reserva_id = $1',
      [id],
    )
  ).rows;
const occupied = async (id: string) =>
  (await db.query('SELECT 1 FROM reservas.asignacion_recurso WHERE reserva_id = $1 AND activa', [id])).rowCount;

type Published = Awaited<ReturnType<typeof publish>>;
/** Alguien guarda dos horas en esa oferta. */
async function held(p: Published, days = 10) {
  const person = t.person();
  const body = p.request(day(days), '13:00', '15:00');
  await person.book(body).expect(201);
  return { person, id: body.id };
}
/** Y, si se pide, la paga. */
async function confirmed(p: Published, days = 10) {
  const found = await held(p, days);
  await found.person.pay(found.id, pay()).expect(200);
  return found;
}
/** Como si hubiera empezado hace `minutes` minutos. */
const startedAgo = (id: string, minutes: number, lasts = 120) =>
  owner.query(
    `UPDATE reservas.reserva SET creada_en = clock_timestamp() - interval '1 day',
       inicio = clock_timestamp() - make_interval(mins => $2), fin = clock_timestamp() - make_interval(mins => $2 - $3)
     WHERE id = $1`,
    [id, minutes, lasts],
  );

describe('el aviso por Redis', () => {
  it('anula las que no empezaron, con su devolución anotada, y suelta las guardadas; lo demás sigue', async () => {
    const p = await publish(t, db);
    const other = await publish(t, db);
    const future = await confirmed(p, 10);
    const waiting = await held(p, 12);
    const started = await confirmed(p, 14);
    await startedAgo(started.id, 30);
    const foreign = await confirmed(other, 10);

    const event = notice(p.offer.companyId);
    await deliver(event);

    expect(await status(future.id)).toBe('ANNULLED');
    expect(await refunds(future.id)).toEqual([
      { tipo: 'booking.refund-due', datos: { bookingId: future.id, reason: 'BUSINESS_UNAVAILABLE' } },
    ]);
    expect(await history(db, future.id)).toEqual(['HELD', 'CONFIRMED', 'ANNULLED']);
    expect(await occupied(future.id)).toBe(0);
    // Sin pagar no hay nada que devolver.
    expect(await status(waiting.id)).toBe('EXPIRED');
    expect(await refunds(waiting.id)).toEqual([]);
    expect(await occupied(waiting.id)).toBe(0);
    // La que ya empezó y la de otro negocio no se tocan.
    expect(await status(started.id)).toBe('CONFIRMED');
    expect(await status(foreign.id)).toBe('CONFIRMED');
    const detail = await future.person.detail(future.id).expect(200);
    expect(detail.body).toMatchObject({ status: 'ANNULLED' });
    // Quién la anuló: no fue una persona.
    expect((detail.body as { history: Array<{ by: string }> }).history.at(-1)!.by).toBe('SYSTEM');
  });

  it('repetido no hace nada', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    const event = notice(p.offer.companyId);
    await deliver(event);
    await send(event);
    // Otro aviso después: cuando se anota, el repetido ya se leyó.
    await deliver(notice(randomUUID()));
    expect(await history(db, a.id)).toEqual(['HELD', 'CONFIRMED', 'ANNULLED']);
    expect(await refunds(a.id)).toHaveLength(1);
  });

  it('atrasado, tras reactivar, no toca las reservas hechas después', async () => {
    const p = await publish(t, db);
    const suspendedAt = new Date(Date.now() - 60_000);
    // Se reservó con el negocio ya reactivado; el aviso de la suspensión llega ahora.
    const later = await confirmed(p, 10);
    const waiting = await held(p, 12);
    await deliver(notice(p.offer.companyId, suspendedAt));
    expect(await status(later.id)).toBe('CONFIRMED');
    expect(await status(waiting.id)).toBe('HELD');
  });

  it('también anula la que, con reservas parada, empezó y terminó después de la suspensión', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    await startedAgo(a.id, 40, 30);
    await db.query(`UPDATE reservas.reserva SET estado = 'COMPLETED' WHERE id = $1`, [a.id]);
    await deliver(notice(p.offer.companyId, new Date(Date.now() - 3600_000)));
    expect(await status(a.id)).toBe('ANNULLED');
    expect(await refunds(a.id)).toHaveLength(1);
  });

  it('con Redis caído, al volver termina; y si Redis perdió todo, sigue escuchando', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    redis.down();
    const event = notice(p.offer.companyId);
    await send(event);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await processed(event.eventId)).toBe(false);
    redis.up();
    await until(async () => (await status(a.id)) === 'ANNULLED');

    await redis.direct.del(ORGANIZATIONS_STREAM);
    const q = await publish(t, db);
    const b = await confirmed(q);
    await deliver(notice(q.offer.companyId));
    expect(await status(b.id)).toBe('ANNULLED');
  });

  it('un mensaje que no se entiende no traba a los demás', async () => {
    await send('no es un aviso');
    await send({ type: 'otra.cosa' });
    await deliver(notice(randomUUID()));
    await until(async () => {
      const [pending] = (await redis.direct.xpending(ORGANIZATIONS_STREAM, 'svc-reservations')) as [number];
      return pending === 0;
    });
  });

  it('con reservas apagada, al volver lo lee y lo aplica', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    await t.close();
    const event = notice(p.offer.companyId);
    await send(event);
    t = await start();
    await until(() => processed(event.eventId));
    expect(await status(a.id)).toBe('ANNULLED');
  });
});

describe('el repaso, por si Redis pierde un aviso', () => {
  it('lo recupera aunque el negocio ya se reactivó, y si luego llega no se aplica dos veces', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    const event = notice(p.offer.companyId);
    keep(event);
    await t.app.get(SuspensionsService).review();
    expect(await status(a.id)).toBe('ANNULLED');
    await send(event);
    await deliver(notice(randomUUID()));
    expect(await history(db, a.id)).toEqual(['HELD', 'CONFIRMED', 'ANNULLED']);
    expect(await refunds(a.id)).toHaveLength(1);
  });

  it('recorre todas las partes', async () => {
    const p = await publish(t, db);
    const a = await confirmed(p);
    for (let i = 0; i < 150; i += 1) keep(notice(randomUUID()));
    const last = notice(p.offer.companyId);
    keep(last);
    await t.app.get(SuspensionsService).review();
    expect(await processed(last.eventId)).toBe(true);
    expect(await status(a.id)).toBe('ANNULLED');
  });
});

describe('desde la suspensión no se confirma', () => {
  it('lo que estaba guardado ya no se puede pagar, aunque el negocio se haya reactivado', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    await deliver(notice(p.offer.companyId));
    // El catálogo vuelve a darla por buena: el negocio se reactivó.
    const res = await a.person.pay(a.id, pay()).expect(409);
    expect(code(res)).toBe('EXPIRED');
    expect(await refunds(a.id)).toEqual([]);
  });

  it('con el pago en curso cuando llega el aviso: no se confirma y queda la devolución', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    t.finance.hooks.afterCharge = () => deliver(notice(p.offer.companyId));
    const res = await a.person.pay(a.id, pay()).expect(409);
    expect(code(res)).toBe('NOT_BOOKABLE');
    expect(await status(a.id)).toBe('EXPIRED');
    expect((await refunds(a.id)).map((r) => r.datos.reason)).toEqual(['BUSINESS_UNAVAILABLE']);
  });

  it('aunque el aviso no haya llegado: antes de confirmar se hace el repaso', async () => {
    const p = await publish(t, db);
    const a = await held(p);
    t.finance.hooks.afterCharge = () => {
      keep(notice(p.offer.companyId));
      return Promise.resolve();
    };
    const res = await a.person.pay(a.id, pay()).expect(409);
    expect(code(res)).toBe('NOT_BOOKABLE');
    expect((await refunds(a.id)).map((r) => r.datos.reason)).toEqual(['BUSINESS_UNAVAILABLE']);
  });
});

describe('la veda mientras organizaciones suspende', () => {
  const ask = (path: string, body: object, token = ORGANIZATIONS_TOKEN) =>
    t.internal().post(`/internal/changes/${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const suspend = (companyId: string) => ({ kind: 'SUSPEND', scope: { companyId } });

  it('nunca se rechaza, no deja guardar en ese negocio y se quita al terminar', async () => {
    const p = await publish(t, db);
    await confirmed(p);
    const first = await ask('prepare', suspend(p.offer.companyId)).expect(200);
    const second = await ask('prepare', suspend(p.offer.companyId)).expect(200);
    const person = t.person();
    const body = p.request(day(20), '13:00', '15:00');
    await person.book(body).expect(503);
    for (const res of [first, second]) {
      await ask('finish', { changeId: (res.body as { changeId: string }).changeId, applied: false }).expect(204);
    }
    expect(booking(await person.book(body).expect(201)).status).toBe('HELD');
  });

  it('solo la pide organizaciones', async () => {
    await ask('prepare', suspend(randomUUID()), 'token-del-catalogo-ante-reservas-0123456789').expect(403);
  });
});
