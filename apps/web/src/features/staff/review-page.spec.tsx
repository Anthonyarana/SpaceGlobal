// R2B T338: revisión de un negocio (spec 003, US4). Lo que importa en la pantalla: se decide sobre lo que se vio al
// abrir, lo escrito en un motivo no se pierde y cada quien ve solo lo que puede hacer.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const DOC = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f';
const NOTE = 'La foto está borrosa y no se lee';

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) => ({ type: 'about:blank', title: 'x', status, code, correlationId: ID });
const me = (permissions: string[]) => ({
  id: ID,
  fullName: 'Persona de Prueba',
  email: 'persona@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['ROL_INVENTADO'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions,
});
const detail = (changes: object = {}) => ({
  companyId: ID,
  legalName: 'Eventos de Prueba',
  taxpayerType: 'PRIVATE_COMPANY',
  taxId: '1790000000001',
  location: { country: 'EC', division: '17', city: '1701' },
  address: 'Calle Inventada 123',
  status: 'IN_REVIEW',
  version: 3,
  companyVersion: 1,
  changedWhileSuspended: false,
  canFinish: false,
  documents: [{ id: DOC, type: 'RUC', format: 'PDF', size: 1000, uploadedAt: '2027-01-02T12:00:00Z', state: 'SENT' }],
  history: [],
  ...changes,
});

function server(permissions: string[]) {
  const state = {
    current: detail(),
    post: () => json(200, detail()),
    get: null as null | (() => Response),
    sent: [] as Array<Record<string, unknown>>,
    preview: () => json(200, { count: 0 }),
  };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    if (url.endsWith('/me')) return Promise.resolve(json(200, me(permissions)));
    if (url.includes('/reviews/') && init?.method === 'POST') {
      state.sent.push(JSON.parse(init.body as string) as Record<string, unknown>);
      return Promise.resolve(state.post());
    }
    if (url.endsWith('/annulment-preview')) return Promise.resolve(state.preview());
    if (url.endsWith(`/reviews/${ID}`)) return Promise.resolve(state.get?.() ?? json(200, state.current));
    return Promise.resolve(json(404, problem(404, 'NOT_FOUND')));
  });
  return state;
}

function show() {
  const client = new QueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [`/interno/negocios/${ID}`] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  const refetch = () => client.refetchQueries({ queryKey: ['organizations', 'reviews'] });
  return { router, refetch };
}

const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
const note = (name: string) => screen.getByRole<HTMLTextAreaElement>('textbox', { name });

describe('revisión de un negocio', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('usa la versión con la que se abrió, aunque los datos se actualicen solos', async () => {
    const state = server(['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR']);
    const { refetch } = show();
    await screen.findByRole('heading', { level: 1, name: 'Eventos de Prueba' });
    state.current = detail({ version: 4, legalName: 'Otro Nombre' });
    await refetch();
    await screen.findByText('El negocio cambió mientras lo tenías abierto.');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Eventos de Prueba');

    state.post = () => json(409, problem(409, 'REVIEW_CHANGED'));
    await click('Aceptar : Certificado del RUC');
    await screen.findByText(/El negocio cambió y no se hizo nada/);
    expect(state.sent[0]).toEqual({ decision: 'APPROVE', version: 3, companyVersion: 1 });
    await screen.findByRole('heading', { level: 1, name: 'Otro Nombre' });
  });

  it('no pierde lo escrito si falla, si vence la sesión, al cerrar ni al salir sin querer', async () => {
    const state = server(['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR']);
    const { router, refetch } = show();
    await click('Observar : Certificado del RUC');
    fireEvent.change(note('¿Qué hay que corregir?'), { target: { value: 'corto' } });
    await click('Guardar observación');
    await screen.findByText('Escribe entre 10 y 500 caracteres.');
    expect(state.sent).toHaveLength(0);

    fireEvent.change(note('¿Qué hay que corregir?'), { target: { value: NOTE } });
    state.post = () => json(503, problem(503, 'SERVICE_UNAVAILABLE'));
    await click('Guardar observación');
    await screen.findByText(/No se pudo completar/);
    expect(note('¿Qué hay que corregir?').value).toBe(NOTE);

    // Sesión vencida: el servidor responde 404 a todo lo del personal y la página sigue ahí.
    state.post = () => json(404, problem(404, 'NOT_FOUND'));
    state.get = () => json(404, problem(404, 'NOT_FOUND'));
    await click('Guardar observación');
    await screen.findByText(/Tu sesión venció/);
    await refetch();
    expect(note('¿Qué hay que corregir?').value).toBe(NOTE);

    await click('Cancelar');
    await click('Observar : Certificado del RUC');
    expect(note('¿Qué hay que corregir?').value).toBe(NOTE);

    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await router.navigate('/interno/negocios');
    expect(confirm).toHaveBeenCalled();
    expect(router.state.location.pathname).toBe(`/interno/negocios/${ID}`);
  });

  it('si la acción deja de corresponder, deja a la vista lo escrito', async () => {
    const state = server(['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR']);
    show();
    await click('Observar : Certificado del RUC');
    fireEvent.change(note('¿Qué hay que corregir?'), { target: { value: NOTE } });
    state.current = detail({ status: 'PENDING', version: 4, documents: [] });
    state.post = () => json(409, problem(409, 'REVIEW_CHANGED'));
    await click('Guardar observación');
    await waitFor(() => expect(note('Lo que habías escrito').value).toBe(NOTE));
  });

  it('quien solo puede ver no tiene botones de revisar ni de decidir', async () => {
    const state = server(['NEGOCIOS_VER']);
    state.current = detail({ status: 'AWAITING_DECISION' });
    show();
    await screen.findByRole('link', { name: 'Descargar : Certificado del RUC' });
    expect(screen.queryByRole('button', { name: /Aceptar|Observar|Aprobar|Rechazar/ })).toBeNull();
  });

  it('avisa que al reactivar volverá a Pendiente si cambió sus datos', async () => {
    const state = server(['NEGOCIOS_VER', 'NEGOCIOS_DECIDIR']);
    state.current = detail({ status: 'SUSPENDED', changedWhileSuspended: true });
    show();
    await screen.findByText(/al reactivarlo quedará Pendiente/);
    expect(screen.getByRole('button', { name: 'Reactivar' })).toBeTruthy();
  });

  it.each([
    [3, 'Se anularán 3 reservas que aún no empiezan, con devolución completa (pago simulado).'],
    [1, 'Se anulará 1 reserva que aún no empieza, con devolución completa (pago simulado).'],
    [0, 'No hay reservas por empezar: no se anulará ninguna.'],
  ])('antes de suspender dice cuántas reservas se anularán (%i)', async (count, text) => {
    const state = server(['NEGOCIOS_VER', 'NEGOCIOS_DECIDIR']);
    state.current = detail({ status: 'VERIFIED' });
    state.preview = () => json(200, { count });
    show();
    await click('Suspender');
    await screen.findByText(text);
  });

  it('si no se puede saber cuántas, lo dice, deja reintentar y suspender igual', async () => {
    const state = server(['NEGOCIOS_VER', 'NEGOCIOS_DECIDIR']);
    state.current = detail({ status: 'VERIFIED' });
    state.preview = () => json(503, problem(503, 'SERVICE_UNAVAILABLE'));
    show();
    await click('Suspender');
    await screen.findByText(/No pudimos saber cuántas reservas se anularán/, {}, { timeout: 8000 });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Suspender el negocio' }).disabled).toBe(false);
    state.preview = () => json(200, { count: 2 });
    await click('Reintentar');
    await screen.findByText(/^Se anularán 2 reservas/);
  }, 15_000);
});
