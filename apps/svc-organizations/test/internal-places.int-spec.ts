// R4 T501 (FR-001): POST /internal/catalog/places. Solo establecimientos activos de negocios verificados en esa ciudad,
// y solo sus ids.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { InternalListener } from '@spaceglobal/service-kit';
import { companyBody, establishmentBody, startCompaniesApp } from './companies-app.js';
import { connectAs } from './support.js';

const TOKEN = 'token-del-catalogo-solo-para-pruebas-987654321';

let t: Awaited<ReturnType<typeof startCompaniesApp>>;
let internalUrl: string;

beforeAll(async () => {
  t = await startCompaniesApp({ catalogToken: TOKEN });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
});
afterAll(() => t.close());

const places = (body: object, token: string | null = TOKEN) => {
  const req = request(internalUrl).post('/internal/catalog/places');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

async function business() {
  const owner = t.person();
  const created = await owner.register(companyBody()).expect(201);
  const companyId = (created.body as { id: string }).id;
  const body = establishmentBody();
  const place = await owner.addEstablishment(companyId, body).expect(201);
  return { companyId, establishmentId: (place.body as { id: string }).id, body };
}

async function set(sql: string, values: unknown[]) {
  const connected = await connectAs(inject('db').superuser, 'sg_organizations');
  if (!connected.ok) throw new Error(connected.code);
  // La base solo admite los cambios de estado del flujo (spec 003): aquí se saltan, para la prueba.
  await connected.client.query('SET session_replication_role = replica');
  await connected.client.query(sql, values);
  await connected.client.end();
}
const status = (companyId: string, value: string) =>
  set('UPDATE proveedores.expediente SET estado = $1 WHERE empresa_id = $2', [value, companyId]);
const ids = (body: unknown) => [...(body as { establishmentIds: string[] }).establishmentIds].sort();

describe('POST /internal/catalog/places', () => {
  it('solo verificados y activos de esa ciudad', async () => {
    const one = await business();
    const two = await business();
    const off = await business();
    const suspended = await business();
    await business(); // Sigue pendiente.
    const { country, division, city } = one.body.location;
    const here = { country, division, city };
    expect(ids((await places(here).expect(200)).body)).toEqual([]);

    for (const b of [one, two, off, suspended]) await status(b.companyId, 'VERIFICADA');
    await status(suspended.companyId, 'SUSPENDIDA');
    await set('UPDATE organizacion.establecimiento SET activo = false WHERE id = $1', [off.establishmentId]);
    const res = await places(here).expect(200);
    expect(Object.keys(res.body as object)).toEqual(['establishmentIds']);
    expect(ids(res.body)).toEqual([one.establishmentId, two.establishmentId].sort());
    expect(ids((await places({ ...here, city: '9999' }).expect(200)).body)).toEqual([]);
  });

  it('sin token o con otro, no responde; y el cuerpo se valida', async () => {
    const query = { country: 'EC', division: '12', city: '1205' };
    await places(query, null).expect(403);
    await places(query, 'otro-token-que-no-vale-000000000000000000').expect(403);
    await places({ country: 'EC' }).expect(400);
    await places({ ...query, extra: 1 }).expect(400);
  });
});
