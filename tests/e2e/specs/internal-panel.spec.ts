// R2B T314: activar, entrar y el panel; un cliente que abre /interno ve "página no encontrada".
// La activación y el panel se recorren con respuestas simuladas A PROPÓSITO: con respuestas reales habría que crear un
// administrador en la base local, y después el comando del primer administrador se negaría a crear el tuyo. El
// servidor real de esos pasos se prueba en apps/svc-identity/test/activation.int-spec.ts.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { createAccount, expectNoSideScroll, newEmail } from '../support/team.js';

const TOKEN = 'e'.repeat(43);
const PERSON = { fullName: 'Persona Administradora de Ejemplo', email: 'administradora.de.ejemplo@ejemplo.com' };
const PERMISSIONS = ['CLIENTES_BLOQUEAR', 'CUENTAS_ADMINISTRAR', 'HISTORIAL_VER'];
const ME = {
  id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  ...PERSON,
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['ADMIN_GENERAL'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions: PERMISSIONS,
};
const problem = (status: number, code: string) => ({
  status,
  contentType: 'application/problem+json',
  body: JSON.stringify({ type: 'about:blank', title: 'x', status, code, correlationId: 'c' }),
});

const notFound = (page: Page) => expect(page.getByRole('heading', { name: 'Página no encontrada' })).toBeVisible();

async function expectNotStored(page: Page) {
  const storage = await page.evaluate(() => JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]));
  expect(storage).not.toContain(TOKEN);
  expect(page.url()).not.toContain(TOKEN);
}

async function screens(page: Page, expectAccessible: () => Promise<void>) {
  let signedIn = false;
  await page.route('**/api/identity/activations/check', (route) => route.fulfill({ json: PERSON }));
  await page.route('**/api/identity/activations', (route) => route.fulfill({ status: 204 }));
  await page.route('**/api/identity/me', (route) =>
    signedIn ? route.fulfill({ json: ME }) : route.fulfill(problem(401, 'UNAUTHENTICATED')),
  );
  await page.route('**/api/identity/sessions', (route) => {
    signedIn = true;
    return route.fulfill({ json: ME });
  });
  await page.route('**/api/identity/panel', (route) =>
    route.fulfill({
      json: { roles: [{ code: 'ADMIN_GENERAL', name: 'Administrador general' }], permissions: PERMISSIONS, activeAccounts: 3 },
    }),
  );

  await page.route('**/api/organizations/reviews/summary', (route) => route.fulfill({ json: { toReview: 2, toDecide: 1 } }));

  await page.goto(`/activar#t=${TOKEN}`);
  await expect(page.getByText(PERSON.email)).toBeVisible();
  await expectNotStored(page);
  await expectAccessible();
  await expectNoSideScroll(page);

  await page.getByLabel(/^Contraseña nueva/).fill('mapa lento de una tarde violeta');
  await page.getByRole('button', { name: 'Activar mi cuenta' }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await expect(page.getByText('Tu cuenta está activa.', { exact: false })).toBeVisible();
  await expectNotStored(page);

  await page.getByLabel('Correo electrónico').fill(PERSON.email);
  await page.getByLabel('Contraseña', { exact: true }).fill('mapa lento de una tarde violeta');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/interno$/);
  await expect(page.getByRole('heading', { name: 'Panel interno' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cuentas internas' })).toBeVisible();
  await expect(page.getByText('3 cuentas activas')).toBeVisible();
  // De los negocios, el administrador general ve solo la cantidad (FR-038).
  await expect(page.getByRole('heading', { name: 'Negocios' })).toBeVisible();
  await expect(page.getByText('2 negocios por revisar')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir negocios' })).toHaveCount(0);
  await expectAccessible();
  await expectNoSideScroll(page);
}

test.describe('Panel interno', () => {
  test('activar, entrar y ver las secciones del rol', async ({ page, expectAccessible }) => {
    await screens(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('activar y entrar', async ({ page, expectAccessible }) => {
      await screens(page, expectAccessible);
    });
  });

  test('sin sesión, /interno no existe y el servidor responde 404', async ({ page }) => {
    const answer = page.waitForResponse('**/api/identity/panel');
    await page.goto('/interno');
    expect((await answer).status()).toBe(404);
    await notFound(page);
    await expect(page).toHaveURL(/\/interno$/);
  });

  test('a un cliente le pasa lo mismo', async ({ page, expectAccessible }) => {
    await page.goto('/registro');
    await createAccount(page, 'Carla Cliente', newEmail());
    await expect(page).toHaveURL(/\/bienvenida$/);
    const answer = page.waitForResponse('**/api/identity/panel');
    await page.goto('/interno');
    expect((await answer).status()).toBe(404);
    await notFound(page);
    await expectAccessible();
    await expectNoSideScroll(page);
    expect((await page.request.get('/api/identity/panel')).status()).toBe(404);
  });

  test('un enlace que no sirve no muestra ningún dato (servidor real)', async ({ page, expectAccessible }) => {
    await page.route('**/api/organizations/reviews/summary', (route) => route.fulfill({ json: { toReview: 2, toDecide: 1 } }));

  await page.goto(`/activar#t=${TOKEN}`);
    await expect(page.getByText('Este enlace ya no sirve')).toBeVisible();
    await expectNotStored(page);
    await expectAccessible();
  });
});
