// R4 T549 (FR-017, FR-020, FR-021, FR-031, SC-005): reservar a nombre de un negocio y quién ve esas reservas.
import { randomUUID } from 'node:crypto';
import type { BookingDetail, BookingList, CurrentBooking } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { day, publish, type App } from './booking-support.js';
import { appClient, startReservationsApp } from './reservations-app.js';
import { STUB_ADDRESS } from './stubs.js';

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
afterEach(() => {
  t.catalog.down = false;
  t.identity.down = false;
  t.organizations.down = false;
});

const code = (res: { body: unknown }) => (res.body as { code?: string }).code;
const APPROVE = () => ({ attemptId: randomUUID(), acceptedRules: true, simulate: 'APPROVE' });

/** Un negocio que reserva: quien administra, dos miembros autorizados y uno sin permiso, con su nombre público. */
function renter({ verified = true, named = true } = {}) {
  const companyId = randomUUID();
  const join = (name: string, role: 'ADMINISTRATOR' | 'MEMBER', canBook = false) => {
    const person = t.person();
    t.identity.names.set(person.userId, name);
    t.organizations.members.set(`${companyId}:${person.userId}`, { role, verified, canBook });
    return person;
  };
  const admin = join('Ana Inventada', 'ADMINISTRATOR');
  const buyer = join('Beto Inventado', 'MEMBER', true);
  const other = join('Carla Inventada', 'MEMBER', true);
  const plain = join('Dino Inventado', 'MEMBER');
  if (named) t.catalog.names.set(companyId, `Negocio ${companyId.slice(0, 8)}`);
  const leave = (userId: string) => t.organizations.members.delete(`${companyId}:${userId}`);
  const revoke = (userId: string) =>
    t.organizations.members.set(`${companyId}:${userId}`, { role: 'MEMBER', verified, canBook: false });
  return { companyId, name: `Negocio ${companyId.slice(0, 8)}`, admin, buyer, other, plain, leave, revoke };
}

type Person = ReturnType<App['person']>;
const on = (companyId: string) => ({ onBehalfOfCompanyId: companyId });
const list = async (person: Person, query = '') => ((await person.mine(query).expect(200)).body as BookingList).items;
const ids = async (person: Person, query = '') => (await list(person, query)).map((b) => b.id);
const detail = async (person: Person, id: string) => (await person.detail(id).expect(200)).body as BookingDetail;
const saved = async (id: string) =>
  (
    await db.query<{ estado: string; empresa: string | null; usuario: string }>(
      'SELECT estado, empresa_solicitante_id AS empresa, usuario_id AS usuario FROM reservas.reserva WHERE id = $1',
      [id],
    )
  ).rows[0];

async function made(company = renter(), who: 'admin' | 'buyer' = 'buyer', days = 10) {
  const p = await publish(t, db);
  const person = company[who];
  const body = p.request(day(days), '13:00', '15:00', 1, on(company.companyId));
  await person.book(body).expect(201);
  return { company, p, person, id: body.id, body };
}

describe('quién puede reservar a nombre del negocio (FR-020)', () => {
  it('quien administra y un miembro autorizado; la reserva lo guarda y dice el nombre público', async () => {
    for (const who of ['admin', 'buyer'] as const) {
      const { company, person, id } = await made(renter(), who);
      expect(await saved(id)).toEqual({ estado: 'HELD', empresa: company.companyId, usuario: person.userId });
      const found = await detail(person, id);
      expect(found).toMatchObject({ onBehalfOfCompanyId: company.companyId, onBehalfOf: company.name });
      expect(found).not.toHaveProperty('byOther');
    }
  });

  it('sin autorización, o sin ser del negocio, se rechaza y no se guarda nada', async () => {
    const company = renter();
    const p = await publish(t, db);
    const request = () => p.request(day(10), '13:00', '15:00', 1, on(company.companyId));
    for (const person of [company.plain, t.person()]) {
      const body = request();
      const res = await person.book(body).expect(403);
      expect(code(res)).toBe('NOT_AUTHORIZED_FOR_COMPANY');
      expect(await saved(body.id)).toBeUndefined();
    }
    // A su nombre sí puede.
    await company.plain.book(p.request(day(10), '13:00', '15:00')).expect(201);
  });

  it('pendiente sí; suspendido no, ni quien administra', async () => {
    await made(renter({ verified: false }));
    const company = renter();
    t.organizations.suspended.add(company.companyId);
    const p = await publish(t, db);
    for (const person of [company.admin, company.buyer]) {
      const res = await person.book(p.request(day(10), '13:00', '15:00', 1, on(company.companyId))).expect(403);
      expect(code(res)).toBe('COMPANY_SUSPENDED');
    }
  });

  it('quien es del negocio que ofrece no, ni a su nombre ni por otro (FR-021)', async () => {
    const company = renter();
    const p = await publish(t, db);
    t.organizations.members.set(`${p.offer.companyId}:${company.admin.userId}`, { role: 'MEMBER', verified: true });
    for (const extra of [{}, on(company.companyId), on(p.offer.companyId)]) {
      const res = await company.admin.book(p.request(day(10), '13:00', '15:00', 1, extra)).expect(403);
      expect(code(res)).toBe('OWN_COMPANY');
    }
  });

  it('sin nombre público no se guarda hasta ponerlo', async () => {
    const company = renter({ named: false });
    const p = await publish(t, db);
    const body = p.request(day(10), '13:00', '15:00', 1, on(company.companyId));
    const res = await company.admin.book(body).expect(422);
    expect(code(res)).toBe('PUBLIC_NAME_REQUIRED');
    expect(await saved(body.id)).toBeUndefined();
    t.catalog.names.set(company.companyId, 'Recién Puesto');
    await company.admin.book(body).expect(201);
  });

  it('el mismo envío a nombre de otro es otra cosa: no devuelve la guardada', async () => {
    const { company, person, body } = await made();
    const { onBehalfOfCompanyId: _, ...personal } = body as typeof body & { onBehalfOfCompanyId: string };
    expect(code(await person.book(personal).expect(409))).toBe('BOOKING_MISMATCH');
    // Con otro envío y a nombre propio se guarda una nueva y la del negocio se suelta.
    const mine = { ...personal, id: randomUUID() };
    await person.book(mine).expect(201);
    expect((await saved(mine.id))!.empresa).toBeNull();
    expect(company.companyId).toBeDefined();
  });
});

describe('al quitar el permiso o salir', () => {
  it('no puede hacer otra; las confirmadas siguen y las ve', async () => {
    const { company, p, person, id } = await made();
    await person.pay(id, APPROVE()).expect(200);
    company.revoke(person.userId);
    const res = await person.book(p.request(day(11), '13:00', '15:00', 1, on(company.companyId))).expect(403);
    expect(code(res)).toBe('NOT_AUTHORIZED_FOR_COMPANY');
    expect((await detail(person, id)).status).toBe('CONFIRMED');
    expect((await saved(id))!.estado).toBe('CONFIRMED');
  });

  it('lo guardado sin pagar ya no se puede pagar, ni con el negocio suspendido', async () => {
    const taken = await made();
    taken.company.revoke(taken.person.userId);
    expect(code(await taken.person.pay(taken.id, APPROVE()).expect(403))).toBe('NOT_AUTHORIZED_FOR_COMPANY');
    const stopped = await made();
    t.organizations.suspended.add(stopped.company.companyId);
    expect(code(await stopped.person.pay(stopped.id, APPROVE()).expect(403))).toBe('COMPANY_SUSPENDED');
    for (const id of [taken.id, stopped.id]) {
      expect((await saved(id))!.estado).toBe('HELD');
      expect(t.finance.approved(id)).toEqual([]);
    }
  });

  it('quien sale deja de verlas en la siguiente petición; quien administra las sigue viendo (SC-005)', async () => {
    const { company, person, id, body } = await made();
    await person.pay(id, APPROVE()).expect(200);
    const held = await made(company, 'buyer', 12);
    company.leave(person.userId);
    expect(await ids(person)).toEqual([]);
    expect(await ids(person, '?when=past')).toEqual([]);
    expect(((await person.current().expect(200)).body as CurrentBooking).booking).toBeNull();
    for (const bookingId of [id, held.id]) {
      await person.detail(bookingId).expect(404);
      await person.pay(bookingId, APPROVE()).expect(404);
    }
    await person.book(body).expect(404);
    await person.mine(`?companyId=${company.companyId}`).expect(404);
    expect((await ids(company.admin)).sort()).toEqual([id, held.id].sort());
  });
});

describe('quién ve las reservas del negocio (FR-017, FR-031, SC-005)', () => {
  it('quien administra ve las de todos, con quién la hizo y la dirección; no puede pagarlas', async () => {
    const { company, id } = await made();
    const held = await detail(company.admin, id);
    expect(held).toMatchObject({ status: 'HELD', byOther: true, bookedBy: 'Beto Inventado', onBehalfOf: company.name });
    await company.admin.pay(id, APPROVE()).expect(404);
    // Lo guardado por otra persona no es «mi horario guardado».
    expect(((await company.admin.current().expect(200)).body as CurrentBooking).booking).toBeNull();
    await company.buyer.pay(id, APPROVE()).expect(200);
    expect(await detail(company.admin, id)).toMatchObject({ status: 'CONFIRMED', address: STUB_ADDRESS });
    expect(t.organizations.addressAsks.at(-1)).toMatchObject({ userId: company.admin.userId, bookingId: id });
    const [row] = await list(company.admin);
    expect(row).toMatchObject({ id, byOther: true, bookedBy: 'Beto Inventado' });
  });

  it('un miembro ve solo las que hizo; alguien ajeno, ninguna', async () => {
    const { company, id } = await made();
    const second = await made(company, 'admin', 12);
    await company.buyer.book((await publish(t, db)).request(day(13), '09:00', '10:00')).expect(201);
    expect(await ids(company.other)).toEqual([]);
    expect(await ids(company.plain, `?companyId=${company.companyId}`)).toEqual([]);
    await company.other.detail(id).expect(404);
    await company.buyer.detail(second.id).expect(404);
    await t.person().detail(id).expect(404);
    await t.person().mine(`?companyId=${company.companyId}`).expect(404);
  });

  it('el filtro por negocio deja fuera lo personal y lo de otros negocios, y el cursor es de su lista', async () => {
    const { company, id } = await made();
    const personal = (await publish(t, db)).request(day(13), '09:00', '10:00');
    await company.admin.book(personal).expect(201);
    expect(await ids(company.admin)).toEqual([id, personal.id]);
    expect(await ids(company.admin, `?companyId=${company.companyId}`)).toEqual([id]);
    await company.admin.mine('?companyId=no').expect(400);
  });

  it('si organizaciones no responde, sale lo personal y dice que faltan las del negocio', async () => {
    const { company, id } = await made();
    const personal = (await publish(t, db)).request(day(13), '09:00', '10:00');
    await company.admin.book(personal).expect(201);
    t.organizations.down = true;
    const partial = (await company.admin.mine().expect(200)).body as BookingList;
    expect(partial).toMatchObject({ businessUnavailable: true });
    expect(partial.items.map((b) => b.id)).toEqual([personal.id]);
    await company.admin.mine(`?companyId=${company.companyId}`).expect(503);
    t.organizations.down = false;
    const all = (await company.admin.mine().expect(200)).body as BookingList;
    expect(all).not.toHaveProperty('businessUnavailable');
    expect(all.items.map((b) => b.id)).toEqual([id, personal.id]);
  });

  it('si el catálogo o identidad no responden, la lista sale igual, sin nombres', async () => {
    const { company, id } = await made();
    t.catalog.down = true;
    t.identity.names.clear();
    const [row] = await list(company.admin);
    expect(row).toMatchObject({ id, byOther: true, onBehalfOfCompanyId: company.companyId });
    expect(row).not.toHaveProperty('onBehalfOf');
    expect(row).not.toHaveProperty('bookedBy');
  });
});
