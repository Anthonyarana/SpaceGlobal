// R3 T413: logo del negocio (FR-034). Se pone o se quita sobre la versión que se abrió; si algo falla o vence la sesión,
// la foto elegida sigue ahí.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { LogoCard } from './logo-card';
import { loadPhoto, PhotoFileError } from './photo';

vi.mock('./photo', async (original) => ({
  ...(await original<typeof import('./photo')>()),
  loadPhoto: vi.fn(),
}));

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const LOGO = '0193f3a8-6b5e-7cc2-9a65-000000000001';
const NEXT = '0193f3a8-6b5e-7cc2-9a65-000000000002';
const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: ID, ...extra });

function server(logoId: string | null = null) {
  const state = {
    profile: { publicName: 'Salones del Río' as string | null, logoId, version: 1 },
    failWith: null as null | (() => Response),
    sent: [] as string[],
  };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      state.sent.push(`${method} ${url.replace(`/api/catalog/companies/${ID}`, '')}`);
      if (state.failWith) return Promise.resolve(state.failWith());
      const version = Number(new URL(url, 'https://localhost').searchParams.get('version'));
      if (version !== state.profile.version) return Promise.resolve(problem(409, 'VERSION_CONFLICT', { current: state.profile }));
      state.profile = { ...state.profile, logoId: method === 'PUT' ? NEXT : null, version: version + 1 };
      if (method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
    }
    return Promise.resolve(json(200, state.profile));
  });
  vi.mocked(loadPhoto).mockResolvedValue({
    upload: new Blob(['x'], { type: 'image/jpeg' }),
    preview: document.createElement('canvas'),
  });
  return state;
}

function show(props: { canManage?: boolean; verified?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ID });
  render(
    <QueryClientProvider client={client}>
      <LogoCard companyId={ID} name="Salones del Río" canManage={props.canManage ?? true} verified={props.verified ?? true} />
    </QueryClientProvider>,
  );
}

const choose = async () => {
  const input = await screen.findByLabelText<HTMLInputElement>(/(Elegir|Cambiar el) logo/);
  fireEvent.change(input, { target: { files: [new File(['x'], 'logo.jpg', { type: 'image/jpeg' })] } });
  return screen.findByRole('img', { name: 'Vista previa del logo' });
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar logo' }));

describe('logo del negocio', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.mocked(loadPhoto).mockReset();
  });

  it('sin logo muestra las iniciales; elegir, ver y guardar', async () => {
    const state = server();
    show();
    expect(await screen.findByText('SR')).toBeTruthy();
    await choose();
    expect(state.sent).toEqual([]);
    save();
    expect(await screen.findByText('Se guardó el logo.')).toBeTruthy();
    expect(state.sent).toEqual(['PUT /logo?version=1']);
    expect(screen.getByRole('img', { name: 'Logo de Salones del Río' }).getAttribute('src')).toBe(
      `/api/catalog/companies/${ID}/logo/page?v=${NEXT}`,
    );
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Se guardó el logo.'));
  });

  it('si mientras tanto solo cambió el nombre, guarda sin molestar', async () => {
    const state = server();
    show();
    await choose();
    state.profile = { ...state.profile, publicName: 'Otro nombre', version: 5 };
    save();
    expect(await screen.findByText('Se guardó el logo.')).toBeTruthy();
    expect(state.sent).toEqual(['PUT /logo?version=1', 'PUT /logo?version=5']);
  });

  it('el foco pasa a lo que se pregunta, y al cancelar vuelve al título', async () => {
    server(LOGO);
    show();
    await choose();
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Vista previa del logo'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(document.activeElement?.textContent).toBe('Logo');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar el logo' }));
    expect(document.activeElement?.textContent).toContain('¿Quitar el logo?');
  });

  it('si el catálogo no responde, no dice que hay muchas fotos', async () => {
    const state = server();
    show();
    await choose();
    state.failWith = () => problem(503, 'SERVICE_UNAVAILABLE');
    save();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Lo elegido sigue aquí/);
  });

  it('si otra persona cambió el logo, avisa, conserva la foto y guarda sobre la versión nueva al insistir', async () => {
    const state = server();
    show();
    await choose();
    state.profile = { ...state.profile, logoId: LOGO, version: 5 };
    save();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Tu foto sigue elegida/);
    expect(screen.getByRole('img', { name: 'Vista previa del logo' })).toBeTruthy();
    save();
    expect(await screen.findByText('Se guardó el logo.')).toBeTruthy();
    expect(state.sent).toEqual(['PUT /logo?version=1', 'PUT /logo?version=5']);
  });

  it.each([
    [401, /sesión terminó/],
    [413, /más de 5 MB/],
    [422, /dañada o es demasiado grande/],
    [503, /muchas fotos/],
  ])('con un %s dice por qué y no pierde la foto elegida', async (status, message) => {
    const state = server();
    show();
    await choose();
    // Nginx responde sin el formato de la API.
    state.failWith = () => new Response('<html></html>', { status });
    save();
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(screen.getByRole('img', { name: 'Vista previa del logo' })).toBeTruthy();
  });

  it('una foto que no sirve se avisa sin enviarla', async () => {
    const state = server();
    show();
    await screen.findByText('SR');
    vi.mocked(loadPhoto).mockRejectedValue(new PhotoFileError('type'));
    fireEvent.change(screen.getByLabelText('Elegir logo'), { target: { files: [new File(['x'], 'a.gif')] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/JPG o PNG/);
    expect(state.sent).toEqual([]);
  });

  it('quitarlo pide confirmación y usa la versión que se abrió', async () => {
    const state = server(LOGO);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar el logo' }));
    expect(state.sent).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Sí, quitarlo' }));
    expect(await screen.findByText('Se quitó el logo.')).toBeTruthy();
    expect(state.sent).toEqual(['DELETE /logo?version=1']);
    expect(screen.getByText('SR')).toBeTruthy();
  });

  it.each([
    [{ canManage: false }, null],
    [{ verified: false }, /cuando el negocio esté verificado/],
  ])('quien no puede cambiarlo solo lo ve (%#)', async (props, note) => {
    server(LOGO);
    show(props);
    expect(await screen.findByRole('img', { name: 'Logo de Salones del Río' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByLabelText(/logo$/)?.tagName).not.toBe('INPUT');
    if (note) expect(screen.getByText(note)).toBeTruthy();
  });
});
