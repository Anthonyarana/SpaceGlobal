// R3 T421: registrar un espacio (spec 004, historia 1), con axe y desde 320 px. La primera parte es contra los servicios
// reales. Para registrar hace falta un negocio verificado, y aquí no se crean cuentas internas en la base local: esa
// parte responde con datos simulados (el servidor real se prueba en apps/svc-catalog/test).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { phonePhoto } from '../support/photo.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const PLACE = {
  id: '0193f3a8-6b5e-7cc2-9a65-000000000001',
  name: 'Sede Centro con un nombre bastante largo',
  location: { country: 'EC', division: 'LOSRIOS', city: 'QUEVEDO' },
  address: 'Calle Uno 100',
  timeZone: 'America/Guayaquil',
  active: true,
  version: 1,
};
const RESOURCE = '0193f3a8-6b5e-7cc2-9a65-000000000002';

interface Photo {
  id: string;
  altText: string;
  width: number;
  height: number;
}
interface Saved {
  id: string;
  kind: 'SPACE';
  categoryCode: string;
  name: string;
  description: string;
  version: number;
  space: { capacity: number; features: unknown[] };
  establishment: object;
  photos: Photo[];
}

/** Un catálogo en memoria para el recorrido. */
async function mockVerifiedCompany(page: Page, image: Buffer) {
  const state = { resource: null as Saved | null, fail: 0, sent: [] as string[] };
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}\/establishments$/, (route) =>
    route.fulfill({ json: [PLACE] }),
  );
  await page.route(/\/api\/catalog\/companies\/[^/]+\/resources(\/.*)?$/, (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.split('/resources')[1] ?? '';
    const [, id, , photoId, size] = path.split('/');
    const resource = state.resource;
    if (size) return route.fulfill({ contentType: 'image/jpeg', body: image });
    if (method !== 'GET') {
      state.sent.push(`${method} ${photoId ? 'foto' : id ? 'recurso' : 'recursos'}`);
      if (state.fail) return route.fulfill({ status: state.fail, contentType: 'text/html', body: '<html></html>' });
    }
    if (!id && method === 'GET') {
      const items = resource
        ? [
            {
              id: resource.id,
              kind: 'SPACE',
              categoryCode: resource.categoryCode,
              name: resource.name,
              establishmentName: PLACE.name,
              establishmentActive: true,
              photo: resource.photos[0] ?? null,
              photoCount: resource.photos.length,
            },
          ]
        : [];
      return route.fulfill({ json: { items } });
    }
    if (!id) {
      const body = request.postDataJSON() as Saved & { establishmentId: string };
      state.resource = {
        id: RESOURCE,
        kind: 'SPACE',
        categoryCode: body.categoryCode,
        name: body.name,
        description: body.description,
        version: 1,
        space: body.space,
        establishment: {
          id: PLACE.id,
          name: PLACE.name,
          active: true,
          ...PLACE.location,
          timeZone: PLACE.timeZone,
        },
        photos: [],
      };
      return route.fulfill({ status: 201, json: state.resource });
    }
    if (!resource) return route.fulfill({ status: 404, json: {} });
    if (photoId) {
      const at = resource.photos.findIndex((p) => p.id === photoId);
      if (method === 'PUT') {
        const photo = { id: photoId, altText: '', width: 480, height: 960 };
        resource.photos.push(photo);
        return route.fulfill({ status: 201, json: photo });
      }
      if (method === 'DELETE') {
        resource.photos.splice(at, 1);
        return route.fulfill({ status: 204 });
      }
      const change = request.postDataJSON() as { position?: number; altText?: string };
      const photo = resource.photos[at] as Photo;
      if (change.altText !== undefined) photo.altText = change.altText;
      if (change.position) resource.photos.splice(change.position - 1, 0, ...resource.photos.splice(at, 1));
      return route.fulfill({ json: { photos: resource.photos } });
    }
    if (method === 'PATCH') {
      const { version, ...change } = request.postDataJSON() as Partial<Saved> & { version: number };
      Object.assign(resource, change, { version: version + 1 });
    }
    return route.fulfill({ json: resource });
  });
  return state;
}

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `recursos.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  await page.getByRole('link', { name: 'Volver al negocio' }).click();
  await page.getByRole('link', { name: 'Mis recursos' }).click();
  // Real: el negocio todavía no está verificado y el catálogo no tiene nada suyo.
  await expect(page.getByRole('heading', { level: 1, name: 'Mis recursos' })).toBeVisible();
  await expect(page.getByText(/cuando el negocio esté verificado/)).toBeVisible();
  await expect(page.getByText('Todavía no has registrado recursos.')).toBeVisible();
  await check();

  const image = await phonePhoto(page, 64, 64);
  const state = await mockVerifiedCompany(page, image);
  await page.reload();
  await page.getByRole('link', { name: 'Registrar un espacio' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Registrar un espacio' })).toBeVisible();
  // Real: los tipos de espacio vienen del catálogo.
  await page.getByLabel('Tipo de espacio').selectOption({ label: 'Salón de eventos' });
  await page.getByLabel('Establecimiento').selectOption({ label: PLACE.name });
  await page.getByLabel(/^Nombre/).fill('Salón principal');
  await page.getByLabel(/^Descripción/).fill('Con luz natural y aire acondicionado.');
  await page.getByLabel(/^Aforo/).fill('80');
  await page.getByRole('button', { name: 'Agregar característica' }).click();
  await expect(page.getByLabel('Característica 1')).toBeFocused();
  await page.getByLabel('Característica 1').fill('Aire acondicionado');
  await check();

  // Sin fotos no se envía nada, y el foco va a elegirlas.
  await page.getByRole('button', { name: 'Registrar espacio' }).click();
  await expect(page.getByLabel('Elegir fotos')).toBeFocused();
  expect(state.sent).toEqual([]);

  const photo = await phonePhoto(page, 1200, 600);
  await page
    .getByLabel('Elegir fotos')
    .setInputFiles([1, 2, 3].map((n) => ({ name: `sala-${n}.jpg`, mimeType: 'image/jpeg', buffer: photo })));
  await expect(page.getByRole('img', { name: /Foto nueva/ })).toHaveCount(3);
  await page.getByLabel('Descripción de la foto nueva 1').fill('Vista desde la entrada');
  await check();

  // La sesión vence: ni lo escrito ni las fotos se pierden.
  state.fail = 401;
  await page.getByRole('button', { name: 'Registrar espacio' }).click();
  await expect(page.getByRole('alert')).toContainText('Tu sesión terminó');
  await expect(page.getByLabel(/^Nombre/)).toHaveValue('Salón principal');
  await expect(page.getByRole('img', { name: /Foto nueva/ })).toHaveCount(3);
  await check();

  state.fail = 0;
  await page.getByRole('button', { name: 'Registrar espacio' }).click();
  // Debajo cargan el horario y los bloqueos, que también se anuncian como estado.
  await expect(page.getByRole('status').filter({ hasText: 'Se guardó el espacio en borrador.' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/recursos/${RESOURCE}$`));
  await expect(page.getByLabel('Descripción de la foto 1')).toHaveValue('Vista desde la entrada');
  await check();

  // Ordenar solo con el teclado: el foco sigue a la foto.
  const first = state.resource?.photos[0]?.id;
  await page.getByRole('button', { name: 'Mover la foto 1 después' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Mover la foto 2 después' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Mover la foto 3 antes' })).toBeFocused();
  expect(state.resource?.photos[2]?.id).toBe(first);
  await check();

  await page.getByRole('button', { name: 'Quitar la foto 3' }).press('Enter');
  await expect(page.getByRole('group', { name: '¿Quitar la foto 3?' })).toBeFocused();
  await check();
  await page.getByRole('button', { name: 'Sí, quitarla' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Fotos' })).toBeFocused();
  await expect(page.getByRole('button', { name: /^Quitar la foto/ })).toHaveCount(2);

  await page.getByRole('link', { name: 'Volver a mis recursos' }).click();
  await expect(page.getByRole('link', { name: 'Salón principal' })).toBeVisible();
  await expect(page.getByText('Borrador')).toBeVisible();
  await check();
}

test.describe('Registrar un espacio', () => {
  // Recorrido largo: en una PC lenta pasa del minuto.
  test.slow();
  test('con sus fotos, sin perder nada, y ordenarlas con el teclado', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
