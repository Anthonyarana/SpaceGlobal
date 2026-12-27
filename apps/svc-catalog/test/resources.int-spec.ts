// R3 T416: registrar espacios (spec 004, FR-001 a FR-003, FR-006, FR-024, FR-032 y FR-040). Datos e imágenes
// inventados; los servidores de identidad y de organizaciones son falsos.
import { randomUUID } from 'node:crypto';
import { readdir, utimes } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CleanupService } from '../src/images/cleanup.service.js';
import { appClient, ORIGIN, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
let image: Buffer;
beforeAll(async () => {
  t = await startCatalogApp();
  image = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#0e5a6e' } }).jpeg().toBuffer();
});
afterAll(() => t.close());

interface Resource {
  id: string;
  name: string;
  version: number;
  categoryCode: string;
  space: { capacity: number; areaM2?: number; floor?: string; features: Array<{ name: string; value?: string }> };
  establishment: { id: string; name: string; active: boolean; city: string; timeZone: string } | null;
  photos: Array<{ id: string; altText: string }>;
}
interface Problem {
  code: string;
  current?: Resource;
  errors?: Array<{ field: string }>;
}
const resource = (res: { body: unknown }) => res.body as Resource;
const problem = (res: { body: unknown }) => res.body as Problem;
const list = (res: { body: unknown }) =>
  (res.body as { items: Array<{ id: string; name: string; photo: { id: string } | null; photoCount: number }> }).items;

const room = (establishmentId: string, extra: object = {}) => ({
  id: randomUUID(),
  kind: 'SPACE',
  categoryCode: 'ROOM',
  establishmentId,
  name: 'Sala Los Ceibos',
  description: 'Sala con mesa larga.\nTiene aire acondicionado.',
  space: { capacity: 20, areaM2: 35.5, floor: '2', features: [{ name: 'Proyector', value: 'Incluido' }, { name: 'Wifi' }] },
  ...extra,
});

function business() {
  const base = t.business();
  const place = base.place();
  const root = `/companies/${base.companyId}/resources`;
  return { ...base, place, addPlace: base.place, root };
}

async function registered() {
  const b = business();
  const saved = resource(await b.admin.send('post', b.root, room(b.place.establishmentId)).expect(201));
  const url = `${b.root}/${saved.id}`;
  return { ...b, saved, url, photo: (id: string) => `${url}/photos/${id}` };
}

const stored = async () => (await readdir(t.photosDir)).filter((name) => name.endsWith('.webp')).sort();

describe('categorías', () => {
  it('es la lista fija del sistema, con su clase', async () => {
    const res = await t.person().get('/categories').expect(200);
    const items = (res.body as { items: Array<{ code: string; kind: string; name: string }> }).items;
    expect(items.filter((c) => c.kind === 'SPACE').map((c) => c.name)).toEqual([
      'Sala', 'Oficina', 'Auditorio', 'Salón de eventos', 'Terraza', 'Cancha',
    ]);
    expect(new Set(items.map((c) => c.kind)).size).toBe(5);
    await t.anonymous().get('/categories').expect(401);
  });
});

describe('registrar un espacio', () => {
  it('queda en borrador, con el lugar y la zona del establecimiento, y solo lo ve su negocio', async () => {
    const { saved, url, root, member, place } = await registered();
    expect(saved).toMatchObject({
      name: 'Sala Los Ceibos',
      version: 1,
      categoryCode: 'ROOM',
      space: { capacity: 20, areaM2: 35.5, floor: '2', features: [{ name: 'Proyector', value: 'Incluido' }, { name: 'Wifi' }] },
      establishment: { id: place.establishmentId, name: 'Sede Centro', city: '1205', timeZone: 'America/Guayaquil' },
      photos: [],
    });
    expect(resource(await member.get(url).expect(200)).id).toBe(saved.id);
    expect(list(await member.get(root).expect(200))).toEqual([
      expect.objectContaining({ id: saved.id, name: 'Sala Los Ceibos', photo: null, photoCount: 0 }),
    ]);
    const outsider = t.person();
    await outsider.get(root).expect(404);
    await outsider.get(url).expect(404);
    await t.staff(['NEGOCIOS_VER']).get(url).expect(404);
  });

  it('solo quien administra un negocio verificado', async () => {
    const { root, member, place } = await registered();
    expect(problem(await member.send('post', root, room(place.establishmentId)).expect(403)).code).toBe('FORBIDDEN_ROLE');
    const unverified = t.business({ verified: false });
    const there = unverified.place();
    const res = await unverified.admin
      .send('post', `/companies/${unverified.companyId}/resources`, room(there.establishmentId))
      .expect(403);
    expect(problem(res).code).toBe('COMPANY_NOT_VERIFIED');
  });

  it('el establecimiento es del mismo negocio y está activo', async () => {
    const { admin, root, addPlace } = business();
    const other = business();
    await admin.send('post', root, room(other.place.establishmentId)).expect(404);
    await admin.send('post', root, room(randomUUID())).expect(404);
    const closed = addPlace({ active: false });
    const res = await admin.send('post', root, room(closed.establishmentId)).expect(422);
    expect(problem(res).code).toBe('ESTABLISHMENT_INACTIVE');
    expect(list(await admin.get(root).expect(200))).toEqual([]);
  });

  it('pide tipo y aforo, y no acepta textos con caracteres que no se ven', async () => {
    const { admin, root, place } = business();
    const send = (extra: object) => admin.send('post', root, room(place.establishmentId, extra));
    const rejected = [
      { categoryCode: undefined },
      { space: undefined },
      { space: { areaM2: 10 } },
      { space: { capacity: 0 } },
      { space: { capacity: 2.5 } },
      { name: 'Sala\u200bVIP' },
      { name: '   ' },
      { description: '\u2800\u200b\n\u3164' },
      { space: { capacity: 5, floor: '1\u2800' } },
      { space: { capacity: 5, features: [{ name: 'Wifi\u0000' }] } },
      { space: { capacity: 5, features: Array.from({ length: 21 }, (_, i) => ({ name: `Cosa ${i}` })) } },
      { kind: 'EQUIPMENT' },
      { quantity: 3 },
      { otro: 'campo' },
    ];
    for (const extra of rejected) await send(extra).expect(400);
    expect(problem(await send({ categoryCode: 'CHAIR' }).expect(422)).code).toBe('CATEGORY_INVALID');
    expect(problem(await send({ categoryCode: 'NADA' }).expect(422)).code).toBe('CATEGORY_INVALID');
    expect(list(await admin.get(root).expect(200))).toEqual([]);
  });

  it('repetir el registro porque se perdió la respuesta no crea otro', async () => {
    const { admin, root, place } = business();
    const input = room(place.establishmentId);
    const both = await Promise.all([admin.send('post', root, input), admin.send('post', root, input)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    const again = resource(await admin.send('post', root, { ...input, name: 'Corregido antes de reintentar' }).expect(201));
    expect(again).toMatchObject({ id: input.id, name: 'Corregido antes de reintentar', version: 2 });
    expect(list(await admin.get(root).expect(200))).toHaveLength(1);
    // Con ese id, otro negocio no lee ni cambia nada.
    const other = business();
    await other.admin.send('post', other.root, room(other.place.establishmentId, { id: input.id })).expect(404);
    expect(resource(await admin.get(`${root}/${input.id}`).expect(200)).version).toBe(2);
  });

  it('en la descripción, lo pegado de otro programa se limpia en lugar de rechazarse', async () => {
    const { admin, root, place } = business();
    const description = 'Sala\u00ad amplia\u200b.\r\n\tCon mesa\u202E larga.\n\n';
    const res = await admin.send('post', root, room(place.establishmentId, { description })).expect(201);
    expect(res.body).toMatchObject({ description: 'Sala amplia.\n Con mesa larga.' });
  });

  it('se cambia y se mueve sobre la versión que se abrió', async () => {
    const { admin, url, addPlace, saved } = await registered();
    const island = addPlace({ name: 'Sede Isla', city: '2001', division: '20', timeZone: 'Pacific/Galapagos' });
    const moved = resource(
      await admin.send('patch', url, { version: 1, establishmentId: island.establishmentId }).expect(200),
    );
    expect(moved).toMatchObject({ version: 2, establishment: { name: 'Sede Isla', timeZone: 'Pacific/Galapagos' } });
    expect(moved.space).toEqual(saved.space);
    const db = await appClient();
    const row = await db.query('SELECT pais, zona_horaria FROM catalogo.recurso WHERE id = $1', [saved.id]);
    await db.end();
    expect(row.rows).toEqual([{ pais: 'EC', zona_horaria: 'Pacific/Galapagos' }]);

    const stale = problem(await admin.send('patch', url, { version: 1, name: 'Otro nombre' }).expect(409));
    expect(stale).toMatchObject({ code: 'VERSION_CONFLICT', current: { version: 2, name: 'Sala Los Ceibos' } });
    // Repetir lo que ya está guardado (se perdió la respuesta) no es un choque.
    await admin.send('patch', url, { version: 1, establishmentId: island.establishmentId }).expect(200);
    const space = { capacity: 8, features: [] };
    expect(resource(await admin.send('patch', url, { version: 2, space }).expect(200))).toMatchObject({
      version: 3,
      space: { capacity: 8, features: [] },
    });

    const other = business();
    await admin.send('patch', url, { version: 3, establishmentId: other.place.establishmentId }).expect(404);
    const closed = addPlace({ active: false });
    await admin.send('patch', url, { version: 3, establishmentId: closed.establishmentId }).expect(422);
    // Si el suyo se desactivó, lo demás se puede corregir igual.
    island.active = false;
    await admin.send('patch', url, { version: 3, name: 'Sala Manglar' }).expect(200);
  });

  it('archivar oculta sin borrar', async () => {
    const { admin, member, url, root, saved, photo } = await registered();
    const id = randomUUID();
    await admin.putImage(photo(id), image).expect(201);
    const before = await stored();
    await member.send('delete', url).expect(403);
    await admin.send('delete', url).expect(204);
    await admin.send('delete', url).expect(204);
    await admin.get(url).expect(404);
    await admin.get(`${photo(id)}/page`).expect(404);
    await admin.send('patch', url, { version: 1, name: 'Nada' }).expect(404);
    await admin.putImage(photo(randomUUID()), image).expect(404);
    expect(list(await admin.get(root).expect(200))).toEqual([]);
    expect(await stored()).toEqual(before);
    const db = await appClient();
    const rows = await db.query('SELECT archivado_en FROM catalogo.recurso WHERE id = $1', [saved.id]);
    await expect(db.query('DELETE FROM catalogo.recurso WHERE id = $1', [saved.id])).rejects.toMatchObject({ code: '42501' });
    await db.end();
    expect(rows.rows[0]).toMatchObject({ archivado_en: expect.any(Date) as Date });
  });
});

describe('fotos del recurso', () => {
  const photos = async (b: { admin: ReturnType<typeof t.person>; url: string }) =>
    resource(await b.admin.get(b.url).expect(200)).photos;

  it('se guardan en dos tamaños, se entregan al negocio y no cambian la versión del espacio', async () => {
    const b = await registered();
    const id = randomUUID();
    await b.admin.putImage(b.photo(id), image).expect(201);
    for (const [size, width] of [['list', 480], ['page', 1600]] as const) {
      const res = await b.member.get(`${b.photo(id)}/${size}`).buffer(true).parse((r, done) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => done(null, Buffer.concat(chunks)));
      }).expect(200);
      expect((await sharp(res.body as Buffer).metadata()).width).toBe(width);
    }
    await b.admin.send('patch', b.photo(id), { altText: 'La mesa vista desde la puerta' }).expect(200);
    expect(await photos(b)).toEqual([expect.objectContaining({ id, altText: 'La mesa vista desde la puerta' })]);
    await b.admin.send('patch', b.photo(id), { altText: 'x\u200b' }).expect(400);
    // Los datos abiertos antes de subir fotos se pueden guardar: no hay choque falso.
    await b.admin.send('patch', b.url, { version: 1, name: 'Sala Guayacán' }).expect(200);
    expect(list(await b.admin.get(b.root).expect(200))[0]).toMatchObject({ photo: { id }, photoCount: 1 });
  });

  it('repetir una subida no la duplica', async () => {
    const b = await registered();
    const id = randomUUID();
    await b.admin.putImage(b.photo(id), image).expect(201);
    const before = await stored();
    await b.admin.putImage(b.photo(id), image).expect(201);
    const [one, two] = await Promise.all([b.admin.putImage(b.photo(id), image), b.admin.putImage(b.photo(id), image)]);
    expect([one.status, two.status]).toEqual([201, 201]);
    expect(await photos(b)).toHaveLength(1);
    expect(await stored()).toEqual(before);
  });

  it('nunca pasan de 10, ni subiendo dos a la vez', async () => {
    const b = await registered();
    for (let i = 0; i < 9; i += 1) await b.admin.putImage(b.photo(randomUUID()), image).expect(201);
    const both = await Promise.all([
      b.admin.putImage(b.photo(randomUUID()), image),
      b.admin.putImage(b.photo(randomUUID()), image),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(problem(both.find((r) => r.status === 409) ?? { body: {} }).code).toBe('PHOTO_LIMIT');
    expect(await photos(b)).toHaveLength(10);
    const before = await stored();
    await b.admin.putImage(b.photo(randomUUID()), image).expect(409);
    expect(await stored()).toEqual(before);
  }, 60_000);

  it('se ordenan y se quitan', async () => {
    const b = await registered();
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    for (const id of ids) await b.admin.putImage(b.photo(id), image).expect(201);
    const [a, m, z] = ids as [string, string, string];
    const order = async () => (await photos(b)).map((p) => p.id);
    await b.admin.send('patch', b.photo(z), { position: 1 }).expect(200);
    expect(await order()).toEqual([z, a, m]);
    await b.admin.send('patch', b.photo(z), { position: 10 }).expect(200);
    expect(await order()).toEqual([a, m, z]);
    await b.admin.send('patch', b.photo(z), { position: 11 }).expect(400);
    await b.member.send('patch', b.photo(z), { position: 1 }).expect(403);
    await b.member.send('delete', b.photo(m)).expect(403);
    const count = (await stored()).length;
    await b.admin.send('delete', b.photo(m)).expect(204);
    expect(await order()).toEqual([a, z]);
    expect(await stored()).toHaveLength(count - 2);
    await b.admin.send('delete', b.photo(m)).expect(404);
  });

  it('mezclar ids de dos negocios responde 404 y no toca nada', async () => {
    const mine = await registered();
    const theirs = await registered();
    const id = randomUUID();
    await theirs.admin.putImage(theirs.photo(id), image).expect(201);
    const before = await stored();
    const crossed = `/companies/${mine.companyId}/resources/${theirs.saved.id}`;
    await mine.admin.get(crossed).expect(404);
    await mine.admin.send('patch', crossed, { version: 1, name: 'Mía' }).expect(404);
    await mine.admin.send('delete', crossed).expect(404);
    await mine.admin.putImage(`${crossed}/photos/${randomUUID()}`, image).expect(404);
    await mine.admin.get(`${crossed}/photos/${id}/page`).expect(404);
    // Mi recurso con la foto del otro.
    await mine.admin.get(`${mine.photo(id)}/page`).expect(404);
    await mine.admin.putImage(mine.photo(id), image).expect(404);
    await mine.admin.send('patch', mine.photo(id), { altText: 'Mía' }).expect(404);
    await mine.admin.send('delete', mine.photo(id)).expect(404);
    await mine.admin.get(`${mine.url}/photos/no-es-un-id/page`).expect(404);
    expect(await stored()).toEqual(before);
    expect(await photos(theirs)).toEqual([expect.objectContaining({ id, altText: '' })]);
  });

  it('una foto rechazada no deja nada', async () => {
    const b = await registered();
    const before = await stored();
    const res = await b.admin.putImage(b.photo(randomUUID()), Buffer.from('no soy una foto')).expect(415);
    expect(problem(res).code).toBe('PHOTO_TYPE');
    expect(await photos(b)).toEqual([]);
    expect(await stored()).toEqual(before);
  });

  it('la limpieza diaria conserva las fotos de los recursos', async () => {
    const b = await registered();
    await b.admin.putImage(b.photo(randomUUID()), image).expect(201);
    const before = await stored();
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    for (const name of before) await utimes(path.join(t.photosDir, name), old, old);
    await t.app.get(CleanupService).runOnce();
    const [kept] = await photos(b);
    await b.admin.get(`${b.photo(String(kept?.id))}/page`).expect(200);
    await b.admin.get(`${b.photo(String(kept?.id))}/list`).expect(200);
  });

  it('logos y fotos de recursos comparten el turno: una a la vez en todo el servicio', async () => {
    const b = await registered();
    // Un logo que anuncia la foto entera, envía una parte y se queda ahí: tiene el turno.
    const holder = httpRequest(`${t.base}/companies/${b.companyId}/logo?version=0`, {
      method: 'PUT',
      headers: { Cookie: b.admin.cookie, Origin: ORIGIN, 'Content-Type': 'image/jpeg', 'Content-Length': image.length },
    });
    holder.on('error', () => undefined);
    holder.write(image.subarray(0, 100));
    await new Promise((resolve) => setTimeout(resolve, 300));
    let answered = false;
    const upload = b.admin.putImage(b.photo(randomUUID()), image).then((res) => {
      answered = true;
      return res.status;
    });
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(answered).toBe(false);
    holder.destroy();
    expect(await upload).toBe(201);
  });
});
