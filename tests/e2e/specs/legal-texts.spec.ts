// R2B T362: textos legales (spec 003, historia 8), con axe y a 320 px. A PROPÓSITO con respuestas simuladas para todo
// lo que escribiría: publicar en la base local cambiaría tus textos y no se puede deshacer. El servidor real se prueba
// en apps/svc-identity/test/legal-texts.int-spec.ts, con una base aparte.
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { useInventedTexts } from '../support/legal.js';
import { createAccount, expectNoSideScroll } from '../support/team.js';

const ADMIN = {
  id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  fullName: 'Persona Administradora de Ejemplo',
  email: 'administradora.de.ejemplo@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['ADMIN_GENERAL'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions: ['TEXTOS_LEGALES_ADMINISTRAR'],
};

async function panelScreens(page: Page, expectAccessible: () => Promise<void>) {
  const text = (type: string) => ({
    type,
    current: { version: '7.1', content: '## Texto vigente inventado' },
    draft: null as { content: string; version: number; updatedAt: string } | null,
    nextVersion: '7.2',
    versions: [{ version: '7.1', effectiveFrom: '2027-01-01T12:00:00Z', people: 3 }],
  });
  const terms = text('TERMS');
  await page.route('**/api/identity/me', (route) => route.fulfill({ json: ADMIN }));
  await page.route('**/api/identity/legal-texts**', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const { content } = request.postDataJSON() as { content: string };
      terms.draft = { content, version: 1, updatedAt: '2027-01-02T12:00:00Z' };
      return route.fulfill({ json: { draftVersion: 1 } });
    }
    if (request.method() === 'POST') {
      terms.current = { version: '7.2', content: terms.draft?.content ?? '' };
      terms.draft = null;
      return route.fulfill({ json: { version: '7.2' } });
    }
    return route.fulfill({ json: { texts: [terms, text('PRIVACY')] } });
  });

  await page.goto('/interno/textos-legales');
  await expect(page.getByRole('heading', { level: 1, name: 'Textos legales' })).toBeVisible();
  await expectAccessible();
  await page.getByRole('button', { name: 'Editar los términos' }).click();
  const area = page.getByRole('textbox', { name: 'Texto de los términos' });
  await area.fill('Condiciones inventadas');
  await page.getByRole('button', { name: 'Título' }).click();
  await expect(area).toHaveValue('## Condiciones inventadas');
  const preview = page.getByRole('group', { name: 'Cómo quedará' });
  await expect(preview.getByRole('heading', { name: 'Condiciones inventadas' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publicar' })).toBeDisabled();
  await page.getByRole('button', { name: 'Guardar borrador' }).click();
  await expect(page.getByText('Borrador guardado.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Publicar' }).click();
  await expect(page.getByText('¿Publicar la versión 7.2?')).toBeVisible();
  await expectNoSideScroll(page);
  await expectAccessible();
  await page.getByRole('button', { name: 'Sí, publicar' }).click();
  await expect(page.getByText('Se publicó la versión 7.2.')).toBeVisible();
}

/** Una cuenta real a la que el navegador le dice que le falta aceptar; la aceptación no llega al servidor. */
async function accountWithNewTerms(page: Page) {
  await page.goto('/registro');
  await createAccount(page, 'Persona de Ejemplo');
  await expect(page).toHaveURL(/\/bienvenida$/);
  const state = { pending: ['TERMS'], accepted: [] as unknown[] };
  await useInventedTexts(page);
  // Los datos reales se leen una vez; después de salir, responde el servidor.
  const me = (await (await page.request.get('/api/identity/me')).json()) as object;
  let signedOut = false;
  page.on('request', (request) => (signedOut ||= request.method() === 'DELETE'));
  await page.route(/\/api\/identity\/me$/, (route) =>
    signedOut ? route.continue() : route.fulfill({ json: { ...me, pendingLegal: state.pending } }),
  );
  await page.route('**/api/identity/me/legal-acceptance', (route) => {
    state.accepted.push(route.request().postDataJSON());
    state.pending = [];
    return route.fulfill({ status: 204 });
  });
  await page.goto('/cuenta');
  return state;
}

test.describe('Textos legales', () => {
  test('escribir, ver cómo quedará, publicar y confirmar', async ({ page, expectAccessible }) => {
    await panelScreens(page, expectAccessible);
  });

  test('con términos nuevos hay que aceptarlos para seguir', async ({ page, expectAccessible }) => {
    const state = await accountWithNewTerms(page);
    const dialog = page.getByRole('dialog', { name: 'Términos y condiciones' });
    await expect(dialog).toContainText('Términos inventados');
    await expectAccessible();
    await dialog.getByRole('group').evaluate((box) => box.scrollTo(0, box.scrollHeight));
    await dialog.getByRole('button', { name: 'He leído y estoy de acuerdo' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
    expect(state.accepted).toHaveLength(1);
  });

  test('se puede cerrar sesión sin aceptar', async ({ page }) => {
    const state = await accountWithNewTerms(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    expect(state.accepted).toHaveLength(0);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('el editor y la ventana caben', async ({ page, expectAccessible }) => {
      await panelScreens(page, expectAccessible);
    });
    test('la ventana de términos nuevos cabe', async ({ page, expectAccessible }) => {
      await accountWithNewTerms(page);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoSideScroll(page);
      await expectAccessible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('heading', { level: 1, name: 'Los términos cambiaron' })).toBeVisible();
      await expectNoSideScroll(page);
      await expectAccessible();
    });
  });
});
