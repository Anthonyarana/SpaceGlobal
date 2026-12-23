// Accesibilidad WCAG 2.2 AA (RNF-019, SC-008): toda pantalla se revisa con axe.
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export const test = base.extend<{ expectAccessible: () => Promise<void> }>({
  expectAccessible: async ({ page }, use) => {
    await use(async () => {
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const summary = results.violations.map((v) => `${v.id} (${v.impact ?? 'n/a'}): ${v.nodes.length} elemento(s)`);
      expect(summary, 'incumplimientos de accesibilidad').toEqual([]);
    });
  },
});

export { expect };
