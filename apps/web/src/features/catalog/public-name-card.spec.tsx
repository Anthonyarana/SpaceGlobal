// R3 T407: nombre público del negocio (FR-030). Se guarda sobre la versión que se abrió, y si algo falla o vence la
// sesión, lo escrito sigue ahí.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { PublicNameCard } from './public-name-card';

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: ID, ...extra });

function server() {
  const state = {
    profile: { publicName: 'Salones del Río' as string | null, logoId: null, version: 1 },
    failWith: null as null | (() => Response),
    sent: [] as Array<{ publicName: string; version: number }>,
  };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    if (url.endsWith('/me')) return Promise.resolve(json(200, { id: ID }));
    if (init?.method === 'PUT') {
      const body = JSON.parse(init.body as string) as { publicName: string; version: number };
      state.sent.push(body);
      if (state.failWith) return Promise.resolve(state.failWith());
      if (body.version !== state.profile.version) {
        return Promise.resolve(problem(409, 'VERSION_CONFLICT', { current: state.profile }));
      }
      state.profile = { publicName: body.publicName, logoId: null, version: body.version + 1 };
    }
    return Promise.resolve(json(200, state.profile));
  });
  return state;
}

function show(props: { canManage?: boolean; suspended?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ID });
  render(
    <QueryClientProvider client={client}>
      <PublicNameCard companyId={ID} canManage={props.canManage ?? true} suspended={props.suspended ?? false} />
    </QueryClientProvider>,
  );
  return client;
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: /Nombre público/ });
const write = (value: string) => fireEvent.change(field(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar nombre' }));
const open = async () => fireEvent.click(await screen.findByRole('button', { name: 'Cambiar el nombre público' }));

describe('nombre público', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('quien administra lo cambia y ve el aviso de guardado', async () => {
    const state = server();
    show();
    await open();
    write('  Salones   del Puerto ');
    save();
    expect(await screen.findByText('Se guardó el nombre público.')).toBeTruthy();
    expect(screen.getByText('Salones del Puerto')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Se guardó el nombre público.'));
    expect(state.sent).toEqual([{ publicName: 'Salones del Puerto', version: 1 }]);
  });

  it('guarda sobre la versión que se abrió; si cambió, conserva lo escrito y muestra el actual', async () => {
    const state = server();
    const client = show();
    await open();
    write('Lo que yo escribí');
    state.profile = { publicName: 'Puesto por otra persona', logoId: null, version: 2 };
    await client.refetchQueries();
    save();
    expect(await screen.findByText(/Puesto por otra persona/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('cambió en otra ventana');
    expect(field().value).toBe('Lo que yo escribí');
    expect(state.sent[0]?.version).toBe(1);
    save();
    expect(await screen.findByText('Se guardó el nombre público.')).toBeTruthy();
    expect(state.sent[1]?.version).toBe(2);
  });

  it('si mientras tanto solo cambió el logo, guarda sin decir que cambió el nombre', async () => {
    const state = server();
    show();
    await open();
    write('Salones del Puerto');
    state.profile = { ...state.profile, version: 4 };
    save();
    expect(await screen.findByText('Se guardó el nombre público.')).toBeTruthy();
    expect(state.sent.map((s) => s.version)).toEqual([1, 4]);
  });

  it.each([
    [() => problem(401, 'UNAUTHENTICATED'), 'Tu sesión terminó'],
    [() => problem(503, 'SERVICE_UNAVAILABLE'), 'No se pudo guardar'],
  ])('si falla, lo escrito sigue ahí (%#)', async (answer, message) => {
    const state = server();
    show();
    await open();
    write('Nombre que no se pierde');
    state.failWith = answer;
    save();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(message));
    expect(field().value).toBe('Nombre que no se pierde');
  });

  it.each(['', ' a '])('un nombre demasiado corto se avisa sin enviarlo (%#)', async (name) => {
    const state = server();
    show();
    await open();
    write(name);
    save();
    expect(await screen.findByText('Escribe un nombre de 2 a 80 caracteres.')).toBeTruthy();
    expect(state.sent).toEqual([]);
  });

  it.each(['Salones\u200B de Olga', '\u2800\u2800\u2800', '.-'])('si no tiene letras o trae caracteres que no se ven, lo dice (%#)', async (name) => {
    const state = server();
    show();
    await open();
    write(name);
    save();
    expect(await screen.findByText(/caracteres que no se ven/)).toBeTruthy();
    expect(state.sent).toEqual([]);
  });

  it('un miembro solo lo ve', async () => {
    server();
    show({ canManage: false });
    expect(await screen.findByText('Salones del Río')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('suspendido, el nombre se conserva y dice cuándo podrá cambiarlo', async () => {
    server();
    show({ suspended: true });
    expect(await screen.findByText('Salones del Río')).toBeTruthy();
    expect(screen.getByText('No se puede cambiar mientras el negocio esté suspendido.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  // Desde R4 fase 7: un negocio pendiente lo necesita para reservar.
  it('pendiente, quien administra ya puede elegirlo', async () => {
    const state = server();
    state.profile = { publicName: null, logoId: null, version: 0 };
    show();
    expect(await screen.findByRole('button', { name: 'Elegir nombre público' })).toBeTruthy();
  });
});
