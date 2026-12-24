// R2 T141: la cuenta sin país va a /cuenta/ubicacion antes de otra página privada (FR-007, FR-008, FR-045).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { routes } from '../../app';

const PRIVACY = {
  id: '7b0a3f43-34f1-4d6c-9a0e-2f9a3c1b5d02',
  type: 'PRIVACY',
  version: '0.2',
  locale: 'es',
  content: '# Aviso de privacidad\n\nTexto de la versión 0.2.',
  isDraft: true,
};
const ME = {
  id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  fullName: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['CLIENTE'],
  version: 1,
  location: null,
  countryRequired: true,
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('cuenta sin país', () => {
  it('va a la ubicación, ve el aviso, debe elegir país y después llega a "Mi cuenta"', async () => {
    let me: Record<string, unknown> = ME;
    const sent: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => {
        if (input.endsWith('/me/location')) {
          sent.push(JSON.parse(init?.body as string));
          me = { ...ME, version: 2, location: { country: 'EC', division: null, city: null }, countryRequired: false };
          return Promise.resolve(json(200, me));
        }
        if (input.endsWith('/legal-documents')) return Promise.resolve(json(200, [PRIVACY]));
        if (input.endsWith('/me/consents')) return Promise.resolve(json(200, []));
        if (input.endsWith('/me')) return Promise.resolve(json(200, me));
        return Promise.resolve(json(404, {}));
      }),
    );
    const router = createMemoryRouter(routes, { initialEntries: ['/cuenta/seguridad'] });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await screen.findByText(/Texto de la versión 0\.2/);
    expect(router.state.location.pathname).toBe('/cuenta/ubicacion');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ubicación' }));
    expect(screen.getByText('Elige tu país.')).toBeDefined();
    expect(sent).toHaveLength(0);

    fireEvent.click(screen.getByRole('combobox', { name: /^País/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Ecuador' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ubicación' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/cuenta'));
    expect(sent).toEqual([
      { location: { country: 'EC', division: null, city: null }, version: 1, privacyDocumentId: PRIVACY.id },
    ]);
    expect(await screen.findByText('Ecuador')).toBeDefined();
  });

  it('si el aviso no carga, lo explica, no deja guardar y permite reintentar', async () => {
    let works = false;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        if (input.endsWith('/legal-documents')) return Promise.resolve(works ? json(200, [PRIVACY]) : json(503, {}));
        if (input.endsWith('/me')) return Promise.resolve(json(200, ME));
        return Promise.resolve(json(404, {}));
      }),
    );
    const router = createMemoryRouter(routes, { initialEntries: ['/cuenta/ubicacion'] });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/No se pudo cargar el aviso de privacidad/)).toBeDefined();
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar ubicación' });
    expect(save.disabled).toBe(true);
    // Sin país no se ofrecen las demás secciones de la cuenta.
    expect(screen.queryByRole('link', { name: 'Seguridad' })).toBeNull();

    works = true;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/Texto de la versión 0\.2/)).toBeDefined();
    expect(save.disabled).toBe(false);
  });
});
