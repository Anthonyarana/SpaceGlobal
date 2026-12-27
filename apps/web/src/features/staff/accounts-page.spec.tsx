// R2B T320: /interno/cuentas (FR-008, FR-009, FR-011, FR-014).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';

const LINK = `https://localhost/activar#t=${'e'.repeat(43)}`;
const json = (status: number, body: object) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const account = (id: string, fullName: string, self: boolean) => ({
  id,
  fullName,
  email: `${id}@ejemplo.com`,
  status: 'ACTIVE',
  roles: [self ? 'ADMIN_GENERAL' : 'AGENTE_PROVEEDOR'],
  lastAccessAt: null,
  self,
});

const role = (code: string, name: string, over: object = {}) => ({
  id: code,
  code,
  name,
  description: '',
  level: 'OPERATIVO',
  active: true,
  protected: code === 'ADMIN_GENERAL',
  permissions: [],
  people: 0,
  version: 1,
  ...over,
});
const ROLES = [
  role('ADMIN_GENERAL', 'Administrador general'),
  role('AGENTE_PROVEEDOR', 'Agente de incorporación'),
  role('R_VIEJO', 'Rol viejo', { active: false }),
];

function server(allowed = true, held = ['AGENTE_PROVEEDOR']) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ url, method, body: init?.body ? JSON.parse(init.body as string) : null });
    if (method === 'GET' && url.endsWith('/roles') && allowed) return Promise.resolve(json(200, { roles: ROLES }));
    if (url.endsWith('/staff') && allowed) {
      return Promise.resolve(
        method === 'GET'
          ? json(200, {
              accounts: [account('yo', 'Yo Misma', true), { ...account('otra', 'Otra Persona', false), roles: held }],
            })
          : json(201, { id: 'nueva', link: LINK, expiresAt: '2026-12-28T00:00:00.000Z' }),
      );
    }
    if (url.endsWith('/deactivate') || url.endsWith('/roles')) return Promise.resolve(json(204, {}));
    return Promise.resolve(
      json(404, { type: 'about:blank', title: 'x', status: 404, code: 'NOT_FOUND', correlationId: 'c' }),
    );
  });
  return sent;
}

function show() {
  const router = createMemoryRouter(routes, { initialEntries: ['/interno/cuentas'] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('cuentas internas', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sin permiso, la página no existe', async () => {
    server(false);
    show();
    await screen.findByRole('heading', { name: 'Página no encontrada' });
  });

  it('en la cuenta propia no hay acciones', async () => {
    server();
    show();
    const mine = await screen.findByRole('listitem', { name: 'Yo Misma' });
    expect(within(mine).queryByRole('button')).toBeNull();
  });

  it('crear muestra el enlace una sola vez y no lo guarda en el navegador', async () => {
    const sent = server();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Crear cuenta' }));
    fireEvent.change(screen.getByLabelText(/^Nombre completo/), { target: { value: 'Persona Nueva' } });
    fireEvent.change(screen.getByLabelText(/^Correo de trabajo/), { target: { value: 'nueva@ejemplo.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear y generar enlace' }));
    expect(await screen.findByText('Elige al menos un rol.')).toBeTruthy();
    expect(sent).toHaveLength(0);

    fireEvent.click(screen.getByLabelText('Agente de incorporación'));
    fireEvent.click(screen.getByRole('button', { name: 'Crear y generar enlace' }));
    expect((await screen.findByLabelText<HTMLInputElement>('Enlace')).value).toBe(LINK);
    expect(sent[0]?.body).toEqual({ fullName: 'Persona Nueva', email: 'nueva@ejemplo.com', roles: ['AGENTE_PROVEEDOR'] });
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toContain('e'.repeat(43));

    fireEvent.click(screen.getByRole('button', { name: 'Ya lo entregué' }));
    expect(screen.queryByDisplayValue(LINK)).toBeNull();
  });

  it('otra acción no quita el enlace que todavía no se copió, y el foco va al aviso', async () => {
    server();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Crear cuenta' }));
    fireEvent.change(screen.getByLabelText(/^Nombre completo/), { target: { value: 'Persona Nueva' } });
    fireEvent.change(screen.getByLabelText(/^Correo de trabajo/), { target: { value: 'nueva@ejemplo.com' } });
    fireEvent.click(screen.getByLabelText('Agente de incorporación'));
    fireEvent.click(screen.getByRole('button', { name: 'Crear y generar enlace' }));
    await screen.findByDisplayValue(LINK);

    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar roles: Otra Persona' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar roles' }));
    // Las dos a la vez: sin foco, el elemento activo es la página entera, que también contiene ese nombre.
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('role')).toBe('status');
      expect(document.activeElement?.textContent).toContain('Otra Persona');
    });
    expect(screen.getByDisplayValue(LINK)).toBeTruthy();
  });

  it('desactivar pide un motivo de la lista', async () => {
    const sent = server();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar: Otra Persona' }));
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar cuenta' }));
    expect(await screen.findByText('Elige un motivo.')).toBeTruthy();
    expect(sent).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'CAMBIO_DE_FUNCIONES' } });
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar cuenta' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ reason: 'CAMBIO_DE_FUNCIONES' }));
  });

  it('un rol desactivado no se ofrece; quien ya lo tiene lo ve y lo puede quitar', async () => {
    const sent = server(true, ['AGENTE_PROVEEDOR', 'R_VIEJO']);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Crear cuenta' }));
    expect(screen.queryByLabelText('Rol viejo (desactivado)')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar roles: Otra Persona' }));
    fireEvent.click(screen.getByLabelText('Rol viejo (desactivado)'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar roles' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ roles: ['AGENTE_PROVEEDOR'] }));
  });

  it.each(['crear', 'cambiar'])('al %s, un rol que se desactivó mientras tanto deja de enviarse', async (where) => {
    const sent: { roles: string[] }[] = [];
    let extra = role('R_1', 'Supervisor');
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input as string;
      if ((init?.method ?? 'GET') !== 'GET') {
        sent.push(JSON.parse(init?.body as string) as { roles: string[] });
        extra = { ...extra, active: false };
        return Promise.resolve(
          json(409, {
            type: 'about:blank',
            title: 'x',
            status: 409,
            code: 'ROLE_UNAVAILABLE',
            correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
          }),
        );
      }
      if (url.endsWith('/roles')) return Promise.resolve(json(200, { roles: [...ROLES, extra] }));
      if (url.endsWith('/staff')) return Promise.resolve(json(200, { accounts: [account('otra', 'Otra Persona', false)] }));
      return Promise.resolve(
        json(404, { type: 'about:blank', title: 'x', status: 404, code: 'NOT_FOUND', correlationId: 'c' }),
      );
    });
    show();
    const save = where === 'crear' ? 'Crear y generar enlace' : 'Guardar roles';
    if (where === 'crear') {
      fireEvent.click(await screen.findByRole('button', { name: 'Crear cuenta' }));
      fireEvent.change(screen.getByLabelText(/^Nombre completo/), { target: { value: 'Persona Nueva' } });
      fireEvent.change(screen.getByLabelText(/^Correo de trabajo/), { target: { value: 'nueva@ejemplo.com' } });
      fireEvent.click(screen.getByLabelText('Agente de incorporación'));
    } else {
      fireEvent.click(await screen.findByRole('button', { name: 'Cambiar roles: Otra Persona' }));
    }
    fireEvent.click(screen.getByLabelText('Supervisor'));
    fireEvent.click(screen.getByRole('button', { name: save }));
    await screen.findByText(/^Uno de los roles ya no se puede dar/);
    await waitFor(() => expect(screen.queryByLabelText('Supervisor')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: save }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]?.roles).toContain('R_1');
    expect(sent[1]?.roles).toEqual(['AGENTE_PROVEEDOR']);
  });
});
