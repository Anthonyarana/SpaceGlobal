// R4 T508 y T509: el descuento en la oferta, la cuadrícula y el total (FR-002 a FR-006, FR-022). Reservas es falso aquí:
// lo que ella calcula se prueba en svc-reservations.
import { randomUUID } from 'node:crypto';
import { type BookableOffer, placeIds, type PublicAvailability, type PublicOffer, type Quote } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RESERVATIONS_TOKEN, startCatalogApp } from './catalog-app.js';
import { type App, offerOf, seller, sql } from './offers-app.js';

let t: App;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());

// 2027-03-01 es lunes. El horario de prueba es de 08:00 a 18:00, todos los días.
const DATE = '2027-03-01';
const at = (time: string) => `${DATE}T${time}`;
const TEN = { price: { amount: '10.00', currency: 'USD' }, minimumHours: 1 };
const DISCOUNT = { percent: 30, days: [1], start: '14:00', durationMinutes: 120 };

const availability = (offerId: string, query = `date=${DATE}`) =>
  t.anonymous().get(`/public/offers/${offerId}/availability?${query}`);
const quote = (offerId: string, from: string, to: string, extra = '') =>
  t.anonymous().get(`/public/offers/${offerId}/quote?from=${from}&to=${to}${extra}`);
const grid = async (offerId: string, query?: string) =>
  (await availability(offerId, query).expect(200)).body as PublicAvailability;
const total = async (offerId: string, from: string, to: string, extra = '') =>
  (await quote(offerId, from, to, extra).expect(200)).body as Quote;
const stateAt = (found: PublicAvailability, start: string) => found.slots.find((s) => s.start === start)?.state;

describe('descuento de la oferta', () => {
  it('se guarda, se lee, cambia y se quita', async () => {
    const s = await seller(t);
    const room = await s.register();
    const saved = offerOf(await s.save(room, { ...TEN, discount: { ...DISCOUNT, days: [3, 1] } }).expect(200));
    expect(saved).toMatchObject({ discount: { ...DISCOUNT, days: [1, 3] }, version: 1 });
    // Repetir lo mismo no sube la versión.
    expect(offerOf(await s.save(room, { ...TEN, discount: { ...DISCOUNT, days: [1, 3] } }).expect(200)).version).toBe(1);
    expect(offerOf(await s.save(room, { ...TEN, discount: { ...DISCOUNT, percent: 50 } }, 1).expect(200)).version).toBe(2);
    await s.save(room, { ...TEN, discount: { ...DISCOUNT, percent: 5 } }, 1).expect(409);
    const removed = offerOf(await s.save(room, { ...TEN, discount: null }, 2).expect(200));
    expect(removed).not.toHaveProperty('discount');
    const rows = await sql(
      'SELECT descuento_porcentaje, descuento_dias, descuento_inicio, descuento_duracion FROM catalogo.oferta_recurso WHERE id = $1',
      [removed.id],
    );
    expect(rows).toEqual([{ descuento_porcentaje: null, descuento_dias: [], descuento_inicio: null, descuento_duracion: null }]);
  });

  it('3 % y 60 % se rechazan; solo una administradora de un negocio verificado lo pone', async () => {
    const s = await seller(t);
    const room = await s.register();
    for (const percent of [3, 60]) await s.save(room, { ...TEN, discount: { ...DISCOUNT, percent } }).expect(400);
    await s.member.send('put', room.offer, { title: 'Sala', ...TEN, cancellation: 'FLEXIBLE', discount: DISCOUNT, version: 0 }).expect(403);
  });
});

describe('GET /public/offers/{offerId}/availability', () => {
  it('cada media hora de atención: libre, con descuento u ocupada, del día pedido y del siguiente', async () => {
    const s = await seller(t);
    const room = await s.published({}, { ...TEN, discount: DISCOUNT });
    t.reservations.reasons.set(`${room.id}:${at('09:00')}`, 'BLOCKED');
    t.reservations.reasons.set(`${room.id}:${at('14:30')}`, 'TOO_SOON');
    const res = await availability(room.offerId).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const found = res.body as PublicAvailability;
    expect(found).toMatchObject({ timeZone: 'America/Guayaquil', minimumHours: 1 });
    expect(found.slots).toHaveLength(40);
    expect(stateAt(found, at('08:00'))).toBe('FREE');
    expect(stateAt(found, at('09:00'))).toBe('TAKEN');
    expect(stateAt(found, at('14:00'))).toBe('OFF_PEAK');
    expect(stateAt(found, at('14:30'))).toBe('TAKEN');
    expect(stateAt(found, at('16:00'))).toBe('FREE');
    // El martes no tiene descuento.
    expect(stateAt(found, '2027-03-02T14:00')).toBe('FREE');
    expect(stateAt(found, at('07:30'))).toBeUndefined();
  });

  it('por cantidad: descuenta las unidades bloqueadas de las que se ofrecen', async () => {
    const s = await seller(t);
    const chairs = await s.published({ kind: 'FURNITURE', quantity: 5 }, TEN);
    const units = await sql<{ id: string }>('SELECT id FROM catalogo.unidad_inventario WHERE recurso_id = $1', [chairs.id]);
    t.reservations.busy.set(chairs.id, [{ from: at('10:00'), to: at('11:00'), unitIds: units.slice(0, 3).map((u) => u.id) }]);
    expect(stateAt(await grid(chairs.offerId, `date=${DATE}&quantity=2`), at('10:00'))).toBe('FREE');
    const three = await grid(chairs.offerId, `date=${DATE}&quantity=3`);
    expect(stateAt(three, at('10:30'))).toBe('TAKEN');
    expect(stateAt(three, at('11:00'))).toBe('FREE');
    expect(await total(chairs.offerId, at('10:00'), at('11:00'), '&quantity=3')).toMatchObject({ available: false, reason: 'TAKEN', total: '30.00' });
    expect(await total(chairs.offerId, at('12:00'), at('13:00'), '&quantity=6')).toMatchObject({ available: false, reason: 'QUANTITY' });
    expect(await total(chairs.offerId, at('12:00'), at('13:00'), '&quantity=5')).toMatchObject({ available: true, total: '50.00' });
  });

  it('las mismas unidades de principio a fin: no vale una libre la primera hora y otra la segunda', async () => {
    const s = await seller(t);
    const chairs = await s.published({ kind: 'FURNITURE', quantity: 2 }, TEN);
    const [a, b] = await sql<{ id: string }>('SELECT id FROM catalogo.unidad_inventario WHERE recurso_id = $1', [chairs.id]);
    t.reservations.busy.set(chairs.id, [
      { from: at('10:00'), to: at('11:00'), unitIds: [a!.id] },
      { from: at('11:00'), to: at('12:00'), unitIds: [b!.id] },
    ]);
    // Cada media hora tiene una libre, pero ninguna silla está libre las dos horas.
    const found = await grid(chairs.offerId);
    expect([stateAt(found, at('10:30')), stateAt(found, at('11:00'))]).toEqual(['FREE', 'FREE']);
    expect(await total(chairs.offerId, at('10:00'), at('12:00'))).toMatchObject({ available: false, reason: 'TAKEN' });
    expect((await total(chairs.offerId, at('10:00'), at('11:00'))).available).toBe(true);
    expect((await total(chairs.offerId, at('11:00'), at('12:30'))).available).toBe(true);
  });

  it('pide la fecha; una oferta sin publicar, en pausa o de un negocio suspendido responde 404', async () => {
    const s = await seller(t);
    const room = await s.published({}, TEN);
    for (const bad of ['', 'date=2027-02-30', 'date=hoy', `date=${DATE}&quantity=0`, `date=${DATE}&x=1`]) {
      await availability(room.offerId, bad).expect(400);
    }
    const draft = offerOf(await s.save(await s.register(), TEN).expect(200));
    for (const id of [draft.id, randomUUID(), 'no-es-un-id']) {
      await availability(id).expect(404);
      await quote(id, at('10:00'), at('11:00')).expect(404);
    }
    await s.pause(room).expect(200);
    await availability(room.offerId).expect(404);
    const other = await seller(t);
    const hidden = await other.published({}, TEN);
    t.organizations.verify(other.companyId, false);
    await availability(hidden.offerId).expect(404);
    await quote(hidden.offerId, at('10:00'), at('11:00')).expect(404);
  });

  it('si reservas no responde, 503 y no inventa horas libres', async () => {
    const s = await seller(t);
    const room = await s.published({}, TEN);
    t.reservations.down = true;
    await availability(room.offerId).expect(503);
    await quote(room.offerId, at('10:00'), at('11:00')).expect(503);
    t.reservations.down = false;
  });
});

describe('GET /public/offers/{offerId}/quote', () => {
  it('sala de $10, 30 % de 14 a 16, de 13 a 15: $17 con su desglose', async () => {
    const s = await seller(t);
    const room = await s.published({}, { ...TEN, discount: DISCOUNT });
    expect(await total(room.offerId, at('13:00'), at('15:00'))).toEqual({
      total: '17.00',
      currency: 'USD',
      breakdown: [
        { hours: 1, discountPercent: 0, amount: '10.00' },
        { hours: 1, discountPercent: 30, amount: '7.00' },
      ],
      available: true,
    });
    const offer = (await t.anonymous().get(`/public/offers/${room.offerId}`).expect(200)).body as PublicOffer;
    expect(offer.discount).toEqual(DISCOUNT);
  });

  it('dice qué regla no se cumple', async () => {
    const s = await seller(t);
    const room = await s.published({}, { ...TEN, minimumHours: 2 });
    const reason = async (from: string, to: string, extra = '') => (await total(room.offerId, from, to, extra)).reason;
    expect(await reason(at('10:00'), at('11:00'))).toBe('MINIMUM_HOURS');
    expect(await reason(at('00:00'), '2027-03-02T00:30')).toBe('MAXIMUM_HOURS');
    expect(await reason(at('17:00'), at('19:00'))).toBe('CLOSED');
    expect(await reason(at('10:00'), at('12:00'), '&quantity=13')).toBe('QUANTITY');
    for (const [slot, expected] of [['TOO_SOON', 'TOO_SOON'], ['TOO_FAR', 'TOO_FAR'], ['BLOCKED', 'TAKEN']] as const) {
      t.reservations.reasons.set(`${room.id}:${at('10:00')}`, slot);
      expect(await reason(at('10:00'), at('12:00'))).toBe(expected);
    }
    t.reservations.reasons.clear();
    expect((await total(room.offerId, at('10:00'), at('12:00'))).available).toBe(true);
  });

  it('un periodo mal escrito responde 400', async () => {
    const s = await seller(t);
    const room = await s.published({}, TEN);
    for (const [from, to] of [
      [at('10:00'), at('10:00')],
      [at('11:00'), at('10:00')],
      [at('10:15'), at('11:00')],
      [at('10:00'), '2027-03-09T10:00'],
    ] as const) {
      await quote(room.offerId, from, to).expect(400);
    }
    await t.anonymous().get(`/public/offers/${room.offerId}/quote?from=${at('10:00')}`).expect(400);
  });
});

// R4 T523: lo que reservas pide antes de guardar un horario.
describe('POST /internal/offers/bookable', () => {
  const ask = (offerId: string, token = RESERVATIONS_TOKEN) =>
    t.internal().post('/internal/offers/bookable').set('Authorization', `Bearer ${token}`).send({ offerId });

  it('da lo que vale ahora, con el único lugar de un espacio', async () => {
    const s = await seller(t);
    const room = await s.published({}, { ...TEN, discount: DISCOUNT, conditions: 'Sin comida.' });
    const found = (await ask(room.offerId).expect(200)).body as BookableOffer;
    expect(found).toMatchObject({
      offerId: room.offerId,
      resourceId: room.id,
      price: '10.00',
      discount: DISCOUNT,
      minimumHours: 1,
      cancellation: 'FLEXIBLE',
      conditions: 'Sin comida.',
      isSpace: true,
      unitIds: placeIds(room.id, 1),
      country: 'EC',
    });
  });

  it('pide el token de reservas, y lo que no se ve no existe', async () => {
    const s = await seller(t);
    const room = await s.published({}, TEN);
    await ask(room.offerId, 'otro').expect(403);
    await ask(randomUUID()).expect(404);
    await sql("UPDATE catalogo.oferta_recurso SET estado = 'PAUSED' WHERE id = $1", [room.offerId]);
    await ask(room.offerId).expect(404);
  });
});
