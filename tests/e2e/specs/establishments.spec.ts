// R2 T186: establecimientos en el navegador, con axe (historia 3; FR-025 a FR-027, SC-010). Datos inventados.
// Se ejecuta en computador y en tamaño de celular; además, una vez a 320 px.
import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { acceptTerms } from '../support/terms.js';

const fakeRuc = () => `179${String(randomInt(0, 10_000_000)).padStart(7, '0')}001`;

async function choose(page: Page, field: RegExp, option: string, search?: string) {
  await page.getByRole('combobox', { name: field }).click();
  if (search) await page.keyboard.type(search);
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(`^${option}`) }).first().click();
}

async function businessReady(page: Page) {
  await page.goto('/registro');
  await page.getByLabel('Nombre completo').fill('Ana Pérez');
  await page.getByLabel('Correo electrónico').fill(`local.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await page.getByLabel('Contraseña', { exact: true }).fill('caballo correcto batería grapa');
  await choose(page, /^País/, 'Ecuador');
  await page.getByLabel('Declaro que tengo 18 años o más').check();
  await acceptTerms(page);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).click();
  await page.getByLabel('Nombre o razón social del negocio').fill('Eventos de Prueba');
  await page.getByLabel('Tipo de contribuyente').selectOption('PRIVATE_COMPANY');
  await page.getByLabel('RUC', { exact: true }).fill(fakeRuc());
  await choose(page, /^Provincia/, 'Pichincha');
  await choose(page, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
  await page.getByLabel('Dirección').fill('Calle Inventada 123');
  await page.getByRole('button', { name: 'Registrar negocio' }).click();
  await page.getByRole('link', { name: 'Establecimientos' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Establecimientos' })).toBeVisible();
}

async function expectNoSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function scenario(page: Page, check: () => Promise<void>) {
  await businessReady(page);
  await expect(page.getByText('Este negocio todavía no tiene establecimientos.')).toBeVisible();
  await check();

  await page.getByRole('button', { name: 'Registrar establecimiento' }).click();
  await page.getByRole('button', { name: 'Guardar establecimiento' }).click();
  await expect(page.getByText('Elige la zona horaria.')).toBeVisible();
  await check();
  await page.getByLabel('Nombre del establecimiento').fill('Salón de Quito');
  await choose(page, /^Provincia/, 'Pichincha');
  await expect(page.getByLabel('Zona horaria')).toHaveValue('America/Guayaquil');
  await choose(page, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
  await page.getByLabel('Dirección').fill('Avenida Inventada 45');
  await check();
  await page.getByRole('button', { name: 'Guardar establecimiento' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Se guardó Salón de Quito.' })).toBeVisible();

  await page.getByRole('button', { name: 'Registrar establecimiento' }).click();
  await page.getByLabel('Nombre del establecimiento').fill('Sala del Puerto');
  await choose(page, /^Provincia/, 'Galápagos');
  await expect(page.getByLabel('Zona horaria')).toHaveValue('Pacific/Galapagos');
  await choose(page, /^Ciudad/, 'Santa Cruz', 'santa cruz');
  await page.getByLabel('Dirección').fill('Muelle Inventado 7');
  await page.getByRole('button', { name: 'Guardar establecimiento' }).click();

  const quito = page.getByRole('listitem').filter({ hasText: 'Salón de Quito' });
  const port = page.getByRole('listitem').filter({ hasText: 'Sala del Puerto' });
  await expect(quito).toContainText('Ecuador continental (America/Guayaquil)');
  await expect(port).toContainText('Galápagos (Pacific/Galapagos)');

  await quito.getByRole('button', { name: 'Desactivar' }).click();
  await expect(quito).toContainText('Inactivo');
  await check();
  await quito.getByRole('button', { name: 'Reactivar' }).click();
  await expect(quito.getByText('Activo', { exact: true })).toBeVisible();
  await expect(quito).toContainText('Avenida Inventada 45');
}

test.describe('Establecimientos', () => {
  // En una PC lenta, registrar la cuenta y el negocio pasa del minuto.
  test.slow();
  test('Quito y Puerto Ayora con su zona horaria, desactivar y reactivar', async ({ page, expectAccessible }) => {
    await scenario(page, async () => {
      await expectAccessible();
      await expectNoSideScroll(page);
    });
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe sin desplazarse de lado y pasa la revisión', async ({ page, expectAccessible }) => {
      await scenario(page, async () => {
        await expectAccessible();
        await expectNoSideScroll(page);
      });
    });
  });
});
