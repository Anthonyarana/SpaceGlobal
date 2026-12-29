// R4 T530 (FR-030, FR-031, FR-040): «Mis reservas» y el detalle: las horas son las del lugar, lo que falta no se anuncia
// cada segundo, lo vencido se lee «Vencida» y lo ajeno no se encuentra.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { BookingPage } from './booking-page';
import { BookingsPage } from './bookings-page';

const ID = '0193f3a8-6b5e-7cc2-9a65-000000000001';
const OTHER = '0193f3a8-6b5e-7cc2-9a65-000000000002';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** En Galápagos (UTC−6): 2027-03-01, de 09:00 a 11:00. */
const booking = (extra: object = {}) => ({
  id: ID,
  offerId: OTHER,
  status: 'HELD',
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  expiresInSeconds: 900,
  gapMinutes: 0,
  title: 'Sala Tortuga',
  from: '2027-03-01T15:00:00.000Z',
  to: '2027-03-01T17:00:00.000Z',
  timeZone: 'Pacific/Galapagos',
  quantity: 1,
  total: '20.00',
  currency: 'USD',
  breakdown: [{ hours: 2, discountPercent: 0, amount: '20.00' }],
  cancellation: 'FLEXIBLE',
  ...extra,
});
const expired = { status: 'EXPIRED', expiresAt: undefined, expiresInSeconds: undefined, gapMinutes: undefined };

function show(path: string, respond: (url: URL) => { status?: number; body: object }) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(input as string, 'http://localhost');
    asked.push(url);
    const { status = 200, body } = respond(url);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ID, accountType: 'CUSTOMER' });
  client.setQueryDefaults(['identity', 'me'], { staleTime: Infinity });
  const router = createMemoryRouter(
    [
      { path: '/cuenta/reservas', element: <BookingsPage /> },
      { path: '/cuenta/reservas/:bookingId', element: <BookingPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return asked;
}

const notLive = (element: Element) =>
  expect(element.closest('[aria-live], [role="status"], [role="alert"], [role="timer"]')).toBeNull();

describe('«Mis reservas»', () => {
  it('lo guardado sale con la hora del lugar y lo que falta, sin anunciarse', async () => {
    show('/cuenta/reservas', () => ({ body: { items: [booking()] } }));
    expect((await screen.findByRole('link', { name: 'Sala Tortuga' })).getAttribute('href')).toBe(`/cuenta/reservas/${ID}`);
    expect(screen.getByText('De 09:00 a 11:00')).toBeTruthy();
    expect(screen.getByText('Guardada')).toBeTruthy();
    notLive(screen.getByText('15:00'));
  });

  it('al acabarse el tiempo se lee «Vencida» sin recargar', async () => {
    show('/cuenta/reservas', () => ({ body: { items: [booking({ expiresInSeconds: 1 })] } }));
    await screen.findByText('Guardada');
    await waitFor(() => expect(screen.getByText('Vencida')).toBeTruthy(), { timeout: 3000 });
    expect(screen.queryByText(/Te quedan/)).toBeNull();
  });

  it('las pasadas y «Ver más» siguen desde el cursor', async () => {
    const asked = show('/cuenta/reservas', (url) => {
      if (url.searchParams.get('when') === 'upcoming') return { body: { items: [] } };
      return url.searchParams.has('cursor')
        ? { body: { items: [booking({ ...expired, id: OTHER, title: 'Sala Iguana' })] } }
        : { body: { items: [booking(expired)], nextCursor: 'sigue' } };
    });
    await screen.findByText('Todavía no hay reservas');
    expect(screen.getByRole('link', { name: 'Buscar un espacio' }).getAttribute('href')).toBe('/');
    fireEvent.click(screen.getByRole('button', { name: 'Pasadas', pressed: false }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver más' }));
    const next = await screen.findByRole('link', { name: 'Sala Iguana' });
    expect(document.activeElement).toBe(next);
    expect(screen.getByRole('link', { name: 'Sala Tortuga' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
    expect(asked.at(-1)!.searchParams.get('cursor')).toBe('sigue');
  });
});

describe('el detalle de una reserva', () => {
  const history = [{ status: 'HELD', at: '2027-02-20T18:00:00.000Z' }];

  it('guardada: el foco va al aviso, el tiempo no se anuncia y el historial usa la hora del lugar', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({ body: { ...booking(), history } }));
    const kept = await screen.findByText('Guardamos este horario para ti.');
    expect(document.activeElement).toBe(kept.parentElement);
    notLive(screen.getByText('15:00'));
    expect(screen.getByText('Hora de Galápagos.')).toBeTruthy();
    expect(screen.getByText(/20 de febrero de 2027, 12:00/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mis reservas' }).getAttribute('href')).toBe('/cuenta/reservas');
  });

  it('si se acaba mientras la mira, el foco pasa al aviso', async () => {
    let reads = 0;
    show(`/cuenta/reservas/${ID}`, () => ({
      body: reads++ ? { ...booking(expired), history } : { ...booking({ expiresInSeconds: 1 }), history },
    }));
    const title = await screen.findByText('Se acabaron los 15 minutos', {}, { timeout: 3000 });
    expect(document.activeElement).toBe(title.parentElement);
    expect(screen.getByText('Vencida', { selector: 'span.inline-flex, span' })).toBeTruthy();
  });

  it('la de otra persona no se encuentra', async () => {
    show(`/cuenta/reservas/${OTHER}`, () => ({
      status: 404,
      body: { type: '/problems/NOT_FOUND', title: 'No', status: 404, code: 'NOT_FOUND', correlationId: ID },
    }));
    await screen.findByRole('heading', { name: 'No encontramos esa reserva' });
  });
});
