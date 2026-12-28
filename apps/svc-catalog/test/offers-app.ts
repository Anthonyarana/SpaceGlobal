// Ayudas de las pruebas de ofertas y catálogo público. Datos inventados; las imágenes se generan aquí.
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { inject } from 'vitest';
import type { CatalogEstablishment } from '@spaceglobal/contracts';
import type { startCatalogApp } from './catalog-app.js';
import { connectAs } from './support.js';

export type App = Awaited<ReturnType<typeof startCatalogApp>>;

export const WEEK = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, start: '08:00', durationMinutes: 600 }));

export const picture = () =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: '#0b5f6b' } })
    .jpeg()
    .toBuffer();

export const OFFER = {
  title: 'Sala con proyector',
  price: { amount: '12.50', currency: 'USD' },
  minimumHours: 2,
  cancellation: 'FLEXIBLE',
};

export interface OfferBody {
  id: string;
  title: string;
  status: string;
  version: number;
  minimumHours: number;
  conditions?: string;
  price: { amount: string; currency: string };
}
export interface ProblemBody {
  code: string;
  current?: OfferBody;
  errors?: Array<{ field: string }>;
}
export const offerOf = (res: { body: unknown }) => res.body as OfferBody;
export const problemOf = (res: { body: unknown }) => res.body as ProblemBody;
export const missing = (res: { body: unknown }) => (problemOf(res).errors ?? []).map((e) => e.field).sort();

export interface SetupOptions {
  kind?: 'SPACE' | 'FURNITURE' | 'LOGISTICS';
  quantity?: number;
  name?: string;
  categoryCode?: string;
}

/** Un negocio verificado con nombre público y un establecimiento. */
export async function seller(t: App, place: Partial<CatalogEstablishment> = {}, publicName = 'Salones del Río') {
  const business = t.business();
  const home = business.place(place);
  await business.admin.rename(business.companyId, { publicName, version: 0 }).expect(200);
  const root = `/companies/${business.companyId}/resources`;

  /** Registra un recurso, sin foto ni horario. */
  const register = async (options: SetupOptions = {}, establishmentId = home.establishmentId) => {
    const id = randomUUID();
    const kind = options.kind ?? 'SPACE';
    const category = { SPACE: 'ROOM', FURNITURE: 'CHAIR', LOGISTICS: 'TRANSPORT' }[kind];
    await business.admin
      .send('post', root, {
        id,
        kind,
        categoryCode: options.categoryCode ?? category,
        establishmentId,
        name: options.name ?? 'Sala Azul',
        description: 'Con luz natural y aire acondicionado.',
        ...(kind === 'SPACE' ? { space: { capacity: 12, areaM2: 30, floor: '2', features: [{ name: 'Wifi' }] } } : {}),
        ...(kind === 'SPACE' ? {} : { quantity: options.quantity ?? 3 }),
      })
      .expect(201);
    const url = `${root}/${id}`;
    return { id, url, offer: `${url}/offer` };
  };
  type Registered = Awaited<ReturnType<typeof register>>;

  const addPhoto = async (resource: Registered) => {
    const photoId = randomUUID();
    await business.admin.putImage(`${resource.url}/photos/${photoId}`, await picture()).expect(201);
    return photoId;
  };
  const save = (resource: Registered, change: object = {}, version = 0) =>
    business.admin.send('put', resource.offer, { ...OFFER, version, ...change });
  const publish = (resource: Registered, version = 1) =>
    business.admin.send('post', `${resource.offer}/publish`, { version });
  const pause = (resource: Registered) => business.admin.send('post', `${resource.offer}/pause`);

  /** Con foto, horario y oferta publicada. */
  const published = async (options: SetupOptions = {}, change: object = {}, establishmentId = home.establishmentId) => {
    const resource = await register(options, establishmentId);
    const photoId = await addPhoto(resource);
    t.reservations.schedules.set(resource.id, WEEK);
    const saved = offerOf(await save(resource, change).expect(200));
    await publish(resource, saved.version).expect(200);
    return { ...resource, photoId, offerId: saved.id };
  };

  return { ...business, home, root, register, addPhoto, save, publish, pause, published };
}

/** Superusuario, solo para preparar y mirar en las pruebas. */
export async function sql<T extends object>(text: string, values: unknown[] = []): Promise<T[]> {
  const connected = await connectAs(inject('db').superuser, 'sg_catalog');
  if (!connected.ok) throw new Error(connected.code);
  try {
    return (await connected.client.query<T>(text, values)).rows;
  } finally {
    await connected.client.end();
  }
}
