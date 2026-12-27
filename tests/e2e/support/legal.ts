// Textos legales en los recorridos: no dependen de la versión ni de las frases publicadas en la base (cada quien
// publica las suyas) y nunca publican en ella. Solo se cambia lo que ve el navegador; los identificadores son reales.
import type { APIRequestContext, Page } from '@playwright/test';

const paragraphs = (label: string) =>
  Array.from({ length: 30 }, (_, i) => `${label}: párrafo inventado número ${i + 1}, solo para el recorrido.`).join('\n\n');
export const TERMS_TEXT = `# Términos inventados\n\n${paragraphs('Términos')}`;
export const PRIVACY_TEXT = `# Aviso inventado\n\n${paragraphs('Aviso')}`;

export async function useInventedTexts(page: Page) {
  await page.route('**/api/identity/legal-documents', async (route) => {
    const response = await route.fetch();
    const docs = (await response.json()) as Array<{ type: string; content: string }>;
    await route.fulfill({
      response,
      json: docs.map((d) =>
        d.type === 'TERMS' ? { ...d, content: TERMS_TEXT } : d.type === 'PRIVACY' ? { ...d, content: PRIVACY_TEXT } : d,
      ),
    });
  });
}

/** La versión vigente de cada texto, preguntada al servidor, lista para usarse en una expresión regular. */
export async function currentVersions(request: APIRequestContext) {
  const docs = (await (await request.get('/api/identity/legal-documents')).json()) as Array<{ type: string; version: string }>;
  const find = (type: string) => (docs.find((d) => d.type === type)?.version ?? 'sin versión').replaceAll('.', '\\.');
  return { terms: find('TERMS'), privacy: find('PRIVACY') };
}
