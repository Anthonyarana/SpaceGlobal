// R2B T313: /interno (FR-005) y a dónde llega cada tipo de cuenta.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';
import { afterLogin } from '@/features/account/require-session';

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) => ({ type: 'about:blank', title: 'x', status, code, correlationId: 'c' });
const me = (accountType: 'CUSTOMER' | 'INTERNAL') => ({
  id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  fullName: 'Persona de Prueba',
  email: 'persona@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: accountType === 'INTERNAL' ? ['AGENTE_PROVEEDOR'] : ['CLIENTE'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType,
  permissions: accountType === 'INTERNAL' ? ['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR'] : [],
});

function server(accountType: 'CUSTOMER' | 'INTERNAL' | null) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = input as string;
    if (url.endsWith('/me')) {
      return Promise.resolve(accountType ? json(200, me(accountType)) : json(401, problem(401, 'UNAUTHENTICATED')));
    }
    if (url.endsWith('/panel') && accountType === 'INTERNAL') {
      return Promise.resolve(json(200, {
          roles: [{ code: 'AGENTE_PROVEEDOR', name: 'Agente de incorporación' }],
          permissions: me('INTERNAL').permissions,
          activeAccounts: null,
        }),);
    }
    if (url.endsWith('/reviews/summary')) return Promise.resolve(json(200, { toReview: 2, toDecide: 1 }));
    return Promise.resolve(json(404, problem(404, 'NOT_FOUND')));
  });
}

function show(entry: string) {
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('panel interno', () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('muestra las secciones del rol, cuántos negocios esperan, cambiar contraseña y salir', async () => {
    server('INTERNAL');
    show('/interno');
    await screen.findByRole('heading', { name: 'Negocios' });
    expect(screen.queryByRole('heading', { name: 'Cuentas internas' })).toBeNull();
    expect(screen.getByText('Revisar documentos.')).toBeTruthy();
    expect(await screen.findByText('2 negocios por revisar')).toBeTruthy();
    expect(screen.getByText('1 negocio por decidir')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Abrir negocios' })).toBeTruthy();
    expect(screen.getByText('Agente de incorporación')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy();
    expect(screen.getByLabelText(/^Contraseña actual/)).toBeTruthy();
  });

  it.each(['CUSTOMER' as const, null])('a %s le parece que la página no existe', async (type) => {
    server(type);
    const router = show('/interno');
    await screen.findByRole('heading', { name: 'Página no encontrada' });
    expect(router.state.location.pathname).toBe('/interno');
  });

  it('una cuenta interna que abre una página de clientes va al panel', async () => {
    server('INTERNAL');
    const router = show('/cuenta');
    await screen.findByRole('heading', { name: 'Panel interno' });
    expect(router.state.location.pathname).toBe('/interno');
  });

  it('al entrar, la cuenta interna va al panel aunque se pidiera otra página', () => {
    expect(afterLogin('INTERNAL', '/negocios')).toBe('/interno');
    expect(afterLogin('CUSTOMER', '/negocios')).toBe('/negocios');
    expect(afterLogin('CUSTOMER', null)).toBe('/cuenta');
  });
});
