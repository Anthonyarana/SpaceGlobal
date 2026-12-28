// R3 T424: equipos, mobiliario, servicios y personal (FR-004, FR-024, FR-033, FR-040): el formulario según la clase, las
// unidades por páginas con su código y el dibujo de la categoría cuando no hay foto.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
const unitId = (n: number) => `0193f3a8-6b5e-7cc2-9a65-${String(n).padStart(12, '0')}`;

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: ME, ...extra });

const saved = (extra: object = {}) => ({
  id: ID,
  kind: 'FURNITURE',
  categoryCode: 'CHAIR',
  name: 'Silla de oficina',
  description: 'Con ruedas',
  version: 1,
  quantity: 60,
  establishment: {
    id: PLACE,
    name: 'Sede Centro',
    active: true,
    country: 'EC',
    division: '12',
    city: '1205',
    timeZone: 'America/Guayaquil',
  },
  photos: [] as object[],
  ...extra,
});

interface Options {
  role?: 'ADMINISTRATOR' | 'MEMBER';
  resource?: ReturnType<typeof saved>;
}

function server({ role = 'ADMINISTRATOR', resource }: Options = {}) {
  const state = {
    resource: resource ?? saved(),
    exists: resource !== undefined,
    units: Array.from({ length: 60 }, (_, i) => ({
      id: unitId(i + 1),
      code: `SIL-${String(i + 1).padStart(4, '0')}`,
      establishmentId: PLACE,
      establishmentName: 'Sede Centro',
    })),
    fail: new Map<string, () => Response>(),
    sent: [] as Array<{ method: string; path: string; body: Record<string, unknown> }>,
  };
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
          location: { country: 'EC', division: '12', city: '1205' },
          address: 'Calle Inventada 1',
          verificationStatus: 'VERIFIED',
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
            { code: 'PROJECTOR', kind: 'EQUIPMENT', name: 'Proyector' },
            { code: 'CHAIR', kind: 'FURNITURE', name: 'Sillas' },
            { code: 'SOUND_TECHNICIAN', kind: 'TECHNICAL_STAFF', name: 'Sonidista' },
          ],
        }),
      );
    }
    const r = state.resource;
    if (method === 'GET') {
      if (path === '/resources') {
        const item = {
          id: r.id,
          kind: r.kind,
          categoryCode: r.categoryCode,
          name: r.name,
          establishmentName: 'Sede Centro',
          establishmentActive: true,
          photo: null,
          photoCount: 0,
          quantity: r.quantity,
        };
        return Promise.resolve(json(200, { items: state.exists ? [item] : [] }));
      }
      if (path.endsWith('/units')) {
        const page = Number(url.searchParams.get('page'));
        const items = state.units.slice((page - 1) * 50, page * 50);
        return Promise.resolve(json(200, { items, total: state.units.length, page, pageSize: 50 }));
      }
      return Promise.resolve(state.exists ? json(200, r) : problem(404, 'NOT_FOUND'));
    }
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    state.sent.push({ method, path, body });
    for (const [key, answer] of state.fail) {
      if (`${method} ${path}`.includes(key)) {
        state.fail.delete(key);
        return Promise.resolve(answer());
      }
    }
    if (method === 'POST') {
      const { establishmentId: _, ...data } = body;
      state.exists = true;
      state.resource = saved(data);
      return Promise.resolve(json(201, state.resource));
    }
    if (method === 'PUT') {
      return Promise.resolve(json(201, { id: path.split('/').at(-1), altText: '', width: 1600, height: 900 }));
    }
    if (path.startsWith('/units/')) {
      const unit = state.units.find((u) => path.endsWith(u.id));
      if (unit) unit.code = body.code as string;
      return Promise.resolve(json(200, unit ?? {}));
    }
    const { version: _, ...changes } = body;
    state.resource = { ...r, ...changes, version: r.version + 1 };
    return Promise.resolve(json(200, state.resource));
  });
  vi.mocked(loadPhoto).mockImplementation(() =>
    Promise.resolve({ upload: new Blob(['1'], { type: 'image/jpeg' }), preview: document.createElement('canvas') }),
  );
  return state;
}

function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ME });
  const router = createMemoryRouter(
    [
      { path: '/negocios/:companyId/recursos', element: <ResourcesPage /> },
      { path: '/negocios/:companyId/recursos/:resourceId', element: <ResourcePage /> },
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
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const focused = (element: () => Element) => waitFor(() => expect(document.activeElement).toBe(element()));
const alertText = (text: string) => waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));

async function fill(kind: string, category: string, quantity: string) {
  await screen.findByRole('option', { name: 'Sede Centro' });
  write(/^Clase/, kind);
  write(/^Tipo/, category);
  write(/^Establecimiento/, PLACE);
  write(/^Nombre/, 'Silla de oficina');
  write(/^Descripción$|^Descripción \*/, 'Con ruedas');
  write(/Cantidad de unidades|puede atender a la vez/, quantity);
}

describe('equipos, mobiliario, servicios y personal', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.mocked(loadPhoto).mockReset();
  });

  it('se registran desde la lista, y sin foto se ve el dibujo de la categoría', async () => {
    server({ resource: saved({ kind: 'TECHNICAL_STAFF', categoryCode: 'SOUND_TECHNICIAN', quantity: 2 }) });
    show('');
    const link = await screen.findByRole('link', { name: 'Registrar equipo, mobiliario, servicio o personal' });
    expect(link.getAttribute('href')).toBe(`/negocios/${COMPANY}/recursos/nuevo?clase=otro`);
    expect(await screen.findByText('Atiende 2 a la vez')).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[data-drawing="SOUND_TECHNICIAN"]')).toBeTruthy());
  });

  it('mobiliario pide cantidad y foto, y envía solo lo suyo', async () => {
    const state = server();
    show('/nuevo?clase=otro');
    await fill('FURNITURE', 'CHAIR', '1.000');
    expect([...field(/^Clase/).querySelectorAll('option')].map((o) => o.value)).toEqual([
      '',
      'EQUIPMENT',
      'FURNITURE',
      'LOGISTICS',
      'TECHNICAL_STAFF',
    ]);
    press('Registrar recurso');
    await focused(() => field(/Cantidad de unidades/));
    expect(screen.getByText(/sin puntos ni comas/)).toBeTruthy();
    write(/Cantidad de unidades/, '1001');
    press('Registrar recurso');
    await focused(() => field(/Cantidad de unidades/));
    write(/Cantidad de unidades/, '60');
    press('Registrar recurso');
    await focused(() => field('Elegir fotos'));
    expect(state.sent).toEqual([]);
    fireEvent.change(field('Elegir fotos'), {
      target: { files: [new File(['x'], 'silla.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByRole('img', { name: /Foto nueva/ });
    press('Registrar recurso');
    expect(await screen.findByText('Se guardó el recurso en borrador.')).toBeTruthy();
    expect(state.sent[0]?.body).toEqual({
      id: expect.any(String) as string,
      kind: 'FURNITURE',
      categoryCode: 'CHAIR',
      establishmentId: PLACE,
      name: 'Silla de oficina',
      description: 'Con ruedas',
      quantity: 60,
    });
    expect(await screen.findByText('SIL-0001')).toBeTruthy();
  });

  it('cambiar de clase vacía el tipo', async () => {
    server();
    show('/nuevo?clase=otro');
    await fill('FURNITURE', 'CHAIR', '2');
    write(/^Clase/, 'EQUIPMENT');
    expect(field(/^Tipo/).value).toBe('');
    expect([...field(/^Tipo/).querySelectorAll('option')].map((o) => o.value)).toEqual(['', 'PROJECTOR']);
  });

  it('un servicio o personal no pide foto ni nombres de personas', async () => {
    const state = server();
    show('/nuevo?clase=otro');
    await fill('TECHNICAL_STAFF', 'SOUND_TECHNICIAN', '2');
    expect(screen.getByText(/No escribas nombres ni datos de personas/)).toBeTruthy();
    press('Registrar recurso');
    expect(await screen.findByText('Se guardó el recurso en borrador.')).toBeTruthy();
    expect(state.sent.map((s) => s.method)).toEqual(['POST']);
    expect(document.querySelector('[data-drawing="SOUND_TECHNICIAN"]')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Unidades' })).toBeNull();
  });

  it('si ya se había registrado con otra cantidad, lo dice y no pierde lo corregido', async () => {
    const state = server();
    state.fail.set('POST', () => {
      state.exists = true;
      state.resource = saved({ quantity: 50 });
      return problem(409, 'ALREADY_REGISTERED', { current: state.resource });
    });
    show('/nuevo?clase=otro');
    await fill('FURNITURE', 'CHAIR', '60');
    write(/^Nombre/, 'Silla negra');
    fireEvent.change(field('Elegir fotos'), {
      target: { files: [new File(['x'], 'silla.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByRole('img', { name: /Foto nueva/ });
    press('Registrar recurso');
    await alertText('ya se había registrado con 50 unidades');
    expect(field(/^Nombre/).value).toBe('Silla negra');
    expect(screen.getByRole('img', { name: /Foto nueva/ })).toBeTruthy();
    expect(screen.queryByLabelText(/Cantidad de unidades/)).toBeNull();
    press('Guardar cambios');
    expect(await screen.findByText('Se guardaron los cambios.')).toBeTruthy();
    expect(state.sent.at(-1)?.body).toEqual({ version: 1, name: 'Silla negra' });
  });

  it('la cantidad de un mobiliario no se cambia aquí, y la clase tampoco', async () => {
    const state = server({ resource: saved() });
    show(`/${ID}`);
    expect(await screen.findByText(/se cambia con los movimientos de inventario/)).toBeTruthy();
    expect(screen.queryByLabelText(/Cantidad de unidades/)).toBeNull();
    expect(screen.queryByLabelText(/^Clase/)).toBeNull();
    await waitFor(() => expect(field(/^Nombre/).value).toBe('Silla de oficina'));
    write(/^Nombre/, 'Silla decorada');
    press('Guardar cambios');
    expect(await screen.findByText('Se guardaron los cambios.')).toBeTruthy();
    expect(state.sent[0]?.body).toEqual({ version: 1, name: 'Silla decorada' });
  });

  it('la atención simultánea de un servicio sí se cambia', async () => {
    const state = server({
      resource: saved({ kind: 'TECHNICAL_STAFF', categoryCode: 'SOUND_TECHNICIAN', quantity: 2 }),
    });
    show(`/${ID}`);
    await waitFor(() => expect(field(/puede atender a la vez/).value).toBe('2'));
    write(/puede atender a la vez/, '3');
    press('Guardar cambios');
    expect(await screen.findByText('Se guardaron los cambios.')).toBeTruthy();
    expect(state.sent[0]?.body).toEqual({ version: 1, quantity: 3 });
  });

  it('las unidades se ven por páginas', async () => {
    server({ resource: saved() });
    show(`/${ID}`);
    expect(await screen.findByText('SIL-0001')).toBeTruthy();
    expect(screen.queryByText('SIL-0051')).toBeNull();
    expect(screen.getByText('Página 1 de 2')).toBeTruthy();
    press('Siguiente');
    expect(await screen.findByText('SIL-0051')).toBeTruthy();
    await focused(() => screen.getByRole('heading', { name: 'Unidades' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Siguiente' }).disabled).toBe(true);
  });

  it('al mover el recurso, sus unidades no aparecen en el lugar anterior', async () => {
    const state = server({ resource: saved() });
    show(`/${ID}`);
    expect(await screen.findByText('SIL-0001')).toBeTruthy();
    await waitFor(() => expect(field(/^Nombre/).value).toBe('Silla de oficina'));
    write(/^Nombre/, 'Silla movida');
    state.fail.set('PATCH', () => {
      const establishment = { ...state.resource.establishment, name: 'Sede Norte' };
      state.resource = { ...state.resource, establishment, version: 2 };
      for (const unit of state.units) unit.establishmentName = 'Sede Norte';
      return json(200, state.resource);
    });
    press('Guardar cambios');
    expect(await screen.findByText('Se guardaron los cambios.')).toBeTruthy();
    expect(screen.queryByText('En Sede Centro')).toBeNull();
  });

  it('un código pegado demasiado largo se avisa, no se recorta', async () => {
    server({ resource: saved() });
    show(`/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar el código de SIL-0001' }));
    expect(field('Código nuevo de SIL-0001').maxLength).toBe(-1);
    write('Código nuevo de SIL-0001', 'x'.repeat(41));
    press('Guardar código');
    await alertText('de 1 a 40 caracteres');
  });

  it('un código repetido se avisa sin perder lo escrito', async () => {
    const state = server({ resource: saved() });
    show(`/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar el código de SIL-0001' }));
    await focused(() => field('Código nuevo de SIL-0001'));
    write('Código nuevo de SIL-0001', '   ');
    press('Guardar código');
    await alertText('de 1 a 40 caracteres');
    expect(state.sent).toEqual([]);
    write('Código nuevo de SIL-0001', 'Roja 1');
    state.fail.set('PATCH', () => problem(409, 'CODE_TAKEN'));
    press('Guardar código');
    await alertText('Ya hay otra unidad de tu negocio con ese código');
    expect(field('Código nuevo de SIL-0001').value).toBe('Roja 1');
    await focused(() => field('Código nuevo de SIL-0001'));
    press('Guardar código');
    expect(await screen.findByText('Se cambió el código.')).toBeTruthy();
    expect(state.sent.at(-1)?.body).toEqual({ code: 'Roja 1', previousCode: 'SIL-0001' });
    await focused(() => screen.getByRole('button', { name: 'Cambiar el código de Roja 1' }));
  });

  it('si otra persona cambió ese código, se muestra el actual antes de pisarlo', async () => {
    const state = server({ resource: saved() });
    show(`/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar el código de SIL-0001' }));
    write('Código nuevo de SIL-0001', 'B-2');
    state.fail.set('PATCH', () => {
      (state.units[0] as { code: string }).code = 'A-1';
      return problem(409, 'VERSION_CONFLICT', { current: state.units[0] });
    });
    press('Guardar código');
    await alertText('ahora es A-1');
    expect(field(/^Código nuevo de/).value).toBe('B-2');
    press('Guardar código');
    expect(await screen.findByText('Se cambió el código.')).toBeTruthy();
    expect(state.sent.at(-1)?.body).toEqual({ code: 'B-2', previousCode: 'A-1' });
  });

  it('un miembro mira las unidades y no cambia nada', async () => {
    server({ role: 'MEMBER', resource: saved() });
    show(`/${ID}`);
    expect(await screen.findByText('SIL-0001')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Silla de oficina' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Cambiar el código/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archivar' })).toBeNull();
  });
});
