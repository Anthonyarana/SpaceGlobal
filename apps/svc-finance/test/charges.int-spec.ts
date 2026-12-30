// R4 T539 (FR-013, SC-002): un solo cobro aprobado por reserva aun a la vez; repetir un intento devuelve su resultado;
// tras un rechazo vale otro; cerrar devuelve aprobado o deja cerrado, y un cobro que llega después se rechaza; solo
// reservas puede llamar.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { connectAs, startFinanceApp } from './support.js';

let t: Awaited<ReturnType<typeof startFinanceApp>>;
let db: pg.Client;

beforeAll(async () => {
  t = await startFinanceApp();
  const connected = await connectAs(inject('db').app, 'sg_finance');
  if (!connected.ok) throw new Error(connected.code);
  db = connected.client;
});
afterAll(async () => {
  await db.end();
  await t.stop();
});

const order = (bookingId: string, simulate: 'APPROVE' | 'REJECT' = 'APPROVE', attemptId: string = randomUUID()) => ({
  attemptId,
  bookingId,
  amount: '25.50',
  currency: 'USD',
  country: 'EC',
  timeZone: 'America/Guayaquil',
  simulate,
});
const rows = async (bookingId: string) =>
  (
    await db.query<{ estado: string; monto: string | null }>(
      'SELECT estado, monto FROM pagos.pago WHERE reserva_id = $1 ORDER BY creado_en, estado',
      [bookingId],
    )
  ).rows;
const approved = async (bookingId: string) => (await rows(bookingId)).filter((r) => r.estado === 'APPROVED');

describe('un solo cobro aprobado', () => {
  it('10 intentos a la vez dejan un cobro, con el monto que mandó reservas', async () => {
    const bookingId = randomUUID();
    const answers = await Promise.all(Array.from({ length: 10 }, () => t.charge(order(bookingId))));
    expect(answers.map((r) => [r.status, r.body] as unknown)).toEqual(
      Array.from({ length: 10 }, () => [200, { status: 'APPROVED' }]),
    );
    expect(await rows(bookingId)).toEqual([{ estado: 'APPROVED', monto: '25.50' }]);
  });

  it('el mismo intento 10 veces a la vez, también uno solo', async () => {
    const bookingId = randomUUID();
    const body = order(bookingId);
    const answers = await Promise.all(Array.from({ length: 10 }, () => t.charge(body)));
    expect(new Set(answers.map((r) => `${r.status}`))).toEqual(new Set(['200']));
    expect(await approved(bookingId)).toHaveLength(1);
  });

  it('repetir un intento devuelve su resultado, aunque ahora se pida otra cosa', async () => {
    const bookingId = randomUUID();
    const first = order(bookingId, 'REJECT');
    expect((await t.charge(first)).body).toEqual({ status: 'REJECTED', rejections: 1 });
    expect((await t.charge({ ...first, simulate: 'APPROVE' })).body).toEqual({ status: 'REJECTED', rejections: 1 });
    expect(await approved(bookingId)).toHaveLength(0);
  });

  it('tras un rechazo, otro intento vale; después todo responde que está cobrado', async () => {
    const bookingId = randomUUID();
    await t.charge(order(bookingId, 'REJECT'));
    expect((await t.charge(order(bookingId))).body).toEqual({ status: 'APPROVED' });
    expect((await t.charge(order(bookingId, 'REJECT'))).body).toEqual({ status: 'APPROVED' });
    expect(await approved(bookingId)).toHaveLength(1);
  });

  // R4 fase 10: reservas necesita saber cuántos van para cortar en 10. Repetir un intento no suma.
  it('cada rechazo dice cuántos lleva la reserva, y repetir uno no suma', async () => {
    const bookingId = randomUUID();
    const first = order(bookingId, 'REJECT');
    expect((await t.charge(first)).body).toEqual({ status: 'REJECTED', rejections: 1 });
    expect((await t.charge(order(bookingId, 'REJECT'))).body).toEqual({ status: 'REJECTED', rejections: 2 });
    expect((await t.charge(first)).body).toEqual({ status: 'REJECTED', rejections: 2 });
  });

  it('el mismo id de intento en otra reserva no le presta su resultado', async () => {
    const attemptId = randomUUID();
    await t.charge(order(randomUUID(), 'APPROVE', attemptId));
    const other = randomUUID();
    expect((await t.charge(order(other, 'REJECT', attemptId))).body).toEqual({ status: 'REJECTED', rejections: 1 });
  });

  it('la base no admite dos aprobados ni cambiar o borrar un cobro', async () => {
    const bookingId = randomUUID();
    await t.charge(order(bookingId));
    await expect(
      db.query(
        `INSERT INTO pagos.pago (reserva_id, intento_id, estado, monto, moneda, pais, zona_horaria)
         VALUES ($1, $2, 'APPROVED', 1, 'USD', 'EC', 'America/Guayaquil')`,
        [bookingId, randomUUID()],
      ),
    ).rejects.toMatchObject({ code: '23505' });
    await expect(db.query('UPDATE pagos.pago SET monto = 0')).rejects.toMatchObject({ code: '42501' });
    await expect(db.query('DELETE FROM pagos.pago')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('cerrar antes de soltar', () => {
  it('sin cobro queda cerrada y el que llega después se rechaza; repetir no cambia nada', async () => {
    const bookingId = randomUUID();
    await t.charge(order(bookingId, 'REJECT'));
    for (let i = 0; i < 2; i += 1) expect((await t.close(bookingId)).body).toEqual({ status: 'CLOSED' });
    const late = await t.charge(order(bookingId));
    expect([late.status, late.body]).toEqual([409, expect.objectContaining({ code: 'CLOSED' })]);
    expect(await approved(bookingId)).toHaveLength(0);
  });

  it('ya cobrada, cerrar responde aprobado y el cobro queda', async () => {
    const bookingId = randomUUID();
    await t.charge(order(bookingId));
    expect((await t.close(bookingId)).body).toEqual({ status: 'APPROVED' });
    expect(await approved(bookingId)).toHaveLength(1);
  });

  it('cobro y cierre a la vez: gana uno y los dos cuentan lo mismo', async () => {
    for (let round = 0; round < 20; round += 1) {
      const bookingId = randomUUID();
      const [charged, closed] = await Promise.all([t.charge(order(bookingId)), t.close(bookingId)]);
      const state = (closed.body as { status: string }).status;
      if (state === 'APPROVED') expect(charged.body).toEqual({ status: 'APPROVED' });
      else expect([state, charged.status]).toEqual(['CLOSED', 409]);
      expect(await approved(bookingId)).toHaveLength(state === 'APPROVED' ? 1 : 0);
    }
  });
});

describe('comprobar y quién puede llamar', () => {
  it('cuenta cómo quedó, y 404 si no hubo cobro', async () => {
    const bookingId = randomUUID();
    expect((await t.state(bookingId)).status).toBe(404);
    await t.charge(order(bookingId, 'REJECT'));
    expect((await t.state(bookingId)).body).toEqual({ status: 'REJECTED' });
    await t.charge(order(bookingId));
    expect((await t.state(bookingId)).body).toEqual({ status: 'APPROVED' });
  });

  it('sin el token de reservas, 403; por el puerto público, 404', async () => {
    const body = order(randomUUID());
    for (const header of ['', 'Bearer otro-token-cualquiera-0123456789-0123456789']) {
      expect((await t.internal().post('/internal/charges').set('Authorization', header).send(body)).status).toBe(403);
      expect((await t.internal().get(`/internal/charges/${body.bookingId}`).set('Authorization', header)).status).toBe(403);
      expect(
        (await t.internal().post(`/internal/charges/${body.bookingId}/close`).set('Authorization', header)).status,
      ).toBe(403);
    }
    expect((await t.public().post('/internal/charges').send(body)).status).toBe(404);
    expect((await t.public().get('/health')).body).toEqual({ status: 'ok' });
    expect(await rows(body.bookingId)).toEqual([]);
  });

  it('no acepta datos de pago ni nada de más', async () => {
    const extra = await t.charge({ ...order(randomUUID()), cardNumber: '4111111111111111' });
    expect(extra.status).toBe(400);
    expect((await t.charge({ ...order(randomUUID()), amount: '-1.00' })).status).toBe(400);
    expect((await t.close('no-es-un-id')).status).toBe(404);
  });
});
