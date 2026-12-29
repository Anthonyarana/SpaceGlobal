// R3 T445 (FR-020 a FR-025, FR-033): la oferta en la página del recurso.
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { Offer, Resource } from '@spaceglobal/contracts';
import { amountOf, OfferSection } from './offer-section';

const ME = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const ID = '0193f3a8-6b5e-7cc2-9a65-000000000030';
const COMPANY = '0193f3a8-6b5e-7cc2-9a65-000000000040';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: ME, ...extra });

const offer = (extra: Partial<Offer> = {}): Offer => ({
  id: '0193f3a8-6b5e-7cc2-9a65-000000000050',
  title: 'Sala Cacao',
  price: { amount: '12.50', currency: 'USD' },
  minimumHours: 2,
  cancellation: 'MODERATE',
  status: 'DRAFT',
  version: 1,
  ...extra,
});

function server() {
  const state = {
    fail: [] as Response[],
    sent: [] as Array<{ method: string; path: string; body: Record<string, unknown> }>,
    saved: undefined as Offer | undefined,
  };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input as string, 'http://localhost').pathname.split(`/resources/${ID}`)[1] ?? '';
    const method = init?.method ?? 'GET';
    // La sesión ya está en la caché: su consulta no cuenta.
    if (method === 'GET') return Promise.resolve(json(200, {}));
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    state.sent.push({ method, path, body });
    const failure = state.fail.shift();
    if (failure) return Promise.resolve(failure);
    const version = (state.saved?.version ?? Number(body.version ?? 0)) + 1;
    if (method === 'PUT') state.saved = offer({ ...(body as Partial<Offer>), version });
    else state.saved = offer({ ...state.saved, status: path.endsWith('publish') ? 'PUBLISHED' : 'PAUSED', version });
    return Promise.resolve(json(200, state.saved));
  });
  return state;
}

/** La sección lee la oferta del recurso guardado en la caché, como en la página. */
function show(initial?: Offer, canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ME });
  const key = ['catalog', ME, COMPANY, 'resources', ID];
  client.setQueryData(key, { id: ID, offer: initial });
  function Page() {
    const { data } = useQuery<Resource>({ queryKey: key, queryFn: () => Promise.reject(new Error()), enabled: false });
    return data ? <OfferSection companyId={COMPANY} resource={data} canEdit={canEdit} /> : null;
  }
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, key };
}

const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);
const write = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const text = (value: string | RegExp) => screen.findByText(value, undefined, { timeout: 5000 });
const alertText = (value: string) => waitFor(() => expect(screen.getByRole('alert').textContent).toContain(value));

function fill() {
  write(/^Título de la oferta/, 'Sala Cacao');
  write(/^Precio por hora/, '12,5');
  write('Mínimo de horas por reserva', '2');
  fireEvent.click(screen.getByRole('radio', { name: /Moderada/ }));
}

describe('la oferta de un recurso', () => {
  it('entiende el precio con coma o punto y rechaza lo demás', () => {
    expect([amountOf('12'), amountOf('12,5'), amountOf(' 12.50 '), amountOf('007')]).toEqual([
      '12.00',
      '12.50',
      '12.50',
      '7.00',
    ]);
    expect([amountOf('-3'), amountOf('1.000,50'), amountOf('doce'), amountOf('1,234')]).toEqual(['', '', '', '']);
  });

  it('sin datos no envía nada y marca lo que falta', async () => {
    const state = server();
    show();
    press('Publicar');
    expect(await text('Escribe un precio mayor que cero, como 12,50.')).toBeTruthy();
    expect(screen.getByText('Elige una cancelación.')).toBeTruthy();
    expect(document.activeElement?.id).toBe('offer-title');
    expect(state.sent).toEqual([]);
  });

  it('publicar guarda primero y publica la versión que se guardó', async () => {
    const state = server();
    show();
    fill();
    press('Publicar');
    expect(await text('La oferta está publicada.')).toBeTruthy();
    expect(state.sent).toEqual([
      {
        method: 'PUT',
        path: '/offer',
        body: {
          title: 'Sala Cacao',
          price: { amount: '12.50', currency: 'USD' },
          minimumHours: 2,
          cancellation: 'MODERATE',
          version: 0,
        },
      },
      { method: 'POST', path: '/offer/publish', body: { version: 1 } },
    ]);
    expect(screen.getByRole('link', { name: 'Ver cómo se ve en el catálogo' })).toBeTruthy();
    press('Pausar');
    expect(await text(/La oferta está pausada/)).toBeTruthy();
  });

  it('dice todo lo que falta para publicar', async () => {
    const state = server();
    show(offer());
    state.fail.push(
      problem(422, 'NOT_PUBLISHABLE', {
        errors: [
          { field: 'PHOTO', code: 'REQUIRED' },
          { field: 'PUBLIC_NAME', code: 'REQUIRED' },
        ],
      }),
    );
    press('Publicar');
    await alertText('Agrega al menos una foto.');
    expect(screen.getByRole('alert').textContent).toContain('Elige el nombre público del negocio.');
    expect(screen.getByRole('link', { name: 'Ir al negocio' }).getAttribute('href')).toBe(`/negocios/${COMPANY}`);
  });

  it('con un choque muestra lo actual, conserva lo escrito y guarda sobre la versión nueva', async () => {
    const state = server();
    show(offer());
    write(/^Precio por hora/, '20');
    state.fail.push(
      problem(409, 'VERSION_CONFLICT', { current: offer({ price: offer().price, title: 'Otra', version: 5 }) }),
    );
    press('Guardar oferta');
    await alertText('Otra persona cambió la oferta.');
    expect(await text('Así está guardada ahora')).toBeTruthy();
    expect(field(/^Precio por hora/).value).toBe('20');
    expect(field(/^Título de la oferta/).value).toBe('Otra');
    state.saved = offer({ version: 5 });
    press('Guardar oferta');
    await text('Se guardó la oferta.');
    expect(state.sent.at(-1)?.body).toMatchObject({ title: 'Otra', version: 5, price: { amount: '20.00' } });
  });

  it('quien solo mira ve la oferta guardada, sin botones', () => {
    server();
    show(offer(), false);
    expect(screen.getByText(/12,50/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('el descuento de hora ociosa (R4)', () => {
  it('se envía con su porcentaje, días y franja, y no se envía si no hay días', async () => {
    const state = server();
    show(offer());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ofrecer descuento en unas horas' }));
    write(/^Descuento \(%\)/, '30');
    press('Guardar oferta');
    expect(await text('Marca al menos un día.')).toBeTruthy();
    expect(state.sent).toEqual([]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Miércoles' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lunes' }));
    write('Desde', '22:00');
    write('Hasta', '01:00');
    press('Guardar oferta');
    await text('Se guardó la oferta.');
    expect(state.sent[0]?.body.discount).toEqual({ percent: 30, days: [1, 3], start: '22:00', durationMinutes: 180 });
  });

  it('quien solo mira lo lee en palabras', () => {
    server();
    show(offer({ discount: { percent: 30, days: [1, 3], start: '14:00', durationMinutes: 120 } }), false);
    expect(screen.getByText('30 % de 14:00 a 16:00: Lunes, Miércoles')).toBeTruthy();
  });
});
