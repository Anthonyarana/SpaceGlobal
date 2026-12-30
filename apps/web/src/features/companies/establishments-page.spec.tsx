// R2 T185: pantalla de establecimientos (historia 3, escenarios 2 a 4 y 8).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { Establishment } from '@spaceglobal/contracts';
import * as account from '@/features/account/api';
import * as api from './api';
import { EstablishmentsPage } from './establishments-page';

const item: Establishment = {
  id: 'e1',
  name: 'Salón de Prueba',
  location: { country: 'EC', division: '17', city: '1701' },
  address: 'Avenida Inventada 45',
  timeZone: 'America/Guayaquil',
  active: true,
  version: 1,
};

const save = vi.fn().mockResolvedValue(item);

function show(data: Establishment[]) {
  vi.spyOn(account, 'useMe').mockReturnValue({ data: { id: 'u1' } } as ReturnType<typeof account.useMe>);
  vi.spyOn(api, 'useCompany').mockReturnValue({
    data: { legalName: 'Eventos de Prueba', location: { country: 'EC' } },
    isPending: false,
  } as ReturnType<typeof api.useCompany>);
  vi.spyOn(api, 'useEstablishments').mockReturnValue({ data, isPending: false } as ReturnType<
    typeof api.useEstablishments
  >);
  vi.spyOn(api, 'useSaveEstablishment').mockReturnValue({ mutateAsync: save, isPending: false } as unknown as ReturnType<
    typeof api.useSaveEstablishment
  >);
  const router = createMemoryRouter([{ path: '/n/:companyId', element: <EstablishmentsPage /> }], {
    initialEntries: ['/n/1'],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const choose = (field: RegExp, option: string | RegExp) => {
  fireEvent.click(screen.getByRole('combobox', { name: field }));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

describe('establecimientos', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    save.mockClear();
  });
  afterEach(cleanup);

  it('propone la zona horaria de la provincia y permite cambiarla entre las del país', () => {
    show([]);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar establecimiento' }));
    const zone = screen.getByLabelText<HTMLSelectElement>('Zona horaria');
    choose(/^Provincia/, 'Pichincha');
    expect(zone.value).toBe('America/Guayaquil');
    choose(/^Provincia/, 'Galápagos');
    expect(zone.value).toBe('Pacific/Galapagos');
    expect([...zone.options].map((o) => o.value)).toEqual(['', 'America/Guayaquil', 'Pacific/Galapagos']);
    fireEvent.change(zone, { target: { value: 'America/Guayaquil' } });
    expect(zone.value).toBe('America/Guayaquil');
  });

  it('indica lo que falta junto a cada campo', async () => {
    show([]);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar establecimiento' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar establecimiento' }));
    expect(await screen.findByText(/Escribe el nombre del establecimiento/)).toBeTruthy();
    expect(screen.getByText('Elige la zona horaria.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('al corregir envía solo lo que cambió', async () => {
    show([item]);
    fireEvent.click(screen.getByRole('button', { name: 'Corregir' }));
    fireEvent.change(screen.getByLabelText('Nombre del establecimiento'), { target: { value: 'Salón Renombrado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ id: 'e1', body: { version: 1, name: 'Salón Renombrado' } }));
  });

  it('al cambiar de provincia envía el lugar y la zona horaria propuesta', async () => {
    show([item]);
    fireEvent.click(screen.getByRole('button', { name: 'Corregir' }));
    choose(/^Provincia/, 'Galápagos');
    choose(/^Ciudad/, /Santa Cruz/);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        id: 'e1',
        body: { version: 1, location: { country: 'EC', division: '20', city: '2003' }, timeZone: 'Pacific/Galapagos' },
      }),
    );
  });

  it('desactiva uno activo y reactiva uno inactivo', async () => {
    show([item, { ...item, id: 'e2', name: 'Bodega', active: false, version: 3 }]);
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ id: 'e1', body: { version: 1, active: false } }));
    fireEvent.click(screen.getByRole('button', { name: 'Reactivar' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ id: 'e2', body: { version: 3, active: true } }));
  });

  it('desactivar con algo reservado muestra lo que estorba', async () => {
    save.mockRejectedValueOnce({
      code: 'BOOKED',
      status: 409,
      problem: {
        current: {
          total: 1,
          bookings: [
            {
              id: '0193f3a8-6b5e-7cc2-9a65-000000000050',
              from: '2027-01-04T10:00',
              to: '2027-01-04T12:00',
              quantity: 1,
            },
          ],
        },
      },
    });
    show([item]);
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }));
    expect((await screen.findByRole('list', { name: 'Reservas que estorban' })).textContent).toContain(
      'de 10:00 a 12:00',
    );
    expect(screen.getByRole('alert').textContent).toContain('No se cambió nada');
  });

  it('cambiar la zona sin poder preguntar a reservas lo dice en el formulario', async () => {
    save.mockRejectedValueOnce({ code: 'CHANGE_UNCHECKED', status: 503 });
    show([item]);
    fireEvent.click(screen.getByRole('button', { name: 'Corregir' }));
    choose(/^Provincia/, 'Galápagos');
    choose(/^Ciudad/, /Santa Cruz/);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('No se pudo comprobar las reservas'));
  });
});
