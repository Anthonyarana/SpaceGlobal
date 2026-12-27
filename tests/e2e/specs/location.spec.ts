// R2 T142: ubicación en el navegador, con axe (historia 1 de R2; FR-006, FR-007, FR-035, SC-007, SC-010).
// La cuenta sin país de R1 no se puede crear por la API: ese recorrido se simula interceptando GET /me.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { useInventedTexts } from '../support/legal.js';
import { expect, test } from '../support/axe.js';
import { acceptTerms } from '../support/terms.js';
import { startRenting } from '../support/welcome.js';

const PASSWORD = 'caballo correcto batería grapa';

async function fillAccount(page: Page) {
  await page.goto('/registro');
  await page.getByLabel('Nombre completo').fill('Ana Pérez');
  await page.getByLabel('Correo electrónico').fill(`ubicacion.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Declaro que tengo 18 años o más').check();
  await acceptTerms(page);
}

async function pick(page: Page, list: RegExp, option: string | RegExp, query?: string) {
  await page.getByRole('combobox', { name: list }).click();
  if (query) await page.keyboard.type(query);
  await page.getByRole('option', { name: option }).click();
}

test.describe('Ubicación', () => {
  test('registro con Ecuador, Pichincha y Quito', async ({ page, expectAccessible }) => {
    await fillAccount(page);
    await pick(page, /^País/, 'Ecuador');
    await pick(page, /^Provincia/, 'Pichincha', 'pichin');
    await page.getByRole('combobox', { name: /^Ciudad/ }).click();
    await page.keyboard.type('quito');
    await expectAccessible();
    // Todo con el teclado (FR-035).
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: /^Ciudad/ })).toContainText('Quito');
    await page.getByRole('button', { name: 'Crear cuenta' }).click();

    await startRenting(page);
    await expect(page.getByText('Pichincha')).toBeVisible();
    await expect(page.getByText('Quito')).toBeVisible();
    await expectAccessible();
  });

  test('registro solo con el país y corrección posterior', async ({ page, expectAccessible }) => {
    await fillAccount(page);
    await pick(page, /^País/, 'Ecuador');
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await startRenting(page);

    await page.getByRole('link', { name: 'Cambiar mi ubicación' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mi ubicación' })).toBeVisible();
    await expectAccessible();
    await pick(page, /^Provincia/, 'Pastaza');
    await pick(page, /^Ciudad/, /Pastaza\s*Puyo/, 'puyo');
    await page.getByRole('button', { name: 'Guardar ubicación' }).click();
    await expect(page).toHaveURL(/\/cuenta$/);
    await expect(page.getByText('Pastaza · Puyo')).toBeVisible();
  });

  test('sin país no se crea la cuenta y se conserva lo escrito', async ({ page }) => {
    await fillAccount(page);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.getByText('Elige tu país.')).toBeVisible();
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Ana Pérez');
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
  });

  test('una cuenta sin país va a completar su ubicación y ve el aviso vigente', async ({ page, expectAccessible }) => {
    await useInventedTexts(page);
    await fillAccount(page);
    await pick(page, /^País/, 'Ecuador');
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await startRenting(page);

    await page.route(/\/api\/identity\/me$/, async (route) => {
      const response = await route.fetch();
      const me = (await response.json()) as Record<string, unknown>;
      await route.fulfill({ response, json: { ...me, location: null, countryRequired: true } });
    });
    await page.goto('/cuenta');
    await expect(page).toHaveURL(/\/cuenta\/ubicacion$/);
    await expect(page.getByRole('region', { name: 'Aviso de privacidad' })).toContainText('Aviso inventado');
    await expectAccessible();
  });
});
