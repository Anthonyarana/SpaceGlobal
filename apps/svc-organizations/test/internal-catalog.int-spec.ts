// R3 T401: lo que svc-catalog pregunta por el puerto interno (contracts/internal-api.yaml de 004): el papel de una
// persona en un negocio, si está verificado y sus establecimientos.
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

const access = (body: object, token: string | null = TOKEN) => {
  const req = request(internalUrl).post('/internal/catalog/access');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

async function business() {
  const owner = t.person();
  const created = await owner.register(companyBody()).expect(201);
  const companyId = (created.body as { id: string }).id;
  const place = await owner.addEstablishment(companyId, establishmentBody()).expect(201);
  return { owner, companyId, establishmentId: (place.body as { id: string }).id };
}

describe('POST /internal/catalog/access', () => {
  it('da el papel, si está verificado y los establecimientos, sin direcciones ni datos del negocio', async () => {
    const { owner, companyId, establishmentId } = await business();
    const res = await access({ userId: owner.userId, companyId }).expect(200);
    expect(res.body).toEqual({
      role: 'ADMINISTRATOR',
      verified: false,
      suspended: false,
      establishments: [
        {
          companyId,
          establishmentId,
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
  });

  it('verificado solo cuando el expediente está VERIFICADA', async () => {
    const { owner, companyId } = await business();
    // La base solo admite los cambios de estado del flujo (spec 003): aquí se saltan como superusuario, para la prueba.
    const connected = await connectAs(inject('db').superuser, 'sg_organizations');
    if (!connected.ok) throw new Error(connected.code);
    const db = connected.client;
    await db.query('SET session_replication_role = replica');
    for (const [status, verified] of [['VERIFICADA', true], ['SUSPENDIDA', false]] as const) {
      await db.query('UPDATE proveedores.expediente SET estado = $1 WHERE empresa_id = $2', [status, companyId]);
      expect((await access({ userId: owner.userId, companyId }).expect(200)).body).toMatchObject({ verified });
    }
    await db.end();
  });

  it('404 a quien no es del negocio, y si el negocio no existe', async () => {
    const { owner, companyId } = await business();
    await access({ userId: randomUUID(), companyId }).expect(404);
    await access({ userId: owner.userId, companyId: randomUUID() }).expect(404);
    await access({ userId: owner.userId, companyId: 'no-es-un-id' }).expect(400);
  });

  it('exige el token del catálogo', async () => {
    const { owner, companyId } = await business();
    const body = { userId: owner.userId, companyId };
    await access(body, null).expect(403);
    await access(body, t.stub.token).expect(403);
    await access(body, `${TOKEN}x`).expect(403);
  });

  it('cada puerto sirve solo lo suyo', async () => {
    await t.anonymous('/internal/catalog/access', '10.0.0.1').set('Authorization', `Bearer ${TOKEN}`).send({}).expect(404);
    await request(internalUrl).get('/health').expect(404);
    await request(internalUrl).get('/companies').expect(404);
  });
});
