// R3 T415: logo del negocio e iniciales (spec 004, FR-034 y FR-026), con axe y desde 320 px. La primera parte es contra
// los servicios reales. Para poner un logo hace falta un negocio verificado, y aquí no se crean cuentas internas en la
// base local: esa parte responde con datos simulados (el servidor real se prueba en apps/svc-catalog/test).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { phonePhoto } from '../support/photo.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const LOGO = '0193f3a8-6b5e-7cc2-9a65-000000000001';

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  // Un correo largo y sin espacios: en 320 px no puede ensanchar la página de la cuenta.
  await createAccount(page, 'Ana Pérez', `correo.bastante.largo.de.una.persona.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  await page.getByRole('link', { name: 'Volver al negocio' }).click();
  const card = page.getByRole('region', { name: 'Logo' });
  // Real: el catálogo contesta que no hay logo y el negocio todavía no está verificado.
  await expect(card.getByText('EP', { exact: true })).toBeVisible();
  await expect(card.getByText(/cuando el negocio esté verificado/)).toBeVisible();
  await check();

  let profile = { publicName: null as string | null, logoId: null as string | null, version: 0 };
  let failWith = 0;
  const sent: string[] = [];
  const small = await phonePhoto(page, 64, 64);
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route('**/api/catalog/companies/*/profile', (route) => route.fulfill({ json: profile }));
  await page.route('**/api/catalog/companies/*/logo**', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ contentType: 'image/jpeg', body: small });
    sent.push(`${request.method()} ${new URL(request.url()).search}`);
    if (failWith) return route.fulfill({ status: failWith, contentType: 'text/html', body: '<html></html>' });
    const put = request.method() === 'PUT';
    profile = { publicName: null, logoId: put ? LOGO : null, version: profile.version + 1 };
    return put ? route.fulfill({ json: profile }) : route.fulfill({ status: 204 });
  });
  await page.reload();

  const photo = await phonePhoto(page);
  await card.getByLabel('Elegir logo').setInputFiles({ name: 'celular.jpg', mimeType: 'image/jpeg', buffer: photo });
  const preview = card.getByRole('img', { name: 'Vista previa del logo' });
  await expect(preview).toBeVisible();
  // Derecha: la foto de 4000 × 2000 girada se ve alta, no ancha.
  const size = await preview.evaluate((c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
  expect(size).toEqual([96, 192]);
  await check();

  failWith = 401;
  await card.getByRole('button', { name: 'Guardar logo' }).click();
  await expect(card.getByRole('alert')).toContainText('Tu sesión terminó');
  await expect(preview).toBeVisible();
  await check();

  failWith = 0;
  await card.getByRole('button', { name: 'Guardar logo' }).click();
  await expect(card.getByRole('status')).toHaveText('Se guardó el logo.');
  await expect(card.getByRole('img', { name: /Logo de/ })).toBeVisible();
  await check();

  await card.getByRole('button', { name: 'Quitar el logo' }).click();
  await check();
  await card.getByRole('button', { name: 'Sí, quitarlo' }).click();
  await expect(card.getByRole('status')).toHaveText('Se quitó el logo.');
  await expect(card.getByText('EP', { exact: true })).toBeVisible();
  expect(sent).toEqual(['PUT ?version=0', 'PUT ?version=0', 'DELETE ?version=1']);

  await page.goto('/cuenta');
  await expect(page.locator('#main').getByText('AP', { exact: true })).toBeVisible();
  await check();
}

test.describe('Logo del negocio', () => {
  // Recorrido largo: en una PC lenta pasa del minuto.
  test.slow();
  test('ponerlo desde una foto de celular, sin perderla, y quitarlo', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
