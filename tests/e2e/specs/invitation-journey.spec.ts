// R2 T210: el recorrido del enlace (FR-047, SC-018; historia 4, escenarios 4, 21 y 22). En cada paso el valor está
// solo en la pestaña: nunca en localStorage, cookies ni la dirección.
import { execFileSync } from 'node:child_process';
import type { Browser, Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import {
  BUSINESS,
  choose,
  createAccount,
  createInvitation,
  expectNoSideScroll,
  newEmail,
  newPerson,
  PASSWORD,
  registerBusinessAndOpenTeam,
} from '../support/team.js';

const KEY = 'sg.invitation.token';
const stored = (page: Page) => page.evaluate((key) => window.sessionStorage.getItem(key), KEY);

async function expectHeldOnlyInTab(page: Page, token: string) {
  await expect.poll(() => stored(page)).toBe(token);
  expect(await page.evaluate(() => JSON.stringify({ ...window.localStorage }))).not.toContain(token);
  expect(JSON.stringify(await page.context().cookies())).not.toContain(token);
  expect(page.url()).not.toContain(token);
}

/** Un negocio de otra persona y un enlace suyo. */
async function invitationFrom(browser: Browser) {
  const owner = await newPerson(browser, 'Ana Pérez');
  await registerBusinessAndOpenTeam(owner.page);
  const invitation = await createInvitation(owner.page);
  await owner.context.close();
  return invitation;
}

const ready = (page: Page) => expect(page.getByText(BUSINESS)).toBeVisible();

async function logIn(page: Page, email: string) {
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
}

/** En el entorno de Docker, el valor tampoco está en ningún registro de los contenedores. */
function expectNotInContainerLogs(token: string) {
  if (process.env['E2E_BASE_URL']) return;
  const logs = execFileSync('docker', ['compose', 'logs', '--no-color', '--since', '10m'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  // Sin registros, la comprobación no diría nada.
  expect(logs.length).toBeGreaterThan(0);
  expect(logs.includes(token), 'el valor del enlace está en los registros').toBe(false);
}

test.describe('Enlace de invitación', () => {
  test('sin sesión: recargar, crear la cuenta, volver solo y aceptar', async ({ page, browser, expectAccessible }) => {
    const { path, token } = await invitationFrom(browser);
    await page.goto(path);
    await ready(page);
    await expect(page).toHaveURL(/\/invitacion$/);
    await expectHeldOnlyInTab(page, token);
    await expectAccessible();
    await expectNoSideScroll(page);

    await page.reload();
    await ready(page);
    await expectHeldOnlyInTab(page, token);

    // Una pestaña nueva no lo tiene.
    const other = await page.context().newPage();
    await other.goto('/invitacion');
    await expect(other.getByRole('alert')).toContainText('No hay ninguna invitación abierta');
    expect(await stored(other)).toBeNull();
    await other.close();

    await page.getByRole('main').getByRole('link', { name: 'Crear cuenta' }).click();
    await expect(page).toHaveURL(/\/registro$/);
    await expectHeldOnlyInTab(page, token);
    await createAccount(page, 'Berta Inventada');
    await expect(page).toHaveURL(/\/invitacion$/);
    await ready(page);
    await expectHeldOnlyInTab(page, token);
    await expectAccessible();

    await page.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(page.getByRole('heading', { level: 1, name: BUSINESS })).toBeVisible();
    expect(await stored(page)).toBeNull();
    expectNotInContainerLogs(token);
  });

  test('con una cuenta sin país: entrar, completarlo, volver y aceptar', async ({ page, browser }) => {
    const { path, token } = await invitationFrom(browser);
    const guest = await newPerson(browser, 'Berta Inventada');
    const email = guest.email;
    await guest.context.close();

    // Una cuenta anterior a R2 no se puede crear por la API: se simula en las respuestas de identidad.
    let withoutCountry = true;
    await page.route(/\/api\/identity\/(me|sessions)$/, async (route) => {
      const response = await route.fetch();
      if (!withoutCountry || !response.ok()) return route.fulfill({ response });
      const me = (await response.json()) as Record<string, unknown>;
      return route.fulfill({ response, json: { ...me, location: null, countryRequired: true } });
    });
    await page.route(/\/api\/identity\/me\/location$/, async (route) => {
      withoutCountry = false;
      const response = await route.fetch({ url: route.request().url().replace(/\/location$/, ''), method: 'GET' });
      return route.fulfill({ response });
    });

    await page.goto(path);
    await ready(page);
    await page.getByRole('main').getByRole('link', { name: 'Ya tengo cuenta' }).click();
    expect(page.url()).not.toContain(token);
    await expectHeldOnlyInTab(page, token);
    await logIn(page, email);
    await expect(page).toHaveURL(/\/cuenta\/ubicacion$/);
    await expectHeldOnlyInTab(page, token);
    await choose(page, /^País/, 'Ecuador');
    await page.getByRole('button', { name: 'Guardar ubicación' }).click();
    await expect(page).toHaveURL(/\/invitacion$/);
    await ready(page);
    await expectHeldOnlyInTab(page, token);
    await page.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(page.getByRole('heading', { level: 1, name: BUSINESS })).toBeVisible();
    expect(await stored(page)).toBeNull();
  });

  test('rechazar, también en un celular angosto', async ({ browser, expectAccessible, page }) => {
    const { path, token } = await invitationFrom(browser);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/registro');
    await createAccount(page, 'Berta Inventada', newEmail());
    await expect(page).toHaveURL(/\/bienvenida$/);
    await page.goto(path);
    await ready(page);
    await expectHeldOnlyInTab(page, token);
    await expectAccessible();
    await expectNoSideScroll(page);
    await page.getByRole('button', { name: 'Rechazar' }).click();
    await page.getByRole('button', { name: 'Sí, rechazar' }).click();
    await expect(page.getByRole('alert')).toContainText('Rechazaste');
    expect(await stored(page)).toBeNull();
  });

  test('cerrar sesión a mitad del recorrido lo olvida', async ({ page, browser }) => {
    const { path, token } = await invitationFrom(browser);
    await page.goto('/registro');
    await createAccount(page, 'Berta Inventada');
    await expect(page).toHaveURL(/\/bienvenida$/);
    await page.goto(path);
    await ready(page);
    await expectHeldOnlyInTab(page, token);
    await page.getByRole('link', { name: 'Mi cuenta' }).click();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/entrar/);
    expect(await stored(page)).toBeNull();
  });

  test('un enlace no válido se avisa sin datos y se olvida', async ({ page, expectAccessible }) => {
    await page.goto(`/invitacion#t=${'z'.repeat(43)}`);
    await expect(page.getByRole('alert')).toContainText('no está disponible');
    expect(await stored(page)).toBeNull();
    expect(page.url()).not.toContain('#');
    await expectAccessible();
  });
});
