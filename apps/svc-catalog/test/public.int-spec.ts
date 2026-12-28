// R3 T439 y T440: el catálogo sin cuenta (spec 004, FR-030 a FR-032, SC-004 y SC-005). Ninguna respuesta pública lleva
// datos privados, y un negocio suspendido desaparece en la consulta siguiente.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startCatalogApp } from './catalog-app.js';
import { picture, seller, sql, WEEK } from './offers-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());
beforeEach(() => sql('DELETE FROM catalogo.oferta_recurso'));
afterEach(() => {
  t.reservations.down = false;
  t.organizations.down = false;
});

interface Card {
  id: string;
  title: string;
  businessName: string;
  logoId: string | null;
  photo: { id: string; altText: string } | null;
  city: string;
}
interface PublicOffer {
  card: Card;
  related: Card[];
  weeklyHours: unknown[] | null;
  photos: Array<{ id: string }>;
}
const anonymous = () => t.anonymous();
const list = async (query = '') => (await anonymous().get(`/public/offers${query}`).expect(200)).body as { items: Card[]; next: string | null };
const titles = async (query = '') => (await list(query)).items.map((c) => c.title).sort();
const offer = (id: string) => anonymous().get(`/public/offers/${id}`);
const photo = (id: string, size = 'list') => anonymous().get(`/public/photos/${id}/${size}`);

async function world() {
  const s = await seller(t, { name: 'BODEGA-RESERVADA-7731' }, 'Salones del Río');
  await s.admin.putLogo(s.companyId, await picture(), 1).expect(200);
  const room = await s.published({ name: 'INTERNO-SALA-5512' }, { title: 'Sala del segundo piso' });
  const chairs = await s.published({ kind: 'FURNITURE', quantity: 3, name: 'Sillas internas' }, { title: 'Sillas blancas' });
  return { s, room, chairs };
}

describe('lo que se ve sin cuenta', () => {
  it('la lista y la oferta, campo por campo', async () => {
    const { s, room, chairs } = await world();
    const items = (await list()).items;
    expect(items.map((c) => c.title)).toEqual(['Sillas blancas', 'Sala del segundo piso']);
    const card = items.find((c) => c.id === room.offerId) as Card;
    expect(card).toEqual({
      id: room.offerId,
      kind: 'SPACE',
      categoryCode: 'ROOM',
      title: 'Sala del segundo piso',
      country: 'EC',
      division: '12',
      city: '1205',
      price: { amount: '12.50', currency: 'USD' },
      businessName: 'Salones del Río',
      logoId: expect.any(String) as string,
      photo: { id: room.photoId, altText: '' },
    });
    const res = await offer(room.offerId).expect(200);
    expect(res.body).toEqual({
      card,
      description: 'Con luz natural y aire acondicionado.',
      minimumHours: 2,
      cancellation: 'FLEXIBLE',
      timeZone: 'America/Guayaquil',
      quantity: 1,
      space: { capacity: 12, areaM2: 30, floor: '2', features: [{ name: 'Wifi' }] },
      photos: [{ id: room.photoId, altText: '' }],
      weeklyHours: WEEK,
      related: [expect.objectContaining({ id: chairs.offerId })],
    });
    const furniture = (await offer(chairs.offerId).expect(200)).body as PublicOffer & { quantity: number };
    expect(furniture.quantity).toBe(3);
    // Las relacionadas son de la página de un espacio.
    expect(furniture.related).toEqual([]);
    void s;
  });

  it('ni direcciones, ni establecimiento, ni ids de personas o negocios, ni códigos (SC-004)', async () => {
    const { s, room, chairs } = await world();
    const units = (await s.admin.get(`${chairs.url}/units`).expect(200)).body as { items: Array<{ code: string; id: string }> };
    const secrets = [
      'BODEGA-RESERVADA-7731',
      'INTERNO-SALA-5512',
      s.companyId,
      s.home.establishmentId,
      s.admin.userId,
      s.member.userId,
      room.id,
      chairs.id,
      ...units.items.flatMap((u) => [u.code, u.id]),
    ];
    const card = (await list()).items[0] as Card;
    const responses = [
      await anonymous().get('/public/offers').expect(200),
      await offer(room.offerId).expect(200),
      await offer(chairs.offerId).expect(200),
      await offer(s.companyId).expect(404),
      await offer('no-es-un-id').expect(404),
      await photo(room.photoId).expect(200),
      await photo(card.logoId as string, 'page').expect(200),
      await photo(s.companyId).expect(404),
      await anonymous().get('/public/offers?cursor=basura').expect(400),
      await anonymous().get('/public/offers?type=otro').expect(400),
    ];
    for (const res of responses) {
      const text = `${JSON.stringify(res.headers)}${JSON.stringify(res.body)}`;
      for (const secret of secrets) expect(text).not.toContain(secret);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('las fotos se entregan sin sesión y con caché privada; lo que no está publicado, 404', async () => {
    const s = await seller(t);
    const draft = await s.register();
    const draftPhoto = await s.addPhoto(draft);
    await photo(draftPhoto).expect(404);
    const live = await s.published();
    const res = await photo(live.photoId).expect(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['cache-control']).toBe('private, max-age=300');
    await photo(live.photoId).set('If-None-Match', res.headers['etag'] as string).expect(304);
    await s.pause(live).expect(200);
    await photo(live.photoId).set('If-None-Match', res.headers['etag'] as string).expect(404);
    await offer(live.offerId).expect(404);
    expect((await list()).items).toEqual([]);
  });

  it('sin respuesta de reservas, la oferta se ve sin horario', async () => {
    const s = await seller(t);
    const live = await s.published();
    t.reservations.down = true;
    expect(((await offer(live.offerId).expect(200)).body as PublicOffer).weeklyHours).toBeNull();
  });

  it('las categorías filtran; «Salas» reúne salón de eventos, terraza y cancha', async () => {
    const s = await seller(t);
    await s.published({ categoryCode: 'ROOM' }, { title: 'sala' });
    await s.published({ categoryCode: 'COURT' }, { title: 'cancha' });
    await s.published({ categoryCode: 'OFFICE' }, { title: 'oficina' });
    await s.published({ kind: 'FURNITURE' }, { title: 'sillas' });
    await s.published({ kind: 'LOGISTICS' }, { title: 'transporte' });
    expect(await titles('?type=rooms')).toEqual(['cancha', 'sala']);
    expect(await titles('?type=offices')).toEqual(['oficina']);
    expect(await titles('?type=auditoriums')).toEqual([]);
    expect(await titles('?type=furniture')).toEqual(['sillas']);
    expect(await titles('?type=logistics')).toEqual(['transporte']);
    expect(await titles()).toHaveLength(5);
  });
});

describe('suspensión (SC-005)', () => {
  const gone = async (ids: { offers: string[]; photos: string[] }) => {
    expect((await list()).items).toEqual([]);
    for (const id of ids.offers) await offer(id).expect(404);
    for (const id of ids.photos) await photo(id).expect(404);
  };

  it('el negocio suspendido desaparece de la lista, la oferta, las relacionadas, las fotos y el logo; y vuelve', async () => {
    const { s, room, chairs } = await world();
    const logoId = (await list()).items[0]?.logoId as string;
    await photo(logoId).expect(200);
    const other = await seller(t);
    const stays = await other.published({}, { title: 'Sigue a la vista' });

    t.organizations.verify(s.companyId, false);
    expect(await titles()).toEqual(['Sigue a la vista']);
    await offer(stays.offerId).expect(200);
    for (const id of [room.offerId, chairs.offerId]) await offer(id).expect(404);
    for (const id of [room.photoId, chairs.photoId, logoId]) await photo(id).expect(404);

    t.organizations.verify(s.companyId, true);
    expect(await titles()).toHaveLength(3);
    await offer(room.offerId).expect(200);
    await photo(logoId).expect(200);
  });

  it('igual con un establecimiento desactivado; las del otro local siguen', async () => {
    const { s, room, chairs } = await world();
    s.home.active = false;
    await gone({ offers: [room.offerId, chairs.offerId], photos: [room.photoId, chairs.photoId] });
    s.home.active = true;
    const branch = s.place({ name: 'Otra sede', city: '1701', division: '17' });
    const far = await s.published({}, { title: 'En otra ciudad' }, branch.establishmentId);
    const related = async (id: string) => ((await offer(id).expect(200)).body as PublicOffer).related.map((c) => c.id);
    expect(await related(room.offerId)).toEqual([chairs.offerId]);
    s.home.active = false;
    expect(await titles()).toEqual(['En otra ciudad']);
    expect(await related(far.offerId)).toEqual([]);
  });

  it('de las relacionadas se muestran 8, las más recientes', async () => {
    const { s, room, chairs } = await world();
    const more: string[] = [];
    for (let i = 0; i < 9; i += 1) more.unshift((await s.published({ kind: 'LOGISTICS' }, { title: `Furgón ${i}` })).offerId);
    const { related } = (await offer(room.offerId).expect(200)).body as PublicOffer;
    expect(related.map((c) => c.id)).toEqual(more.slice(0, 8));
    expect(more).not.toContain(chairs.offerId);
  });

  it('sin respuesta de organizaciones: 503 con Retry-After, y nada a la vista', async () => {
    const { room } = await world();
    t.organizations.down = true;
    for (const path of ['/public/offers', `/public/offers/${room.offerId}`, `/public/photos/${room.photoId}/list`]) {
      const res = await anonymous().get(path).expect(503);
      expect(res.headers['retry-after']).toBeDefined();
      expect(JSON.stringify(res.body)).not.toContain('Sala del segundo piso');
    }
  });
});
