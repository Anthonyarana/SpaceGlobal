// R2 T210 y T211: una persona con cuenta, su negocio e invitaciones. Datos inventados.
import { randomInt, randomUUID } from 'node:crypto';
import type { Browser, Page } from '@playwright/test';
import { expect } from './axe.js';

export const PASSWORD = 'caballo correcto batería grapa';
export const BUSINESS = 'Eventos de Prueba';

const fakeRuc = () => `179${String(randomInt(0, 10_000_000)).padStart(7, '0')}001`;
export const newEmail = () => `equipo.${randomUUID().slice(0, 8)}@ejemplo.com`;

export async function choose(page: Page, field: RegExp, option: string, search?: string) {
  await page.getByRole('combobox', { name: field }).click();
  if (search) await page.keyboard.type(search);
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(`^${option}`) }).first().click();
}

/** Llena y envía /registro, ya abierta. */
export async function createAccount(page: Page, name: string, email = newEmail()) {
  await page.getByLabel('Nombre completo').fill(name);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
  await choose(page, /^País/, 'Ecuador');
  await page.getByLabel('Declaro que tengo 18 años o más').check();
  await page.getByLabel('Acepto los términos del servicio').check();
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  return email;
}

/** Otra persona, en su propio navegador, con cuenta y en la bienvenida. */
export async function newPerson(browser: Browser, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/registro');
  const email = await createAccount(page, name);
  await expect(page).toHaveURL(/\/bienvenida$/);
  return { context, page, email };
}

/** Desde la bienvenida: registra un negocio y queda en "Equipo". */
export async function registerBusinessAndOpenTeam(page: Page) {
  await page.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).click();
  await page.getByLabel('Nombre o razón social del negocio').fill(BUSINESS);
  await page.getByLabel('Tipo de contribuyente').selectOption('PRIVATE_COMPANY');
  await page.getByLabel('RUC', { exact: true }).fill(fakeRuc());
  await choose(page, /^Provincia/, 'Pichincha');
  await choose(page, /^Ciudad/, 'Distrito Metropolitano de Quito', 'quito');
  await page.getByLabel('Dirección').fill('Calle Inventada 123');
  await page.getByRole('button', { name: 'Registrar negocio' }).click();
  await page.getByRole('link', { name: 'Equipo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Equipo' })).toBeVisible();
}

/** En "Equipo": crea un enlace y devuelve la ruta que se abre y el valor. */
export async function createInvitation(page: Page, role: 'MEMBER' | 'ADMINISTRATOR' = 'MEMBER') {
  await page.getByLabel('Entrará como').selectOption(role);
  const created = page.waitForResponse((r) => r.url().endsWith('/invitations') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Crear enlace' }).click();
  await created;
  const field = page.getByLabel('Enlace de invitación');
  await expect(field).toHaveValue(/\/invitacion#t=[A-Za-z0-9_-]{43}$/);
  const link = new URL(await field.inputValue());
  return { path: `${link.pathname}${link.hash}`, token: link.hash.slice('#t='.length) };
}

export async function expectNoSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}
