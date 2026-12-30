// R2 T192: pantalla del equipo (historia 4, escenarios 8 a 15).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { Member } from '@spaceglobal/contracts';
import { ApiError } from '@/features/account/api';
import * as api from './api';
import { TeamPage } from './team-page';

const ana: Member = {
  id: 'm1',
  name: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  role: 'ADMINISTRATOR',
  since: '2026-12-24T15:00:00.000Z',
  isMe: true,
  version: 1,
};
const luis: Member = { ...ana, id: 'm2', name: 'Luis Prueba', email: 'luis@ejemplo.com', role: 'MEMBER', isMe: false };

const act = vi.fn();

function show(myRole: 'ADMINISTRATOR' | 'MEMBER', data: Member[]) {
  vi.spyOn(api, 'useCompany').mockReturnValue({
    data: { legalName: 'Eventos de Prueba', myRole },
    isPending: false,
  } as ReturnType<typeof api.useCompany>);
  vi.spyOn(api, 'useMembers').mockReturnValue({ data, isPending: false } as ReturnType<typeof api.useMembers>);
  vi.spyOn(api, 'useTeamAction').mockReturnValue({ mutateAsync: act, isPending: false } as unknown as ReturnType<
    typeof api.useTeamAction
  >);
  const router = createMemoryRouter(
    [
      { path: '/n/:companyId', element: <TeamPage /> },
      { path: '/negocios', element: <p>Lista de negocios</p> },
    ],
    { initialEntries: ['/n/1'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('equipo', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    act.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);

  it('quien administra ve correos y puede cambiar y retirar a las demás personas', async () => {
    show('ADMINISTRATOR', [ana, luis]);
    expect(screen.getByText('luis@ejemplo.com')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Retirar acceso' })).toHaveLength(1);
    click('Dar administración');
    await waitFor(() =>
      expect(act).toHaveBeenCalledWith({ kind: 'role', memberId: 'm2', change: { role: 'ADMINISTRATOR', version: 1 } }),
    );
  });

  it('un miembro ve nombres y papeles, sin correos ni acciones sobre otros', () => {
    show('MEMBER', [{ ...ana, isMe: false }, { ...luis, isMe: true }]);
    expect(screen.getByText('Ana Pérez')).toBeTruthy();
    expect(screen.queryByText(/@ejemplo\.com/)).toBeNull();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Salir del negocio']);
  });

  it('pide confirmar antes de retirar', async () => {
    show('ADMINISTRATOR', [ana, luis]);
    click('Retirar acceso');
    expect(act).not.toHaveBeenCalled();
    click('Cancelar');
    // El foco vuelve al botón que abrió la pregunta.
    expect(document.activeElement?.textContent).toBe('Retirar acceso');
    click('Retirar acceso');
    click('Sí, retirar');
    await waitFor(() => expect(act).toHaveBeenCalledWith({ kind: 'remove', memberId: 'm2' }));
  });

  it('pide confirmar antes de salir y luego vuelve a la lista', async () => {
    show('MEMBER', [{ ...luis, isMe: true }]);
    click('Salir del negocio');
    expect(act).not.toHaveBeenCalled();
    click('Sí, salir');
    expect(await screen.findByText('Lista de negocios')).toBeTruthy();
    expect(act).toHaveBeenCalledWith({ kind: 'leave' });
  });

  it('explica que antes debe haber otra persona que administre', async () => {
    act.mockRejectedValue(new ApiError(409, { code: 'LAST_ADMINISTRATOR' } as never, null));
    show('ADMINISTRATOR', [ana]);
    click('Salir del negocio');
    click('Sí, salir');
    expect((await screen.findByRole('alert')).textContent).toContain('necesita a alguien que lo administre');
  });

  // R4 fase 7 (FR-020).
  it('quien administra autoriza a un miembro a reservar y se lo quita', async () => {
    show('ADMINISTRATOR', [{ ...ana, canBook: true }, { ...luis, canBook: false }]);
    const box = screen.getByRole('checkbox', { name: 'Puede reservar a nombre del negocio' });
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(act).toHaveBeenCalledWith({ kind: 'booking', memberId: 'm2', canBook: true }));
    expect(await screen.findByText('Luis Prueba ya puede reservar a nombre del negocio.')).toBeTruthy();
    expect(screen.getByText('Reserva a nombre del negocio por su papel.')).toBeTruthy();
  });

  it('un miembro no ve permisos de nadie', () => {
    show('MEMBER', [{ ...ana, isMe: false }, { ...luis, isMe: true }]);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
