// R3 T444 (spec 004, historias 5 y 6): publicar, ver sin cuenta, que desaparezca y desde 320 px, con axe. La primera
// parte es contra el servidor real. Para publicar hace falta un negocio verificado, y aquí no se crean cuentas internas en
// la base local: esa parte responde con datos simulados. Las reglas reales (lo que nunca sale y que un negocio suspendido
// desaparezca) se prueban en apps/svc-catalog/test/public*.int-spec.ts.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

const RESOURCE = '0193f3a8-6b5e-7cc2-9a65-000000000012';
const OFFER = '0193f3a8-6b5e-7cc2-9a65-000000000013';

interface Offer {
  id: string;
  title: string;
  price: { amount: string; currency: 'USD' };
  minimumHours: number;
  cancellation: string;
  status: string;
  version: number;
}

/** Un catálogo en memoria con un recurso: su oferta y lo que ve el público. */
async function mockCatalog(page: Page) {
  const state = { offer: undefined as Offer | undefined, suspended: false };
  const resource = () => ({
    id: RESOURCE,
    kind: 'SPACE',
    categoryCode: 'ROOM',
    name: 'Sala Cacao',
    description: 'Mesa para ocho personas.',
    version: 1,
    space: { capacity: 8, features: [] },
    establishment: {
      id: '0193f3a8-6b5e-7cc2-9a65-000000000001',
      name: 'Sede Centro',
      active: true,
      country: 'EC',
      division: '12',
      city: '1205',
      timeZone: 'America/Guayaquil',
    },
    photos: [],
    ...(state.offer ? { offer: state.offer } : {}),
  });
  const card = () => ({
    id: OFFER,
    kind: 'SPACE',
    categoryCode: 'ROOM',
    title: state.offer?.title ?? '',
    country: 'EC',
    division: '12',
    city: '1205',
    price: state.offer?.price,
    businessName: 'Salas del Río con un nombre público bastante largo',
    logoId: null,
    photo: null,
  });
  const visible = () => state.offer?.status === 'PUBLISHED' && !state.suspended;

  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route(/\/api\/reservations\/resources\/[^/]+\/schedule$/, (route) =>
    route.fulfill({ json: { timeZone: 'America/Guayaquil', ranges: [], version: 0 } }),
  );
  await page.route(/\/api\/reservations\/resources\/[^/]+\/blocks$/, (route) =>
    route.fulfill({ json: { timeZone: 'America/Guayaquil', items: [] } }),
  );
  await page.route(/\/api\/catalog\/companies\/[^/]+\/resources\/[^/]+(\/offer.*)?$/, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split(`/resources/${RESOURCE}`)[1] ?? '';
    if (!path) return route.fulfill({ json: resource() });
    const offer = state.offer;
    if (request.method() === 'PUT') {
      const { version, ...input } = request.postDataJSON() as Offer;
      state.offer = { ...input, id: OFFER, status: offer?.status ?? 'DRAFT', version: version + 1 };
    } else if (offer) {
      state.offer = { ...offer, status: path.endsWith('publish') ? 'PUBLISHED' : 'PAUSED' };
    }
    return route.fulfill({ json: state.offer });
  });
  await page.route(/\/api\/catalog\/public\/offers(\?.*)?$/, (route) =>
    route.fulfill({ json: { items: visible() ? [card()] : [], next: null } }),
  );
  await page.route(/\/api\/catalog\/public\/offers\/[0-9a-f-]{36}$/, (route) =>
    visible()
      ? route.fulfill({
          json: {
            card: card(),
            description: 'Mesa para ocho personas.',
            minimumHours: state.offer?.minimumHours,
            cancellation: state.offer?.cancellation,
            timeZone: 'America/Guayaquil',
            quantity: 1,
            space: { capacity: 8, features: [] },
            photos: [],
            weeklyHours: [{ day: 6, start: '18:00', durationMinutes: 480 }],
            related: [],
          },
        })
      : route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          json: { type: 'about:blank', title: 'x', status: 404, code: 'NOT_FOUND', correlationId: randomUUID() },
        }),
  );
  // R4: las horas de la ficha.
  await page.route(/\/api\/catalog\/public\/offers\/[0-9a-f-]{36}\/availability\?/, (route) => {
    const date = new URL(route.request().url()).searchParams.get('date');
    const slots = ['09:00', '09:30', '10:00'].map((time, i) => ({ start: `${date}T${time}`, state: i ? 'FREE' : 'TAKEN' }));
    return route.fulfill({ json: { timeZone: 'America/Guayaquil', minimumHours: 1, slots } });
  });
  return state;
}

/** R4 T503: el buscador contra el servidor real, solo con el teclado. No publica ni reserva nada. */
async function searchWithKeyboard(page: Page, check: () => Promise<void>) {
  const search = page.getByRole('search', { name: 'Buscador' });
  const city = search.getByRole('combobox', { name: /^Ciudad/ });
  await city.press('Enter');
  await page.getByPlaceholder('Buscar ciudad').fill('quevedo');
  await page.getByRole('option', { name: /^Quevedo/ }).waitFor();
  await page.keyboard.press('Enter');
  await expect(city).toContainText('Quevedo');
  // Un máximo menor que el mínimo se avisa en el campo y no se busca.
  await search.getByLabel('Desde $ por hora').fill('5');
  await search.getByLabel('Hasta $ por hora').fill('0,01');
  await search.getByLabel('Hasta $ por hora').press('Enter');
  await expect(search.getByText('El máximo no puede ser menor que el mínimo.')).toBeVisible();
  await check();
  await search.getByLabel('Desde $ por hora').fill('');
  await search.getByRole('button', { name: 'Buscar' }).press('Enter');
  await expect(page).toHaveURL(/categoria=logistica&ciudad=EC\.12\.1205&max=0\.01$/);
  await expect(page.getByText(/No hay nada con esos datos/)).toBeVisible();
  // También en un celular: el aviso queda a la vista sin desplazarse.
  await expect(page.getByText(/No hay nada con esos datos/)).toBeInViewport();
  await check();
  await search.getByRole('button', { name: 'Quitar filtros' }).press('Enter');
  await expect(page).toHaveURL(/\?categoria=logistica$/);
  await expect(search.getByRole('button', { name: 'Quitar filtros' })).toHaveCount(0);
  await expect(city).toBeFocused();
}

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  // Real: el catálogo es la primera pantalla y se ve sin cuenta.
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Todo', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Logística' }).press('Enter');
  await expect(page).toHaveURL(/\?categoria=logistica$/);
  await expect(page.getByRole('button', { name: 'Logística' })).toHaveAttribute('aria-pressed', 'true');
  await check();
  await searchWithKeyboard(page, check);

  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez', `catalogo.${randomUUID().slice(0, 8)}@ejemplo.com`);
  await registerBusinessAndOpenTeam(page);
  const companyId = /negocios\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? '';
  const state = await mockCatalog(page);

  // Publicar: primero dice lo que falta escribir y no pierde nada.
  await page.goto(`/negocios/${companyId}/recursos/${RESOURCE}`);
  await page.getByLabel(/^Título de la oferta/).fill('Sala Cacao para reuniones');
  await page.getByRole('button', { name: 'Publicar' }).click();
  await expect(page.getByText('Elige una cancelación.')).toBeVisible();
  await expect(page.getByLabel(/^Precio por hora/)).toBeFocused();
  await check();
  await page.getByLabel(/^Precio por hora/).fill('12,50');
  await page.getByRole('radio', { name: /Moderada/ }).check();
  await page.getByRole('button', { name: 'Publicar' }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'La oferta está publicada.' })).toBeVisible();
  await check();

  // Otra ventana sin cuenta lo ve. «Reservar» pide entrar.
  const context = await page.context().browser()!.newContext({ viewport: page.viewportSize() });
  const visitor = await context.newPage();
  const publicCatalog = await mockCatalog(visitor);
  publicCatalog.offer = state.offer;
  await visitor.goto('/?categoria=salas');
  await visitor.getByRole('link', { name: 'Sala Cacao para reuniones' }).press('Enter');
  await expect(visitor.getByRole('heading', { level: 1, name: 'Sala Cacao para reuniones' })).toBeVisible();
  await expect(visitor.getByRole('heading', { name: 'Sala en Quevedo' })).toBeVisible();
  await expect(visitor.getByText('Sede Centro')).toHaveCount(0);
  await expectNoSideScroll(visitor);
  await expect(visitor.getByRole('link', { name: 'Volver al catálogo' })).toHaveAttribute('href', '/?categoria=salas');
  await visitor.getByRole('button', { name: 'Reservar' }).click();
  await expect(visitor).toHaveURL(/\/entrar\?/);

  // Suspendido el negocio, desaparece en la consulta siguiente.
  publicCatalog.suspended = true;
  await visitor.goto(`/ofertas/${OFFER}`);
  await expect(visitor.getByRole('heading', { name: 'Esta oferta no está disponible' })).toBeVisible();
  await visitor.getByRole('link', { name: 'Volver al catálogo' }).click();
  await expect(visitor.getByText('Todavía no hay nada publicado.')).toBeVisible();
  await context.close();

  // La página pública con sesión, revisada entera.
  await page.getByRole('link', { name: 'Ver cómo se ve en el catálogo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sala Cacao para reuniones' })).toBeVisible();
  await page.getByRole('button', { name: 'Reservar' }).click();
  await expect(page.getByText('Las reservas todavía no están disponibles.')).toBeVisible();
  await check();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Sala Cacao para reuniones' })).toBeVisible();
  await check();
}

test.describe('Publicar y ver el catálogo', () => {
  test.slow();
  test('sin perder nada, sin cuenta y con el teclado', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
