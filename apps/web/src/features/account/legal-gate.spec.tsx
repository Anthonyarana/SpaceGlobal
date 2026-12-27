// R2B T361: la ventana al entrar cuando hay textos nuevos (spec 003, FR-041). Textos inventados.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';

const TERMS = '0193f3a8-6b5e-7cc2-9a65-000000000001';
const PRIVACY = '0193f3a8-6b5e-7cc2-9a65-000000000002';
const json = (status: number, body: object | null) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function server(pending: ('TERMS' | 'PRIVACY')[]) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  let left = pending;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : null });
    if (url.endsWith('/legal-acceptance')) {
      left = [];
      return Promise.resolve(json(204, null));
    }
    if (url.endsWith('/sessions/current')) return Promise.resolve(json(204, null));
    if (url.endsWith('/legal-documents')) {
      const doc = (id: string, type: string, content: string) => ({
        id, type, version: '9.9', locale: 'es', content, isDraft: true,
      });
      return Promise.resolve(
        json(200, [doc(TERMS, 'TERMS', 'Términos inventados.'), doc(PRIVACY, 'PRIVACY', 'Aviso inventado.')]),
      );
    }
    if (url.endsWith('/me')) {
      return Promise.resolve(
        json(200, {
          id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
          fullName: 'Persona de Ejemplo',
          email: 'persona.de.ejemplo@ejemplo.com',
          emailConfirmed: false,
          phone: null,
          locale: 'es-EC',
          timeZone: 'America/Guayaquil',
          roles: ['CLIENTE'],
          version: 1,
          location: { country: 'EC', division: null, city: null },
          countryRequired: false,
          pendingLegal: left,
        }),
      );
    }
    return Promise.resolve(json(200, []));
  });
  return sent;
}

function show(path = '/cuenta') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('textos nuevos al entrar', () => {
  beforeAll(() => {
    // jsdom no implementa <dialog>.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('con términos nuevos pide aceptarlos y después muestra la página', async () => {
    const sent = server(['TERMS']);
    show();
    const dialog = await screen.findByRole('dialog', { name: 'Términos y condiciones' });
    expect(dialog.textContent).toContain('Términos inventados.');
    expect(dialog.textContent).not.toContain('Aviso inventado.');
    expect(screen.queryByRole('heading', { name: 'Mi cuenta' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'He leído y estoy de acuerdo' }));
    await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });
    expect(sent.map((s) => s.body)).toEqual([{ termsDocumentId: TERMS }]);
  });

  it('con un aviso nuevo solo muestra el aviso, y se puede salir sin aceptar', async () => {
    const sent = server(['PRIVACY']);
    const router = show();
    const dialog = await screen.findByRole('dialog', { name: 'Aviso de privacidad' });
    expect(dialog.textContent).not.toContain('Términos inventados.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar sesión' }).at(-1) as HTMLElement);
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(sent.map((s) => s.method)).toEqual(['DELETE']);
  });

  it('/terminos se puede leer aunque falte aceptar', async () => {
    server(['TERMS']);
    show('/terminos');
    await screen.findByRole('heading', { level: 1, name: 'Términos y condiciones' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
