// R2 T195: equipo de un negocio en el navegador, con axe, también a 320 px (historia 4, escenarios 13 y 14). El
// recorrido con invitaciones (T211) llega con las fases 12 y 13. Datos inventados.
import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';

const fakeRuc = () => `179${String(randomInt(0, 10_000_000)).padStart(7, '0')}001`;

async function choose(page: Page, field: RegExp, option: string, search?: string) {
  await page.getByRole('combobox', { name: field }).click();
  if (search) await page.keyboard.type(search);
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(`^${option}`) }).first().click();
}

async function teamReady(page: Page) {
  await page.goto('/registro');
  await page.getByLabel('Nombre completo').fill('Ana Pérez');
  await page.getByLabel('Correo electrónico').fill(`equipo.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await page.getByLabel('Contraseña', { exact: true }).fill('caballo correcto batería grapa');
  await choose(page, /^País/, 'Ecuador');
  await page.getByLabel('Declaro que tengo 18 años o más').check();
  await page.getByLabel('Acepto los términos del servicio').check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).click();
  await page.getByLabel('Nombre o razón social del negocio').fill('Eventos de Prueba');
  await page.getByLabel('Tipo de contribuyente').selectOption('PRIVATE_COMPANY');
  await page.getByLabel('RUC', { exact: true }).fill(fakeRuc());
  await choose(page, /^Provincia/, 'Pichincha');
  await choose(page, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
  await page.getByLabel('Dirección').fill('Calle Inventada 123');
  await page.getByRole('button', { name: 'Registrar negocio' }).click();
  await page.getByRole('link', { name: 'Equipo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Equipo' })).toBeVisible();
}

async function expectNoSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function scenario(page: Page, check: () => Promise<void>) {
  await teamReady(page);
  await expect(page.getByRole('listitem').filter({ hasText: 'Ana Pérez' })).toContainText('Administra');
  await check();
  await page.getByRole('button', { name: 'Salir del negocio' }).click();
  await check();
  await page.getByRole('button', { name: 'Sí, salir' }).click();
  await expect(page.getByRole('alert')).toContainText('necesita a alguien que lo administre');
  await check();
}

test.describe('Equipo del negocio', () => {
  test('la única persona que administra no puede salir', async ({ page, expectAccessible }) => {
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
