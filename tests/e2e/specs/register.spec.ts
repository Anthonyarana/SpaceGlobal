// T038: registro completo en el navegador y su accesibilidad (historia 1; SC-008; FR-028, FR-029, FR-030).
// Usa solo datos inventados (principio IX, regla 8).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/axe.js';
import { expectNoSideScroll } from '../support/team.js';
import { TERMS_TEXT, useInventedTexts } from '../support/legal.js';
import { acceptTerms, termsBox, termsDialog } from '../support/terms.js';
import { startRenting } from '../support/welcome.js';

const email = (prefix = 'ana') => `${prefix}.${randomUUID().slice(0, 8)}@ejemplo.com`;
const PASSWORD = 'caballo correcto batería grapa';

async function fillForm(page: Page, data: { email: string; password?: string; terms?: boolean; adult?: boolean }) {
  await page.getByLabel('Nombre completo').fill('Ana Pérez');
  await page.getByLabel('Correo electrónico').fill(data.email);
  await page.getByLabel('Teléfono (opcional)').fill('+593991234567');
  await page.getByLabel('Contraseña', { exact: true }).fill(data.password ?? PASSWORD);
  await page.getByRole('combobox', { name: /^País/ }).click();
  await page.getByRole('option', { name: 'Ecuador' }).click();
  if (data.adult ?? true) await page.getByLabel('Declaro que tengo 18 años o más').check();
  if (data.terms ?? true) await acceptTerms(page);
}

test.describe('Crear una cuenta', () => {
  test('la pantalla de registro es accesible y muestra los términos y el aviso de privacidad antes de aceptar', async ({
    page,
    expectAccessible,
  }) => {
    await useInventedTexts(page);
    await page.goto('/registro');
    await expect(page.getByRole('heading', { level: 1, name: 'Crear una cuenta' })).toBeVisible();
    await expectAccessible();

    // FR-005 y FR-006: marcar la casilla no acepta nada; abre los dos textos en una sola ventana.
    await termsBox(page).focus();
    await page.keyboard.press('Space');
    const dialog = termsDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Términos inventados');
    await expect(dialog).toContainText('Aviso inventado');
    const accept = dialog.getByRole('button', { name: 'He leído y estoy de acuerdo' });
    await expect(accept).toHaveAttribute('aria-disabled', 'true');
    await expectAccessible();

    // Pulsar el botón antes de tiempo solo avanza el texto; Escape cierra sin aceptar y devuelve el foco.
    const text = dialog.getByRole('group', { name: 'Términos y condiciones' });
    await accept.press('Enter');
    await expect.poll(() => text.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(termsBox(page)).not.toBeChecked();
    await expect(termsBox(page)).toBeFocused();

    // Solo con el teclado, en un celular angosto: hasta el final y aceptar.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.keyboard.press('Space');
    await expect(text).toBeFocused();
    await expectNoSideScroll(page);
    await expectAccessible();
    await page.keyboard.press('End');
    await expect(accept).toHaveAttribute('aria-disabled', 'false');
    await accept.press('Enter');
    await expect(termsBox(page)).toBeChecked();
    // Desmarcarla no abre nada.
    await termsBox(page).uncheck();
    await expect(dialog).toHaveCount(0);
  });

  test('los textos vigentes se pueden leer en su propia página', async ({ page, expectAccessible }) => {
    await useInventedTexts(page);
    await page.goto('/');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Términos y condiciones' }).click();
    await expect(page).toHaveURL(/\/terminos$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Términos y condiciones' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Aviso inventado' })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    await expectNoSideScroll(page);
    await expectAccessible();
  });

  test('escenario 1: se registra, entra automáticamente y ve "Mi cuenta"', async ({ page, expectAccessible }) => {
    const address = email();
    await page.goto('/registro');
    await fillForm(page, { email: address });
    // Se envía con el teclado (FR-028): Enter en un campo de texto envía el formulario.
    await page.getByLabel('Correo electrónico').press('Enter');

    await startRenting(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
    await expect(page.getByText('Ana Pérez')).toBeVisible();
    await expect(page.getByText(address)).toBeVisible();
    await expect(page.getByText('Correo sin confirmar')).toBeVisible();
    await expectAccessible();

    // La sesión sigue al recargar: la cookie la guarda el navegador, no JavaScript.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeVisible();
    expect(await page.evaluate(() => document.cookie)).not.toContain('sg_session');
  });

  test('escenario 2: un correo ya registrado sugiere iniciar sesión', async ({ page, browser }) => {
    const address = email();
    await page.goto('/registro');
    await fillForm(page, { email: address });
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await startRenting(page);

    const other = await browser.newContext({ ignoreHTTPSErrors: true });
    const second = await other.newPage();
    await second.goto('/registro');
    await fillForm(second, { email: `  ${address.toUpperCase()} ` });
    await second.getByRole('button', { name: 'Crear cuenta' }).click();
    const alert = second.getByRole('alert');
    await expect(alert).toContainText('Ya existe una cuenta con ese correo');
    await expect(alert.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/entrar');
    await other.close();
  });

  test('escenario 3: una contraseña corta se rechaza con el motivo junto al campo', async ({ page, expectAccessible }) => {
    await page.goto('/registro');
    await fillForm(page, { email: email(), password: 'corta123' });
    await page.getByRole('button', { name: 'Crear cuenta' }).click();

    const field = page.getByLabel('Contraseña', { exact: true });
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('La contraseña debe tener al menos 12 caracteres.')).toBeVisible();
    await expect(field).toBeFocused();
    await expect(page).toHaveURL(/\/registro$/);
    await expectAccessible();
  });

  test('escenario 3: una contraseña muy común la rechaza el servidor y lo explica', async ({ page }) => {
    await page.goto('/registro');
    await fillForm(page, { email: email(), password: 'qwerty123456' });
    await page.getByRole('button', { name: 'Crear cuenta' }).click();
    await expect(page.getByText('Esta contraseña es muy común. Elige otra más difícil de adivinar.')).toBeVisible();
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  });

  test('escenario 4: sin aceptar los términos no se crea la cuenta y se conserva lo escrito, salvo la contraseña', async ({
    page,
  }) => {
    const address = email();
    await page.goto('/registro');
    await fillForm(page, { email: address, terms: false });
    await page.getByRole('button', { name: 'Crear cuenta' }).click();

    await expect(page.getByText('Debes aceptar los términos y condiciones.')).toBeVisible();
    await expect(page).toHaveURL(/\/registro$/);
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Ana Pérez');
    await expect(page.getByLabel('Correo electrónico')).toHaveValue(address);
    await expect(page.getByLabel('Teléfono (opcional)')).toHaveValue('+593991234567');
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
  });

  test('los campos obligatorios se marcan con un asterisco explicado en la introducción', async ({ page }) => {
    await page.goto('/registro');
    await expect(page.getByText('Los campos marcados con * son obligatorios.')).toBeVisible();
    for (const name of ['Nombre completo', 'Correo electrónico', 'Contraseña', 'Declaro que tengo 18 años o más']) {
      const input = page.getByLabel(name, { exact: true });
      await expect(input).toHaveAttribute('required', '');
      const id = await input.getAttribute('id');
      await expect(page.locator(`label[for="${id}"] + [data-required-mark]`)).toHaveText('*');
    }
    await expect(page.getByLabel('Teléfono (opcional)')).not.toHaveAttribute('required');
  });

  test('si los términos cambian de versión durante el registro, se vuelven a aceptar y se termina sin recargar', async ({
    page,
    expectAccessible,
  }) => {
    // La primera carga recibe una versión de los términos que ya no rige (como si la página se hubiera abierto
    // antes de publicar una versión nueva). El servidor real responde 409 al enviarla; las cargas siguientes pasan sin cambios.
    let legalLoads = 0;
    await page.route('**/api/identity/legal-documents', async (route) => {
      legalLoads += 1;
      const response = await route.fetch();
      const docs = (await response.json()) as Array<{ type: string; id: string; version: string; content: string }>;
      if (legalLoads > 1) {
        const current = docs.map((d) => (d.type === 'TERMS' ? { ...d, content: TERMS_TEXT } : d));
        return route.fulfill({ response, json: current });
      }
      const stale = docs.map((d) =>
        d.type === 'TERMS'
          ? { ...d, id: randomUUID(), version: '0.1', content: '# Términos\n\nVersión anterior de los términos.' }
          : d,
      );
      return route.fulfill({ response, json: stale });
    });
    let fullLoads = 0;
    page.on('load', () => (fullLoads += 1));

    const address = email('cambio');
    await page.goto('/registro');
    await fillForm(page, { email: address });
    await page.getByRole('button', { name: 'Crear cuenta' }).click();

    await expect(page.getByRole('alert')).toContainText('Los textos legales se actualizaron');
    await expect(termsBox(page)).not.toBeChecked();
    await expect(page.getByLabel('Declaro que tengo 18 años o más')).toBeChecked();
    await expect(page.getByLabel('Nombre completo')).toHaveValue('Ana Pérez');
    await expect(page.getByLabel('Correo electrónico')).toHaveValue(address);
    await expect(page.getByLabel('Teléfono (opcional)')).toHaveValue('+593991234567');
    await expect(page.getByLabel('Contraseña', { exact: true })).toHaveValue('');
    expect(legalLoads).toBe(2);
    await expectAccessible();

    await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
    // Al marcarla otra vez se muestra la versión vigente.
    await termsBox(page).click();
    await expect(termsDialog(page)).toContainText('Términos inventados');
    await expect(termsDialog(page)).not.toContainText('Versión anterior de los términos.');
    await termsDialog(page).getByRole('button', { name: 'Cerrar' }).click();
    await acceptTerms(page);
    await page.getByRole('button', { name: 'Crear cuenta' }).click();

    await startRenting(page);
    await expect(page.getByText(address)).toBeVisible();
    expect(fullLoads).toBe(1);
  });

  test('el campo de contraseña permite mostrar lo escrito y usar gestores de contraseñas (FR-030)', async ({ page }) => {
    await page.goto('/registro');
    const field = page.getByLabel('Contraseña', { exact: true });
    await expect(field).toHaveAttribute('type', 'password');
    await expect(field).toHaveAttribute('autocomplete', 'new-password');
    await field.fill(PASSWORD);

    const toggle = page.getByRole('button', { name: 'Mostrar contraseña' });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(field).toHaveAttribute('type', 'text');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(field).toHaveValue(PASSWORD);

    // Pegar está permitido: el texto pegado llega al campo.
    await field.fill('');
    await field.evaluate((el: HTMLInputElement, value) => {
      const data = new DataTransfer();
      data.setData('text/plain', value);
      const accepted = el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
      if (accepted) el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, PASSWORD);
    await expect(field).toHaveValue(PASSWORD);
  });

  test('"Mi cuenta" sin sesión no muestra datos: lleva a entrar, que ofrece crear una cuenta', async ({
    page,
    expectAccessible,
  }) => {
    await page.goto('/cuenta');
    await expect(page).toHaveURL(/\/entrar\?volver=%2Fcuenta$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('link', { name: 'Crear una cuenta' })).toHaveAttribute('href', '/registro');
    await expectAccessible();
  });
});
