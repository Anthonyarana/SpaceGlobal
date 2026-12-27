// Aceptar los términos como lo hace una persona: marcar la casilla abre los textos y "Acepto" se activa al final.
import type { Page } from '@playwright/test';
import { expect } from './axe.js';

export const termsBox = (page: Page) => page.getByRole('checkbox', { name: 'Acepto los términos y condiciones' });
export const termsDialog = (page: Page) => page.getByRole('dialog', { name: 'Términos y condiciones' });

export async function acceptTerms(page: Page) {
  // `check()` fallaría: la casilla no queda marcada hasta aceptar.
  await termsBox(page).click();
  const dialog = termsDialog(page);
  await dialog.getByRole('group', { name: 'Términos y condiciones' }).evaluate((box) => box.scrollTo(0, box.scrollHeight));
  await expect(dialog.getByRole('status')).toContainText('Ya puedes aceptar');
  await dialog.getByRole('button', { name: 'He leído y estoy de acuerdo' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(termsBox(page)).toBeChecked();
}
