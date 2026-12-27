// R2 T169: registrar un negocio en el navegador, con axe (historia 2; FR-009, FR-014, FR-035, SC-002, SC-010).
// Se ejecuta en computador y en tamaño de celular. Todos los datos son inventados.
import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { acceptTerms } from '../support/terms.js';

const PASSWORD = 'caballo correcto batería grapa';
const fakeRuc = () => `179${String(randomInt(0, 10_000_000)).padStart(7, '0')}001`;

async function signUp(page: Page) {
  await page.goto('/registro');
  await page.getByLabel('Nombre completo').fill('Ana Pérez');
  await page.getByLabel('Correo electrónico').fill(`negocio.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('combobox', { name: /^País/ }).click();
  await page.getByRole('option', { name: 'Ecuador' }).click();
  await page.getByLabel('Declaro que tengo 18 años o más').check();
  await acceptTerms(page);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page).toHaveURL(/\/bienvenida$/);
}

async function fillBusiness(page: Page, ruc: string) {
  await page.getByLabel('Nombre o razón social del negocio').fill('Eventos de Prueba');
  await page.getByLabel('Tipo de contribuyente').selectOption('PRIVATE_COMPANY');
  await page.getByLabel('RUC', { exact: true }).fill(ruc);
  await page.getByRole('combobox', { name: /^Provincia/ }).click();
  await page.getByRole('option', { name: 'Pichincha' }).click();
  await page.getByRole('combobox', { name: /^Ciudad/ }).click();
  await page.keyboard.type('quito');
  await page.keyboard.press('Enter');
  await page.getByLabel('Dirección').fill('Calle Inventada 123');
}

/** Nada debe obligar a desplazarse de lado (WCAG 1.4.10). */
async function expectNoSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test.describe('Registrar mi negocio', () => {
  test('registro, "Ofrecer", negocio creado y corregido', async ({ page, expectAccessible }) => {
    const ruc = fakeRuc();
    await signUp(page);
    await expect(page.getByRole('heading', { level: 1, name: '¿Qué quieres hacer primero?' })).toBeVisible();
    await expectAccessible();
    await expectNoSideScroll(page);

    await page.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Registrar mi negocio' })).toBeVisible();
    await page.getByRole('button', { name: 'Registrar negocio' }).click();
    await expect(page.getByText('Escribe el RUC.')).toBeVisible();
    await expectAccessible();
    await fillBusiness(page, ruc);
    await page.getByRole('button', { name: 'Registrar negocio' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Eventos de Prueba' })).toBeVisible();
    const verification = page.getByRole('region', { name: 'Verificación' });
    await expect(verification.getByText('Pendiente de verificación', { exact: true })).toBeVisible();
    await expect(verification.getByRole('listitem')).toHaveCount(1);
    await expect(verification.getByRole('listitem')).toContainText('El sistema');
    await expect(page.getByText(ruc)).toBeVisible();
    await expectAccessible();
    await expectNoSideScroll(page);

    await page.getByRole('button', { name: 'Corregir datos' }).click();
    await expectAccessible();
    await page.getByLabel('Dirección').fill('Calle Corregida 45');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Calle Corregida 45')).toBeVisible();

    // Corregir el RUC agrega una entrada con quien lo corrigió, sin quitar la anterior.
    await page.getByRole('button', { name: 'Corregir datos' }).click();
    await page.getByLabel('RUC', { exact: true }).fill(fakeRuc());
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(verification.getByRole('listitem')).toHaveCount(2);
    await expect(verification.getByRole('listitem').first()).toContainText('RUC corregido');
    await expect(verification.getByRole('listitem').first()).toContainText('Ana Pérez');
    await expectAccessible();
    await expectNoSideScroll(page);

    await page.getByRole('link', { name: 'Volver a mis negocios' }).click();
    await expect(page.getByRole('link', { name: /Eventos de Prueba/ })).toContainText('Administras');
    await expectAccessible();
    await expectNoSideScroll(page);
  });

  test('quien elige alquilar puede registrar su negocio después, y un RUC repetido pide invitación', async ({
    page,
    browser,
  }) => {
    const ruc = fakeRuc();
    await signUp(page);
    await page.getByRole('link', { name: /Buscar y alquilar/ }).click();
    await page.getByRole('link', { name: 'Mis negocios' }).click();
    await page.getByRole('link', { name: 'Registrar mi negocio' }).click();
    await fillBusiness(page, ruc);
    await page.getByRole('button', { name: 'Registrar negocio' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Eventos de Prueba' })).toBeVisible();

    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const other = await context.newPage();
    await signUp(other);
    await other.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).click();
    await fillBusiness(other, ruc);
    await other.getByRole('button', { name: 'Registrar negocio' }).click();
    await expect(other.getByRole('alert')).toContainText('Pide una invitación');
    await context.close();
  });
});

test.describe('Registrar mi negocio en un celular angosto (320 px)', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('cada pantalla cabe sin desplazarse de lado y pasa la revisión de accesibilidad', async ({ page, expectAccessible }) => {
    const check = async () => {
      await expectAccessible();
      await expectNoSideScroll(page);
    };
    await signUp(page);
    await check();
    await page.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).click();
    await page.getByRole('button', { name: 'Registrar negocio' }).click();
    await check();
    await page.getByRole('combobox', { name: /^Provincia/ }).click();
    await check();
    await page.keyboard.press('Escape');
    await fillBusiness(page, fakeRuc());
    // Con todo elegido, los nombres largos se recortan en vez de ensanchar la página.
    await check();
    await page.getByRole('button', { name: 'Registrar negocio' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Eventos de Prueba' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Verificación' }).getByRole('listitem')).toHaveCount(1);
    await check();
    await page.getByRole('link', { name: 'Volver a mis negocios' }).click();
    await expect(page.getByRole('link', { name: /Eventos de Prueba/ })).toBeVisible();
    await check();
  });
});
