// R3 T420: registrar un espacio con sus fotos (FR-001, FR-003, FR-024, FR-033, FR-040). Si algo falla o vence la sesión
// no se pierde lo escrito ni las fotos elegidas; las fotos se ordenan con botones.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { loadPhoto } from './photo';
import { ResourcePage } from './resource-page';
import { ResourcesPage } from './resources-page';

vi.mock('./photo', async (original) => ({
  ...(await original<typeof import('./photo')>()),
  loadPhoto: vi.fn(),
}));

const ME = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const COMPANY = '0193f3a8-6b5e-7cc2-9a65-000000000010';
const PLACE = '0193f3a8-6b5e-7cc2-9a65-000000000020';
const ID = '0193f3a8-6b5e-7cc2-9a65-000000000030';
const photoId = (n: number) => `0193f3a8-6b5e-7cc2-9a65-00000000004${n}`;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, {
    type: 'about:blank',
    title: 'x',
    status,
    code,
    correlationId: ME,
    ...extra,
  });

const saved = (extra: object = {}) => ({
  id: ID,
  kind: 'SPACE',
  categoryCode: 'ROOM',
  name: 'Sala Los Ceibos',
  description: 'Con mesa larga',
  version: 1,
  space: { capacity: 20, features: [] as object[] },
  establishment: {
    id: PLACE,
    name: 'Sede Centro',
    active: true,
    country: 'EC',
    division: '12',
    city: '1205',
    timeZone: 'America/Guayaquil',
  },
  photos: [] as Array<{
    id: string;
    altText: string;
    width: number;
    height: number;
  }>,
  ...extra,
});
const photo = (n: number, altText = '') => ({
  id: photoId(n),
  altText,
  width: 1600,
  height: 900,
});

interface Options {
  role?: 'ADMINISTRATOR' | 'MEMBER';
  verified?: boolean;
  resource?: ReturnType<typeof saved>;
}

function server({ role = 'ADMINISTRATOR', verified = true, resource }: Options = {}) {
  const state = {
    resource: resource ?? saved(),
    exists: resource !== undefined,
    /** Respuesta que reemplaza a la siguiente escritura cuya dirección contenga la clave. */
    fail: new Map<string, () => Response>(),
    sent: [] as Array<{ method: string; path: string; body: unknown }>,
  };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    const path = url.replace(`/companies/${COMPANY}`, '').replace(/^\/api\/(catalog|organizations)/, '');
    if (url.endsWith(`/api/organizations/companies/${COMPANY}`)) {
      return Promise.resolve(
        json(200, {
          id: COMPANY,
          legalName: 'Eventos de Prueba',
          taxpayerType: 'PRIVATE_COMPANY',
          taxId: '1790000000001',
          location: { country: 'EC', division: '12', city: '1205' },
          address: 'Calle Inventada 1',
          verificationStatus: verified ? 'VERIFIED' : 'PENDING',
          myRole: role,
          version: 1,
        }),
      );
    }
    if (path === '/establishments') {
      return Promise.resolve(
        json(200, [
          {
            id: PLACE,
            name: 'Sede Centro',
            location: { country: 'EC', division: '12', city: '1205' },
            address: 'Calle Inventada 1',
            timeZone: 'America/Guayaquil',
            active: true,
            version: 1,
          },
        ]),
      );
    }
    if (path === '/categories') {
      return Promise.resolve(
        json(200, {
          items: [
            { code: 'ROOM', kind: 'SPACE', name: 'Sala' },
            { code: 'OFFICE', kind: 'SPACE', name: 'Oficina' },
          ],
        }),
      );
    }
    if (method === 'GET') {
      if (path === '/resources') {
        const r = state.resource;
        const item = {
          id: r.id,
          kind: r.kind,
          categoryCode: r.categoryCode,
          name: r.name,
          establishmentName: 'Sede Centro',
          establishmentActive: true,
          photo: r.photos[0] ?? null,
          photoCount: r.photos.length,
        };
        return Promise.resolve(json(200, { items: state.exists ? [item] : [] }));
      }
      return Promise.resolve(state.exists ? json(200, state.resource) : problem(404, 'NOT_FOUND'));
    }
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    state.sent.push({ method, path, body });
    for (const [key, answer] of state.fail) {
      if (`${method} ${path}`.includes(key)) {
        state.fail.delete(key);
        return Promise.resolve(answer());
      }
    }
    const id = /photos\/([^/]+)$/.exec(path)?.[1] ?? '';
    const r = state.resource;
    if (method === 'POST') {
      state.exists = true;
      state.resource = saved();
      return Promise.resolve(json(201, state.resource));
    }
    if (method === 'PUT') {
      if (!r.photos.some((p) => p.id === id)) r.photos = [...r.photos, { ...photo(0), id }];
      return Promise.resolve(json(201, { ...photo(0), id }));
    }
    if (method === 'PATCH' && id) {
      const change = body as { position?: number; altText?: string };
      const from = r.photos.findIndex((p) => p.id === id);
      const [moved] = r.photos.splice(from, 1);
      if (moved)
        r.photos.splice(change.position ? change.position - 1 : from, 0, {
          ...moved,
          ...(change.altText !== undefined ? { altText: change.altText } : {}),
        });
      return Promise.resolve(json(200, { photos: r.photos }));
    }
    if (method === 'DELETE' && id) {
      r.photos = r.photos.filter((p) => p.id !== id);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (method === 'PATCH') {
      const { version: _, ...changes } = body as Record<string, unknown>;
      state.resource = { ...r, ...changes, version: r.version + 1 };
      return Promise.resolve(json(200, state.resource));
    }
    state.exists = false;
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  let n = 0;
  vi.mocked(loadPhoto).mockImplementation(() => {
    n += 1;
    return Promise.resolve({
      upload: new Blob([String(n)], { type: 'image/jpeg' }),
      preview: document.createElement('canvas'),
    });
  });
  return state;
}

function show(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(['identity', 'me'], { id: ME });
  const router = createMemoryRouter(
    [
      { path: '/negocios/:companyId/recursos', element: <ResourcesPage /> },
      {
        path: '/negocios/:companyId/recursos/:resourceId',
        element: <ResourcePage />,
      },
    ],
    { initialEntries: [`/negocios/${COMPANY}/recursos${path}`] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);
const write = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const files = (count: number) =>
  Array.from({ length: count }, (_, i) => new File(['x'], `foto${i}.jpg`, { type: 'image/jpeg' }));
const choose = async (count: number) => {
  const before = screen.queryAllByRole('img', { name: /Foto nueva/ }).length;
  fireEvent.change(field('Elegir fotos'), { target: { files: files(count) } });
  await waitFor(() => expect(screen.getAllByRole('img', { name: /Foto nueva/ })).toHaveLength(before + count));
};
const focused = (element: () => Element) => waitFor(() => expect(document.activeElement).toBe(element()));

async function fill() {
  await screen.findByRole('option', { name: 'Sede Centro' });
  await screen.findByRole('option', { name: 'Sala' });
  write(/Tipo de espacio/, 'ROOM');
  write(/Establecimiento/, PLACE);
  write(/^Nombre/, 'Sala Los Ceibos');
  write(/^Descripción$|^Descripción \*/, 'Con mesa larga');
  write(/Aforo/, '20');
}

describe('mis recursos', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.mocked(loadPhoto).mockReset();
  });

  it('lista los recursos en borrador; un miembro no ve cómo registrar', async () => {
    server({ role: 'MEMBER', resource: saved({ photos: [photo(1)] }) });
    show('');
    expect(await screen.findByRole('link', { name: 'Sala Los Ceibos' })).toBeTruthy();
    expect(screen.getByText('Borrador')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Registrar un espacio' })).toBeNull();
  });

  it('un negocio sin verificar ve por qué no puede registrar', async () => {
    server({ verified: false });
    show('');
    expect(await screen.findByText(/cuando el negocio esté verificado/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Registrar un espacio' })).toBeNull();
  });

  it('registra el espacio y después sube sus fotos', async () => {
    const state = server();
    const router = show('/nuevo');
    expect(await screen.findByText(/no deben mostrar rostros, documentos ni placas/)).toBeTruthy();
    await fill();
    press('Registrar espacio');
    // Sin fotos no se envía.
    await focused(() => field('Elegir fotos'));
    expect(state.sent).toEqual([]);
    await choose(2);
    write('Descripción de la foto nueva 1', 'La mesa');
    press('Registrar espacio');
    expect(await screen.findByText('Se guardó el espacio en borrador.')).toBeTruthy();
    expect(state.sent.map((s) => s.method)).toEqual(['POST', 'PUT', 'PATCH', 'PUT']);
    expect(state.sent[0]?.body).toEqual({
      kind: 'SPACE',
      categoryCode: 'ROOM',
      establishmentId: PLACE,
      name: 'Sala Los Ceibos',
      description: 'Con mesa larga',
      space: { capacity: 20, features: [] },
    });
    expect(router.state.location.pathname).toBe(`/negocios/${COMPANY}/recursos/${ID}`);
  });

  it('si falla una foto o vence la sesión, no se pierde nada y no se registra dos veces', async () => {
    const state = server();
    show('/nuevo');
    await fill();
    await choose(2);
    state.fail.set('POST /resources', () => problem(401, 'UNAUTHENTICATED'));
    press('Registrar espacio');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Tu sesión terminó');
    await focused(() => alert.parentElement as Element);
    expect(field(/^Nombre/).value).toBe('Sala Los Ceibos');
    expect(screen.getAllByRole('img', { name: /Foto nueva/ })).toHaveLength(2);

    state.fail.set('PUT /resources', () => problem(503, 'PHOTO_BUSY'));
    press('Registrar espacio');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('muchas fotos'));
    expect(screen.getAllByRole('img', { name: /Foto nueva/ })).toHaveLength(2);
    const first = state.sent.filter((s) => s.method === 'PUT').map((s) => s.path);
    press('Subir fotos');
    await waitFor(() => expect(screen.queryAllByRole('img', { name: /Foto nueva/ })).toHaveLength(0));
    // Se repite la misma subida (mismo id), y el espacio no se vuelve a registrar.
    expect(state.sent.filter((s) => s.method === 'PUT')[1]?.path).toBe(first[0]);
    expect(state.sent.filter((s) => s.method === 'POST')).toHaveLength(2);
  });

  it('no deja elegir más de 10 fotos', async () => {
    server({
      resource: saved({
        photos: Array.from({ length: 9 }, (_, i) => photo(i)),
      }),
    });
    show(`/${ID}`);
    await screen.findByRole('button', { name: 'Quitar la foto 9' });
    fireEvent.change(field('Elegir fotos'), { target: { files: files(2) } });
    expect((await screen.findByRole('alert')).textContent).toContain('10 fotos');
    expect(screen.getAllByRole('img', { name: /Foto nueva/ })).toHaveLength(1);
  });

  it('envía solo lo cambiado y, si cambió en otra ventana, conserva lo escrito', async () => {
    const state = server({ resource: saved() });
    show(`/${ID}`);
    await screen.findByRole('option', { name: 'Sede Centro' });
    await waitFor(() => expect(field(/^Nombre/).value).toBe('Sala Los Ceibos'));
    write(/^Nombre/, 'Sala Guayacán');
    const current = saved({
      version: 2,
      description: 'Cambiada en otra ventana',
    });
    state.fail.set('PATCH', () => {
      state.resource = current;
      return problem(409, 'VERSION_CONFLICT', { current });
    });
    press('Guardar cambios');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('otra ventana'));
    expect(state.sent[0]?.body).toEqual({ version: 1, name: 'Sala Guayacán' });
    expect(field(/^Nombre/).value).toBe('Sala Guayacán');
    expect(field(/^Descripción$|^Descripción \*/).value).toBe('Cambiada en otra ventana');
    press('Guardar cambios');
    expect(await screen.findByText('Se guardaron los cambios.')).toBeTruthy();
    expect(state.sent[1]?.body).toEqual({ version: 2, name: 'Sala Guayacán' });
  });

  it('las fotos se ordenan con botones y el foco sigue a la foto', async () => {
    const state = server({
      resource: saved({
        photos: [photo(1, 'uno'), photo(2, 'dos'), photo(3, 'tres')],
      }),
    });
    show(`/${ID}`);
    await screen.findByRole('button', { name: 'Mover la foto 3 antes' });
    expect(button('Mover la foto 1 antes').disabled).toBe(true);
    expect(button('Mover la foto 3 después').disabled).toBe(true);
    press('Mover la foto 3 antes');
    await waitFor(() => expect(field('Descripción de la foto 2').value).toBe('tres'));
    expect(state.sent[0]).toMatchObject({
      method: 'PATCH',
      body: { position: 2 },
    });
    await focused(() => button('Mover la foto 2 antes'));
    press('Mover la foto 2 antes');
    // Al llegar al principio, "antes" ya no sirve: el foco queda en "después".
    await focused(() => button('Mover la foto 1 después'));

    press('Quitar la foto 2');
    const question = await screen.findByRole('group', {
      name: '¿Quitar la foto 2?',
    });
    await focused(() => question);
    fireEvent.click(within(question).getByRole('button', { name: 'Sí, quitarla' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Quitar la foto 3' })).toBeNull());
    await focused(() => screen.getByRole('heading', { name: 'Fotos' }));
  });

  it('un miembro solo mira', async () => {
    server({
      role: 'MEMBER',
      resource: saved({ photos: [photo(1, 'La mesa')] }),
    });
    show(`/${ID}`);
    expect(await screen.findByRole('heading', { name: 'Sala Los Ceibos' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'La mesa' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
