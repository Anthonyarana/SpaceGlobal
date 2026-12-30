// R4 T555 (FR-031, FR-032, FR-040): «Reservas recibidas» de un negocio, con la marca de las nuevas.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { ReceivedCard } from './received-card';
import { ReceivedBookingPage, ReceivedPage } from './received-page';

const COMPANY = '0193f3a8-6b5e-7cc2-9a65-0000000000c1';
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
  status: 'CONFIRMED',
  title: 'Sala Tortuga',
  from: '2027-03-01T15:00:00.000Z',
  to: '2027-03-01T17:00:00.000Z',
  timeZone: 'Pacific/Galapagos',
  quantity: 3,
  total: '20.00',
  currency: 'USD',
  bookedBy: 'Beto Inventado',
  email: 'beto@ejemplo.com',
  isNew: true,
  ...extra,
});
const detail = (extra: object = {}) => ({
  ...booking({ isNew: false }),
  cancellation: 'FLEXIBLE',
  history: [{ status: 'HELD', at: '2027-02-20T18:00:00.000Z', by: 'PERSON' }],
  ...extra,
});

type Answer = { status?: number; body: object };

function show(path: string, respond: (url: URL) => Answer) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(input as string, 'http://localhost');
    asked.push(url);
    const { status = 200, body } = respond(url);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(['identity', 'me'], { id: ID, accountType: 'CUSTOMER' });
  client.setQueryDefaults(['identity', 'me'], { staleTime: Infinity });
  const router = createMemoryRouter(
    [
      {
        path: '/negocios/:companyId',
        element: <ReceivedCard companyId={COMPANY} />,
      },
      { path: '/negocios/:companyId/reservas', element: <ReceivedPage /> },
      {
        path: '/negocios/:companyId/reservas/:bookingId',
        element: <ReceivedBookingPage />,
      },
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

const summary = (url: URL) => url.pathname.endsWith('/summary');

describe('en la página del negocio', () => {
  it.each([
    [2, '2 nuevas'],
    [1, '1 nueva'],
  ])('dice cuántas hay nuevas (%i) y lleva a la lista', async (count, text) => {
    show(`/negocios/${COMPANY}`, () => ({ body: { new: count } }));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver reservas recibidas' }).getAttribute('href')).toBe(
      `/negocios/${COMPANY}/reservas`,
    );
  });

  it('sin nuevas lo dice; si no se puede saber, deja entrar igual', async () => {
    show(`/negocios/${COMPANY}`, () => ({ body: { new: 0 } }));
    expect(await screen.findByText('No hay reservas nuevas.')).toBeTruthy();
    cleanup();
    show(`/negocios/${COMPANY}`, () => ({ status: 503, body: {} }));
    expect(await screen.findByText('No pudimos contar las nuevas.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver reservas recibidas' })).toBeTruthy();
  });
});

describe('la lista', () => {
  const path = `/negocios/${COMPANY}/reservas`;

  it('dice quién reservó, con su correo, y marca las nuevas con texto', async () => {
    show(path, (url) =>
      summary(url)
        ? { body: { new: 1 } }
        : {
            body: {
              items: [
                booking({
                  forBusiness: true,
                  onBehalfOf: 'Eventos Inventados',
                }),
                booking({
                  id: OTHER,
                  title: 'Sala Iguana',
                  isNew: false,
                  forBusiness: true,
                }),
              ],
            },
          },
    );
    expect(await screen.findByText('1 nueva')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sala Tortuga' }).getAttribute('href')).toBe(`${path}/${ID}`);
    expect(screen.getAllByText('Beto Inventado')).toHaveLength(2);
    expect(screen.getAllByText('beto@ejemplo.com')).toHaveLength(2);
    expect(screen.getByText('Por Eventos Inventados')).toBeTruthy();
    expect(screen.getByText('A nombre de un negocio')).toBeTruthy();
    expect(screen.getAllByText('Nueva')).toHaveLength(1);
    expect(screen.getAllByText('De 09:00 a 11:00')).toHaveLength(2);
  });

  it('sin identidad lo dice en lugar del nombre; vacía, también; «Ver más» sigue desde el cursor', async () => {
    const asked = show(path, (url) => {
      if (summary(url)) return { body: { new: 0 } };
      return url.searchParams.has('cursor')
        ? { body: { items: [booking({ id: OTHER, title: 'Sala Iguana' })] } }
        : {
            body: {
              items: [booking({ bookedBy: undefined, email: undefined })],
              nextCursor: ID,
            },
          };
    });
    expect(await screen.findByText('No pudimos cargar quién reservó.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver más' }));
    const next = await screen.findByRole('link', { name: 'Sala Iguana' });
    expect(document.activeElement).toBe(next);
    expect(asked.some((u) => u.searchParams.get('cursor') === ID)).toBe(true);
  });

  it.each([
    [200, 'Todavía no te han reservado nada.'],
    [403, 'Solo quien administra el negocio ve sus reservas recibidas.'],
    [404, 'No encontramos ese negocio.'],
    [503, 'No se pudieron cargar las reservas. Intenta de nuevo.'],
  ])('con %i dice qué pasa', async (status, text) => {
    show(path, (url) => (status === 200 ? { body: summary(url) ? { new: 0 } : { items: [] } } : { status, body: {} }));
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

describe('una reserva recibida', () => {
  const path = `/negocios/${COMPANY}/reservas/${ID}`;

  it('muestra nombre, correo y negocio; el historial no dice «Tú»; y vuelve a contar las nuevas', async () => {
    const asked = show(path, () => ({
      body: detail({ forBusiness: true, onBehalfOf: 'Eventos Inventados' }),
    }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sala Tortuga' })).toBeTruthy();
    expect(screen.getByText('Beto Inventado')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'beto@ejemplo.com' }).getAttribute('href')).toBe('mailto:beto@ejemplo.com');
    expect(screen.getByText('Eventos Inventados')).toBeTruthy();
    expect(screen.getByRole('listitem').textContent).toContain('Quien reservó');
    expect(screen.queryByText(/Tú/)).toBeNull();
    // Habla de quien reservó, no de quien lee: el reembolso no es para el negocio.
    expect(screen.getByText(/se le devuelve todo/)).toBeTruthy();
    expect(screen.queryByText(/Te devuelven/)).toBeNull();
    // En una sala son personas; en una silla, unidades.
    expect(screen.getByText('Personas o unidades')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Pagar/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Reservas recibidas' }).getAttribute('href')).toBe(
      `/negocios/${COMPANY}/reservas`,
    );
    await waitFor(() => expect(asked.at(-1)!.pathname).toContain(`/received/${ID}`));
  });

  it.each([
    [404, 'No encontramos esa reserva.'],
    [503, 'No se pudo cargar la reserva. Intenta de nuevo.'],
  ])('con %i dice qué pasa', async (status, text) => {
    show(path, () => ({ status, body: {} }));
    expect(await screen.findByText(text)).toBeTruthy();
  });
});
