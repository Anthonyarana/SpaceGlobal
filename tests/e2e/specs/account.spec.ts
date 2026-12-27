// T065: corregir los datos, ver los consentimientos, cambiar correo y contraseña con cierre en otros dispositivos,
// y la accesibilidad de las cuatro pantallas (historia 4; FR-018 a FR-021, FR-028; SC-008).
// Cuentas creadas por la API con datos inventados (principio IX, regla 8).
import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { currentVersions } from '../support/legal.js';
import { expect, test } from '../support/axe.js';

const PASSWORD = 'caballo correcto batería grapa';
const NEW_PASSWORD = 'otra frase larga para mi cuenta';
const ORIGIN = new URL(process.env['E2E_BASE_URL'] ?? 'https://localhost').origin;
const email = (prefix = 'ana') => `${prefix}.${randomUUID().slice(0, 8)}@ejemplo.com`;

async function createAccount(request: APIRequestContext): Promise<string> {
  const address = email();
  const docs = (await (await request.get('/api/identity/legal-documents')).json()) as Array<{ id: string; type: string }>;
  const id = (type: string) => docs.find((d) => d.type === type)?.id;
  const res = await request.post('/api/identity/accounts', {
    headers: { Origin: ORIGIN },
    data: {
      fullName: 'Ana Pérez',
      email: address,
      password: PASSWORD,
      phone: '+593991234567',
      location: { country: 'EC' },
      isAdult: true,
      termsDocumentId: id('TERMS'),
      privacyDocumentId: id('PRIVACY'),
    },
  });
  expect(res.status(), 'cuenta de prueba creada').toBe(201);
  return address;
}

async function signIn(page: Page, address: string, password = PASSWORD) {
  await page.goto('/entrar');
  await page.getByLabel('Correo electrónico').fill(address);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
}

async function otherDevice(browser: Browser, address: string, password = PASSWORD) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await signIn(page, address, password);
  return { context, page };
}

test.describe('Ver y corregir mis datos', () => {
  test('escenario 1: "Mi cuenta" muestra los datos y los consentimientos con su fecha, y es accesible', async ({
    page,
    request,
    expectAccessible,
  }) => {
    const address = await createAccount(request);
    const versions = await currentVersions(request);
    await signIn(page, address);

    await expect(page.getByText(address)).toBeVisible();
    await expect(page.getByText('+593991234567')).toBeVisible();
    const consents = page.getByRole('table', { name: 'Mis consentimientos' });
    await expect(consents).toBeVisible();
    await expect(consents.getByRole('row', { name: new RegExp(`Términos y condiciones.*${versions.terms}.*Aceptado`) })).toBeVisible();
    await expect(consents.getByRole('row', { name: /Aviso de privacidad.*Informado/ })).toBeVisible();
    await expect(consents.getByRole('row', { name: /mayoría de edad.*Aceptado/ })).toBeVisible();
    await expectAccessible();
  });

  test('escenario 2: corrige nombre, teléfono, idioma y zona horaria, y se muestran de inmediato', async ({
    page,
    request,
    expectAccessible,
  }) => {
    const address = await createAccount(request);
    await signIn(page, address);

    await page.getByRole('button', { name: 'Corregir mis datos' }).click();
    const form = page.getByRole('form', { name: 'Corregir mis datos' });
    await expect(form.getByLabel('Nombre completo')).toHaveValue('Ana Pérez');
    await expectAccessible();

    await form.getByLabel('Nombre completo').fill('Ana María Pérez');
    await form.getByLabel('Teléfono (opcional)').fill('');
    await form.getByLabel('Idioma').fill('en-US');
    await form.getByLabel('Zona horaria').fill('America/New_York');
    await form.getByRole('button', { name: 'Guardar cambios' }).click();

    await expect(page.getByRole('status')).toHaveText('Se guardaron tus datos.');
    await expect(page.getByRole('form', { name: 'Corregir mis datos' })).toHaveCount(0);
    await expect(page.getByText('Ana María Pérez')).toBeVisible();
    await expect(page.getByText('Sin teléfono')).toBeVisible();
    await expect(page.getByText('America/New_York')).toBeVisible();

    await page.reload();
    await expect(page.getByText('Ana María Pérez')).toBeVisible();
  });

  test('una corrección con datos ya cambiados en otra ventana avisa y no sobrescribe', async ({ page, request, browser }) => {
    const address = await createAccount(request);
    await signIn(page, address);
    await page.getByRole('button', { name: 'Corregir mis datos' }).click();

    // Otra ventana guarda primero.
    const other = await otherDevice(browser, address);
    await other.page.getByRole('button', { name: 'Corregir mis datos' }).click();
    await other.page.getByLabel('Nombre completo').fill('Desde Otra Ventana');
    await other.page.getByLabel('Teléfono (opcional)').fill('+593987654321');
    await other.page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(other.page.getByRole('status')).toHaveText('Se guardaron tus datos.');

    const form = page.getByRole('form', { name: 'Corregir mis datos' });
    await form.getByLabel('Nombre completo').fill('Desde Esta Ventana');
    await form.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('alert')).toContainText('Tus datos cambiaron en otra ventana o dispositivo');
    // No se sobrescribió: los datos actuales son los de la otra ventana, y lo escrito se conserva en el formulario.
    await expect(page.getByRole('definition').filter({ hasText: 'Desde Otra Ventana' })).toBeVisible();
    await expect(form.getByLabel('Nombre completo')).toHaveValue('Desde Esta Ventana');
    // El teléfono, que aquí no se tocó, muestra el que guardó la otra ventana.
    await expect(form.getByLabel('Teléfono (opcional)')).toHaveValue('+593987654321');

    // Guardar otra vez, ya sabiéndolo, cambia el nombre y no revierte el teléfono de la otra ventana.
    await form.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByRole('status')).toHaveText('Se guardaron tus datos.');
    await expect(page.getByText('Desde Esta Ventana')).toBeVisible();
    await expect(page.getByRole('definition').filter({ hasText: '+593987654321' })).toBeVisible();
    await other.context.close();
  });

  test('escenario 4: cambiar la contraseña exige la actual y cierra la sesión en otros dispositivos', async ({
    page,
    request,
    browser,
    expectAccessible,
  }) => {
    const address = await createAccount(request);
    await signIn(page, address);
    const other = await otherDevice(browser, address);

    await page.getByRole('link', { name: 'Cambiar el correo o la contraseña' }).click();
    await expect(page).toHaveURL(/\/cuenta\/seguridad$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Seguridad de la cuenta' })).toBeVisible();
    await expectAccessible();

    const section = page.getByRole('region', { name: 'Cambiar la contraseña' });
    await section.getByLabel('Contraseña actual', { exact: true }).fill('no es la mía');
    await section.getByLabel('Contraseña nueva', { exact: true }).fill(NEW_PASSWORD);
    await section.getByRole('button', { name: 'Cambiar la contraseña' }).click();
    await expect(section.getByRole('alert')).toContainText('La contraseña actual no es correcta.');
    await expect(section.getByLabel('Contraseña actual', { exact: true })).toHaveValue('');

    await section.getByLabel('Contraseña actual', { exact: true }).fill(PASSWORD);
    await section.getByLabel('Contraseña nueva', { exact: true }).fill(NEW_PASSWORD);
    await section.getByRole('button', { name: 'Cambiar la contraseña' }).click();
    await expect(section.getByRole('status')).toHaveText(
      'Se cambió tu contraseña. Se cerraron las sesiones de tus otros dispositivos.',
    );
    await expect(section.getByLabel('Contraseña nueva', { exact: true })).toHaveValue('');

    // Este dispositivo sigue dentro; el otro tiene que volver a entrar.
    await page.goto('/cuenta');
    await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
    await other.page.reload();
    await expect(other.page).toHaveURL(/\/entrar\?volver=%2Fcuenta$/);
    await other.context.close();

    // Con la nueva sí, con la anterior no.
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await signIn(page, address, NEW_PASSWORD);
  });

  test('escenario 3: cambiar el correo exige la contraseña actual y un correo libre', async ({ page, request }) => {
    const taken = await createAccount(request);
    const address = await createAccount(request);
    await signIn(page, address);
    await page.goto('/cuenta/seguridad');
    const section = page.getByRole('region', { name: 'Cambiar el correo' });

    await section.getByLabel('Correo nuevo').fill(taken);
    await section.getByLabel('Contraseña actual', { exact: true }).fill(PASSWORD);
    await section.getByRole('button', { name: 'Cambiar el correo' }).click();
    await expect(section.getByRole('alert')).toHaveText('Ese correo ya pertenece a otra cuenta.');

    const fresh = email('nuevo');
    await section.getByLabel('Correo nuevo').fill(fresh);
    await section.getByLabel('Contraseña actual', { exact: true }).fill(PASSWORD);
    await section.getByRole('button', { name: 'Cambiar el correo' }).click();
    await expect(section.getByRole('status')).toHaveText('Se cambió tu correo. Desde ahora entra con el correo nuevo.');

    await page.goto('/cuenta');
    await expect(page.getByText(fresh)).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await signIn(page, fresh);
  });

  test('las cuatro pantallas son accesibles (SC-008)', async ({ page, request, expectAccessible }) => {
    await page.goto('/registro');
    await expectAccessible();
    await page.goto('/entrar');
    await expectAccessible();
    const address = await createAccount(request);
    await signIn(page, address);
    await expectAccessible();
    await page.goto('/cuenta/seguridad');
    await expect(page.getByRole('heading', { level: 1, name: 'Seguridad de la cuenta' })).toBeVisible();
    await expectAccessible();
  });

  test('/cuenta/seguridad sin sesión lleva a entrar y vuelve allí', async ({ page, request }) => {
    const address = await createAccount(request);
    await page.goto('/cuenta/seguridad');
    await expect(page).toHaveURL(/\/entrar\?volver=%2Fcuenta%2Fseguridad$/);
    await page.getByLabel('Correo electrónico').fill(address);
    await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/cuenta\/seguridad$/);
  });
});
