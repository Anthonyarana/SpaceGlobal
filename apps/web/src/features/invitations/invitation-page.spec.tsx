// R2 T209: la pantalla de la invitación (FR-040, FR-047; historia 4, escenarios 2 y 6).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import * as account from '@/features/account/api';
import { ApiError } from '@/features/account/api';
import * as api from './api';
import { InvitationPage } from './invitation-page';
import { INVITATION_KEY } from './pending-invitation';

const TOKEN = 'b'.repeat(43);
const preview = { legalName: 'Eventos de Prueba', role: 'MEMBER', invitedByName: 'Ana Pérez' } as const;
const accept = vi.fn();
const reject = vi.fn();
const problem = (status: number, code: string) =>
  new ApiError(status, { type: 'about:blank', title: 'x', status, code, correlationId: 'c' }, null);

function show({
  entry = `/invitacion#t=${TOKEN}`,
  me = null as object | null,
  error = null as ApiError | null,
  meFails = false,
} = {}) {
  vi.spyOn(account, 'useMe').mockReturnValue({
    data: meFails ? undefined : me,
    isPending: false,
    isError: meFails,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof account.useMe>);
  const used = vi.spyOn(api, 'useInvitationPreview').mockReturnValue({
    data: error ? undefined : preview,
    error,
    isError: error !== null,
    isPending: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof api.useInvitationPreview>);
  vi.spyOn(api, 'useAcceptInvitation').mockReturnValue({ mutateAsync: accept, isPending: false } as unknown as ReturnType<
    typeof api.useAcceptInvitation
  >);
  vi.spyOn(api, 'useRejectInvitation').mockReturnValue({ mutateAsync: reject, isPending: false } as unknown as ReturnType<
    typeof api.useRejectInvitation
  >);
  const router = createMemoryRouter(
    [
      { path: '/invitacion', element: <InvitationPage /> },
      { path: '/cuenta/ubicacion', element: <p>Completar país</p> },
      { path: '/negocios/:id', element: <p>Mi negocio</p> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, used };
}

const stored = () => window.sessionStorage.getItem(INVITATION_KEY);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('invitación', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    accept.mockReset().mockResolvedValue({ id: 'n1' });
    reject.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it('guarda el valor del fragmento, lo borra de la barra y muestra solo los tres datos', async () => {
    const { router, used } = show();
    await waitFor(() => expect(router.state.location.hash).toBe(''));
    expect(stored()).toBe(TOKEN);
    expect(used).toHaveBeenLastCalledWith(TOKEN, 0);
    expect(screen.getByText('Eventos de Prueba')).toBeTruthy();
    expect(screen.getByText('Ana Pérez te invita a formar parte de')).toBeTruthy();
    expect(screen.getByText('como miembro.')).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(screen.getByRole('link', { name: 'Crear cuenta' }).getAttribute('href')).toBe('/registro');
    expect(screen.getByRole('link', { name: 'Ya tengo cuenta' }).getAttribute('href')).toBe('/entrar?volver=%2Finvitacion');
  });

  it('al volver sin fragmento usa el valor de la pestaña', () => {
    window.sessionStorage.setItem(INVITATION_KEY, TOKEN);
    const { used } = show({ entry: '/invitacion' });
    expect(used).toHaveBeenLastCalledWith(TOKEN, 0);
  });

  it.each([404, 400])('un enlace no válido (%i) avisa sin datos y se olvida', async (status) => {
    show({ error: problem(status, 'INVITATION_NOT_AVAILABLE') });
    expect(screen.getByRole('alert').textContent).toContain('no está disponible');
    expect(screen.queryByText('Eventos de Prueba')).toBeNull();
    await waitFor(() => expect(stored()).toBeNull());
  });

  it('si el servicio falla, el valor se conserva', () => {
    show({ error: problem(503, 'SERVICE_UNAVAILABLE') });
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(stored()).toBe(TOKEN);
  });

  it('una cuenta sin país va a completarlo, con el valor ya guardado', async () => {
    show({ me: { countryRequired: true } });
    expect(await screen.findByText('Completar país')).toBeTruthy();
    expect(stored()).toBe(TOKEN);
  });

  it('aceptar olvida el valor y abre el negocio', async () => {
    show({ me: { countryRequired: false } });
    click('Aceptar invitación');
    expect(await screen.findByText('Mi negocio')).toBeTruthy();
    expect(accept).toHaveBeenCalledWith(TOKEN);
    expect(stored()).toBeNull();
  });

  it('rechazar pide confirmar y olvida el valor', async () => {
    show({ me: { countryRequired: false } });
    click('Rechazar');
    expect(reject).not.toHaveBeenCalled();
    click('Sí, rechazar');
    expect(await screen.findByText('Rechazaste la invitación.')).toBeTruthy();
    expect(stored()).toBeNull();
  });

  it('volver de la pregunta devuelve el foco a "Rechazar"', () => {
    show({ me: { countryRequired: false } });
    click('Rechazar');
    click('Volver');
    expect(document.activeElement?.textContent).toBe('Rechazar');
  });

  it('si no se sabe si hay sesión, no ofrece crear otra cuenta', () => {
    show({ meFails: true });
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Crear cuenta' })).toBeNull();
    expect(stored()).toBe(TOKEN);
  });

  it('quien ya pertenece ve el aviso y el enlace se olvida', async () => {
    accept.mockRejectedValue(problem(409, 'ALREADY_MEMBER'));
    show({ me: { countryRequired: false } });
    click('Aceptar invitación');
    expect(await screen.findByText('Ya perteneces a este negocio.')).toBeTruthy();
    expect(stored()).toBeNull();
  });
});
