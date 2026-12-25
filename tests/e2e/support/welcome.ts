// R2 FR-009: al terminar de crear la cuenta se pregunta qué hacer primero.
import type { Page } from '@playwright/test';
import { expect } from './axe.js';

/** Desde la bienvenida, elige "Buscar y alquilar" y queda en "Mi cuenta". */
export async function startRenting(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/bienvenida$/);
  await page.getByRole('link', { name: /Buscar y alquilar/ }).click();
  await expect(page).toHaveURL(/\/cuenta$/);
}
