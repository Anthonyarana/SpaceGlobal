// R2B T339: revisar y decidir un negocio desde el panel (spec 003, historia 4), con axe y a 320 px. A PROPÓSITO con
// respuestas simuladas para todo lo del personal: así no se crean cuentas internas en la base local. El servidor real
// se prueba en apps/svc-organizations/test/reviews.int-spec.ts, con una base aparte.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { expectNoSideScroll } from '../support/team.js';

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const RUC = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f';
const PHOTO = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d60';
const NOTE = 'La foto de la cédula está borrosa y no se lee';

const STAFF = {
  id: ID,
  fullName: 'Persona Revisora de Ejemplo',
  email: 'revisora.de.ejemplo@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['REVISION_INVENTADA'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions: ['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR', 'NEGOCIOS_DECIDIR'],
};

/** Imagen de un píxel: el recorrido no necesita un documento de verdad. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const document = (id: string, type: string, format: string) => ({
    id,
    type,
    format,
    size: 20_000,
    uploadedAt: '2027-01-02T12:00:00Z',
    state: 'SENT',
  });
  const business = {
    companyId: ID,
    legalName: 'Eventos Inventados del Litoral con un nombre bastante largo',
    taxpayerType: 'NATURAL_PERSON',
    taxId: '0912345678001',
    location: { country: 'EC', division: '17', city: '1701' },
    address: 'Calle Inventada 123 y Avenida de Ejemplo',
    status: 'IN_REVIEW',
    version: 1,
    companyVersion: 1,
    changedWhileSuspended: false,
    canFinish: false,
    documents: [document(RUC, 'RUC', 'PDF'), document(PHOTO, 'NATIONAL_ID', 'PNG')] as Array<Record<string, unknown>>,
    history: [{ status: 'IN_REVIEW', reason: 'DOCUMENTOS_ENVIADOS', responsible: 'USER', occurredAt: '2027-01-02T12:00:00Z' }],
  };
  const views: string[] = [];
  await page.route('**/api/identity/me', (route) => route.fulfill({ json: STAFF }));
  await page.route('**/api/organizations/reviews**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/organizations/reviews', '');
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as { decision?: string; note?: string };
      const id = path.split('/')[3];
      if (path.endsWith('/finish')) {
        business.status = business.documents.some((d) => d['state'] === 'OBSERVED') ? 'OBSERVED' : 'AWAITING_DECISION';
      }
      else if (path.endsWith('/decisions')) business.status = body.decision === 'SUSPEND' ? 'SUSPENDED' : 'VERIFIED';
      else {
        const target = business.documents.find((item) => item['id'] === id) ?? {};
        target['state'] = body.decision === 'OBSERVE' ? 'OBSERVED' : 'APPROVED';
        if (body.note) target['observation'] = body.note;
        business.canFinish = business.documents.every((item) => item['state'] !== 'SENT');
      }
      business.version += 1;
      return route.fulfill({ json: business });
    }
    if (path.includes('/documents/')) {
      views.push(path);
      return route.fulfill({ contentType: 'image/png', body: PIXEL });
    }
    if (path === `/${ID}`) return route.fulfill({ json: business });
    if (path === '/summary') return route.fulfill({ json: { toReview: 1, toDecide: 0 } });
    const item = { companyId: ID, legalName: business.legalName, taxpayerType: business.taxpayerType };
    return route.fulfill({
      json: { items: [{ ...item, status: business.status, since: '2027-01-02T12:00:00Z' }], total: 1, page: 1 },
    });
  });

  // R4 (FR-025): solo llega la cantidad.
  await page.route('**/api/reservations/staff/companies/*/annulment-preview', (route) => route.fulfill({ json: { count: 2 } }));

  await page.route('**/api/catalog/staff/companies/*/profile', (route) =>
    route.fulfill({
      json: {
        publicName: 'Nombre público inventado bastante largo para un celular',
        history: [
          { publicName: 'Nombre público inventado bastante largo para un celular', since: '2027-01-03T12:00:00Z' },
          { publicName: 'Nombre anterior', since: '2027-01-02T12:00:00Z' },
        ],
      },
    }),
  );

  await page.goto('/interno/negocios');
  await expect(page.getByRole('heading', { level: 1, name: 'Negocios' })).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);
  await page.getByRole('link', { name: /^Abrir/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: business.legalName })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nombre público' }).getByText('Nombre anterior')).toBeVisible();
  // Abrir el negocio no muestra ningún documento: cada vista queda registrada.
  expect(views).toHaveLength(0);
  await page.getByRole('button', { name: 'Ver : Cédula' }).click();
  await expect(page.getByRole('img', { name: /Cédula/ })).toBeVisible();
  expect(views).toHaveLength(1);
  await expectAccessible();
  await expectNoSideScroll(page);

  await page.getByRole('button', { name: 'Aceptar : Certificado del RUC' }).click();
  await page.getByRole('button', { name: 'Observar : Cédula' }).click();
  await page.getByRole('textbox', { name: '¿Qué hay que corregir?' }).fill(NOTE);
  await expectNoSideScroll(page);
  await expectAccessible();
  await page.getByRole('button', { name: 'Guardar observación' }).click();
  await expect(page.getByText(NOTE)).toBeVisible();
  await page.getByRole('button', { name: 'Terminar la revisión' }).click();
  await expect(page.getByRole('button', { name: 'Terminar la revisión' })).toHaveCount(0);

  // El dueño corrige y vuelve a enviar (su pantalla se recorre en verification.spec): aquí solo cambia la respuesta.
  business.documents[1] = document(PHOTO, 'NATIONAL_ID', 'PNG');
  Object.assign(business, { status: 'IN_REVIEW', version: business.version + 1, canFinish: false });
  await page.reload();
  await page.getByRole('button', { name: 'Aceptar : Cédula' }).click();
  await page.getByRole('button', { name: 'Terminar la revisión' }).click();

  await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
  await expectNoSideScroll(page);
  await expectAccessible();
  await page.getByRole('button', { name: 'Sí, aprobar' }).click();
  await page.getByRole('button', { name: 'Suspender', exact: true }).click();
  await expect(page.getByText(/^Se anularán 2 reservas que aún no empiezan/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Motivo de la suspensión' }).fill(NOTE);
  await expectAccessible();
  await expectNoSideScroll(page);
  await page.getByRole('button', { name: 'Suspender el negocio' }).click();
  await expect(page.getByRole('button', { name: 'Reactivar' })).toBeVisible();
  await expectAccessible();
  await expectNoSideScroll(page);
}

test.describe('Revisión de un negocio', () => {
  test('revisar documentos, aprobar y suspender', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('revisar y decidir caben', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
