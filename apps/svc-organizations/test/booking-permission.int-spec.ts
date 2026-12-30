// R4 T549 y T550 (FR-020): quien administra autoriza a un miembro a reservar a nombre del negocio, o se lo quita; y lo
// que organizaciones responde a reservas.
import { randomUUID } from 'node:crypto';
import type { Booker, CompanySummary, Member } from '@spaceglobal/contracts';
import { InternalListener } from '@spaceglobal/service-kit';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { companyBody, startCompaniesApp } from './companies-app.js';
import { connectAs } from './support.js';

const TOKEN = 'token-de-reservas-solo-para-pruebas-987654321';
let t: Awaited<ReturnType<typeof startCompaniesApp>>;
let db: pg.Client;
let internalUrl: string;

beforeAll(async () => {
  t = await startCompaniesApp({ reservationsToken: TOKEN });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
  const connected = await connectAs(inject('db').superuser, 'sg_organizations');
  if (!connected.ok) throw new Error(connected.code);
  db = connected.client;
});
afterAll(async () => {
  await db.end();
  await t.close();
});

type Person = ReturnType<typeof t.person>;

async function business() {
  const owner = t.person();
  const companyId = ((await owner.register(companyBody()).expect(201)).body as { id: string }).id;
  const member = t.person();
  await join(companyId, member.userId, 'MIEMBRO');
  return { companyId, owner, member };
}
const join = (companyId: string, userId: string, role: string) =>
  db.query('INSERT INTO organizacion.miembro (empresa_id, usuario_id, papel) VALUES ($1, $2, $3)', [companyId, userId, role]);
const memberId = async (companyId: string, userId: string) =>
  (
    await db.query<{ id: string }>(
      'SELECT id FROM organizacion.miembro WHERE empresa_id = $1 AND usuario_id = $2 AND hasta IS NULL',
      [companyId, userId],
    )
  ).rows[0]!.id;
const permit = async (by: Person, companyId: string, target: Person, canBook: boolean) =>
  by.permission(companyId, await memberId(companyId, target.userId), { canBook });
const canBook = async (person: Person, companyId: string) =>
  ((await person.list().expect(200)).body as CompanySummary[]).find((c) => c.id === companyId)?.canBook;
const booker = async (body: object) =>
  (await request(internalUrl).post('/internal/reservations/booker').set('Authorization', `Bearer ${TOKEN}`).send(body).expect(200))
    .body as Booker;
/** La base solo admite los cambios de estado del flujo (spec 003): aquí se saltan como superusuario, para la prueba. */
const status = async (companyId: string, value: string) => {
  await db.query('SET session_replication_role = replica');
  await db.query('UPDATE proveedores.expediente SET estado = $2 WHERE empresa_id = $1', [companyId, value]);
  await db.query('SET session_replication_role = origin');
};
const logged = async (companyId: string) =>
  (
    await db.query<{ detalle: unknown }>(
      `SELECT detalle FROM organizacion.registro_actividad WHERE empresa_id = $1 AND tipo = 'PERMISO_RESERVAR' ORDER BY ocurrido_en`,
      [companyId],
    )
  ).rows.map((r) => r.detalle);

describe('autorizar a reservar', () => {
  it('quien administra autoriza y quita; repetir no anota otra vez', async () => {
    const { companyId, owner, member } = await business();
    expect(await canBook(owner, companyId)).toBe(true);
    expect(await canBook(member, companyId)).toBe(false);
    const given = (await permit(owner, companyId, member, true)).body as Member;
    expect(given).toMatchObject({ role: 'MEMBER', canBook: true });
    expect((await permit(owner, companyId, member, true)).status).toBe(200);
    expect(await canBook(member, companyId)).toBe(true);
    await permit(owner, companyId, member, false);
    expect(await canBook(member, companyId)).toBe(false);
    expect(await logged(companyId)).toEqual([{ puedeReservar: true }, { puedeReservar: false }]);
  });

  it('solo quien administra; a otra administradora no hay qué darle; el de otro negocio no existe', async () => {
    const { companyId, owner, member } = await business();
    const other = await business();
    expect((await permit(member, companyId, member, true)).status).toBe(403);
    expect((await owner.permission(companyId, await memberId(other.companyId, other.member.userId), { canBook: true })).status).toBe(404);
    expect((await other.owner.permission(companyId, await memberId(companyId, member.userId), { canBook: true })).status).toBe(404);
    expect((await owner.permission(companyId, randomUUID(), { canBook: true })).status).toBe(404);
    const own = await permit(owner, companyId, owner, false);
    expect(own.status).toBe(409);
    expect(own.body).toMatchObject({ code: 'ADMINISTRATOR' });
    expect((await owner.permission(companyId, await memberId(companyId, member.userId), { canBook: 'sí' })).status).toBe(400);
    expect(await logged(companyId)).toEqual([]);
  });

  it('en el equipo solo lo ve quien administra', async () => {
    const { companyId, owner, member } = await business();
    const second = t.person();
    await join(companyId, second.userId, 'MIEMBRO');
    await permit(owner, companyId, member, true);
    const seen = async (person: Person) =>
      ((await person.members(companyId).expect(200)).body as Member[]).map((m) => [m.isMe, m.role, m.canBook]);
    expect(await seen(owner)).toEqual([
      [true, 'ADMINISTRATOR', true],
      [false, 'MEMBER', true],
      [false, 'MEMBER', false],
    ]);
    expect(await seen(second)).toEqual([
      [false, 'ADMINISTRATOR', undefined],
      [false, 'MEMBER', undefined],
      [true, 'MEMBER', undefined],
    ]);
  });

  it('cambiar de papel o salir quita el permiso', async () => {
    const { companyId, owner, member } = await business();
    await permit(owner, companyId, member, true);
    const id = await memberId(companyId, member.userId);
    await owner.changeRole(companyId, id, { role: 'ADMINISTRATOR', version: 1 }).expect(200);
    await owner.changeRole(companyId, id, { role: 'MEMBER', version: 2 }).expect(200);
    expect(await canBook(member, companyId)).toBe(false);
    await permit(owner, companyId, member, true);
    await member.leave(companyId).expect(204);
    await join(companyId, member.userId, 'MIEMBRO');
    expect(await canBook(member, companyId)).toBe(false);
  });

  it('exige un origen permitido', async () => {
    const { companyId, owner, member } = await business();
    const path = `/companies/${companyId}/members/${await memberId(companyId, member.userId)}/booking-permission`;
    await owner.permissionFrom('https://otro.example', path).expect(403);
  });
});

describe('lo que se responde a reservas', () => {
  it('si puede reservar a nombre del negocio, y sus negocios', async () => {
    const { companyId, owner, member } = await business();
    const offering = await business();
    const ask = (userId: string) => booker({ userId, offeringCompanyId: offering.companyId, onBehalfOfCompanyId: companyId });
    expect(await ask(member.userId)).toEqual({
      offering: { role: null, verified: false },
      onBehalfOf: { allowed: false, reason: 'NOT_AUTHORIZED' },
      memberships: [{ companyId, role: 'MEMBER' }],
    });
    await permit(owner, companyId, member, true);
    expect((await ask(member.userId)).onBehalfOf).toEqual({ allowed: true });
    expect((await ask(owner.userId)).onBehalfOf).toEqual({ allowed: true });
    expect((await ask(randomUUID())).onBehalfOf).toEqual({ allowed: false, reason: 'NOT_AUTHORIZED' });
    await status(companyId, 'SUSPENDIDA');
    expect((await ask(owner.userId)).onBehalfOf).toEqual({ allowed: false, reason: 'SUSPENDED' });
    expect(await canBook(owner, companyId)).toBe(false);
  });

  it('sin preguntar por un negocio devuelve solo los suyos', async () => {
    const { companyId, owner } = await business();
    expect(await booker({ userId: owner.userId })).toEqual({
      offering: { role: null, verified: false },
      memberships: [{ companyId, role: 'ADMINISTRATOR' }],
    });
  });
});
