// R3 T446 (FR-031, FR-040, historia 6): catálogo y oferta sin cuenta.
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

describe('el catálogo', () => {
  it('muestra por partes, con «Ver más», y filtra por categoría', async () => {
    const asked = server((path) => {
      if (path.includes('type=equipment')) return json(200, { items: [], next: null });
      return path.includes('cursor=')
        ? json(200, { items: [card(2, { photo: null })], next: null })
        : json(200, { items: [card(1)], next: 'sigue' });
    });
    const router = show('/');
    expect((await screen.findByRole('link', { name: 'Sala 1' })).getAttribute('href')).toBe(`/ofertas/${id(1)}`);
    expect(screen.getByText(/12,50/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver más' }));
    const second = await screen.findByRole('link', { name: 'Sala 2' });
    await waitFor(() => expect(document.activeElement).toBe(second));
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Equipos' }));
    expect(await text('Todavía no hay nada publicado en esta categoría.')).toBeTruthy();
    expect(router.state.location.search).toBe('?categoria=equipos');
    expect(asked).toEqual(['/offers', '/offers?cursor=sigue', '/offers?type=equipment']);
    // El buscador no tiene fecha ni hora todavía (R4).
    expect(screen.queryByLabelText(/fecha|hora de|desde las/i)).toBeNull();
  });

  it('con demasiadas consultas lo dice y deja reintentar; una foto perdida se avisa', async () => {
    let busy = true;
    server(() => (busy ? problem(429, 'TOO_MANY_REQUESTS') : json(200, { items: [card(1)], next: null })));
    show('/');
    expect(await text(/demasiadas consultas/)).toBeTruthy();
    busy = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    fireEvent.error(await screen.findByRole('img', { name: 'Sala 1 por dentro' }));
    expect(screen.getByText('Foto no disponible')).toBeTruthy();
  });
});

describe('el buscador', () => {
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const search = () => fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));

  it('busca con los filtros, los deja en la dirección junto a la categoría y los quita', async () => {
    const asked = server((path) =>
      path.includes('maxPrice=1&') || path.endsWith('maxPrice=1')
        ? json(200, { items: [], next: null })
        : json(200, { items: [card(1)], next: null }),
    );
    const router = show('/?categoria=salas');
    await screen.findByRole('link', { name: 'Sala 1' });
    expect(screen.queryByRole('button', { name: 'Quitar filtros' })).toBeNull();
    type('Personas o unidades', ' 8 ');
    type('Desde $ por hora', '0,50');
    type('Hasta $ por hora', '1');
    search();
    expect(await text(/No hay nada con esos datos/)).toBeTruthy();
    expect(router.state.location.search).toBe('?categoria=salas&personas=8&min=0.50&max=1');
    expect(asked.at(-1)).toBe('/offers?type=rooms&quantity=8&minPrice=0.50&maxPrice=1');
    // Cambiar de categoría no borra lo buscado.
    fireEvent.click(screen.getByRole('button', { name: 'Todo' }));
    await waitFor(() => expect(router.state.location.search).toBe('?personas=8&min=0.50&max=1'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Quitar filtros' })[0] as HTMLElement);
    expect(await screen.findByRole('link', { name: 'Sala 1' })).toBeTruthy();
    expect(router.state.location.search).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>('Personas o unidades').value).toBe('');
    // El botón usado ya no está: el foco queda en el buscador.
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: /Ciudad/ }));
  });

  it('por ciudad: se elige de una lista y viaja con su país y provincia', async () => {
    const asked = server(() => json(200, { items: [card(1)], next: null }));
    const router = show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    fireEvent.click(screen.getByRole('combobox', { name: /Ciudad/ }));
    fireEvent.change(screen.getByPlaceholderText('Buscar ciudad'), { target: { value: 'quevedo' } });
    fireEvent.click(await screen.findByRole('option', { name: /^Quevedo/ }));
    search();
    await waitFor(() => expect(asked.at(-1)).toBe('/offers?country=EC&division=12&city=1205'));
    expect(router.state.location.search).toBe('?ciudad=EC.12.1205');
    expect(await text('1 opción encontrada.')).toBeTruthy();
  });

  it('si los resultados quedan debajo de la pantalla, baja hasta ellos al buscar y no al quitar filtros', async () => {
    const down = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    place.mockReturnValue(new DOMRect(0, window.innerHeight, 10, 10));
    server(() => json(200, { items: [card(1)], next: null }));
    show('/');
    await screen.findByRole('link', { name: 'Sala 1' });
    type('Personas o unidades', '8');
    search();
    await waitFor(() => expect(down).toHaveBeenCalledTimes(1));
    // Repetir la misma búsqueda también lleva a los resultados.
    search();
    await waitFor(() => expect(down).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Quitar filtros' })).toBeNull());
    expect(down).toHaveBeenCalledTimes(2);
    place.mockReturnValue(new DOMRect(0, 10, 10, 10));
    type('Personas o unidades', '9');
    search();
    await screen.findByRole('link', { name: 'Sala 1' });
    expect(down).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });

  it('avisa lo que está mal escrito y no busca; lo raro en la dirección se ignora', async () => {
    const asked = server(() => json(200, { items: [card(1)], next: null }));
    show('/?personas=abc&min=20&max=10&ciudad=EC.99.9999');
    await screen.findByRole('link', { name: 'Sala 1' });
    expect(asked).toEqual(['/offers']);
    type('Personas o unidades', '0');
    type('Desde $ por hora', '20');
    type('Hasta $ por hora', '10');
    search();
    expect(screen.getByText('Escribe un número entero desde 1.')).toBeTruthy();
    expect(screen.getByText('El máximo no puede ser menor que el mínimo.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Personas o unidades'));
    expect(asked).toEqual(['/offers']);
  });
});

describe('la oferta', () => {
  it('muestra el horario del lugar y, sin sesión, «Reservar» pide entrar y vuelve', async () => {
    server(() => json(200, offer));
    const router = show(`/ofertas/${id(1)}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Sala 1' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Sala en Quevedo' })).toBeTruthy();
    expect(screen.getByText('de 18:00 a 02:00 del Domingo')).toBeTruthy();
    expect(screen.getByText(/Se reserva como mínimo 2 horas/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    expect(await text(/^Fue a \/entrar/)).toBeTruthy();
    expect(decodeURIComponent(router.state.location.search)).toContain(`/ofertas/${id(1)}`);
  });

  it('con sesión dice que las reservas todavía no están disponibles', async () => {
    server(() => json(200, offer));
    show(`/ofertas/${id(1)}`, { id: id(7) });
    fireEvent.click(await screen.findByRole('button', { name: 'Reservar' }));
    expect(await text('Las reservas todavía no están disponibles.')).toBeTruthy();
  });

  it('«Volver al catálogo» regresa a la categoría que se veía, también desde una relacionada', async () => {
    server((path) =>
      path.startsWith('/offers?')
        ? json(200, { items: [card(1)], next: null })
        : json(200, { ...offer, card: card(path.endsWith(id(2)) ? 2 : 1), related: [card(2)] }),
    );
    const router = show('/?categoria=salas');
    fireEvent.click(await screen.findByRole('link', { name: 'Sala 1' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sala 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Sala 2' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sala 2' })).toBeTruthy();
    expect(screen.getByText('Hora del lugar: Ecuador continental (America/Guayaquil).')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: 'Volver al catálogo' }));
    expect(await screen.findByRole('button', { name: 'Salas', pressed: true })).toBeTruthy();
    expect(router.state.location.search).toBe('?categoria=salas');
  });

  it('pausada o inexistente: no está disponible', async () => {
    server(() => problem(404, 'NOT_FOUND'));
    show(`/ofertas/${id(1)}`);
    expect(await screen.findByRole('heading', { name: 'Esta oferta no está disponible' })).toBeTruthy();
  });
});
