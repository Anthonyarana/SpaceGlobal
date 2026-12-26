// R2 T220: todas las pantallas nuevas pasan axe, también a 320 px, y las listas con búsqueda se usan solo con el
// teclado (FR-035, SC-010). El lector de pantalla se comprueba a mano. Datos inventados.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import {
  createAccount,
  createInvitation,
  expectNoSideScroll,
  registerBusinessAndOpenTeam,
} from '../support/team.js';

/** Abre la lista, busca, elige y cierra, sin ratón. El foco vuelve al campo. */
async function pickWithKeyboard(page: Page, field: RegExp, search: string, expected: RegExp) {
  const combo = page.getByRole('combobox', { name: field });
  await combo.focus();
  await page.keyboard.press('Enter');
  await expect(combo).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.type(search);
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(combo).toHaveAttribute('aria-expanded', 'false');
  await expect(combo).toContainText(expected);
  await expect(combo).toBeFocused();
}

async function walk(page: Page, check: () => Promise<void>) {
  await page.goto('/registro');
  await pickWithKeyboard(page, /^País/, 'ecua', /Ecuador/);
  await pickWithKeyboard(page, /^Provincia/, 'pichin', /Pichincha/);
  await pickWithKeyboard(page, /^Ciudad/, 'quito', /Quito/);
  // Escape cierra sin cambiar lo elegido y devuelve el foco.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox', { name: /^Ciudad/ })).toBeFocused();
  await check();

  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez');
  await expect(page).toHaveURL(/\/bienvenida$/);
  await check();
  await registerBusinessAndOpenTeam(page);
  const invitation = await createInvitation(page);
  await check();

  const business = page.url().replace(/\/equipo$/, '');
  for (const url of [business, `${business}/establecimientos`, '/negocios', '/negocios/nuevo', '/cuenta/ubicacion']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await check();
  }

  await page.goto(invitation.path);
  await expect(page.getByRole('button', { name: 'Aceptar invitación' })).toBeVisible();
  await check();
}

test.describe('Accesibilidad de las pantallas de R2', () => {
  // Recorre todas las pantallas: en una PC con Docker encendido tarda cerca de un minuto, el límite general.
  test.describe.configure({ timeout: 180_000 });

  test('todas, con las listas usadas con el teclado', async ({ page, expectAccessible }) => {
    await walk(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('ninguna obliga a desplazarse de lado', async ({ page, expectAccessible }) => {
      await walk(page, async () => {
        await expectAccessible();
        await expectNoSideScroll(page);
      });
    });
  });
});
