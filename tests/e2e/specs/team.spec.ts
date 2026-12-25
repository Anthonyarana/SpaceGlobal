// R2 T195 y T211: equipo de un negocio en el navegador, con axe, también a 320 px (historia 4, escenarios 11, 13,
// 14 y 19). Datos inventados.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import {
  BUSINESS,
  createAccount,
  createInvitation,
  expectNoSideScroll,
  newPerson,
  registerBusinessAndOpenTeam,
} from '../support/team.js';

async function teamReady(page: Page) {
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez');
  await registerBusinessAndOpenTeam(page);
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

  test('invitar, aceptar con otra cuenta, retirar y que ya no la vea', async ({ page, browser, expectAccessible }) => {
    await teamReady(page);
    const invitation = await createInvitation(page);
    await expectAccessible();
    await expectNoSideScroll(page);

    const guest = await newPerson(browser, 'Berta Inventada');
    await guest.page.goto(invitation.path);
    await guest.page.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(guest.page.getByRole('heading', { level: 1, name: BUSINESS })).toBeVisible();
    const businessUrl = guest.page.url();

    await page.reload();
    const card = page.getByRole('listitem').filter({ hasText: 'Berta Inventada' }).first();
    await expect(card).toContainText('Miembro');
    await expect(page.getByRole('list', { name: 'Invitaciones creadas' })).toContainText('La aceptó Berta Inventada');
    await card.getByRole('button', { name: 'Retirar acceso' }).click();
    await page.getByRole('button', { name: 'Sí, retirar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Berta Inventada' })).toBeVisible();

    await guest.page.goto(businessUrl);
    await expect(guest.page.getByRole('alert')).toBeVisible();
    await expect(guest.page.getByText(BUSINESS)).toHaveCount(0);
    await guest.context.close();
  });

  test('una administradora retirada no vuelve con su propio enlace', async ({ page, browser }) => {
    await teamReady(page);
    const invitation = await createInvitation(page, 'ADMINISTRATOR');
    const second = await newPerson(browser, 'Carla Inventada');
    await second.page.goto(invitation.path);
    await second.page.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(second.page.getByRole('heading', { level: 1, name: BUSINESS })).toBeVisible();
    await second.page.getByRole('link', { name: 'Equipo' }).click();
    const own = await createInvitation(second.page);

    await page.reload();
    const card = page.getByRole('listitem').filter({ hasText: 'Carla Inventada' }).first();
    await card.getByRole('button', { name: 'Retirar acceso' }).click();
    await page.getByRole('button', { name: 'Sí, retirar' }).click();
    await expect(page.getByRole('list', { name: 'Invitaciones creadas' })).toContainText('Cancelada');

    await second.page.goto(own.path);
    await expect(second.page.getByRole('alert')).toContainText('no está disponible');
    await second.page.goto('/negocios');
    await expect(second.page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(second.page.getByText(BUSINESS)).toHaveCount(0);
    await second.context.close();
  });

  test('cancelar una invitación', async ({ page }) => {
    await teamReady(page);
    const invitation = await createInvitation(page);
    const list = page.getByRole('list', { name: 'Invitaciones creadas' });
    await createInvitation(page);
    await expect(list.getByRole('listitem')).toHaveCount(2);
    const older = list.getByRole('listitem').nth(1);
    const newest = list.getByRole('listitem').first();

    // Dejarla devuelve el foco al botón que abrió la pregunta.
    await older.getByRole('button', { name: 'Cancelar invitación' }).click();
    await older.getByRole('button', { name: 'No, dejarla' }).click();
    await expect(older.getByRole('button', { name: 'Cancelar invitación' })).toBeFocused();

    // Cancelar otra no quita de la vista el enlace recién creado, que no se vuelve a mostrar.
    await older.getByRole('button', { name: 'Cancelar invitación' }).click();
    await older.getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(older).toContainText('Cancelada');
    await expect(page.getByLabel('Enlace de invitación')).toBeVisible();
    await newest.getByRole('button', { name: 'Cancelar invitación' }).click();
    await newest.getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(newest).toContainText('Cancelada');
    await expect(page.getByLabel('Enlace de invitación')).toHaveCount(0);

    await page.goto(invitation.path);
    await expect(page.getByRole('alert')).toContainText('no está disponible');
  });
});
