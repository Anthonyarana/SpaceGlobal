// R2B T355: la historia 7 (roles y permisos) con teclado, axe y a 320 px.
// Con respuestas simuladas A PROPÓSITO, como en internal-panel.spec.ts: un rol creado en la base local no se puede
// borrar. El servidor real se prueba en apps/svc-identity/test/roles-panel.int-spec.ts; aquí, contra él, solo que a
// quien no es personal no le existe.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { expectNoSideScroll } from '../support/team.js';

const PERMISSIONS = ['CUENTAS_ADMINISTRAR', 'ROLES_ADMINISTRAR'];

type Role = {
  id: string;
  code: string;
  name: string;
  description: string;
  level: string;
  active: boolean;
  protected: boolean;
  permissions: string[];
  people: number;
  version: number;
};

/** Un servidor de mentira que recuerda lo que se le pide. */
async function fakeServer(page: Page) {
  const roles: Role[] = [
    {
      id: '1',
      code: 'ADMIN_GENERAL',
      name: 'Administrador general',
      description: 'Administra las cuentas internas y los roles.',
      level: 'OPERATIVO',
      active: true,
      protected: true,
      permissions: ['CLIENTES_BLOQUEAR', 'CUENTAS_ADMINISTRAR', 'HISTORIAL_VER', 'ROLES_ADMINISTRAR'],
      people: 1,
      version: 1,
    },
  ];
  const sent: unknown[] = [];
  await page.route('**/api/identity/me', (route) =>
    route.fulfill({
      json: {
        id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
        fullName: 'Persona Administradora de Ejemplo',
        email: 'administradora@ejemplo.com',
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
  await page.route('**/api/identity/roles**', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { roles } });
    const body = request.postDataJSON() as Partial<Role>;
    sent.push(body);
    const [, id, action] = (new URL(request.url()).pathname.split('/roles')[1] ?? '').split('/');
    const target = roles.find((r) => r.id === id);
    if (!target) {
      roles.push({ ...roles[0], ...body, id: '2', code: 'R_2', active: true, protected: false, people: 0, version: 1 } as Role);
      return route.fulfill({ status: 201, json: { id: '2' } });
    }
    if (action) target.active = action === 'reactivate';
    else Object.assign(target, body);
    target.version += 1;
    return route.fulfill({ status: 204 });
  });
  return sent;
}

/** Llega al control con la tecla Tab: comprueba que se puede alcanzar sin ratón. */
async function tabTo(page: Page, name: string, role: 'button' | 'link' | 'textbox' | 'checkbox' | 'combobox') {
  const target = page.getByRole(role, { name, exact: true });
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((element) => element === document.activeElement).catch(() => false)) return target;
    await page.keyboard.press('Tab');
  }
  throw new Error(`No se llega con el teclado a ${name}`);
}

async function story(page: Page, expectAccessible: () => Promise<void>) {
  const sent = await fakeServer(page);
  await page.goto('/interno');
  await (await tabTo(page, 'Abrir roles', 'link')).press('Enter');
  await expect(page.getByRole('heading', { name: 'Roles', level: 1 })).toBeVisible();
  await expect(page.getByText('El rol de administrador general no se cambia ni se desactiva.')).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);

  await (await tabTo(page, 'Crear rol', 'button')).press('Enter');
  await expect(page.getByLabel(/^Nombre del rol/)).toBeFocused();
  await expect(page.getByLabel('Administrar cuentas internas y sus roles')).toHaveCount(0);
  await page.keyboard.type('Supervisor');
  await (await tabTo(page, 'Nivel', 'combobox')).selectOption('TACTICO');
  await (await tabTo(page, 'Ver el historial interno', 'checkbox')).press('Space');
  await (await tabTo(page, 'Ver datos y documentos de negocios en revisión', 'checkbox')).press('Space');
  await expectAccessible();
  await expectNoSideScroll(page);
  await (await tabTo(page, 'Guardar rol nuevo', 'button')).press('Enter');
  await expect(page.getByText('Se creó el rol Supervisor.')).toBeFocused();

  // Escape cierra sin cambiar nada y devuelve el foco al botón que lo abrió.
  const edit = await tabTo(page, 'Cambiar: Supervisor', 'button');
  await edit.press('Enter');
  await expect(page.getByLabel(/^Nombre del rol/)).toBeFocused();
  await expect(page.getByLabel('Nivel')).toHaveValue('TACTICO');
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await edit.press('Enter');
  await (await tabTo(page, 'Aceptar u observar documentos', 'checkbox')).press('Space');
  await (await tabTo(page, 'Guardar cambios', 'button')).press('Enter');
  await expect(page.getByText('Se guardó el rol Supervisor.')).toBeFocused();

  await (await tabTo(page, 'Desactivar: Supervisor', 'button')).press('Enter');
  await expectAccessible();
  await expectNoSideScroll(page);
  await (await tabTo(page, 'Desactivar rol', 'button')).press('Enter');
  await expect(page.getByText('Desactivado', { exact: true })).toBeVisible();
  await (await tabTo(page, 'Reactivar: Supervisor', 'button')).press('Enter');
  await (await tabTo(page, 'Reactivar rol', 'button')).press('Enter');
  await expect(page.getByText('Se reactivó el rol Supervisor.')).toBeVisible();

  const base = { name: 'Supervisor', description: '', level: 'TACTICO' };
  expect(sent).toEqual([
    { ...base, permissions: ['HISTORIAL_VER', 'NEGOCIOS_VER'] },
    { ...base, permissions: ['HISTORIAL_VER', 'NEGOCIOS_VER', 'DOCUMENTOS_REVISAR'], version: 1 },
    { version: 2 },
    { version: 3 },
  ]);
}

test.describe('Roles y permisos', () => {
  test('crear, cambiar, desactivar y reactivar, solo con teclado', async ({ page, expectAccessible }) => {
    await story(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('el mismo recorrido', async ({ page, expectAccessible }) => {
      await story(page, expectAccessible);
    });
  });

  test('sin sesión, /interno/roles no existe (servidor real)', async ({ page }) => {
    const answer = page.waitForResponse('**/api/identity/roles');
    await page.goto('/interno/roles');
    expect((await answer).status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Página no encontrada' })).toBeVisible();
  });
});
