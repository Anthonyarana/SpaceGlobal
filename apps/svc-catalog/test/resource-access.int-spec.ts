// R3 T434: lo que el catálogo responde a reservas sobre un recurso (internal-api.yaml). Solo por el puerto interno y
// con el token de reservas.
import { randomUUID } from 'node:crypto';
import type { ResourceAccess } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RESERVATIONS_TOKEN, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(async () => {
  await t.close();
});

const PATH = '/internal/resources/access';
const ask = (userId: string, resourceId: string, token = RESERVATIONS_TOKEN) =>
  t.internal().post(PATH).set('Authorization', `Bearer ${token}`).send({ userId, resourceId });

async function chairs({ verified = true, timeZone = 'Pacific/Galapagos' } = {}) {
  const business = t.business({ verified: true });
  const place = business.place({ timeZone });
  const id = randomUUID();
  await business.admin
    .send('post', `/companies/${business.companyId}/resources`, {
      id,
      kind: 'FURNITURE',
      categoryCode: 'CHAIR',
      establishmentId: place.establishmentId,
      name: 'Silla de prueba',
      description: 'Con ruedas',
      quantity: 3,
    })
    .expect(201);
  if (!verified) t.organizations.add(business.companyId, business.admin.userId, 'ADMINISTRATOR', false);
  return { ...business, id };
}

describe('acceso a un recurso, para reservas', () => {
  it('quien administra: puede cambiar, con la zona del lugar y sus unidades', async () => {
    const r = await chairs();
    const res = await ask(r.admin.userId, r.id).expect(200);
    expect(res.body).toEqual({
      role: 'ADMINISTRATOR',
      canEdit: true,
      timeZone: 'Pacific/Galapagos',
      published: false,
      minimumHours: null,
      unitIds: expect.any(Array) as string[],
    });
    expect((res.body as ResourceAccess).unitIds).toHaveLength(3);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('un miembro, o un negocio sin verificar, no puede cambiar', async () => {
    const r = await chairs({ verified: false });
    expect((await ask(r.member.userId, r.id).expect(200)).body).toMatchObject({ role: 'MEMBER', canEdit: false });
    expect((await ask(r.admin.userId, r.id).expect(200)).body).toMatchObject({ role: 'ADMINISTRATOR', canEdit: false });
  });

  it('de otro negocio, archivado o inexistente: 404', async () => {
    const r = await chairs();
    const other = await chairs();
    await ask(other.admin.userId, r.id).expect(404);
    await ask(r.admin.userId, randomUUID()).expect(404);
    await r.admin.send('delete', `/companies/${r.companyId}/resources/${r.id}`).expect(204);
    await ask(r.admin.userId, r.id).expect(404);
  });

  it('si organizaciones no responde: 503', async () => {
    const r = await chairs();
    t.organizations.down = true;
    await ask(r.admin.userId, r.id).expect(503);
    t.organizations.down = false;
  });

  it('solo con el token de reservas y solo por el puerto interno', async () => {
    const r = await chairs();
    await ask(r.admin.userId, r.id, t.identity.token).expect(403);
    await t.internal().post(PATH).send({ userId: r.admin.userId, resourceId: r.id }).expect(403);
    await t
      .anonymous()
      .post(PATH)
      .set('Authorization', `Bearer ${RESERVATIONS_TOKEN}`)
      .set('Origin', 'https://localhost')
      .send({ userId: r.admin.userId, resourceId: r.id })
      .expect(404);
    await t.internal().get('/health').expect(404);
  });
});
