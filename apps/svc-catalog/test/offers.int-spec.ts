// R3 T438: la oferta (spec 004, FR-020 a FR-025 y FR-042) sobre PostgreSQL real. Identidad, organizaciones y reservas
// son falsos.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { appClient, startCatalogApp } from './catalog-app.js';
import { connectAs } from './support.js';
import { missing, OFFER, offerOf, problemOf, seller, sql, WEEK } from './offers-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());
afterEach(() => {
  t.reservations.down = false;
  t.organizations.down = false;
});

const log = (resourceId: string) =>
  sql<{ accion: string; usuario_id: string; creado_en: Date; detalle: unknown }>(
    'SELECT accion, usuario_id, creado_en, detalle FROM catalogo.registro_cambio WHERE recurso_id = $1 ORDER BY creado_en',
    [resourceId],
  );

describe('publicar exige cada cosa (FR-022, FR-024)', () => {
  it('sin oferta: ni precio ni cancelación', async () => {
    const s = await seller(t);
    const resource = await s.register();
    await s.addPhoto(resource);
    t.reservations.schedules.set(resource.id, WEEK);
    const res = await s.publish(resource).expect(422);
    expect(problemOf(res).code).toBe('NOT_PUBLISHABLE');
    expect(missing(res)).toEqual(['OFFER']);
  });

  it('sin foto y sin horario, cada uno por separado', async () => {
    const s = await seller(t);
    const resource = await s.register();
    await s.save(resource).expect(200);
    expect(missing(await s.publish(resource).expect(422))).toEqual(['PHOTO', 'SCHEDULE']);
    t.reservations.schedules.set(resource.id, WEEK);
    expect(missing(await s.publish(resource).expect(422))).toEqual(['PHOTO']);
    await s.addPhoto(resource);
    t.reservations.schedules.delete(resource.id);
    expect(missing(await s.publish(resource).expect(422))).toEqual(['SCHEDULE']);
  });

  it('el mínimo de horas tiene que caber en el horario (FR-012)', async () => {
    const s = await seller(t);
    const resource = await s.register();
    await s.addPhoto(resource);
    t.reservations.schedules.set(resource.id, [{ day: 1, start: '08:00', durationMinutes: 120 }]);
    await s.save(resource, { minimumHours: 3 }).expect(200);
    expect(missing(await s.publish(resource).expect(422))).toEqual(['MINIMUM_DOES_NOT_FIT']);
    await s.save(resource, { minimumHours: 2 }, 1).expect(200);
    await s.publish(resource, 2).expect(200);
  });

  it('sin nombre público del negocio', async () => {
    const business = t.business();
    const place = business.place();
    const id = randomUUID();
    const url = `/companies/${business.companyId}/resources/${id}`;
    await business.admin
      .send('post', `/companies/${business.companyId}/resources`, {
        id,
        kind: 'LOGISTICS',
        categoryCode: 'TRANSPORT',
        establishmentId: place.establishmentId,
        name: 'Transporte',
        description: 'Llevamos y traemos los equipos.',
        quantity: 1,
      })
      .expect(201);
    t.reservations.schedules.set(id, WEEK);
    await business.admin.send('put', `${url}/offer`, { ...OFFER, version: 0 }).expect(200);
    const res = await business.admin.send('post', `${url}/offer/publish`, { version: 1 }).expect(422);
    expect(missing(res)).toEqual(['PUBLIC_NAME']);
  });

  it('un servicio se publica sin foto', async () => {
    const s = await seller(t);
    const resource = await s.register({ kind: 'LOGISTICS', quantity: 2 });
    t.reservations.schedules.set(resource.id, WEEK);
    await s.save(resource).expect(200);
    expect(offerOf(await s.publish(resource).expect(200)).status).toBe('PUBLISHED');
  });

  it('con el establecimiento desactivado, o sin unidades que ofrecer', async () => {
    const s = await seller(t);
    const other = s.place({ name: 'Bodega' });
    const chairs = await s.register({ kind: 'FURNITURE', quantity: 2 });
    await s.addPhoto(chairs);
    t.reservations.schedules.set(chairs.id, WEEK);
    await s.save(chairs).expect(200);
    await s.admin
      .send('post', `${chairs.url}/movements`, {
        id: randomUUID(),
        type: 'TRANSFER',
        reason: 'RELOCATION',
        quantity: 2,
        toEstablishmentId: other.establishmentId,
      })
      .expect(201);
    expect(missing(await s.publish(chairs).expect(422))).toEqual(['STOCK']);
    s.home.active = false;
    expect(missing(await s.publish(chairs).expect(422))).toEqual(['ESTABLISHMENT', 'STOCK']);
  });

  it('sin respuesta de reservas no se publica: 503', async () => {
    const s = await seller(t);
    const resource = await s.register();
    await s.addPhoto(resource);
    await s.save(resource).expect(200);
    t.reservations.down = true;
    await s.publish(resource).expect(503);
  });
});

describe('guardar la oferta', () => {
  it.each(['0.00', '-1.00', '10', '1,50', '123456789.00', '1.000,00'])('rechaza el precio %s', async (amount) => {
    const s = await seller(t);
    const resource = await s.register();
    await s.save(resource, { price: { amount, currency: 'USD' } }).expect(400);
  });

  it('rechaza mínimos fuera de 1 a 24, otra moneda y otra cancelación', async () => {
    const s = await seller(t);
    const resource = await s.register();
    for (const change of [
      { minimumHours: 0 },
      { minimumHours: 25 },
      { minimumHours: 1.5 },
      { price: { amount: '1.00', currency: 'EUR' } },
      { cancellation: 'NINGUNA' },
    ]) {
      await s.save(resource, change).expect(400);
    }
  });

  it('se ve en el recurso; repetir lo mismo no cambia la versión; sobre una vieja, 409 con lo actual', async () => {
    const s = await seller(t);
    const resource = await s.register();
    const first = offerOf(await s.save(resource, { conditions: 'Sin comida.' }).expect(200));
    expect(first).toMatchObject({ status: 'DRAFT', version: 1, conditions: 'Sin comida.', price: OFFER.price });
    expect(offerOf(await s.save(resource, { conditions: 'Sin comida.' }).expect(200)).version).toBe(1);
    const detail = (await s.admin.get(resource.url).expect(200)).body as { offer: { id: string } };
    expect(detail.offer.id).toBe(first.id);

    await s.save(resource, { title: 'Otro título' }, 1).expect(200);
    const conflict = await s.save(resource, { title: 'El mío' }, 1).expect(409);
    expect(problemOf(conflict).code).toBe('VERSION_CONFLICT');
    expect(problemOf(conflict).current).toMatchObject({ title: 'Otro título', version: 2 });
    // Publicar lo que se vio, no lo que otra persona cambió.
    await s.publish(resource, 1).expect(409);
  });

  it('solo quien administra un negocio verificado, y nunca lo de otro', async () => {
    const s = await seller(t);
    const other = await seller(t);
    const resource = await s.register();
    await s.save(resource).expect(200);
    const body = { ...OFFER, version: 1 };
    await s.member.send('put', resource.offer, body).expect(403);
    await s.member.send('post', `${resource.offer}/pause`).expect(403);
    await other.admin.send('put', resource.offer, body).expect(404);
    const theirs = `/companies/${other.companyId}/resources/${resource.id}/offer`;
    await other.admin.send('put', theirs, body).expect(404);
    await other.admin.send('post', `${theirs}/publish`, { version: 1 }).expect(404);
    await other.admin.send('post', `${theirs}/pause`).expect(404);
    t.organizations.verify(s.companyId, false);
    const res = await s.save(resource, {}, 1).expect(403);
    expect(problemOf(res).code).toBe('COMPANY_NOT_VERIFIED');
  });
});

describe('estados (FR-021)', () => {
  it('publicar y pausar se pueden repetir; volver a publicar conserva la primera fecha', async () => {
    const s = await seller(t);
    const resource = await s.published();
    const date = async () =>
      (await sql<{ publicada_en: Date }>('SELECT publicada_en FROM catalogo.oferta_recurso WHERE recurso_id = $1', [resource.id]))[0]
        ?.publicada_en.toISOString();
    const first = await date();
    expect(offerOf(await s.publish(resource, 1).expect(200)).status).toBe('PUBLISHED');
    expect(offerOf(await s.pause(resource).expect(200)).status).toBe('PAUSED');
    expect(offerOf(await s.pause(resource).expect(200)).status).toBe('PAUSED');
    expect(offerOf(await s.publish(resource, 1).expect(200)).status).toBe('PUBLISHED');
    expect(await date()).toBe(first);
    expect((await log(resource.id)).map((r) => r.accion)).toEqual([
      'OFFER_SAVED',
      'PUBLISHED',
      'PAUSED',
      'PUBLISHED',
    ]);
  });

  it('publicada: un mínimo que no cabe en el horario se rechaza, y sin reservas no se cambia', async () => {
    const s = await seller(t);
    const resource = await s.published();
    t.reservations.schedules.set(resource.id, [{ day: 1, start: '08:00', durationMinutes: 120 }]);
    const res = await s.save(resource, { minimumHours: 3 }, 1).expect(422);
    expect(problemOf(res).code).toBe('MINIMUM_DOES_NOT_FIT');
    t.reservations.down = true;
    await s.save(resource, { minimumHours: 1 }, 1).expect(503);
    // Sin tocar el mínimo no hace falta preguntar.
    await s.save(resource, { title: 'Sala renovada' }, 1).expect(200);
  });

  it('publicada por otra persona mientras se guardaba: no entra un mínimo sin comprobar', async () => {
    const s = await seller(t);
    const resource = await s.register();
    await s.save(resource).expect(200);
    const other = await connectAs(inject('db').superuser, 'sg_catalog');
    if (!other.ok) throw new Error(other.code);
    try {
      await other.client.query('BEGIN');
      await other.client.query('SELECT 1 FROM catalogo.recurso WHERE id = $1 FOR UPDATE', [resource.id]);
      // Lee un borrador y se queda esperando al recurso.
      const saving = s.save(resource, { minimumHours: 24 }, 1).then((res) => res);
      await vi.waitFor(async () => {
        const { rows } = await other.client.query('SELECT 1 FROM pg_locks WHERE NOT granted');
        expect(rows.length).toBeGreaterThan(0);
      });
      await other.client.query(
        "UPDATE catalogo.oferta_recurso SET estado = 'PUBLISHED', publicada_en = now() WHERE recurso_id = $1",
        [resource.id],
      );
      await other.client.query('COMMIT');
      const res = await saving;
      expect(res.status).toBe(409);
      expect(problemOf(res).current).toMatchObject({ status: 'PUBLISHED', minimumHours: 2 });
    } finally {
      await other.client.end();
    }
  });

  it('lo que reservas pregunta dice si está publicada y con qué mínimo', async () => {
    const s = await seller(t);
    const resource = await s.published({}, { minimumHours: 4 });
    const ask = async () =>
      (
        await t
          .internal()
          .post('/internal/resources/access')
          .set('Authorization', 'Bearer token-de-reservas-ante-el-catalogo-0123456789')
          .send({ userId: s.admin.userId, resourceId: resource.id })
          .expect(200)
      ).body as object;
    expect(await ask()).toMatchObject({ published: true, minimumHours: 4 });
    await s.pause(resource).expect(200);
    expect(await ask()).toMatchObject({ published: false });
  });
});

describe('sin unidades que ofrecer, se pausa sola', () => {
  const statusOf = async (s: Awaited<ReturnType<typeof seller>>, url: string) =>
    ((await s.admin.get(url).expect(200)).body as { offer: { status: string } }).offer.status;

  it('al dar de baja o trasladar la última, en el mismo movimiento', async () => {
    const s = await seller(t);
    const other = s.place({ name: 'Bodega' });
    const chairs = await s.published({ kind: 'FURNITURE', quantity: 2 });
    const move = (body: object) => s.admin.send('post', `${chairs.url}/movements`, { id: randomUUID(), ...body });
    const one = await move({ type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 }).expect(201);
    expect(one.body).toMatchObject({ offerPaused: false });
    const last = await move({
      type: 'TRANSFER',
      reason: 'RELOCATION',
      quantity: 1,
      toEstablishmentId: other.establishmentId,
    }).expect(201);
    expect(last.body).toMatchObject({ offerPaused: true });
    expect(await statusOf(s, chairs.url)).toBe('PAUSED');
    expect((await log(chairs.id)).at(-1)).toMatchObject({ accion: 'AUTO_PAUSED', usuario_id: s.admin.userId });
    // No vuelve a publicarse sola.
    await move({ type: 'ENTRY', reason: 'PURCHASE', quantity: 5 }).expect(201);
    expect(await statusOf(s, chairs.url)).toBe('PAUSED');
  });

  it('archivar el recurso deja de mostrarlo', async () => {
    const s = await seller(t);
    const resource = await s.published();
    await t.anonymous().get(`/public/offers/${resource.offerId}`).expect(200);
    await s.admin.send('delete', resource.url).expect(204);
    await t.anonymous().get(`/public/offers/${resource.offerId}`).expect(404);
  });
});

describe('fotos de una oferta publicada', () => {
  it('no se puede quitar la única que la exige; pausada, sí', async () => {
    const s = await seller(t);
    const resource = await s.published();
    const remove = (photoId: string) => s.admin.send('delete', `${resource.url}/photos/${photoId}`);
    const res = await remove(resource.photoId).expect(409);
    expect(problemOf(res).code).toBe('PHOTO_REQUIRED');
    const second = await s.addPhoto(resource);
    await remove(second).expect(204);
    await s.pause(resource).expect(200);
    await remove(resource.photoId).expect(204);
  });
});

describe('queda registrado quién y cuándo (FR-042)', () => {
  it('precios, con el de antes', async () => {
    const s = await seller(t);
    const resource = await s.published();
    await s.save(resource, { price: { amount: '20.00', currency: 'USD' } }, 1).expect(200);
    const rows = await log(resource.id);
    const price = rows.find((r) => r.accion === 'PRICE_CHANGED');
    expect(price).toMatchObject({ usuario_id: s.admin.userId, detalle: { from: '12.50', to: '20.00' } });
    expect(price?.creado_en).toBeInstanceOf(Date);
  });

  it('quién pone y quién quita el logo', async () => {
    const s = await seller(t);
    const image = await (await import('./offers-app.js')).picture();
    await s.admin.putLogo(s.companyId, image, 1).expect(200);
    await s.admin.removeLogo(s.companyId, 2).expect(204);
    const rows = await sql<{ accion: string; usuario_id: string }>(
      'SELECT accion, usuario_id FROM catalogo.registro_cambio WHERE empresa_id = $1 AND recurso_id IS NULL ORDER BY creado_en',
      [s.companyId],
    );
    expect(rows).toEqual([
      { accion: 'LOGO_SET', usuario_id: s.admin.userId },
      { accion: 'LOGO_REMOVED', usuario_id: s.admin.userId },
    ]);
  });

  it('el registro es de solo inserción', async () => {
    const db = await appClient();
    try {
      await expect(db.query('UPDATE catalogo.registro_cambio SET accion = accion')).rejects.toMatchObject({ code: '42501' });
      await expect(db.query('DELETE FROM catalogo.registro_cambio')).rejects.toMatchObject({ code: '42501' });
      await expect(db.query('DELETE FROM catalogo.oferta_recurso')).rejects.toMatchObject({ code: '42501' });
    } finally {
      await db.end();
    }
  });
});
