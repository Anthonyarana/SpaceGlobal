// R3 T429: existencias, movimientos e historial (FR-005, FR-040, FR-042).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { ResourcePage } from './resource-page';

const ME = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const COMPANY = '0193f3a8-6b5e-7cc2-9a65-000000000010';
const PLACE = '0193f3a8-6b5e-7cc2-9a65-000000000020';
const WAREHOUSE = '0193f3a8-6b5e-7cc2-9a65-000000000021';
const CLOSED = '0193f3a8-6b5e-7cc2-9a65-000000000022';
const ID = '0193f3a8-6b5e-7cc2-9a65-000000000030';
const MOVEMENT = '0193f3a8-6b5e-7cc2-9a65-000000000040';
const unitId = (n: number) => `0193f3a8-6b5e-7cc2-9a65-${String(n).padStart(12, '0')}`;

const json = (status: number, body?: object) =>
  new Response(body ? JSON.stringify(body) : null, { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: ME, ...extra });

const movement = (extra: object = {}) => ({
  id: MOVEMENT,
  type: 'TRANSFER',
  direction: null,
  reason: 'RELOCATION',
  quantity: 10,
  createdAt: '2026-12-20T15:00:00.000Z',
  by: 'Ana Inventada' as string | null,
  note: 'Para la feria' as string | null,
  from: ['Sede Centro'],
  to: 'Bodega Norte' as string | null,
  codes: ['SIL-0051', 'SIL-0052'],
  ...extra,
});

interface Options {
  role?: 'ADMINISTRATOR' | 'MEMBER';
  verified?: boolean;
  history?: Array<ReturnType<typeof movement>>;
}

function server({ role = 'ADMINISTRATOR', verified = true, history = [movement()] }: Options = {}) {
  const state = {
    stock: { total: 60, offered: 50, elsewhere: 10 },
    history,
    units: Array.from({ length: 60 }, (_, i) => ({
      id: unitId(i + 1),
      code: `SIL-${String(i + 1).padStart(4, '0')}`,
      establishmentId: i < 50 ? PLACE : WAREHOUSE,
      // Mismo nombre a propósito: se distinguen por el identificador.
      establishmentName: 'Sede Centro',
    })),
    fail: [] as Array<() => Response>,
    sent: [] as Array<{ method: string; path: string; body: Record<string, unknown> }>,
    asked: [] as string[],
  };
  const location = { country: 'EC', division: '12', city: '1205' };
  const place = (id: string, name: string, active = true) => ({
    id,
    name,
    location,
    address: 'Calle Inventada 1',
    timeZone: 'America/Guayaquil',
    active,
    version: 1,
  });
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input as string, 'http://localhost');
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace(`/companies/${COMPANY}`, '').replace(/^\/api\/(catalog|organizations)/, '');
    if (url.pathname === `/api/organizations/companies/${COMPANY}`) {
      return Promise.resolve(
        json(200, {
          id: COMPANY,
          legalName: 'Eventos de Prueba',
          taxpayerType: 'PRIVATE_COMPANY',
          taxId: '1790000000001',
          location,
          address: 'Calle Inventada 1',
          verificationStatus: verified ? 'VERIFIED' : 'PENDING',
          myRole: role,
          version: 1,
        }),
      );
    }
    if (method === 'GET') {
      state.asked.push(path);
      if (path === '/establishments') {
        return Promise.resolve(
          json(200, [place(PLACE, 'Sede Centro'), place(WAREHOUSE, 'Bodega Norte'), place(CLOSED, 'Cerrada', false)]),
        );
      }
      if (path === '/categories') {
        return Promise.resolve(json(200, { items: [{ code: 'CHAIR', kind: 'FURNITURE', name: 'Sillas' }] }));
      }
      if (path.endsWith('/units')) {
        const page = Number(url.searchParams.get('page'));
        const items = state.units.slice((page - 1) * 50, page * 50);
        return Promise.resolve(json(200, { items, total: state.units.length, page, pageSize: 50 }));
      }
      if (path.endsWith('/movements')) {
        const page = Number(url.searchParams.get('page'));
        const items = state.history.slice((page - 1) * 20, page * 20);
        return Promise.resolve(json(200, { items, total: state.history.length, page, pageSize: 20 }));
      }
      return Promise.resolve(
        json(200, {
          id: ID,
          kind: 'FURNITURE',
          categoryCode: 'CHAIR',
          name: 'Silla de oficina',
          description: 'Con ruedas',
          version: 1,
          quantity: state.stock.total,
          stock: state.stock,
          establishment: { id: PLACE, name: 'Sede Centro', active: true, ...location, timeZone: 'America/Guayaquil' },
          photos: [],
        }),
      );
    }
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    state.sent.push({ method, path, body });
    const failure = state.fail.shift();
    if (failure) return Promise.resolve(failure());
    if (method === 'DELETE') {
      state.history = state.history.map((m) => ({ ...m, note: null }));
      return Promise.resolve(json(204));
    }
    state.stock = { total: state.stock.total + 1, offered: state.stock.offered + 1, elsewhere: state.stock.elsewhere };
    return Promise.resolve(json(201, { offerPaused: false, stock: state.stock }));
  });
  return state;
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ME, timeZone: 'America/Guayaquil' });
  const router = createMemoryRouter(
    [{ path: '/negocios/:companyId/recursos/:resourceId', element: <ResourcePage /> }],
    {
      initialEntries: [`/negocios/${COMPANY}/recursos/${ID}`],
    },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const form = () => screen.getByRole('form', { name: 'Registrar un movimiento' });
const field = (name: string | RegExp) => within(form()).getByLabelText<HTMLInputElement>(name);
const write = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const options = (name: RegExp) => [...field(name).querySelectorAll('option')].map((o) => o.textContent);
const body = () => document.body.textContent ?? '';
const shows = (text: string) => waitFor(() => expect(body()).toContain(text));
const preview = () => screen.getByRole('group', { name: 'Revisa antes de guardar' });
const open = async () => {
  show();
  await screen.findByRole('form', { name: 'Registrar un movimiento' });
  await waitFor(() => expect(within(form()).getByRole('option', { name: 'Entrada' })).toBeTruthy());
};
function entry(quantity: string) {
  write(/^Movimiento/, 'ENTRY');
  write(/^Cuántas/, quantity);
  write(/^Motivo/, 'PURCHASE');
  press('Revisar');
}

const BLOCKING = {
  total: 1,
  bookings: [
    { id: '0193f3a8-6b5e-7cc2-9a65-000000000050', from: '2027-01-04T10:00', to: '2027-01-04T12:00', quantity: 1 },
  ],
};

describe('inventario', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('dice cuántas hay, cuántas se ofrecen y cuántas están en otro local', async () => {
    server();
    show();
    await shows('10 están en otro local y no se ofrecen.');
    const stock = screen.getByRole('region', { name: 'Existencias' });
    expect(
      [...stock.querySelectorAll('dt')].map((d) => `${d.textContent} ${d.nextElementSibling?.textContent}`),
    ).toEqual(['Hay 60', 'Se ofrecen 50', 'En otro local 10']);
  });

  it('antes de guardar muestra qué va a cambiar, y solo entonces envía', async () => {
    const state = server();
    await open();
    entry('10');
    await waitFor(() => expect(preview().textContent).toContain('Entrada de 10 unidades por compra'));
    expect(preview().textContent).toContain('Hay: 60 → 70');
    expect(preview().textContent).toContain('Se ofrecen: 50 → 60');
    expect(preview().textContent).toContain('En otro local: 10 → 10');
    expect(state.sent).toEqual([]);
    press('Guardar movimiento');
    await shows('Movimiento registrado.');
    expect(state.sent).toEqual([
      {
        method: 'POST',
        path: `/resources/${ID}/movements`,
        body: { id: expect.any(String) as string, type: 'ENTRY', reason: 'PURCHASE', quantity: 10 },
      },
    ]);
    expect(field(/^Movimiento/).value).toBe('');
  });

  it('cada movimiento ofrece solo sus motivos', async () => {
    server();
    await open();
    write(/^Movimiento/, 'WRITE_OFF');
    expect(options(/^Motivo/)).toEqual(['Elige una opción', 'Daño', 'Pérdida', 'Desuso', 'Otro']);
    write(/^Movimiento/, 'ENTRY');
    expect(options(/^Motivo/)).toEqual(['Elige una opción', 'Compra', 'Devolución', 'Otro']);
  });

  it.each(['1.000', '1,5', '0', '', 'diez'])('no acepta la cantidad "%s"', async (quantity) => {
    const state = server();
    await open();
    entry(quantity);
    await shows('Escribe una cantidad de 1 a 1000, sin puntos ni comas.');
    expect(screen.queryByRole('group', { name: 'Revisa antes de guardar' })).toBeNull();
    expect(field(/^Cuántas/).value).toBe(quantity);
    expect(state.sent).toEqual([]);
  });

  it('avisa antes de enviar si no alcanza o si pasaría de 1000', async () => {
    const state = server();
    await open();
    write(/^Movimiento/, 'WRITE_OFF');
    write(/^Cuántas/, '51');
    write(/^Motivo/, 'DAMAGE');
    press('Revisar');
    await shows('En Sede Centro hay 50.');
    entry('941');
    await shows('Pasarías de 1000 unidades: puedes agregar hasta 940.');
    expect(state.sent).toEqual([]);
  });

  it('un traslado va a otro establecimiento activo', async () => {
    const state = server();
    await open();
    write(/^Movimiento/, 'TRANSFER');
    expect(options(/^Llevar a/)).toEqual(['Elige una opción', 'Bodega Norte']);
    write(/^Llevar a/, WAREHOUSE);
    write(/^Cuántas/, '5');
    write(/^Motivo/, 'RELOCATION');
    press('Revisar');
    await waitFor(() => expect(preview().textContent).toContain('Se ofrecen: 50 → 45'));
    expect(preview().textContent).toContain('En otro local: 10 → 15');
    press('Guardar movimiento');
    await waitFor(() => expect(state.sent[0]?.body).toMatchObject({ quantity: 5, toEstablishmentId: WAREHOUSE }));
  });

  it('se pueden elegir las unidades, de varias páginas, y traerlas de vuelta', async () => {
    const state = server();
    await open();
    write(/^Movimiento/, 'TRANSFER');
    write(/^Motivo/, 'RELOCATION');
    fireEvent.click(field('Elegir cuáles'));
    await waitFor(() => expect(field(/^SIL-0001/)).toBeTruthy());
    press('Ver las siguientes unidades');
    await waitFor(() => expect(field(/^SIL-0051/)).toBeTruthy());
    fireEvent.click(field(/^SIL-0051/));
    write(/^Llevar a/, PLACE);
    press('Revisar');
    await waitFor(() => expect(preview().textContent).toContain('Se ofrecen: 50 → 51'));
    press('Guardar movimiento');
    await waitFor(() => expect(state.sent[0]?.body).toMatchObject({ unitIds: [unitId(51)], toEstablishmentId: PLACE }));
    expect(state.sent[0]?.body).not.toHaveProperty('quantity');
  });

  it('el ajuste pide si suma o resta, y la nota avisa que no lleva datos de personas', async () => {
    const state = server();
    await open();
    write(/^Movimiento/, 'ADJUSTMENT');
    write(/^Motivo/, 'COUNT_CORRECTION');
    write(/^Cuántas/, '2');
    press('Revisar');
    await shows('Elige si el ajuste suma o resta.');
    fireEvent.click(field('Restar'));
    expect(body()).toContain('No escribas nombres ni datos de personas.');
    write(/^Nota/, 'Conteo de fin de año');
    press('Revisar');
    press('Guardar movimiento');
    await waitFor(() =>
      expect(state.sent[0]?.body).toMatchObject({ direction: 'REMOVE', quantity: 2, note: 'Conteo de fin de año' }),
    );
  });

  it.each([
    [() => problem(503, 'SERVICE_UNAVAILABLE'), 'No se pudo guardar.'],
    [() => problem(401, 'UNAUTHENTICATED'), 'Tu sesión terminó.'],
  ])('si falla, no se pierde lo escrito y reintentar usa el mismo id', async (answer, message) => {
    const state = server();
    await open();
    state.fail.push(answer);
    entry('3');
    press('Guardar movimiento');
    await shows(message);
    expect(field(/^Cuántas/).value).toBe('3');
    press('Guardar movimiento');
    await shows('Movimiento registrado.');
    expect(state.sent[1]?.body.id).toBe(state.sent[0]?.body.id);
  });

  it('si se perdió la respuesta, reintentar confirma el mismo movimiento aunque ya no queden unidades', async () => {
    const state = server();
    await open();
    write(/^Movimiento/, 'EXIT');
    write(/^Cuántas/, '50');
    write(/^Motivo/, 'RETURN');
    press('Revisar');
    // Se registró, pero la respuesta no llegó.
    state.fail.push(() => {
      state.stock = { total: 10, offered: 0, elsewhere: 10 };
      throw new TypeError('Failed to fetch');
    });
    press('Guardar movimiento');
    await shows('No sabemos si se guardó.');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Existencias' }).textContent).toContain('10'));
    // Las existencias ya cambiaron: no se muestra el cambio como si fuera a pasar otra vez.
    expect(preview().textContent).not.toContain('→');
    press('Guardar movimiento');
    await shows('Movimiento registrado.');
    expect(state.sent).toHaveLength(2);
    expect(state.sent[1]?.body).toEqual(state.sent[0]?.body);
  });

  it('si la página de unidades se quedó vacía por una salida, pasa a la última que hay', async () => {
    const state = server();
    await open();
    const units = screen.getByRole('region', { name: 'Unidades' });
    fireEvent.click(await within(units).findByRole('button', { name: 'Siguiente' }));
    await within(units).findByText('SIL-0060');
    write(/^Movimiento/, 'EXIT');
    write(/^Cuántas/, '20');
    write(/^Motivo/, 'RETURN');
    press('Revisar');
    state.units = state.units.slice(0, 40);
    press('Guardar movimiento');
    await shows('Movimiento registrado.');
    expect(await within(units).findByText('SIL-0040')).toBeTruthy();
  });

  it('si ya estaba registrado con otros datos, avisa y el siguiente intento es otro movimiento', async () => {
    const state = server();
    await open();
    state.fail.push(() => problem(409, 'MOVEMENT_MISMATCH'));
    entry('3');
    press('Guardar movimiento');
    await shows('ya se había registrado con otros datos');
    expect(field(/^Cuántas/).value).toBe('3');
    press('Revisar');
    press('Guardar movimiento');
    await shows('Movimiento registrado.');
    expect(state.sent[1]?.body.id).not.toBe(state.sent[0]?.body.id);
  });

  it.each([
    [
      () => problem(409, 'BOOKED', { current: BLOCKING }),
      'no hay otra libre a esa hora',
      'de 10:00 a 12:00 · cantidad: 1',
    ],
    [() => problem(503, 'CHANGE_UNCHECKED'), 'No se pudo comprobar las reservas', 'No se pudo comprobar'],
  ])('si las reservas estorban o no responden, no se da por guardado', async (answer, message, shown) => {
    const state = server();
    await open();
    state.fail.push(answer);
    write(/^Movimiento/, 'EXIT');
    write(/^Cuántas/, '5');
    write(/^Motivo/, 'RETURN');
    press('Revisar');
    press('Guardar movimiento');
    await shows(message);
    expect(body()).toContain(shown);
    expect(body()).not.toContain('No sabemos si se guardó.');
    expect(field(/^Cuántas/).value).toBe('5');
  });

  it('si mientras tanto quedaron menos, lo dice y muestra lo que hay', async () => {
    const state = server();
    await open();
    state.fail.push(() => {
      state.stock = { total: 12, offered: 2, elsewhere: 10 };
      return problem(409, 'NOT_ENOUGH_STOCK', { current: { stock: state.stock } });
    });
    write(/^Movimiento/, 'EXIT');
    write(/^Cuántas/, '5');
    write(/^Motivo/, 'RETURN');
    press('Revisar');
    press('Guardar movimiento');
    await shows('No hay tantas unidades: alguien movió el inventario.');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Existencias' }).textContent).toContain('12'));
    expect(field(/^Cuántas/).value).toBe('5');
  });

  it('el historial dice quién, cuándo, qué y dónde; la nota se puede quitar', async () => {
    const state = server();
    show();
    const history = await screen.findByRole('region', { name: 'Historial' });
    await waitFor(() => expect(history.textContent).toContain('Traslado de 10 unidades por cambio de lugar'));
    expect(history.textContent).toContain('20 de diciembre de 2026');
    expect(history.textContent).toContain('Ana Inventada');
    expect(history.textContent).toContain('De Sede Centro a Bodega Norte');
    expect(history.textContent).toContain('SIL-0051, SIL-0052 y 8 más');
    expect(history.textContent).toContain('Para la feria');
    press(/^Quitar la nota/);
    expect(state.sent).toEqual([]);
    press('Sí, quitar la nota');
    await waitFor(() => expect(history.textContent).not.toContain('Para la feria'));
    expect(state.sent).toEqual([{ method: 'DELETE', path: `/resources/${ID}/movements/${MOVEMENT}/note`, body: {} }]);
  });

  it('sin nombres, el historial se muestra igual', async () => {
    server({ history: [movement({ by: null, note: null })] });
    show();
    const history = await screen.findByRole('region', { name: 'Historial' });
    await waitFor(() => expect(history.textContent).toContain('Traslado de 10 unidades'));
    expect(history.textContent).not.toContain('Ana');
  });

  it('quien no administra ve las existencias, sin historial ni movimientos', async () => {
    const state = server({ role: 'MEMBER' });
    show();
    await shows('10 están en otro local y no se ofrecen.');
    expect(screen.queryByRole('region', { name: 'Historial' })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Registrar un movimiento' })).toBeNull();
    expect(state.asked.some((p) => p.endsWith('/movements'))).toBe(false);
  });

  it('sin verificar se ve el historial, pero no se registra ni se quita', async () => {
    server({ verified: false });
    show();
    const history = await screen.findByRole('region', { name: 'Historial' });
    await waitFor(() => expect(history.textContent).toContain('Para la feria'));
    expect(screen.queryByRole('form', { name: 'Registrar un movimiento' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Quitar la nota/ })).toBeNull();
  });
});
