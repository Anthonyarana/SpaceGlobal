// R3 T439 y T440: POST /internal/catalog/visibility. Solo los pares de un negocio verificado y un establecimiento
// activo, sin razón social, RUC ni direcciones.
import { randomUUID } from 'node:crypto';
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

const visibility = (body: object, token: string | null = TOKEN) => {
  const req = request(internalUrl).post('/internal/catalog/visibility');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

async function business() {
  const owner = t.person();
  const created = await owner.register(companyBody()).expect(201);
  const companyId = (created.body as { id: string }).id;
  const place = await owner.addEstablishment(companyId, establishmentBody()).expect(201);
  return { companyId, establishmentId: (place.body as { id: string }).id };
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

describe('POST /internal/catalog/visibility', () => {
  it('solo verificado y con el establecimiento activo, sin datos privados', async () => {
    const one = await business();
    const two = await business();
    const pairs = [one, two, { companyId: one.companyId, establishmentId: two.establishmentId }];
    expect((await visibility({ pairs }).expect(200)).body).toEqual({ visible: [] });

    await status(one.companyId, 'VERIFICADA');
    await status(two.companyId, 'VERIFICADA');
    await status(two.companyId, 'SUSPENDIDA');
    const res = await visibility({ pairs }).expect(200);
    expect(res.body).toEqual({
      visible: [
        {
          ...one,
          name: 'Salón de Prueba',
          active: true,
          country: 'EC',
          division: '17',
          city: '1701',
          timeZone: 'America/Guayaquil',
        },
      ],
    });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(res.body)).not.toMatch(/Inventada|Eventos de Prueba|179\d{10}/);

    await set('UPDATE organizacion.establecimiento SET activo = false WHERE id = $1', [one.establishmentId]);
    expect((await visibility({ pairs }).expect(200)).body).toEqual({ visible: [] });
  });

  it('solo con el token del catálogo, y 100 pares como mucho', async () => {
    const pair = { companyId: randomUUID(), establishmentId: randomUUID() };
    await visibility({ pairs: [pair] }, null).expect(403);
    await visibility({ pairs: [pair] }, t.stub.token).expect(403);
    await visibility({ pairs: Array.from({ length: 101 }, () => pair) }).expect(400);
    await visibility({ pairs: [] }).expect(200);
    await request(t.app.getHttpServer()).post('/internal/catalog/visibility').send({ pairs: [] }).expect(404);
  });
});
