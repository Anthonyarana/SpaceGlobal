// R2B T321: la historia 2 (cuentas internas) con teclado, axe y a 320 px.
// Las cuentas internas se recorren con respuestas simuladas A PROPÓSITO, como en internal-panel.spec.ts: crear un
// administrador real en la base local dejaría datos que no se pueden borrar. El servidor real se prueba en
// apps/svc-identity/test/staff-accounts.int-spec.ts; aquí, contra él, solo que a quien no es personal no le existe.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { expectNoSideScroll } from '../support/team.js';

const TOKEN = 'c'.repeat(43);
const LINK = `https://localhost/activar#t=${TOKEN}`;
const PERMISSIONS = ['CLIENTES_BLOQUEAR', 'CUENTAS_ADMINISTRAR', 'HISTORIAL_VER'];

const ROLES = [
  ['ADMIN_GENERAL', 'Administrador general'],
  ['AGENTE_PROVEEDOR', 'Agente de incorporación'],
  ['GERENTE_PROVEEDOR', 'Gerente de proveedores'],
].map(([code, name]) => ({
  id: code,
  code,
  name,
  description: '',
  level: 'OPERATIVO',
  active: true,
  protected: code === 'ADMIN_GENERAL',
  permissions: [],
  people: 0,
  version: 1,
}));

type Account = {
  id: string;
  fullName: string;
  email: string;
  status: string;
  roles: string[];
  lastAccessAt: string | null;
  self: boolean;
};

/** Un servidor de mentira que recuerda lo que se le pide, para recorrer la pantalla completa. */
async function fakeServer(page: Page) {
  const accounts: Account[] = [
    {
      id: '1',
      fullName: 'Persona Administradora de Ejemplo',
      email: 'administradora.de.ejemplo.con.un.correo.largo@ejemplo.com',
      status: 'ACTIVE',
      roles: ['ADMIN_GENERAL'],
      lastAccessAt: '2026-12-26T15:00:00.000Z',
      self: true,
    },
  ];
  const sent: unknown[] = [];
  await page.route('**/api/identity/me', (route) =>
    route.fulfill({
      json: {
        id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
        fullName: accounts[0]?.fullName,
        email: accounts[0]?.email,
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
      },
    }),
  );
  await page.route('**/api/identity/panel', (route) =>
    route.fulfill({
      json: { roles: [{ code: 'ADMIN_GENERAL', name: 'Administrador general' }], permissions: PERMISSIONS, activeAccounts: 1 },
    }),
  );
  await page.route('**/api/identity/roles', (route) => route.fulfill({ json: { roles: ROLES } }));
  await page.route('**/api/identity/staff**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split('/staff')[1] ?? '';
    if (request.method() === 'GET') return route.fulfill({ json: { accounts } });
    const body = (request.postDataJSON() ?? {}) as { fullName: string; email: string; roles: string[] };
    sent.push(body);
    const [, id, action] = path.split('/');
    const target = accounts.find((a) => a.id === id);
    if (!target) {
      accounts.push({ id: '2', ...body, status: 'PENDING', lastAccessAt: null, self: false });
    } else if (action === 'roles') target.roles = body.roles;
    else if (action === 'deactivate') target.status = 'DEACTIVATED';
    else if (action === 'reactivate') target.status = 'ACTIVE';
    const link = { link: LINK, expiresAt: '2026-12-28T15:00:00.000Z' };
    if (!target) return route.fulfill({ status: 201, json: { id: '2', ...link } });
    return action === 'activation-link' ? route.fulfill({ status: 201, json: link }) : route.fulfill({ status: 204 });
  });
  return sent;
}

/** Llega al control con la tecla Tab: comprueba que se puede alcanzar sin ratón. */
async function tabTo(page: Page, name: RegExp | string, role: 'button' | 'link' | 'textbox' | 'checkbox' | 'combobox') {
  const target = page.getByRole(role, { name, exact: typeof name === 'string' });
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((element) => element === document.activeElement).catch(() => false)) return target;
    await page.keyboard.press('Tab');
  }
  throw new Error(`No se llega con el teclado a ${String(name)}`);
}

async function story(page: Page, expectAccessible: () => Promise<void>) {
  const sent = await fakeServer(page);
  await page.goto('/interno');
  await (await tabTo(page, 'Abrir cuentas internas', 'link')).press('Enter');
  await expect(page.getByRole('heading', { name: 'Cuentas internas', level: 1 })).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);

  await (await tabTo(page, 'Crear cuenta', 'button')).press('Enter');
  await expect(page.getByLabel(/^Nombre completo/)).toBeFocused();
  await page.keyboard.type('Persona Agente');
  await page.keyboard.press('Tab');
  await page.keyboard.type('agente@ejemplo.com');
  await (await tabTo(page, 'Agente de incorporación', 'checkbox')).press('Space');
  await (await tabTo(page, 'Crear y generar enlace', 'button')).press('Enter');
  await expect(page.getByRole('heading', { name: 'Enlace de activación de Persona Agente' })).toBeFocused();
  await expect(page.getByLabel('Enlace', { exact: true })).toHaveValue(LINK);
  await expectAccessible();
  await expectNoSideScroll(page);
  await (await tabTo(page, 'Ya lo entregué', 'button')).press('Enter');
  await expect(page.getByLabel('Enlace', { exact: true })).toHaveCount(0);
  const stored = await page.evaluate(() => JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]));
  expect(stored).not.toContain(TOKEN);

  await (await tabTo(page, 'Cambiar roles: Persona Agente', 'button')).press('Enter');
  await (await tabTo(page, 'Gerente de proveedores', 'checkbox')).press('Space');
  await expectAccessible();
  await (await tabTo(page, 'Guardar roles', 'button')).press('Enter');
  await expect(page.getByText('Se guardaron los roles de Persona Agente.')).toBeFocused();
  await expect(page.getByText('Agente de incorporación, Gerente de proveedores')).toBeVisible();

  // Escape cierra sin cambiar nada y devuelve el foco al botón que lo abrió.
  const deactivate = await tabTo(page, 'Desactivar: Persona Agente', 'button');
  await deactivate.press('Enter');
  await expect(page.getByLabel('Motivo')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(deactivate).toBeFocused();
  await deactivate.press('Enter');
  await page.getByLabel('Motivo').selectOption('YA_NO_TRABAJA_AQUI');
  await expectAccessible();
  await expectNoSideScroll(page);
  await (await tabTo(page, 'Desactivar cuenta', 'button')).press('Enter');
  await expect(page.getByText('Desactivada', { exact: true })).toBeVisible();

  await (await tabTo(page, 'Reactivar: Persona Agente', 'button')).press('Enter');
  await (await tabTo(page, 'Reactivar cuenta', 'button')).press('Enter');
  await expect(page.getByText('Se reactivó la cuenta de Persona Agente.')).toBeVisible();

  expect(sent).toEqual([
    { fullName: 'Persona Agente', email: 'agente@ejemplo.com', roles: ['AGENTE_PROVEEDOR'] },
    { roles: ['AGENTE_PROVEEDOR', 'GERENTE_PROVEEDOR'] },
    { reason: 'YA_NO_TRABAJA_AQUI' },
    {},
  ]);
}

test.describe('Cuentas internas', () => {
  test('crear, cambiar roles, desactivar y reactivar, solo con teclado', async ({ page, expectAccessible }) => {
    await story(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('el mismo recorrido', async ({ page, expectAccessible }) => {
      await story(page, expectAccessible);
    });
  });

  test('sin sesión, /interno/cuentas no existe (servidor real)', async ({ page }) => {
    const answer = page.waitForResponse('**/api/identity/staff');
    await page.goto('/interno/cuentas');
    expect((await answer).status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Página no encontrada' })).toBeVisible();
  });
});
