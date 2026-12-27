// R2B T353: /interno/roles (spec 003, US7).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';

const json = (status: number, body: object) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e' });
const role = (code: string, name: string, over: object = {}) => ({
  id: code,
  code,
  name,
  description: '',
  level: 'OPERATIVO',
  active: true,
  protected: false,
  permissions: ['NEGOCIOS_VER'],
  people: 0,
  version: 1,
  ...over,
});
const ROLES = [
  role('ADMIN_GENERAL', 'Administrador general', { protected: true, permissions: ['CUENTAS_ADMINISTRAR'] }),
  role('R_1', 'Supervisor', { people: 2 }),
];

function server({ allowed = true, conflict = false } = {}) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push({ url, method, body: JSON.parse(init?.body as string) });
    if (allowed && url.includes('/roles')) {
      if (method === 'GET') return Promise.resolve(json(200, { roles: ROLES }));
      if (conflict) return Promise.resolve(problem(409, 'ROLE_CHANGED'));
      return Promise.resolve(json(204, {}));
    }
    return Promise.resolve(problem(404, 'NOT_FOUND'));
  });
  return sent;
}

function show() {
  const router = createMemoryRouter(routes, { initialEntries: ['/interno/roles'] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('roles', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sin permiso, la página no existe', async () => {
    server({ allowed: false });
    show();
    await screen.findByRole('heading', { name: 'Página no encontrada' });
  });

  it('el administrador general no tiene acciones', async () => {
    server();
    show();
    const card = await screen.findByRole('listitem', { name: 'Administrador general' });
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('crear pide nombre, nivel y al menos un permiso, y no ofrece los reservados', async () => {
    const sent = server();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Crear rol' }));
    expect(screen.queryByLabelText('Crear, cambiar y desactivar roles')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar rol nuevo' }));
    expect(await screen.findByText('Elige al menos un permiso.')).toBeTruthy();
    expect(screen.getByText('Elige un nivel.')).toBeTruthy();
    expect(sent).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/^Nombre del rol/), { target: { value: 'Auditoría' } });
    fireEvent.change(screen.getByLabelText('Nivel'), { target: { value: 'TACTICO' } });
    fireEvent.click(screen.getByLabelText('Ver el historial interno'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar rol nuevo' }));
    await waitFor(() =>
      expect(sent[0]?.body).toEqual({
        name: 'Auditoría',
        description: '',
        level: 'TACTICO',
        permissions: ['HISTORIAL_VER'],
      }),
    );
  });

  it('antes de guardar dice a cuántas personas afecta el cambio de permisos', async () => {
    const sent = server();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar: Supervisor' }));
    expect(screen.queryByText(/Este cambio afecta/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Ver el historial interno'));
    expect(await screen.findByText('Este cambio afecta a 2 personas, desde su siguiente acción.')).toBeTruthy();
    expect(sent).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ version: 1, level: 'OPERATIVO' }));
    expect((sent[0]?.body as { permissions: string[] }).permissions.sort()).toEqual(['HISTORIAL_VER', 'NEGOCIOS_VER']);
  });

  it('guarda sobre lo que se abrió: si la lista se actualiza con el cambio de otra persona, no lo pisa', async () => {
    const sent: { version: number }[] = [];
    let list = ROLES;
    vi.stubGlobal('fetch', (_: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return Promise.resolve(json(200, { roles: list }));
      const body = JSON.parse(init?.body as string) as { version: number };
      sent.push(body);
      // Mientras tanto, otra persona dio otro permiso: el rol va por la versión 2.
      list = [role('R_1', 'Supervisor', { version: 2, permissions: ['NEGOCIOS_VER', 'CLIENTES_BLOQUEAR'] })];
      return Promise.resolve(problem(409, sent.length === 1 ? 'ROLE_NAME_TAKEN' : 'ROLE_CHANGED'));
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar: Supervisor' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Ya hay un rol con ese nombre.');
    await screen.findAllByText('Buscar, bloquear y desbloquear cuentas de clientes', { selector: 'li' });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.version).toBe(1);
  });

  it('si otra persona lo cambió antes, cierra el formulario y lo dice', async () => {
    server({ conflict: true });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar: Supervisor' }));
    expect(screen.getByText('2 personas lo conservan hasta que se lo quites.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar rol' }));
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('role')).toBe('status');
      expect(document.activeElement?.textContent).toContain('Otra persona cambió ese rol');
    });
    expect(screen.queryByRole('button', { name: 'Desactivar rol' })).toBeNull();
  });
});
