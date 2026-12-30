// R4 T553 (FR-031, FR-032, SC-005): reservas recibidas. Las ven solo quienes administran el negocio que ofrece, con el
// nombre y el correo de quien reservó, que se piden a identidad y no se guardan; el número de nuevas baja al abrirlas.
import { randomUUID } from 'node:crypto';
import type { ReceivedDetail, ReceivedList, ReceivedSummary } from '@spaceglobal/contracts';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { day, publish, type App } from './booking-support.js';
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
afterEach(() => {
  t.catalog.down = false;
  t.identity.namesDown = false;
  t.organizations.down = false;
});

const code = (res: { body: unknown }) => (res.body as { code?: string }).code;
const APPROVE = () => ({
  attemptId: randomUUID(),
  acceptedRules: true,
  simulate: 'APPROVE',
});

type Offer = Awaited<ReturnType<typeof publish>>;

/** Una persona inventada reserva `p` y, salvo que se pida lo contrario, paga. */
async function booked(p: Offer, { days = 10, pay = true, from = '13:00', to = '15:00', company = '' } = {}) {
  const person = t.person();
  const tag = person.userId.slice(0, 8);
  const name = `Persona Inventada ${tag}`;
  const email = `persona.${tag}@ejemplo.com`;
  t.identity.names.set(person.userId, name);
  t.identity.emails.set(person.userId, email);
  if (company)
    t.organizations.members.set(`${company}:${person.userId}`, {
      role: 'ADMINISTRATOR',
      verified: true,
    });
  const body = p.request(day(days), from, to, 1, company ? { onBehalfOfCompanyId: company } : {});
  await person.book(body).expect(201);
  if (pay) await person.pay(body.id, APPROVE()).expect(200);
  return { person, name, email, id: body.id };
}

type Person = ReturnType<App['person']>;
const list = async (who: Person, companyId: string, query = '') =>
  (await who.received(companyId, query).expect(200)).body as ReceivedList;
const count = async (who: Person, companyId: string) =>
  ((await who.receivedSummary(companyId).expect(200)).body as ReceivedSummary).new;
const open = async (who: Person, companyId: string, id: string) =>
  (await who.receivedDetail(companyId, id).expect(200)).body as ReceivedDetail;
const seen = async (id: string) =>
  (await db.query<{ vista_en: Date | null }>('SELECT vista_en FROM reservas.reserva WHERE id = $1', [id])).rows[0]!
    .vista_en;

describe('quién ve las reservas recibidas (FR-031)', () => {
  it('quien administra el que ofrece ve nombre y correo; del negocio por el que reservó, su nombre público', async () => {
    const p = await publish(t, db);
    const { companyId, admin } = p.business;
    const renter = randomUUID();
    t.catalog.names.set(renter, 'Eventos Inventados');
    const alone = await booked(p);
    const forBusiness = await booked(p, { days: 11, company: renter });
    const { items } = await list(admin, companyId);
    expect(items.map((b) => b.id)).toEqual([forBusiness.id, alone.id]);
    expect(items[1]).toMatchObject({
      bookedBy: alone.name,
      email: alone.email,
      status: 'CONFIRMED',
      isNew: true,
    });
    expect(items[1]).not.toHaveProperty('forBusiness');
    expect(items[0]).toMatchObject({
      bookedBy: forBusiness.name,
      forBusiness: true,
      onBehalfOf: 'Eventos Inventados',
    });
    // Ni ids de personas o negocios, ni nada que no haga falta.
    expect(JSON.stringify(items)).not.toContain(alone.person.userId);
    expect(JSON.stringify(items)).not.toContain(renter);
    expect(await open(admin, companyId, alone.id)).toMatchObject({
      bookedBy: alone.name,
      email: alone.email,
      total: '20.00',
      cancellation: 'FLEXIBLE',
      history: [{ status: 'HELD' }, { status: 'CONFIRMED' }],
    });
    // Nada de eso se guarda en reservas.
    const row = await db.query('SELECT to_jsonb(r) AS r FROM reservas.reserva r WHERE id = $1', [alone.id]);
    expect(JSON.stringify(row.rows)).not.toContain('ejemplo.com');
    expect(JSON.stringify(row.rows)).not.toContain('Inventada');
  });

  it('lo guardado sin pagar no le muestra nada al negocio', async () => {
    const p = await publish(t, db);
    const { companyId, admin } = p.business;
    const held = await booked(p, { pay: false });
    expect((await list(admin, companyId)).items).toEqual([]);
    expect(await count(admin, companyId)).toBe(0);
    await admin.receivedDetail(companyId, held.id).expect(404);
    expect(await seen(held.id)).toBeNull();
  });

  it('un miembro no las ve; un ajeno, ni siquiera sabe que el negocio existe', async () => {
    const p = await publish(t, db);
    const { companyId, member } = p.business;
    const { id, person } = await booked(p);
    for (const res of [
      await member.received(companyId),
      await member.receivedSummary(companyId),
      await member.receivedDetail(companyId, id),
    ]) {
      expect(res.status).toBe(403);
      expect(code(res)).toBe('FORBIDDEN_ROLE');
    }
    for (const stranger of [t.person(), person, t.business().admin]) {
      await stranger.received(companyId).expect(404);
      await stranger.receivedSummary(companyId).expect(404);
      await stranger.receivedDetail(companyId, id).expect(404);
    }
    await t.anonymous().get(`/companies/${companyId}/received`).expect(401);
    expect(await seen(id)).toBeNull();
  });

  it('la de otro negocio no se abre desde el mío', async () => {
    const mine = await publish(t, db);
    const theirs = await publish(t, db);
    const { id } = await booked(theirs);
    await mine.business.admin.receivedDetail(mine.business.companyId, id).expect(404);
    await mine.business.admin.receivedDetail(mine.business.companyId, 'no-es-un-id').expect(404);
    await mine.business.admin.received('no-es-un-id').expect(404);
    expect(await seen(id)).toBeNull();
  });
});

describe('las nuevas (FR-032)', () => {
  it('listar no las cambia; abrirla baja el número una sola vez, para todas las administradoras', async () => {
    const p = await publish(t, db);
    const { companyId, admin } = p.business;
    const first = await booked(p);
    const second = await booked(p, { days: 11 });
    expect(await count(admin, companyId)).toBe(2);
    await list(admin, companyId);
    expect(await count(admin, companyId)).toBe(2);
    expect((await open(admin, companyId, first.id)).isNew).toBe(false);
    const at = await seen(first.id);
    expect(at).not.toBeNull();
    await open(admin, companyId, first.id);
    expect(await seen(first.id)).toEqual(at);
    expect(await count(admin, companyId)).toBe(1);

    const other = t.person();
    t.organizations.members.set(`${companyId}:${other.userId}`, {
      role: 'ADMINISTRATOR',
      verified: true,
    });
    expect((await list(other, companyId)).items.map((b) => [b.id, b.isNew])).toEqual([
      [second.id, true],
      [first.id, false],
    ]);
  });

  it('20 por parte, sin repetir; un cursor mal escrito o de otro negocio se rechaza', async () => {
    const p = await publish(t, db);
    const { companyId, admin } = p.business;
    const ids: string[] = [];
    for (let i = 0; i < 21; i += 1) ids.push((await booked(p, { days: 10 + i })).id);
    const page = await list(admin, companyId);
    expect(page.items).toHaveLength(20);
    const rest = await list(admin, companyId, `?cursor=${page.nextCursor}`);
    expect([...page.items, ...rest.items].map((b) => b.id)).toEqual(ids.reverse());
    expect(rest.nextCursor).toBeUndefined();
    await admin.received(companyId, '?cursor=cualquiera').expect(400);
    const other = await publish(t, db);
    await other.business.admin.received(other.business.companyId, `?cursor=${page.nextCursor}`).expect(400);
  });
});

describe('cuando algo no responde', () => {
  it('sin identidad la lista sale sin nombres y abrirla no la da por vista', async () => {
    const p = await publish(t, db);
    const { companyId, admin } = p.business;
    const { id } = await booked(p);
    t.identity.namesDown = true;
    const { items } = await list(admin, companyId);
    expect(items[0]).toMatchObject({ id, isNew: true });
    expect(items[0]).not.toHaveProperty('bookedBy');
    expect(items[0]).not.toHaveProperty('email');
    await admin.receivedDetail(companyId, id).expect(503);
    expect(await seen(id)).toBeNull();
    t.identity.namesDown = false;
    await open(admin, companyId, id);
    expect(await seen(id)).not.toBeNull();
  });

  it('sin organizaciones no se muestra nada', async () => {
    const p = await publish(t, db);
    const { companyId, admin } = p.business;
    await booked(p);
    t.organizations.down = true;
    await admin.received(companyId).expect(503);
    await admin.receivedSummary(companyId).expect(503);
  });
});
