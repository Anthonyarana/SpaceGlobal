// R2B T360: /interno/textos-legales (spec 003, US8). Textos inventados.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';
import { applyFormat } from './legal-format';

const json = (status: number, body: object) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e' });

function server({ allowed = true, conflict = false } = {}) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  let draft: { content: string; version: number; updatedAt: string } | null = null;
  let current = { version: '7.1', content: '## Vigente inventado' };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as { content?: string }) : null;
    if (method !== 'GET') sent.push({ url, method, body });
    if (!allowed || !url.includes('/legal-texts')) return Promise.resolve(problem(404, 'NOT_FOUND'));
    if (method === 'PUT') {
      if (conflict) return Promise.resolve(problem(409, 'LEGAL_DRAFT_CHANGED'));
      draft = { content: body?.content ?? '', version: (draft?.version ?? 0) + 1, updatedAt: '2027-01-01T12:00:00Z' };
      return Promise.resolve(json(200, { draftVersion: draft.version }));
    }
    if (method === 'POST') {
      current = { version: '7.2', content: draft?.content ?? '' };
      draft = null;
      return Promise.resolve(json(200, { version: '7.2' }));
    }
    const versions = [{ version: '7.1', effectiveFrom: '2027-01-01T12:00:00Z', people: 4 }];
    const text = { type: 'TERMS', current, draft, nextVersion: '7.2', versions };
    return Promise.resolve(json(200, { texts: [text] }));
  });
  return sent;
}

function show() {
  const router = createMemoryRouter(routes, { initialEntries: ['/interno/textos-legales'] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
async function edit() {
  fireEvent.click(await screen.findByRole('button', { name: 'Editar los términos' }));
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Texto de los términos' });
}

describe('textos legales', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sin permiso, la página no existe', async () => {
    server({ allowed: false });
    show();
    await screen.findByRole('heading', { name: 'Página no encontrada' });
  });

  it('muestra cada versión con cuántas personas, parte del texto vigente y no interpreta HTML', async () => {
    server();
    show();
    const card = await screen.findByRole('listitem', { name: 'Términos y condiciones' });
    expect(within(card).getByRole('row', { name: /7\.1.*4/ })).toBeTruthy();
    const area = await edit();
    expect(area.value).toBe('## Vigente inventado');
    expect(button('Guardar borrador').disabled).toBe(true);
    expect(button('Publicar').disabled).toBe(true);
    fireEvent.change(area, { target: { value: '<img src=x onerror=alert(1)>' } });
    const preview = screen.getByRole('group', { name: 'Cómo quedará' });
    expect(preview.querySelector('img')).toBeNull();
    expect(preview.textContent).toContain('<img src=x');
  });

  it('guarda el borrador y publica solo tras confirmar', async () => {
    const sent = server();
    show();
    const area = await edit();
    fireEvent.change(area, { target: { value: 'Texto nuevo inventado' } });
    fireEvent.click(button('Guardar borrador'));
    await screen.findByText('Borrador guardado. Nadie más lo ve todavía.');
    fireEvent.click(button('Publicar'));
    expect(sent.filter((s) => s.method === 'POST')).toHaveLength(0);
    fireEvent.click(button('Sí, publicar'));
    await screen.findByText('Se publicó la versión 7.2.');
    expect(sent.map((s) => [s.method, s.body])).toEqual([
      ['PUT', { content: 'Texto nuevo inventado', draftVersion: null }],
      ['POST', { draftVersion: 1 }],
    ]);
  });

  it('si el borrador cambió, lo dice y conserva lo escrito', async () => {
    server({ conflict: true });
    show();
    const area = await edit();
    fireEvent.change(area, { target: { value: 'Lo que yo escribí' } });
    fireEvent.click(button('Guardar borrador'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('El borrador cambió'));
    expect(area.value).toBe('Lo que yo escribí');
  });
});

describe('botones de formato', () => {
  it('título y lista van al principio de las líneas elegidas, y se quitan al repetir', () => {
    expect(applyFormat('heading', 'uno\ndos', 5, 5, 'x').text).toBe('uno\n## dos');
    expect(applyFormat('list', 'uno\ndos\ntres', 0, 7, 'x').text).toBe('- uno\n- dos\ntres');
    expect(applyFormat('list', '- uno\n- dos', 0, 11, 'x').text).toBe('uno\ndos');
    expect(applyFormat('heading', '', 0, 0, 'x').text).toBe('## ');
  });

  it('negrita envuelve lo elegido o un texto de ejemplo', () => {
    expect(applyFormat('bold', 'a b c', 2, 3, 'x').text).toBe('a **b** c');
    expect(applyFormat('bold', '', 0, 0, 'ejemplo').text).toBe('**ejemplo**');
  });
});
