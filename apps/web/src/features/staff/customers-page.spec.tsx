// R2B T344: /interno/clientes (spec 003, US6; FR-029 a FR-032). Todo es inventado.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) => json(status, { type: 'about:blank', title: 'x', status, code, correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d60' });
const me = (permissions: string[]) => ({
  id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  fullName: 'Soporte de Prueba',
  email: 'soporte@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['ADMIN_GENERAL'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions,
});
const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f';

let calls: Array<{ url: string; body: string }> = [];
/** `changed`: otra persona bloqueó la cuenta después de abrirla. */
function server({ permissions = ['CLIENTES_BLOQUEAR'], changed = false, expired = false } = {}) {
  calls = [];
  const account = { id: ID, fullName: 'Cliente Inventado', status: 'ACTIVE', createdAt: '2026-11-02T15:00:00.000Z', version: 1 };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const body = typeof init?.body === 'string' ? init.body : '';
    if (url.endsWith('/me')) return Promise.resolve(json(200, me(permissions)));
    calls.push({ url, body });
    if (url.endsWith('/customers/search')) {
      return Promise.resolve(json(200, { account: body.includes('cliente@ejemplo.com') ? account : null }));
    }
    if (url.endsWith('/companies')) return Promise.resolve(json(200, { companies: 2 }));
    if (url.endsWith('/block')) {
      if (expired) return Promise.resolve(problem(401, 'UNAUTHENTICATED'));
      if (changed) {
        Object.assign(account, { status: 'BLOCKED', version: 2 });
        return Promise.resolve(problem(409, 'VERSION_CONFLICT'));
      }
      Object.assign(account, { status: 'BLOCKED', version: 2 });
      return Promise.resolve(json(200, account));
    }
    if (url.endsWith('/unblock')) {
      Object.assign(account, { status: 'ACTIVE', version: 3 });
      return Promise.resolve(json(200, account));
    }
    return Promise.resolve(problem(404, 'NOT_FOUND'));
  });
}

function show() {
  const router = createMemoryRouter(routes, { initialEntries: ['/interno/clientes'] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

async function search(email: string) {
  const field = await screen.findByLabelText(/^Correo de la cuenta/);
  fireEvent.change(field, { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
}

describe('/interno/clientes', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('busca por correo sin ponerlo en la dirección, bloquea con un motivo y desbloquea', async () => {
    server();
    const router = show();
    await search('cliente@ejemplo.com');
    await screen.findByRole('heading', { name: 'Cliente Inventado' });
    expect(await screen.findByText('2')).toBeTruthy();
    expect(screen.getByText('2 de noviembre de 2026')).toBeTruthy();
    expect(router.state.location.search).toBe('');
    expect(calls.filter((c) => c.url.includes('@'))).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Bloquear cuenta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, bloquear' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Elige un motivo'));
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'SOSPECHA_DE_FRAUDE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sí, bloquear' }));
    await screen.findByText('Se bloqueó la cuenta de Cliente Inventado.');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Desbloquear cuenta'));
    expect(JSON.parse(calls.find((c) => c.url.endsWith('/block'))!.body)).toEqual({ reason: 'SOSPECHA_DE_FRAUDE', version: 1 });

    fireEvent.click(screen.getByRole('button', { name: 'Desbloquear cuenta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, desbloquear' }));
    await screen.findByText('Se desbloqueó la cuenta de Cliente Inventado.');
    expect(JSON.parse(calls.find((c) => c.url.endsWith('/unblock'))!.body)).toEqual({ version: 2 });
  });

  it('si otra persona la cambió, no la pisa y muestra cómo quedó', async () => {
    server({ changed: true });
    show();
    await search('cliente@ejemplo.com');
    fireEvent.click(await screen.findByRole('button', { name: 'Bloquear cuenta' }));
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'PEDIDO_DE_LA_PERSONA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sí, bloquear' }));
    await waitFor(() => expect(screen.getByText('Bloqueada')).toBeTruthy());
    expect(screen.getByRole('alert').textContent).toContain('Otra persona cambió esta cuenta');
    // Ya no hay nada que confirmar: un segundo clic en el mismo sitio no puede desbloquearla.
    expect(screen.queryByRole('button', { name: /^Sí,/ })).toBeNull();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Desbloquear cuenta'));
    expect(calls.filter((c) => c.url.endsWith('/unblock'))).toEqual([]);
  });

  it('si la sesión venció al bloquear, lo dice y conserva el motivo', async () => {
    server({ expired: true });
    show();
    await search('cliente@ejemplo.com');
    fireEvent.click(await screen.findByRole('button', { name: 'Bloquear cuenta' }));
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'PEDIDO_DE_LA_PERSONA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sí, bloquear' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Tu sesión venció'));
    expect(screen.getByLabelText<HTMLSelectElement>('Motivo').value).toBe('PEDIDO_DE_LA_PERSONA');
  });

  it('dice lo mismo cuando no hay ninguna cuenta de cliente', async () => {
    server();
    show();
    await search('nadie@ejemplo.com');
    expect(await screen.findByText('No hay ninguna cuenta de cliente con ese correo.')).toBeTruthy();
  });

  it('sin permiso la página no existe', async () => {
    server({ permissions: ['HISTORIAL_VER'] });
    show();
    expect(await screen.findByRole('heading', { name: /no encontrada/i })).toBeTruthy();
    // El menú pregunta qué permite el rol; de clientes no se pide nada.
    expect(calls.filter((c) => !c.url.endsWith('/panel'))).toEqual([]);
  });
});
