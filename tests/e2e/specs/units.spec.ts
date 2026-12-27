// R3 T425: equipos, mobiliario, servicios y personal (spec 004, historia 2), con axe y desde 320 px. La cuenta y el
// negocio son reales. Para registrar hace falta un negocio verificado, y aquí no se crean cuentas internas en la base
// local: el catálogo responde con datos simulados (el servidor real se prueba en apps/svc-catalog/test).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { phonePhoto } from '../support/photo.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const PLACE = {
  id: '0193f3a8-6b5e-7cc2-9a65-000000000001',
  name: 'Sede Centro',
  location: { country: 'EC', division: 'LOSRIOS', city: 'QUEVEDO' },
  address: 'Calle Uno 100',
  timeZone: 'America/Guayaquil',
  active: true,
  version: 1,
};

interface Saved {
  id: string;
  kind: string;
  categoryCode: string;
  name: string;
  description: string;
  version: number;
  quantity: number;
  establishment: object;
  photos: object[];
}

/** Un catálogo en memoria para el recorrido. */
async function mockVerifiedCompany(page: Page, image: Buffer) {
  const resources: Saved[] = [];
  const units = new Map<string, Array<{ id: string; code: string; establishmentName: string }>>();
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}\/establishments$/, (route) =>
    route.fulfill({ json: [PLACE] }),
  );
  await page.route(/\/api\/catalog\/companies\/[^/]+\/units\/[^/]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const { code } = route.request().postDataJSON() as { code: string };
    const all = [...units.values()].flat();
    if (all.some((u) => u.id !== id && u.code.toLowerCase() === code.toLowerCase())) {
      return route.fulfill({
        status: 409,
        contentType: 'application/problem+json',
        body: JSON.stringify({ type: 'about:blank', title: 'x', status: 409, code: 'CODE_TAKEN', correlationId: id }),
      });
    }
    const unit = all.find((u) => u.id === id) as { code: string };
    unit.code = code;
    return route.fulfill({ json: unit });
  });
  await page.route(/\/api\/catalog\/companies\/[^/]+\/resources(\/.*)?(\?.*)?$/, (route) => {
    const request = route.request();
    const method = request.method();
    const url = new URL(request.url());
    const [, id, part, photoId, size] = (url.pathname.split('/resources')[1] ?? '').split('/');
    const resource = resources.find((r) => r.id === id);
    if (size) return route.fulfill({ contentType: 'image/jpeg', body: image });
    if (!id && method === 'GET') {
      const items = resources.map((r) => ({
        id: r.id,
        kind: r.kind,
        categoryCode: r.categoryCode,
        name: r.name,
        establishmentName: PLACE.name,
        establishmentActive: true,
        photo: r.photos[0] ?? null,
        photoCount: r.photos.length,
        quantity: r.quantity,
      }));
      return route.fulfill({ json: { items } });
    }
    if (!id) {
      const { establishmentId: _, ...body } = request.postDataJSON() as Saved & { establishmentId: string };
      const saved: Saved = {
        ...body,
        version: 1,
        establishment: { id: PLACE.id, name: PLACE.name, active: true, ...PLACE.location, timeZone: PLACE.timeZone },
        photos: [],
      };
      resources.push(saved);
      if (saved.kind === 'FURNITURE') {
        units.set(
          saved.id,
          Array.from({ length: saved.quantity }, (_, i) => ({
            id: randomUUID(),
            code: `SIL-${String(i + 1).padStart(4, '0')}`,
            establishmentName: PLACE.name,
          })),
        );
      }
      return route.fulfill({ status: 201, json: saved });
    }
    if (!resource) return route.fulfill({ status: 404, json: {} });
    if (part === 'units') {
      const at = Number(url.searchParams.get('page'));
      const all = units.get(resource.id) ?? [];
      return route.fulfill({
        json: { items: all.slice((at - 1) * 50, at * 50), total: all.length, page: at, pageSize: 50 },
      });
    }
    if (photoId && method === 'PUT') {
      const photo = { id: photoId, altText: '', width: 480, height: 320 };
      resource.photos.push(photo);
      return route.fulfill({ status: 201, json: photo });
    }
    return route.fulfill({ json: resource });
  });
}

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `unidades.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  await page.getByRole('link', { name: 'Volver al negocio' }).click();
  await mockVerifiedCompany(page, await phonePhoto(page, 64, 64));
  await page.reload();
  await page.getByRole('link', { name: 'Mis recursos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mis recursos' })).toBeVisible();

  const register = 'Registrar equipo, mobiliario, servicio o personal';
  await page.getByRole('link', { name: register }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Registrar un recurso' })).toBeVisible();
  await page.getByLabel(/^Clase/).selectOption({ label: 'Mobiliario' });
  // Real: los tipos vienen del catálogo.
  await page.getByLabel(/^Tipo/).selectOption({ label: 'Sillas' });
  await page.getByLabel(/^Establecimiento/).selectOption({ label: PLACE.name });
  await page.getByLabel(/^Nombre/).fill('Silla de oficina');
  await page.getByLabel(/^Descripción/).fill('Con ruedas y apoyo para los brazos.');
  await page.getByLabel(/^Cantidad de unidades/).fill('1.000');
  await page.getByRole('button', { name: 'Registrar recurso' }).click();
  await expect(page.getByLabel(/^Cantidad de unidades/)).toBeFocused();
  await check();
  await page.getByLabel(/^Cantidad de unidades/).fill('60');
  const photo = await phonePhoto(page, 800, 600);
  await page.getByLabel('Elegir fotos').setInputFiles({ name: 'silla.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(page.getByRole('img', { name: /Foto nueva/ })).toBeVisible();
  await page.getByRole('button', { name: 'Registrar recurso' }).click();
  await expect(page.getByRole('status')).toHaveText('Se guardó el recurso en borrador.');
  await expect(page.getByText('SIL-0001', { exact: true })).toBeVisible();
  await expect(page.getByText('Página 1 de 2')).toBeVisible();
  await check();

  await page.getByRole('button', { name: 'Siguiente' }).press('Enter');
  await expect(page.getByText('SIL-0051', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Unidades' })).toBeFocused();

  await page.getByRole('button', { name: 'Cambiar el código de SIL-0051' }).press('Enter');
  const code = page.getByLabel('Código nuevo de SIL-0051');
  await expect(code).toBeFocused();
  await code.fill('sil-0001');
  await code.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Ya hay otra unidad');
  await expect(code).toHaveValue('sil-0001');
  await check();
  await code.fill('Silla de la entrada principal número 1');
  await code.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Cambiar el código de Silla de la entrada principal número 1' }),
  ).toBeFocused();
  await check();

  await page.getByRole('link', { name: 'Volver a mis recursos' }).click();
  await expect(page.getByText('60 unidades')).toBeVisible();
  await page.getByRole('link', { name: register }).click();
  await page.getByLabel(/^Clase/).selectOption({ label: 'Personal técnico' });
  await page.getByLabel(/^Tipo/).selectOption({ label: 'Sonidista' });
  await page.getByLabel(/^Establecimiento/).selectOption({ label: PLACE.name });
  await page.getByLabel(/^Nombre/).fill('Sonido para eventos');
  await page.getByLabel(/^Descripción/).fill('Manejo de parlantes y micrófonos.');
  await page.getByLabel(/^Cuántos puede atender/).fill('2');
  await expect(page.getByText(/No escribas nombres ni datos de personas/)).toBeVisible();
  await check();
  await page.getByRole('button', { name: 'Registrar recurso' }).click();
  await expect(page.getByRole('status')).toHaveText('Se guardó el recurso en borrador.');
  await expect(page.locator('[data-drawing="SOUND_TECHNICIAN"]')).toBeVisible();
  await check();

  await page.getByRole('link', { name: 'Volver a mis recursos' }).click();
  await expect(page.getByText('Atiende 2 a la vez')).toBeVisible();
  await expect(page.locator('[data-drawing="SOUND_TECHNICIAN"]')).toBeVisible();
  await check();
}

test.describe('Equipos, mobiliario, servicios y personal', () => {
  test('sillas con sus códigos y un sonidista sin foto', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
