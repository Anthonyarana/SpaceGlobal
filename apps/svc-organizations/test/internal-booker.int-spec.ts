// R4 T509 y T511: lo que svc-reservations pregunta por el puerto interno: qué es una persona en un negocio y si el
// negocio está verificado. Nada más.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InternalListener } from '@spaceglobal/service-kit';
import { companyBody, startCompaniesApp } from './companies-app.js';
import { connectAs } from './support.js';

const TOKEN = 'token-de-reservas-solo-para-pruebas-987654321';
const CATALOG = 'token-del-catalogo-solo-para-pruebas-987654321';

let t: Awaited<ReturnType<typeof startCompaniesApp>>;
let internalUrl: string;

beforeAll(async () => {
  t = await startCompaniesApp({ reservationsToken: TOKEN, catalogToken: CATALOG });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
});
afterAll(() => t.close());

const booker = (body: object, token: string | null = TOKEN) => {
  const req = request(internalUrl).post('/internal/reservations/booker');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

async function business() {
  const owner = t.person();
  const created = await owner.register(companyBody()).expect(201);
  return { owner, companyId: (created.body as { id: string }).id };
}

describe('POST /internal/reservations/booker', () => {
  it('da el papel y si el negocio está verificado', async () => {
    const { owner, companyId } = await business();
    const query = { userId: owner.userId, offeringCompanyId: companyId };
    expect((await booker(query).expect(200)).body).toEqual({
      offering: { role: 'ADMINISTRATOR', verified: false },
      memberships: [{ companyId, role: 'ADMINISTRATOR' }],
    });

    // La base solo admite los cambios de estado del flujo (spec 003): aquí se saltan como superusuario, para la prueba.
    const db = await connectAs(inject('db').superuser, 'sg_organizations');
    if (!db.ok) throw new Error(db.code);
    await db.client.query('SET session_replication_role = replica');
    await db.client.query(`UPDATE proveedores.expediente SET estado = 'VERIFICADA' WHERE empresa_id = $1`, [companyId]);
    await db.client.end();
    expect((await booker(query).expect(200)).body).toEqual({
      offering: { role: 'ADMINISTRATOR', verified: true },
      memberships: [{ companyId, role: 'ADMINISTRATOR' }],
    });
  });

  it('quien no es del negocio, o un negocio que no existe, no tiene papel', async () => {
    const { companyId } = await business();
    const nobody = { offering: { role: null, verified: false }, memberships: [] };
    expect((await booker({ userId: randomUUID(), offeringCompanyId: companyId }).expect(200)).body).toEqual(nobody);
    expect((await booker({ userId: randomUUID(), offeringCompanyId: randomUUID() }).expect(200)).body).toEqual(nobody);
  });

  it('solo con el token de reservas: ni sin él ni con el del catálogo', async () => {
    const body = { userId: randomUUID(), offeringCompanyId: randomUUID() };
    await booker(body, null).expect(403);
    await booker(body, CATALOG).expect(403);
    await booker({ ...body, extra: 1 }).expect(400);
  });
});
