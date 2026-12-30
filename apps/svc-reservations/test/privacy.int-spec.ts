// R4 T565 (FR-031, SC-005): lo que nunca sale. Con datos centinela inventados, se junta todo lo que el servicio
// responde a quien no le toca y todo lo que registra, y se busca cada dato dentro.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { day, publish, type App } from './booking-support.js';
import { appClient, CATALOG_TOKEN, startReservationsApp } from './reservations-app.js';
import { STUB_ADDRESS } from './stubs.js';

const logs: string[] = [];
let t: App;
let db: pg.Client;

const SENTINEL = {
  buyer: 'Zulema Centinela Ficticia',
  email: 'zulema.centinela@ficticio.example',
  admin: 'Ramiro Centinela Ficticio',
  renter: 'Negocio Centinela Ficticio',
  address: STUB_ADDRESS,
};
type Person = ReturnType<App['person']>;
type Answer = { who: string; path: string; text: string };

const answers: Answer[] = [];
let ids: { booking: string; company: string; renter: string; people: string[] };
let offered: Awaited<ReturnType<typeof publish>>;
let buyer: Person;
let admin: Person;
let exMember: Person;
let memberWithout: Person;
let stranger: Person;
let otherAdmin: Person;

const keep = (who: string, path: string, res: { text: string; headers: Record<string, unknown> }) =>
  answers.push({ who, path, text: `${res.text}\n${JSON.stringify(res.headers)}` });

beforeAll(async () => {
  t = await startReservationsApp({ logs });
  db = await appClient();
  offered = await publish(t, db);
  const renter = randomUUID();
  const join = (name: string, role: 'ADMINISTRATOR' | 'MEMBER', canBook = false) => {
    const person = t.person();
    t.identity.names.set(person.userId, name);
    t.organizations.members.set(`${renter}:${person.userId}`, { role, verified: true, canBook });
    return person;
  };
  admin = join(SENTINEL.admin, 'ADMINISTRATOR');
  buyer = join(SENTINEL.buyer, 'MEMBER', true);
  exMember = join('Elías Inventado', 'MEMBER', true);
  memberWithout = join('Fina Inventada', 'MEMBER');
  t.identity.emails.set(buyer.userId, SENTINEL.email);
  t.catalog.names.set(renter, SENTINEL.renter);
  t.organizations.members.delete(`${renter}:${exMember.userId}`);
  stranger = t.person();
  otherAdmin = t.business().admin;

  const body = offered.request(day(10), '13:00', '15:00', 1, { onBehalfOfCompanyId: renter });
  await buyer.book(body).expect(201);
  await buyer.pay(body.id, { attemptId: randomUUID(), acceptedRules: true, simulate: 'REJECT' }).expect(402);
  await buyer.pay(body.id, { attemptId: randomUUID(), acceptedRules: true, simulate: 'APPROVE' }).expect(200);
  ids = {
    booking: body.id,
    company: offered.offer.companyId,
    renter,
    people: [buyer.userId, admin.userId, offered.business.admin.userId],
  };
});
afterAll(async () => {
  await db.end();
  await t.close();
});

/** Nada de la reserva ni de la persona. */
const nothing = () => [
  ids.booking,
  ids.renter,
  SENTINEL.buyer,
  SENTINEL.email,
  SENTINEL.admin,
  SENTINEL.renter,
  SENTINEL.address,
  ...ids.people,
];
const expectNothingIn = (text: string, secrets: string[], where: string) => {
  for (const secret of secrets) expect(text.includes(secret), `${where} muestra «${secret}»`).toBe(false);
};

describe('lo que nunca sale (FR-031, SC-005)', () => {
  it('la disponibilidad que alimenta la ficha pública solo dice cuándo está ocupado', async () => {
    const { resourceId, companyId, timeZone } = offered.offer;
    const res = await t
      .internal()
      .post('/internal/availability')
      .set('Authorization', `Bearer ${CATALOG_TOKEN}`)
      .send({
        resources: [{ resourceId, companyId, timeZone }],
        from: `${day(10)}T00:00`,
        to: `${day(10)}T23:30`,
      })
      .expect(200);
    expect(res.text).toContain('13:00');
    expectNothingIn(res.text, nothing(), 'la disponibilidad');
  });

  it('sin sesión, nada', async () => {
    const paths = [
      '/bookings',
      '/bookings/current',
      `/bookings/${ids.booking}`,
      `/companies/${ids.company}/received`,
      `/companies/${ids.company}/received/summary`,
      `/companies/${ids.company}/received/${ids.booking}`,
    ];
    for (const path of paths) {
      const res = await t.anonymous().get(path).expect(401);
      expectNothingIn(res.text, nothing(), path);
    }
    // Lo del personal ni siquiera dice que existe.
    await t.anonymous().get(`/staff/companies/${ids.company}/annulment-preview`).expect(404);
  });

  it('a quien no le toca: ni otra persona, ni quien salió del negocio, ni otro negocio', async () => {
    const people: Array<[string, Person]> = [
      ['otra persona', stranger],
      ['quien salió del negocio', exMember],
      ['miembro sin permiso', memberWithout],
      ['quien administra otro negocio', otherAdmin],
    ];
    for (const [who, person] of people) {
      keep(who, 'mine', await person.mine().expect(200));
      keep(who, 'current', await person.current().expect(200));
      keep(who, 'detail', await person.detail(ids.booking).expect(404));
      keep(who, 'received', await person.received(ids.company).expect(404));
      keep(who, 'summary', await person.receivedSummary(ids.company).expect(404));
      keep(who, 'receivedDetail', await person.receivedDetail(ids.company, ids.booking).expect(404));
      keep(who, 'staff', await person.annulmentPreview(ids.company).expect(404));
    }
    expect(answers).toHaveLength(28);
    // El 404 repite la dirección que se pidió (`instance`), que ya la sabía quien la pidió: se quita antes de buscar.
    for (const answer of answers) {
      const text = answer.text.replaceAll(ids.booking, '').replaceAll(ids.company, '');
      expectNothingIn(text, nothing(), `${answer.who}, ${answer.path}`);
    }
  });

  it('a quien ofrece: nombre y correo de quien reservó, sin ids de personas ni el del negocio que reserva', async () => {
    const owner = offered.business.admin;
    const list = (await owner.received(ids.company).expect(200)).text;
    const one = (await owner.receivedDetail(ids.company, ids.booking).expect(200)).text;
    for (const text of [list, one]) {
      expect(text).toContain(SENTINEL.buyer);
      expect(text).toContain(SENTINEL.email);
      expectNothingIn(text, [ids.renter, SENTINEL.admin, SENTINEL.address, ...ids.people], 'lo recibido');
    }
    // Un miembro que ofrece no las ve.
    const member = (await offered.business.member.received(ids.company).expect(403)).text;
    expectNothingIn(
      member,
      nothing().filter((s) => s !== ids.renter),
      'el miembro que ofrece',
    );
  });

  it('quien administra el negocio que reservó ve quién fue, sin su correo', async () => {
    const text = (await admin.detail(ids.booking).expect(200)).text;
    expect(text).toContain(SENTINEL.buyer);
    expectNothingIn(text, [SENTINEL.email, buyer.userId, ids.company], 'el negocio que reservó');
  });

  it('en los registros no quedan nombres, correos ni direcciones', () => {
    expect(logs.length).toBeGreaterThan(0);
    expectNothingIn(
      logs.join(''),
      [SENTINEL.buyer, SENTINEL.email, SENTINEL.admin, SENTINEL.renter, SENTINEL.address],
      'los registros',
    );
  });
});
