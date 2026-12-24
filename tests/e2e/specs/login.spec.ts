// T052: entrar, volver a la página pedida y salir (historia 2; FR-009 a FR-014, FR-028, FR-030; SC-008).
// Las cuentas se crean por la API, con datos inventados (principio IX, regla 8), en un contexto aparte del
// navegador para que este empiece sin sesión.
import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';

const PASSWORD = 'caballo correcto batería grapa';
const FAILED = 'Correo o contraseña incorrectos. Tras 5 intentos fallidos, el acceso se bloquea 15 minutos.';
const ORIGIN = new URL(process.env['E2E_BASE_URL'] ?? 'https://localhost').origin;

async function createAccount(request: APIRequestContext): Promise<string> {
  const email = `ana.${randomUUID().slice(0, 8)}@ejemplo.com`;
  const docs = (await (await request.get('/api/identity/legal-documents')).json()) as Array<{ id: string; type: string }>;
  const id = (type: string) => docs.find((d) => d.type === type)?.id;
  const res = await request.post('/api/identity/accounts', {
    headers: { Origin: ORIGIN },
    data: {
      fullName: 'Ana Pérez',
      email,
      password: PASSWORD,
      isAdult: true,
      termsDocumentId: id('TERMS'),
      privacyDocumentId: id('PRIVACY'),
    },
  });
  expect(res.status(), 'cuenta de prueba creada').toBe(201);
  return email;
}

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test.describe('Iniciar y cerrar sesión', () => {
  test('la pantalla de acceso es accesible y su campo de contraseña admite gestores de contraseñas', async ({
    page,
    expectAccessible,
  }) => {
    await page.goto('/entrar');
    await expect(page.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeVisible();
    const password = page.getByLabel('Contraseña', { exact: true });
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveAttribute('autocomplete', 'current-password');
    await expect(page.getByLabel('Correo electrónico')).toHaveAttribute('autocomplete', 'username');
    await expect(page.getByRole('link', { name: 'Crear una cuenta' })).toHaveAttribute('href', '/registro');
    await expectAccessible();
  });

  test('escenarios 1 y 5: sin sesión, /cuenta lleva a entrar y, al entrar, vuelve a /cuenta', async ({
    page,
    request,
    expectAccessible,
  }) => {
    const email = await createAccount(request);
    await page.goto('/cuenta');
    await expect(page).toHaveURL(/\/entrar\?volver=%2Fcuenta$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Inicia sesión para ver esa página.');
    await expectAccessible();

    // Con el teclado (FR-028): Enter en el campo de contraseña envía el formulario.
    await page.getByLabel('Correo electrónico').fill(email);
    await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Contraseña', { exact: true }).press('Enter');

    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    expect(await page.evaluate(() => document.cookie)).not.toContain('sg_session');
  });

  test('sin página pedida, al entrar se llega a "Mi cuenta"', async ({ page, request }) => {
    const email = await createAccount(request);
    await page.goto('/entrar');
    await signIn(page, email);
    await expect(page).toHaveURL(/\/cuenta$/);
  });

  for (const target of ['https://evil.example/robar', '//evil.example/robar', '/\\evil.example', 'javascript:alert(1)']) {
    test(`solo vuelve a páginas del sitio: ignora volver=${target}`, async ({ page, request }) => {
      const email = await createAccount(request);
      await page.goto(`/entrar?volver=${encodeURIComponent(target)}`);
      await signIn(page, email);
      await expect(page).toHaveURL(/^https:\/\/[^/]+\/cuenta$/);
    });
  }

  test('escenario 2: correo inexistente y contraseña equivocada muestran el mismo mensaje', async ({
    page,
    request,
    expectAccessible,
  }) => {
    const email = await createAccount(request);
    await page.goto('/entrar');

    await signIn(page, `nadie.${randomUUID().slice(0, 8)}@ejemplo.com`);
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText(FAILED);
    const unknownText = await alert.textContent();

    await signIn(page, email, 'otra contraseña equivocada');
    await expect(alert).toHaveText(FAILED);
    expect(await alert.textContent()).toBe(unknownText);

    // Se conserva el correo; la contraseña se borra.
    await expect(page.getByLabel('Correo electrónico')).toHaveValue(email);
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
    await expect(page).toHaveURL(/\/entrar$/);
    await expectAccessible();
  });

  test('escenario 3: al salir, /cuenta ya no es accesible y la sesión copiada deja de servir', async ({
    page,
    request,
    browser,
    expectAccessible,
  }) => {
    const email = await createAccount(request);
    await page.goto('/entrar');
    await signIn(page, email);
    await expect(page).toHaveURL(/\/cuenta$/);
    const copied = (await page.context().cookies()).find((c) => c.name === '__Host-sg_session');
    expect(copied).toBeDefined();

    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    await expect(page.getByRole('status')).toContainText('Cerraste la sesión.');
    await expectAccessible();

    await page.goto('/cuenta');
    await expect(page).toHaveURL(/\/entrar\?volver=%2Fcuenta$/);

    // Alguien que copió la cookie antes del cierre no puede usarla.
    const other = await browser.newContext({ ignoreHTTPSErrors: true });
    await other.addCookies([copied as NonNullable<typeof copied>]);
    const res = await other.request.get('/api/identity/me');
    expect(res.status()).toBe(401);
    await other.close();
  });

  test('cerrar sesión en un dispositivo no cierra la de otro (FR-013)', async ({ page, request, browser }) => {
    const email = await createAccount(request);
    const otherContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const other = await otherContext.newPage();

    for (const p of [page, other]) {
      await p.goto('/entrar');
      await signIn(p, email);
      await expect(p).toHaveURL(/\/cuenta$/);
    }
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/entrar$/);

    await other.reload();
    await expect(other.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
    await expect(other.getByText(email)).toBeVisible();
    await otherContext.close();
  });
});
