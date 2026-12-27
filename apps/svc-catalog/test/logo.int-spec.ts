// R3 T410: logo del negocio (FR-034, FR-032, FR-026). Imágenes generadas aquí; los servidores de identidad y de
// organizaciones son falsos.
import { randomUUID } from 'node:crypto';
import { readdir, utimes, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CleanupService } from '../src/images/cleanup.service.js';
import { ORIGIN, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
let image: Buffer;
beforeAll(async () => {
  t = await startCatalogApp();
  image = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#0e5a6e' } }).jpeg().toBuffer();
});
afterAll(() => t.close());

type Body = { logoId: string | null; version: number; publicName: string | null; code?: string; current?: Body };
const body = (res: { body: unknown }) => res.body as Body;
const stored = async () => (await readdir(t.photosDir)).filter((name) => name.endsWith('.webp')).sort();
const filesOf = async (id: string | null) => (await stored()).filter((name) => name.startsWith(String(id)));
const temporaries = () => readdir(path.join(t.photosDir, '.tmp'));
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withLogo() {
  const business = t.business();
  const saved = body(await business.admin.putLogo(business.companyId, image, 0).expect(200));
  return { ...business, saved };
}

/** Una carga que anuncia la foto entera, envía una parte y se queda ahí. */
function stalled(companyId: string, cookie: string, version = 0) {
  const req = httpRequest(`${t.base}/companies/${companyId}/logo?version=${version}`, {
    method: 'PUT',
    headers: { Cookie: cookie, Origin: ORIGIN, 'Content-Type': 'image/jpeg', 'Content-Length': image.length },
  });
  const status = new Promise<number>((resolve) => {
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', () => resolve(0));
  });
  req.write(image.subarray(0, 100));
  return { status, cut: () => req.destroy() };
}

describe('logo del negocio', () => {
  it('se guarda en dos tamaños y lo ven quienes son del negocio', async () => {
    const { companyId, member, saved } = await withLogo();
    expect(saved).toEqual({ publicName: null, logoId: expect.any(String) as string, version: 1 });
    expect(await filesOf(saved.logoId)).toEqual([`${saved.logoId}-list.webp`, `${saved.logoId}-page.webp`]);
    const res = await member.logo(companyId).buffer(true).parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    }).expect(200);
    expect((await sharp(res.body as Buffer).metadata()).width).toBe(256);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['cache-control']).toBe('private, max-age=300');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Number(res.headers['content-length'])).toBe((res.body as Buffer).length);
    const etag = String(res.headers['etag']);
    await member.logo(companyId).set('If-None-Match', etag).expect(304);
    await member.logo(companyId, 'list').expect(200);
    await member.logo(companyId, 'enorme').expect(404);
  });

  it('solo el negocio: los demás reciben 404 y no se toca nada', async () => {
    const { companyId, member, adminWith } = await withLogo();
    const before = await stored();
    const outsider = t.person();
    await outsider.logo(companyId).expect(404);
    await outsider.putLogo(companyId, image, 1).expect(404);
    await outsider.removeLogo(companyId, 1).expect(404);
    await t.staff(['NEGOCIOS_VER']).logo(companyId).expect(404);
    await member.putLogo(companyId, image, 1).expect(403);
    await member.removeLogo(companyId, 1).expect(403);
    await adminWith({ legalPending: true }).logo(companyId).expect(403);
    await adminWith({ countryRequired: true }).putLogo(companyId, image, 1).expect(403);
    await adminWith({ accountType: 'INTERNAL' }).putLogo(companyId, image, 1).expect(404);
    await t.anonymous().get(`/companies/${companyId}/logo/page`).expect(401);
    expect(await stored()).toEqual(before);
  });

  it('sin verificar no se puede poner, y desde otro origen tampoco', async () => {
    const unverified = t.business({ verified: false });
    expect(body(await unverified.admin.putLogo(unverified.companyId, image, 0).expect(403)).code).toBe('COMPANY_NOT_VERIFIED');
    const { companyId, admin } = t.business();
    await admin.putLogo(companyId, image, 0, 'https://otro.example').expect(403);
    await admin.logo(companyId).expect(404);
  });

  it('cambiarlo borra el anterior; el nombre y el logo comparten la versión', async () => {
    const { companyId, admin, saved } = await withLogo();
    await admin.rename(companyId, { publicName: 'Con Logo', version: 1 }).expect(200);
    const next = body(await admin.putLogo(companyId, image, 2).expect(200));
    expect(next).toMatchObject({ publicName: 'Con Logo', version: 3 });
    expect(next.logoId).not.toBe(saved.logoId);
    expect(await filesOf(saved.logoId)).toEqual([]);
    expect(body(await admin.profile(companyId)).logoId).toBe(next.logoId);
  });

  it('con una versión vieja da 409, devuelve los datos actuales y no deja archivos', async () => {
    const { companyId, admin, saved } = await withLogo();
    const before = await stored();
    const put = body(await admin.putLogo(companyId, image, 0).expect(409));
    expect(put.code).toBe('VERSION_CONFLICT');
    expect(put.current).toEqual(saved);
    await admin.removeLogo(companyId, 0).expect(409);
    await admin.putLogo(companyId, image, Number.NaN).expect(400);
    await admin.removeLogo(companyId, -1).expect(400);
    expect(await stored()).toEqual(before);
  });

  it('dos cargas a la vez sobre la misma versión: gana una y solo queda su archivo', async () => {
    const { companyId, admin } = t.business();
    const before = (await stored()).length;
    const both = await Promise.all([admin.putLogo(companyId, image, 0), admin.putLogo(companyId, image, 0)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await stored()).length).toBe(before + 2);
  });

  it.each([
    ['pesa más de 5 MB', () => Buffer.concat([image, Buffer.alloc(5 * 1024 * 1024)]), 413, 'PHOTO_TOO_LARGE'],
    ['no es JPG ni PNG', () => Buffer.from('GIF89a, o lo que sea'), 415, 'PHOTO_TYPE'],
    ['está cortada', () => image.subarray(0, 700), 422, 'PHOTO_DAMAGED'],
  ])('una foto que %s se rechaza y queda el logo anterior', async (_, make, status, code) => {
    const { companyId, admin, saved } = await withLogo();
    const before = await stored();
    expect(body(await admin.putLogo(companyId, make(), 1).expect(status)).code).toBe(code);
    expect(body(await admin.profile(companyId))).toEqual(saved);
    expect(await stored()).toEqual(before);
    expect(await temporaries()).toEqual([]);
    await admin.putLogo(companyId, image, 1).expect(200);
  });

  it('una carga cortada conserva el logo anterior y libera el turno', async () => {
    const { companyId, admin, saved } = await withLogo();
    const cut = stalled(companyId, admin.cookie, 1);
    await pause(200);
    cut.cut();
    await pause(100);
    expect(body(await admin.profile(companyId))).toEqual(saved);
    await admin.putLogo(companyId, image, 1).timeout(5000).expect(200);
  });

  it('1 a la vez y 4 esperan: la siguiente recibe 503 con Retry-After', async () => {
    const { companyId, admin } = t.business();
    const holding = [];
    for (let i = 0; i < 5; i += 1) {
      holding.push(stalled(companyId, admin.cookie));
      await pause(100);
    }
    const res = await admin.putLogo(companyId, image, 0).expect(503);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    for (const upload of holding) upload.cut();
    await pause(300);
    await admin.putLogo(companyId, image, 0).timeout(5000).expect(200);
  });

  it('quitarlo borra los archivos; repetirlo no es un error', async () => {
    const { companyId, admin, saved } = await withLogo();
    await admin.removeLogo(companyId, 1).expect(204);
    expect(body(await admin.profile(companyId))).toEqual({ publicName: null, logoId: null, version: 2 });
    expect(await filesOf(saved.logoId)).toEqual([]);
    await admin.logo(companyId).expect(404);
    await admin.removeLogo(companyId, 1).expect(204);
  });

  it('la limpieza borra lo que no tiene registro, pero no lo reciente ni lo que está en uso', async () => {
    const { saved } = await withLogo();
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const orphan = randomUUID();
    const recent = randomUUID();
    const leftover = path.join(t.photosDir, '.tmp', 'resto');
    for (const name of [`${orphan}-list.webp`, `${orphan}-page.webp`, `${recent}-page.webp`]) {
      await writeFile(path.join(t.photosDir, name), 'x');
    }
    await writeFile(leftover, 'x');
    for (const name of [...(await filesOf(saved.logoId)), `${orphan}-list.webp`, `${orphan}-page.webp`]) {
      await utimes(path.join(t.photosDir, name), old, old);
    }
    await utimes(leftover, old, old);
    await t.app.get(CleanupService).runOnce();
    expect(await filesOf(orphan)).toEqual([]);
    expect(await filesOf(recent)).toHaveLength(1);
    expect(await filesOf(saved.logoId)).toHaveLength(2);
    expect(await temporaries()).toEqual([]);
  });
});
