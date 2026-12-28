import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from './app';
import './i18n';

const ME = {
  id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  fullName: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  location: { country: 'EC', division: null, city: null },
  countryRequired: false,
  roles: ['CLIENTE'],
  version: 1,
};

let hasSession = false;

beforeEach(() => {
  hasSession = false;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/me')) {
        return Promise.resolve(
          hasSession
            ? new Response(JSON.stringify(ME), { status: 200, headers: { 'Content-Type': 'application/json' } })
            : new Response(
                JSON.stringify({
                  type: '/problems/unauthenticated',
                  title: 'Se necesita iniciar sesión',
                  status: 401,
                  code: 'UNAUTHENTICATED',
                  correlationId: '0f4c7a3e-9d2b-4c1a-8e5f-6b7a8c9d0e1f',
                }),
                { status: 401, headers: { 'Content-Type': 'application/problem+json' } },
              ),
        );
      }
      if (url.includes('/public/offers')) {
        return Promise.resolve(
          new Response(JSON.stringify({ items: [], next: null }), { headers: { 'Content-Type': 'application/json' } }),
        );
      }
      // /legal-documents y demás: no hacen falta para estas pruebas.
      return Promise.resolve(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const header = () => within(screen.getByRole('banner'));
const main = () => within(screen.getByRole('main'));

describe('aplicación web', () => {
  it('muestra la portada con textos del archivo de idioma', async () => {
    renderAt('/');
    expect(screen.getByRole('heading', { level: 1, name: 'Alquila las horas vacías y paga menos' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Saltar al contenido' })).toBeDefined();
    await main().findByRole('link', { name: 'Crear una cuenta' });
  });

  it('muestra la página de no encontrado', () => {
    renderAt('/no-existe');
    expect(screen.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeDefined();
  });
});

describe('cabecera y portada según la sesión', () => {
  it('sin sesión ofrecen crear una cuenta e iniciar sesión, y no "Mi cuenta"', async () => {
    renderAt('/');
    expect((await header().findByRole('link', { name: 'Crear una cuenta' })).getAttribute('href')).toBe('/registro');
    expect(header().getByRole('link', { name: 'Iniciar sesión' }).getAttribute('href')).toBe('/entrar');
    expect(main().getByRole('link', { name: 'Crear una cuenta' })).toBeDefined();
    expect(main().getByRole('link', { name: 'Iniciar sesión' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Mi cuenta' })).toBeNull();
  });

  it('con sesión muestran "Mi cuenta" en lugar de crear una cuenta e iniciar sesión', async () => {
    hasSession = true;
    renderAt('/');
    expect((await header().findByRole('link', { name: 'Mi cuenta' })).getAttribute('href')).toBe('/cuenta');
    expect(main().getByRole('link', { name: 'Mi cuenta' }).getAttribute('href')).toBe('/cuenta');
    expect(screen.queryByRole('link', { name: 'Crear una cuenta' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull();
  });
});

describe('/entrar y /registro con una sesión abierta llevan a /cuenta', () => {
  it.each(['/entrar', '/registro', '/entrar?volver=%2F.%2F%2Fevil.example%2Fx'])('%s → /cuenta', async (path) => {
    hasSession = true;
    const router = renderAt(path);
    await waitFor(() => expect(router.state.location.pathname).toBe('/cuenta'));
    await screen.findByRole('heading', { level: 1, name: 'Mi cuenta' });
  });

  it('con sesión, /entrar?volver= lleva a la página pedida si es del sitio', async () => {
    hasSession = true;
    const router = renderAt('/entrar?volver=%2Fcuenta%3Fx%3D1');
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe('/cuenta?x=1'));
  });

  it('sin sesión, /entrar y /registro se muestran normalmente', async () => {
    renderAt('/entrar');
    await screen.findByRole('button', { name: 'Entrar' });
    cleanup();
    renderAt('/registro');
    expect(await screen.findByRole('heading', { level: 1, name: 'Crear una cuenta' })).toBeDefined();
  });
});
