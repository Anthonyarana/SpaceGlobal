// R3 T431, T436 y T437: horario semanal y bloqueos (spec 004, historia 4), con axe y desde 320 px. La primera parte es
// contra los servicios reales. Para tener un recurso hace falta un negocio verificado, y aquí no se crean cuentas
// internas en la base local: esa parte responde con datos simulados (el servidor real se prueba en
// apps/svc-reservations/test y apps/svc-catalog/test).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const PLACE = {
  id: '0193f3a8-6b5e-7cc2-9a65-000000000001',
  name: 'Sede Puerto Ayora con un nombre bastante largo',
  location: { country: 'EC', division: 'LOSRIOS', city: 'QUEVEDO' },
  address: 'Calle Uno 100',
  timeZone: 'Pacific/Galapagos',
  active: true,
  version: 1,
};
const RESOURCE = '0193f3a8-6b5e-7cc2-9a65-000000000002';
const UNIT = '0193f3a8-6b5e-7cc2-9a65-000000000003';

/** Un negocio verificado con sillas, y sus horarios y bloqueos en memoria. */
async function mockResource(page: Page) {
  const state = {
    schedule: { timeZone: PLACE.timeZone, ranges: [] as object[], version: 0 },
    blocks: [] as object[],
    sent: [] as Array<{ method: string; body: unknown }>,
  };
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}\/establishments$/, (route) =>
    route.fulfill({ json: [PLACE] }),
  );
  await page.route(/\/api\/catalog\/companies\/[^/]+\/resources\/.*$/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/movements')) return route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20 } });
    if (path.endsWith('/units')) {
      const unit = { id: UNIT, code: 'SIL-0001', establishmentId: PLACE.id, establishmentName: PLACE.name };
      return route.fulfill({ json: { items: [unit], total: 1, page: 1, pageSize: 50 } });
    }
    return route.fulfill({
      json: {
        id: RESOURCE,
        kind: 'FURNITURE',
        categoryCode: 'CHAIR',
        name: 'Sillas de evento',
        description: 'Blancas, apilables.',
        version: 1,
        quantity: 1,
        stock: { total: 1, offered: 1, elsewhere: 0 },
        establishment: { id: PLACE.id, name: PLACE.name, active: true, ...PLACE.location, timeZone: PLACE.timeZone },
        photos: [],
      },
    });
  });
  await page.route(/\/api\/reservations\/resources\/.*$/, (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname;
    if (method !== 'GET') state.sent.push({ method, body: method === 'DELETE' ? null : request.postDataJSON() });
    if (path.endsWith('/schedule')) {
      if (method === 'PUT') {
        const { ranges } = request.postDataJSON() as { ranges: object[] };
        state.schedule = { ...state.schedule, ranges, version: state.schedule.version + 1 };
      }
      return route.fulfill({ json: state.schedule });
    }
    if (method === 'POST') {
      const { unitIds, ...sent } = request.postDataJSON() as { unitIds: string[] };
      const block = { ...sent, unitCount: unitIds.length };
      state.blocks.push(block);
      return route.fulfill({ status: 201, json: block });
    }
    if (method === 'DELETE') {
      state.blocks = [];
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { timeZone: PLACE.timeZone, items: state.blocks } });
  });
  return state;
}

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `horarios.${randomUUID().slice(0, 8)}@ejemplo.com`);

  // Real: el servicio responde, un recurso que no existe es 404 (pregunta a identidad y al catálogo) y la API interna
  // no se publica. Desde la página, con la sesión del navegador.
  const status = (url: string) => page.evaluate(async (path) => (await fetch(path)).status, url);
  await expect(page.getByRole('link', { name: /Ofrecer mis espacios o servicios/ })).toBeVisible();
  expect(await status('/api/reservations/health')).toBe(200);
  expect(await status(`/api/reservations/resources/${randomUUID()}/schedule`)).toBe(404);
  expect(await status('/api/reservations/internal/schedules/summary')).toBe(404);

  await registerBusinessAndOpenTeam(page);
  const companyId = /negocios\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  const state = await mockResource(page);
  await page.goto(`/negocios/${companyId}/recursos/${RESOURCE}`);

  const schedule = page.getByRole('region', { name: 'Horario semanal' });
  await expect(schedule.getByText('Hora de Galápagos.')).toBeVisible();
  await schedule.getByRole('button', { name: 'Añadir tramo' }).click();
  await expect(schedule.getByLabel('Día (tramo 1)')).toBeFocused();
  await schedule.getByLabel('Día (tramo 1)').selectOption('6');
  await schedule.getByLabel('Desde (tramo 1)').selectOption('18:00');
  await schedule.getByLabel('Hasta (tramo 1)').selectOption('02:00');
  await expect(schedule.getByText('Termina el domingo a las 02:00.')).toBeVisible();
  await schedule.getByRole('button', { name: 'Guardar horario' }).click();
  await expect(schedule.getByText('Horario guardado.')).toBeVisible();
  await check();

  const blocks = page.getByRole('region', { name: 'Bloqueos' });
  const year = new Date().getFullYear() + 1;
  await blocks.getByLabel(/^Empieza el/).fill(`${year}-03-06`);
  await blocks.getByLabel(/^Hora de inicio/).selectOption('08:00');
  await blocks.getByLabel(/^Termina el/).fill(`${year}-03-06`);
  await blocks.getByLabel(/^Hora de fin/).selectOption('12:00');
  await blocks.getByLabel(/^Tipo/).selectOption('MAINTENANCE');
  await blocks.getByLabel('Solo algunas unidades').check();
  await blocks.getByLabel(/SIL-0001/).check();
  await check();
  await blocks.getByRole('button', { name: 'Bloquear' }).click();
  await expect(blocks.getByText('Periodo bloqueado.')).toBeVisible();
  await expect(blocks.getByText(/Mantenimiento · 1 unidad/)).toBeVisible();
  expect(state.sent.map((s) => s.method)).toEqual(['PUT', 'POST']);
  expect(state.sent[1]?.body).toMatchObject({ from: `${year}-03-06T08:00`, unitIds: [UNIT] });

  await blocks.getByRole('button', { name: /^Anular el bloqueo/ }).click();
  await check();
  await blocks.getByRole('button', { name: 'Sí, anular' }).click();
  await expect(blocks.getByText('Bloqueo anulado.')).toBeVisible();
  await check();
}

test.describe('horarios y bloqueos', () => {
  test('sábado hasta el domingo y un bloqueo por mantenimiento', async ({ page, expectAccessible }) => {
    test.slow();
    await journey(page, expectAccessible);
  });

  test.describe('en un celular de 320 px y con el navegador en otra zona', () => {
    test.use({ viewport: { width: 320, height: 640 }, timezoneId: 'Asia/Tokyo' });

    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      test.slow();
      await journey(page, expectAccessible);
    });
  });
});
