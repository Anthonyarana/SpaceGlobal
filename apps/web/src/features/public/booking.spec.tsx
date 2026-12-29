// R4 T513 (FR-004, FR-005, FR-040): el día, la cuadrícula con texto, el total con su desglose y la regla que no se
// cumple.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { addMinutes, type PublicOffer } from '@spaceglobal/contracts';
import { OfferPage } from './offer-page';

const ID = '0193f3a8-6b5e-7cc2-9a65-000000000001';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const offer: PublicOffer = {
  card: {
    id: ID,
    kind: 'SPACE',
    categoryCode: 'ROOM',
    title: 'Sala Cacao',
    country: 'EC',
    division: '12',
    city: '1205',
    price: { amount: '10.00', currency: 'USD' },
    businessName: 'Salas del Río',
    logoId: null,
    photo: null,
  },
  description: 'Mesa para ocho.',
  minimumHours: 1,
  cancellation: 'FLEXIBLE',
  discount: { percent: 30, days: [1, 2, 3, 4, 5, 6, 7], start: '14:00', durationMinutes: 120 },
  timeZone: 'America/Guayaquil',
  quantity: 1,
  space: { capacity: 8, features: [] },
  photos: [],
  weeklyHours: [],
  related: [],
};

const json = (body: object) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

function show(reason?: string, allDay = false) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(input as string, 'http://localhost');
    asked.push(url);
    if (url.pathname.endsWith('/availability')) {
      const date = url.searchParams.get('date')!;
      const slot = (time: string, state: string) => ({ start: `${date}T${time}`, state });
      const slots = [
        slot('13:00', 'FREE'),
        slot('13:30', 'FREE'),
        slot('14:00', 'OFF_PEAK'),
        slot('14:30', 'OFF_PEAK'),
        slot('15:00', 'TAKEN'),
      ];
      if (allDay) {
        const start = (i: number) => addMinutes(`${date}T00:00`, i * 30);
        slots.splice(0, slots.length, ...Array.from({ length: 96 }, (_, i) => ({ start: start(i), state: 'FREE' })));
      }
      return Promise.resolve(json({ timeZone: offer.timeZone, minimumHours: 1, slots }));
    }
    if (url.pathname.endsWith('/quote')) {
      return Promise.resolve(
        json({
          total: '17.00',
          currency: 'USD',
          breakdown: [
            { hours: 1, discountPercent: 0, amount: '10.00' },
            { hours: 1, discountPercent: 30, amount: '7.00' },
          ],
          available: !reason,
          ...(reason ? { reason } : {}),
        }),
      );
    }
    return Promise.resolve(json(offer));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], null);
  client.setQueryDefaults(['identity', 'me'], { staleTime: Infinity });
  const router = createMemoryRouter([{ path: '/ofertas/:offerId', element: <OfferPage /> }], {
    initialEntries: [`/ofertas/${ID}`],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return asked;
}

const slot = (name: string) => screen.findByRole('button', { name });

describe('las horas y el total en la ficha', () => {
  it('cada hora dice cómo está; al marcar la primera y la última sale el total con su desglose', async () => {
    const asked = show();
    expect((await slot('15:00 Ocupada')).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Elige un horario para ver el total.')).toBeTruthy();
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.click(await slot('14:30 Descuento'));
    expect(screen.getByText('De 13:00 a 15:00')).toBeTruthy();
    expect(await screen.findByText('1 hora con 30 % de descuento')).toBeTruthy();
    expect(screen.getByText('Total con impuestos').nextSibling?.textContent).toMatch(/17,00/);
    expect(screen.getAllByRole('button', { name: /Elegida/ })).toHaveLength(4);
    const quoted = asked.filter((u) => u.pathname.endsWith('/quote')).at(-1)!;
    expect(quoted.searchParams.get('from')).toMatch(/T13:00$/);
    expect(quoted.searchParams.get('to')).toMatch(/T15:00$/);
  });

  it('abierto todo el día: las del día siguiente salen al marcar una hora, hasta 24 horas después', async () => {
    show(undefined, true);
    fireEvent.click(await slot('22:00 Libre'));
    expect(screen.getByRole('heading', { name: 'Al día siguiente' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: / (Libre|Elegida)$/ })).toHaveLength(48 + 44);
    fireEvent.click(screen.getAllByRole('button', { name: '01:30 Libre' }).at(-1)!);
    expect(await screen.findByText('De 22:00 a 02:00 del día siguiente')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Al día siguiente' })).toBeTruthy();
    // Un horario que termina el mismo día las esconde otra vez.
    fireEvent.click(screen.getAllByRole('button', { name: '10:00 Libre' })[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: '11:00 Libre' })[0]!);
    expect(screen.queryByRole('heading', { name: 'Al día siguiente' })).toBeNull();
  });

  it('una fecha a medio escribir no se borra; al salir dice entre qué días se puede', async () => {
    const asked = show();
    expect(await slot('13:00 Libre')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Al día siguiente' })).toBeNull();
    const field = screen.getByLabelText<HTMLInputElement>('Otra fecha');
    const before = asked.length;
    fireEvent.change(field, { target: { value: '0002-01-15' } });
    expect(field.value).toBe('0002-01-15');
    expect(asked).toHaveLength(before);
    fireEvent.blur(field);
    expect(screen.getByRole('alert').textContent).toMatch(/^Elige un día del /);
    fireEvent.click(screen.getAllByRole('button', { pressed: false })[0]!);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('dice qué regla no se cumple', async () => {
    show('TOO_SOON');
    fireEvent.click(await slot('13:00 Libre'));
    expect(await screen.findByText(/el negocio pide más anticipación/)).toBeTruthy();
  });
});
