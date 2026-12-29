// R4 T515 y T517 (FR-001, FR-007, FR-040): la búsqueda con fecha y horas, y que la ficha la recoja.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { PublicCard, PublicOffer } from '@spaceglobal/contracts';
import { CatalogSection } from './catalog-section';
import { OfferPage } from './offer-page';

const id = (n: number) => `0193f3a8-6b5e-7cc2-9a65-${String(n).padStart(12, '0')}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: id(1) });

const card = (n: number, extra: Partial<PublicCard> = {}): PublicCard => ({
  id: id(n),
  kind: 'SPACE',
  categoryCode: 'ROOM',
  title: `Sala ${n}`,
  country: 'EC',
  division: '12',
  city: '1205',
  price: { amount: '12.50', currency: 'USD' },
  businessName: 'Salas del Río',
  logoId: null,
  photo: { id: id(900 + n), altText: `Sala ${n} por dentro` },
  ...extra,
});

const offer: PublicOffer = {
  card: card(1),
  description: 'Mesa para ocho.',
  minimumHours: 2,
  cancellation: 'FLEXIBLE',
  timeZone: 'America/Guayaquil',
  quantity: 1,
  space: { capacity: 8, features: [] },
  photos: [{ id: id(901), altText: '' }],
  weeklyHours: [{ day: 6, start: '18:00', durationMinutes: 480 }],
  related: [],
};

function server(answer: (path: string) => Response) {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(input as string, 'http://localhost');
    const path = url.pathname.replace('/api/catalog/public', '') + url.search;
    asked.push(path);
    return Promise.resolve(answer(path));
  });
  return asked;
}

function Where() {
  const location = useLocation();
  return <p>Fue a {location.pathname + location.search}</p>;
}

function show(path: string, me: object | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], me);
  client.setQueryDefaults(['identity', 'me'], { staleTime: Infinity });
  const router = createMemoryRouter(
    [
      { path: '/', element: <CatalogSection /> },
      { path: '/ofertas/:offerId', element: <OfferPage /> },
      { path: '*', element: <Where /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const text = (value: string | RegExp) => screen.findByText(value, undefined, { timeout: 5000 });

/** El día de hoy en Galápagos más `days`, el primero que admite el buscador. */
const inDays = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Galapagos' }).format(new Date(Date.now() + days * 86_400_000));
const DAY = inDays(3);
const NEXT = inDays(4);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const search = () => fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
const total = (amount: string) => ({ total: { amount, currency: 'USD' as const } });
const list = (items: PublicCard[], next: string | null = null) => json(200, { items, next });

describe('buscar con fecha y horas', () => {
  it('viaja como fecha y hora del lugar, muestra el total en la tarjeta y lo lleva a la ficha', async () => {
    const asked = server((path) => list([card(1, path.includes('from=') ? total('25.00') : {})]));
    const router = show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    type('Fecha', DAY);
    type('Desde', '13:00');
    type('Hasta', '15:00');
    search();
    expect(await text(/25,00/)).toBeTruthy();
    expect(screen.getByText(/por 2 horas/)).toBeTruthy();
    expect(screen.getByText(/Del total más bajo al más alto/)).toBeTruthy();
    expect(decodeURIComponent(asked.at(-1) ?? '')).toBe(`/offers?from=${DAY}T13:00&to=${DAY}T15:00`);
    expect(decodeURIComponent(router.state.location.search)).toBe(`?fecha=${DAY}&desde=13:00&hasta=15:00`);
    expect(decodeURIComponent(screen.getByRole('link', { name: 'Sala 1' }).getAttribute('href') ?? '')).toBe(
      `/ofertas/${id(1)}?fecha=${DAY}&desde=13:00&hasta=15:00`,
    );
  });

  it('un fin anterior al inicio es del día siguiente, y se dice', async () => {
    const asked = server(() => list([card(1, total('37.50'))]));
    show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    type('Fecha', DAY);
    type('Desde', '23:00');
    type('Hasta', '02:00');
    expect(screen.getByText('Termina al día siguiente.')).toBeTruthy();
    search();
    await waitFor(() => expect(decodeURIComponent(asked.at(-1) ?? '')).toBe(`/offers?from=${DAY}T23:00&to=${NEXT}T02:00`));
    expect(await text(/02:00 del día siguiente/)).toBeTruthy();
  });

  it('fecha, inicio y fin van juntos: avisa lo que falta y no busca', async () => {
    const asked = server(() => list([card(1)]));
    show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    type('Desde', '13:00');
    search();
    expect(screen.getByLabelText('Fecha').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Hasta').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('Fecha'));
    type('Fecha', inDays(120));
    type('Hasta', '15:00');
    search();
    expect(screen.getByText(/Elige una fecha del/)).toBeTruthy();
    expect(asked).toEqual(['/offers']);
  });

  it('la fecha se escribe con el teclado sin borrarse a medio escribir', async () => {
    server(() => list([card(1)]));
    show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    const input = screen.getByLabelText<HTMLInputElement>('Fecha');
    // Al escribir el año, el campo pasa por los años 0002, 0020 y 0202.
    for (const value of ['', `0002${DAY.slice(4)}`, `0020${DAY.slice(4)}`, `0202${DAY.slice(4)}`, DAY]) {
      fireEvent.change(input, { target: { value } });
      expect(input.value).toBe(value);
    }
  });

  it('sin nada libre sugiere cambiar la hora, la fecha o la cantidad', async () => {
    server(() => list([]));
    show(`/?fecha=${DAY}&desde=13:00&hasta=15:00`);
    expect(await text(/Prueba otra hora, otra fecha o menos personas o unidades/)).toBeTruthy();
  });

  it('pide sola las partes vacías, hasta 5 seguidas, y entonces ofrece «Ver más»', async () => {
    let n = 0;
    const asked = server(() => list([], `parte-${(n += 1)}`));
    show(`/?fecha=${DAY}&desde=13:00&hasta=15:00`);
    expect(await screen.findByRole('button', { name: 'Ver más' }, { timeout: 5000 })).toBeTruthy();
    expect(asked).toHaveLength(5);
  });

  it('«Ver más» que no trae nada lo dice y pasa el foco; el botón no desaparece mientras busca', async () => {
    const answers = [list([card(1, total('25.00'))], 'a'), list([], 'b'), list([], 'c'), list([])];
    const asked = server(() => answers.shift()!);
    show(`/?fecha=${DAY}&desde=13:00&hasta=15:00`);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver más' }));
    const notice = await text('No hay más opciones libres en ese horario.');
    expect(document.activeElement).toBe(notice);
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
    expect(asked).toHaveLength(4);
  });

  it('una fecha a medio escribir no se ignora: se avisa y no busca', async () => {
    const asked = server(() => list([card(1)]));
    show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    Object.defineProperty(screen.getByLabelText('Fecha'), 'validity', { value: { badInput: true } });
    search();
    expect(screen.getByText(/Elige una fecha del/)).toBeTruthy();
    expect(asked).toEqual(['/offers']);
  });

  it('media hora se escribe con coma', async () => {
    server(() => list([card(1, total('18.75'))]));
    show(`/?fecha=${DAY}&desde=13:00&hasta=14:30`);
    expect(await text(/por 1,5 horas/)).toBeTruthy();
  });

  it('si la búsqueda con fecha no responde, lo dice y deja quitar la fecha', async () => {
    server((path) => (path.includes('from=') ? problem(503, 'UNAVAILABLE') : list([card(1)])));
    const router = show(`/?fecha=${DAY}&desde=13:00&hasta=15:00&personas=4`);
    expect(await text(/La búsqueda con fecha no está disponible/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la fecha' }));
    expect(await screen.findByRole('link', { name: 'Sala 1' })).toBeTruthy();
    expect(router.state.location.search).toBe('?personas=4');
  });

  it('en la dirección, una fecha a medias o mal escrita se ignora', async () => {
    const asked = server(() => list([card(1)]));
    show(`/?fecha=${DAY}&desde=13:15&hasta=15:00`);
    await screen.findByRole('link', { name: 'Sala 1' });
    expect(asked).toEqual(['/offers']);
  });
});

describe('la ficha abierta desde una búsqueda con fecha', () => {
  const chairs: PublicOffer = {
    ...offer,
    card: card(1, { kind: 'FURNITURE', categoryCode: 'CHAIR' }),
    quantity: 10,
    space: undefined,
  };
  const answers = (path: string) => {
    if (path.includes('/availability')) return json(200, { timeZone: 'America/Guayaquil', minimumHours: 2, slots: [] });
    if (path.includes('/quote')) {
      return json(200, { total: '75.00', currency: 'USD', breakdown: [], available: true });
    }
    return json(200, chairs);
  };

  it('pide el total del mismo horario y la misma cantidad', async () => {
    const asked = server(answers);
    show(`/ofertas/${id(1)}?fecha=${DAY}&desde=23:00&hasta=02:00&personas=3`);
    expect(await text(/75,00/)).toBeTruthy();
    expect(decodeURIComponent(asked.find((p) => p.includes('/quote')) ?? '')).toBe(
      `/offers/${id(1)}/quote?from=${DAY}T23:00&to=${NEXT}T02:00&quantity=3`,
    );
    expect(screen.getByLabelText<HTMLInputElement>('Otra fecha').value).toBe(DAY);
  });

  it('una fecha pasada no se recoge', async () => {
    server(answers);
    show(`/ofertas/${id(1)}?fecha=2020-01-01&desde=13:00&hasta=15:00`);
    expect(await text('Elige un horario para ver el total.')).toBeTruthy();
  });
});
