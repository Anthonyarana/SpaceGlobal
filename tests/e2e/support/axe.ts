// Accesibilidad WCAG 2.2 AA (RNF-019, SC-008): toda pantalla se revisa con axe.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test as base } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** La misma revisión en cualquier página, también de otro navegador. */
export async function expectAccessibleOn(page: Page): Promise<void> {
  // Se mide el color final: a mitad de una transición (un botón que se activa) el contraste es pasajero.
  await page.evaluate(async () => {
    const ending = document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity);
    await Promise.all(ending.map((a) => a.finished.catch(() => undefined)));
  });
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact ?? 'n/a'}): ${v.nodes.length} elemento(s)`);
  expect(summary, 'incumplimientos de accesibilidad').toEqual([]);
}

export const test = base.extend<{ expectAccessible: () => Promise<void> }>({
  expectAccessible: async ({ page }, use) => {
    await use(() => expectAccessibleOn(page));
  },
});

export { expect };
