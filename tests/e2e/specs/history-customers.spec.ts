// R2B fase 6 (spec 003, historias 5 y 6): historial y clientes, con axe y a 320 px. A PROPÓSITO con respuestas
// simuladas: así no se crean cuentas internas ni se bloquea ninguna cuenta en la base local. El servidor real se prueba
// en customers.int-spec.ts e history.int-spec.ts de cada servicio, con una base aparte.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { expectNoSideScroll } from '../support/team.js';

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const CUSTOMER = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f';
const EMAIL = 'cliente.de.ejemplo@ejemplo.com';
const NAME = 'Cliente Inventado Con Un Nombre Bastante Largo Del Litoral';

const STAFF = {
  id: ID,
  fullName: 'Persona Auditora de Ejemplo',
  email: 'auditora.de.ejemplo@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['REVISION_INVENTADA'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions: ['HISTORIAL_VER', 'CLIENTES_BLOQUEAR'],
};

const entry = (id: string, action: string, over: Record<string, unknown> = {}) => ({
  id,
  occurredAt: '2027-01-02T15:00:00.000Z',
  person: STAFF.fullName,
  action,
  reason: null,
  subject: null,
  place: null,
  role: null,
  added: [],
  removed: [],
  ...over,
});

async function history(page: Page, expectAccessible: () => Promise<void>) {
  const list = (items: unknown[]) => ({
    items,
    total: items.length,
    page: 1,
    roles: [{ code: 'AGENTE_PROVEEDOR', name: 'Agente de incorporación', level: 'OPERATIVO' }],
    people: [{ id: ID, name: STAFF.fullName }],
  });
  await page.route('**/api/identity/me', (route) => route.fulfill({ json: STAFF }));
  await page.route('**/api/identity/staff-activity?**', (route) =>
    route.fulfill({
      json: list([
        entry('1', 'ROL_CAMBIADO', { role: 'Agente de incorporación', added: ['NEGOCIOS_DECIDIR'] }),
        entry('2', 'CLIENTE_BLOQUEADO', { reason: 'SOSPECHA_DE_FRAUDE', subject: NAME }),
      ]),
    }),
  );
  await page.route('**/api/organizations/reviews-activity?**', (route) =>
    route.fulfill({ json: list([entry('3', 'DOCUMENTO_CONSULTADO', { reason: 'CEDULA', subject: 'Eventos Inventados', place: { country: 'EC', division: '17', city: '1701' } })]) }),
  );

  await page.goto('/interno/historial');
  await expect(page.getByRole('heading', { name: 'Bloqueó una cuenta de cliente' })).toBeVisible();
  await expect(page.getByText('Sospecha de fraude o suplantación')).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);
  await page.getByRole('link', { name: 'Negocios', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Abrió un documento' })).toBeVisible();
  await expect(page.getByText('Distrito Metropolitano de Quito, Pichincha, Ecuador')).toBeVisible();
  for (const [field, option] of [
    ['País', 'Ecuador'],
    ['Provincia', 'Pichincha'],
    ['Ciudad', 'Distrito Metropolitano de Quito'],
  ] as const) {
    await page.getByRole('combobox', { name: new RegExp(`^${field}`) }).click();
    await page.getByRole('option', { name: option }).first().click();
  }
  await expect(page).toHaveURL(/pais=EC&provincia=17&ciudad=1701/);
  await page.getByLabel('Cargo').selectOption({ label: 'Agente de incorporación' });
  await page.getByLabel('Empleado de SpaceGlobal').selectOption(ID);
  await expect(page).toHaveURL(/persona=/);
  // La casilla cambia cuando cambia la dirección, un instante después: `check` no la espera.
  await page.getByLabel('Ver también consultas y entradas').click();
  await expect(page.getByLabel('Ver también consultas y entradas')).toBeChecked();
  await expectAccessible();
  await expectNoSideScroll(page);
}

async function customers(page: Page, expectAccessible: () => Promise<void>) {
  const account = { id: CUSTOMER, fullName: NAME, status: 'ACTIVE', createdAt: '2027-01-02T15:00:00.000Z', version: 1 };
  const addresses: string[] = [];
  page.on('request', (request) => addresses.push(decodeURIComponent(request.url())));
  await page.route('**/api/identity/me', (route) => route.fulfill({ json: STAFF }));
  await page.route('**/api/identity/customers/search', (route) => route.fulfill({ json: { account } }));
  await page.route('**/api/organizations/customers/*/companies', (route) => route.fulfill({ json: { companies: 1 } }));
  await page.route('**/api/identity/customers/*/*', (route) => {
    const block = route.request().url().endsWith('/block');
    Object.assign(account, { status: block ? 'BLOCKED' : 'ACTIVE', version: account.version + 1 });
    return route.fulfill({ json: account });
  });

  await page.goto('/interno/clientes');
  await page.getByLabel(/^Correo de la cuenta/).fill(EMAIL);
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);

  await page.getByRole('button', { name: 'Bloquear cuenta' }).click();
  await page.getByLabel('Motivo').selectOption('SOSPECHA_DE_FRAUDE');
  await expectAccessible();
  await expectNoSideScroll(page);
  await page.getByRole('button', { name: 'Sí, bloquear' }).click();
  await expect(page.getByText(`Se bloqueó la cuenta de ${NAME}.`)).toBeVisible();
  await page.getByRole('button', { name: 'Desbloquear cuenta' }).click();
  await page.getByRole('button', { name: 'Sí, desbloquear' }).click();
  await expect(page.getByText(`Se desbloqueó la cuenta de ${NAME}.`)).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);
  // El correo nunca va en una dirección.
  expect(addresses.filter((url) => url.includes(EMAIL))).toEqual([]);
}

async function blockedSignIn(page: Page, expectAccessible: () => Promise<void>) {
  const problem = (status: number, code: string) => ({
    status,
    contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title: 'x', status, code, correlationId: ID }),
  });
  await page.route('**/api/identity/me', (route) => route.fulfill(problem(401, 'UNAUTHENTICATED')));
  await page.route('**/api/identity/sessions', (route) => route.fulfill(problem(403, 'ACCOUNT_BLOCKED')));
  await page.goto('/entrar');
  await page.getByLabel('Correo electrónico').fill(EMAIL);
  await page.getByLabel('Contraseña', { exact: true }).fill('mapa lento de una tarde violeta');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByText('Tu cuenta está bloqueada.', { exact: false })).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);
}

for (const [title, viewport] of [
  ['en la pantalla del proyecto', undefined],
  ['en un celular angosto (320 px)', { width: 320, height: 800 }],
] as const) {
  test.describe(`Historial y clientes, ${title}`, () => {
    if (viewport) test.use({ viewport });
    test('ver los dos historiales y filtrar', async ({ page, expectAccessible }) => {
      await history(page, expectAccessible);
    });
    test('buscar, bloquear y desbloquear una cuenta', async ({ page, expectAccessible }) => {
      await customers(page, expectAccessible);
    });
    test('una persona bloqueada ve que su cuenta está bloqueada', async ({ page, expectAccessible }) => {
      await blockedSignIn(page, expectAccessible);
    });
  });
}
