// R4 T537 (FR-024, FR-040): permiso antes de cambiar, con axe y desde 320 px. Como en los demás recorridos, aquí no hay
// un negocio verificado de verdad: el recurso y las respuestas se simulan. El permiso real se prueba contra PostgreSQL en
// apps/svc-reservations/test, apps/svc-catalog/test y apps/svc-organizations/test. No deja ofertas, horarios ni reservas
// en la base local: solo la cuenta y el negocio de prueba.
import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const PLACE = {
  id: '0193f3a8-6b5e-7cc2-9a65-000000000001',
  name: 'Sede Centro',
  location: { country: 'EC', division: 'LOSRIOS', city: 'QUEVEDO' },
  address: 'Calle Uno 100',
  timeZone: 'America/Guayaquil',
  active: true,
  version: 1,
};
const RESOURCE = '0193f3a8-6b5e-7cc2-9a65-000000000002';
const BOOKED = {
  type: 'about:blank',
  title: 'Hay reservas u horarios guardados que estorban',
  status: 409,
  code: 'BOOKED',
  correlationId: PLACE.id,
  current: {
    total: 1,
    bookings: [{ id: PLACE.id, from: '2027-03-06T10:00', to: '2027-03-06T12:00', quantity: 1 }],
  },
};
const UNCHECKED = {
  type: 'about:blank',
  title: 'x',
  status: 503,
  code: 'CHANGE_UNCHECKED',
  correlationId: PLACE.id,
};
const refuse = (route: Route, body: { status: number }) =>
  route.fulfill({ status: body.status, contentType: 'application/problem+json', body: JSON.stringify(body) });

/** Un negocio verificado con una sala publicada que tiene un horario guardado por alguien. */
async function mockRoom(page: Page) {
  const state = {
    offer: {
      id: '0193f3a8-6b5e-7cc2-9a65-000000000004',
      title: 'Sala para reuniones',
      price: { amount: '10.00', currency: 'USD' },
      minimumHours: 1,
      cancellation: 'FLEXIBLE',
      status: 'PUBLISHED',
      version: 1,
    },
    changed: [] as string[],
  };
  const resource = () => ({
    id: RESOURCE,
    kind: 'SPACE',
    categoryCode: 'ROOM',
    name: 'Sala Los Ceibos',
    description: 'Con mesa larga.',
    space: { capacity: 20, features: [] },
    version: 1,
    establishment: { id: PLACE.id, name: PLACE.name, active: true, ...PLACE.location, timeZone: PLACE.timeZone },
    photos: [],
    offer: state.offer,
  });
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}\/establishments(\/[^/]+)?$/, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [PLACE] });
    return refuse(route, BOOKED);
  });
  await page.route(/\/api\/catalog\/companies\/[^/]+\/resources\/.*$/, (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/offer/pause')) {
      state.changed.push('pause');
      state.offer = { ...state.offer, status: 'PAUSED', version: 2 };
      return route.fulfill({ json: state.offer });
    }
    if (method === 'DELETE') return refuse(route, BOOKED);
    if (method === 'PATCH') return refuse(route, UNCHECKED);
    if (path.endsWith('/movements')) return route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } });
    if (path.endsWith('/units')) return route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 50 } });
    return route.fulfill({ json: resource() });
  });
  await page.route(/\/api\/reservations\/resources\/.*$/, (route) =>
    route.fulfill({
      json: route.request().url().endsWith('/schedule')
        ? { timeZone: PLACE.timeZone, ranges: [], version: 0 }
        : { timeZone: PLACE.timeZone, items: [] },
    }),
  );
  return state;
}

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `permiso.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  const companyId = /negocios\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';

  // Real: las rutas internas del permiso no se publican.
  const status = await page.evaluate(
    async () => (await fetch('/api/reservations/internal/changes/prepare', { method: 'POST' })).status,
  );
  expect(status).toBe(404);

  const state = await mockRoom(page);
  await page.goto(`/negocios/${companyId}/recursos/${RESOURCE}`);
  const booked = page.getByRole('list', { name: 'Reservas que estorban' });

  await page.getByRole('button', { name: 'Archivar', exact: true }).click();
  await page.getByRole('button', { name: 'Sí, archivarlo' }).click();
  await expect(booked).toContainText('de 10:00 a 12:00');
  await check();

  await page.getByLabel(/^Aforo/).fill('5');
  await page.locator('#resource-form').getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('No se pudo comprobar las reservas')).toBeVisible();
  await expect(page.getByLabel(/^Aforo/)).toHaveValue('5');
  await check();

  // Pausar la oferta sigue libre.
  await page.getByRole('button', { name: 'Pausar' }).click();
  const confirm = page.getByRole('button', { name: /^Sí, pausar/ });
  if (await confirm.count()) await confirm.click();
  await expect(page.getByText('La oferta está pausada')).toBeVisible();
  expect(state.changed).toEqual(['pause']);
  await check();

  await page.goto(`/negocios/${companyId}/establecimientos`);
  await page.getByRole('button', { name: 'Desactivar' }).click();
  await expect(booked).toContainText('de 10:00 a 12:00');
  await check();
}

test.describe('permiso antes de cambiar', () => {
  test('archivar con reservas no deja, pausar la oferta sí', async ({ page, expectAccessible }) => {
    test.slow();
    await journey(page, expectAccessible);
  });

  test.describe('en un celular de 320 px', () => {
    test.use({ viewport: { width: 320, height: 640 } });

    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      test.slow();
      await journey(page, expectAccessible);
    });
  });
});
