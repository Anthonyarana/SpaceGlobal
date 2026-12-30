// R3 T409: nombre público del negocio (spec 004, FR-030 y FR-041), con axe y desde 320 px. La primera parte es contra
// los servicios reales. El resto (guardar, choques y sesión vencida) responde con datos simulados de un negocio
// verificado, porque aquí no se crean cuentas internas (el servidor real se prueba en apps/svc-catalog/test).
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { createAccount, expectNoSideScroll, registerBusinessAndOpenTeam } from '../support/team.js';

async function journey(page: Page, expectAccessible: () => Promise<void>) {
  const check = async () => {
    await expectAccessible();
    await expectNoSideScroll(page);
  };
  await page.goto('/registro');
  await createAccount(page, 'Ana Pérez');
  await registerBusinessAndOpenTeam(page);
  await page.getByRole('link', { name: 'Volver al negocio' }).click();
  const card = page.getByRole('region', { name: 'Nombre público' });
  // Real: el catálogo pregunta a identidad y a organizaciones.
  await expect(card.getByText('Todavía no tiene nombre público.')).toBeVisible();
  // Desde R4 fase 7, con el negocio pendiente ya se puede elegir (lo necesita para reservar).
  await expect(card.getByRole('button', { name: 'Elegir nombre público' })).toBeVisible();
  await check();

  let profile = { publicName: null as string | null, logoId: null, version: 0 };
  let expired = false;
  await page.route(/\/api\/organizations\/companies\/[0-9a-f-]{36}$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), verificationStatus: 'VERIFIED' } });
  });
  await page.route('**/api/catalog/companies/*/profile', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const problem = (status: number, code: string) =>
        route.fulfill({
          status,
          contentType: 'application/problem+json',
          body: JSON.stringify({ type: 'about:blank', title: code, status, code, correlationId: crypto.randomUUID(), ...(status === 409 ? { current: profile } : {}) }),
        });
      const body = request.postDataJSON() as { publicName: string; version: number };
      if (expired) return problem(401, 'UNAUTHENTICATED');
      if (body.version !== profile.version) return problem(409, 'VERSION_CONFLICT');
      profile = { publicName: body.publicName, logoId: null, version: body.version + 1 };
    }
    return route.fulfill({ json: profile });
  });
  await page.reload();

  await card.getByRole('button', { name: 'Elegir nombre público' }).click();
  const field = card.getByRole('textbox', { name: /Nombre público/ });
  await card.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(card.getByText('Escribe un nombre de 2 a 80 caracteres.')).toBeVisible();
  await check();

  await field.fill('Salones del Río con un nombre público bastante largo para un celular');
  expired = true;
  await card.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(card.getByRole('alert')).toContainText('Tu sesión terminó');
  await expect(field).toHaveValue(/Salones del Río/);
  await check();

  expired = false;
  profile = { publicName: 'Puesto en otra ventana', logoId: null, version: 3 };
  await card.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(card.getByRole('alert')).toContainText('Puesto en otra ventana');
  await expect(field).toHaveValue(/Salones del Río/);
  await check();
  await card.getByRole('button', { name: 'Guardar nombre' }).click();
  await expect(card.getByRole('status')).toHaveText('Se guardó el nombre público.');
  await expect(card.getByText(/Salones del Río con un nombre/)).toBeVisible();
  await check();

  // La barra de progreso sale al cambiar de pantalla y se va sola.
  // Dura poco: si la pantalla llega rápido, puede irse antes de que la prueba la busque. Por eso el navegador anota que
  // salió, desde antes del clic.
  const bar = page.getByRole('progressbar', { name: 'Cargando la pantalla' });
  await expect(bar).toHaveCount(0);
  await page.evaluate(() => {
    const seen = () => {
      const found = document.querySelector('[role="progressbar"][aria-label="Cargando la pantalla"]');
      if (found && found.getBoundingClientRect().height > 0) document.body.dataset['barSeen'] = 'true';
    };
    new MutationObserver(seen).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('link', { name: 'Volver a mis negocios' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-bar-seen', 'true');
  await expect(bar).toHaveCount(0);
}

test.describe('Nombre público del negocio', () => {
  test('elegirlo sin perder lo escrito, y la barra de progreso', async ({ page, expectAccessible }) => {
    await journey(page, expectAccessible);
  });

  test.describe('en un celular angosto (320 px)', () => {
    test.use({ viewport: { width: 320, height: 640 } });
    test('cabe y es accesible', async ({ page, expectAccessible }) => {
      await journey(page, expectAccessible);
    });
  });
});
