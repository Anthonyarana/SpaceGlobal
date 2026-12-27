// R2B T360: /interno/textos-legales (spec 003, US8). Textos inventados.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';
import { applyFormat } from './legal-format';

const json = (status: number, body: object) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e' });

function server({ allowed = true, conflict = false } = {}) {
  const state = { allowed };
  const sent: { url: string; method: string; body: unknown }[] = [];
  let draft: { content: string; version: number; updatedAt: string } | null = null;
  let current = { version: '7.1', content: '## Vigente inventado' };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input as string;
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(init.body as string) as { content?: string }) : null;
    if (method !== 'GET') sent.push({ url, method, body });
    if (!state.allowed || !url.includes('/legal-texts')) return Promise.resolve(problem(404, 'NOT_FOUND'));
    if (method === 'PUT') {
      const seen = (body as { draftVersion: number | null }).draftVersion;
      if (conflict || seen !== (draft?.version ?? null)) return Promise.resolve(problem(409, 'LEGAL_DRAFT_CHANGED'));
      draft = { content: body?.content ?? '', version: (draft?.version ?? 0) + 1, updatedAt: '2027-01-01T12:00:00Z' };
      return Promise.resolve(json(200, { draftVersion: draft.version }));
    }
    if (method === 'POST') {
      current = { version: '7.2', content: draft?.content ?? '' };
      draft = null;
      return Promise.resolve(json(200, { version: '7.2' }));
    }
    const versions = [{ version: '7.1', effectiveFrom: '2027-01-01T12:00:00Z', people: 4 }];
    const text = { type: 'TERMS', current, draft, nextVersion: '7.2', versions };
    return Promise.resolve(json(200, { texts: [text] }));
  });
  /** Otra persona guarda su borrador mientras tanto. */
  const other = (content: string) => {
    draft = { content, version: (draft?.version ?? 0) + 1, updatedAt: '2027-01-01T12:00:00Z' };
  };
  return { sent, state, other };
}

function show() {
  const router = createMemoryRouter(routes, { initialEntries: ['/interno/textos-legales'] });
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { client, router };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
async function edit() {
  fireEvent.click(await screen.findByRole('button', { name: 'Editar los términos' }));
  return screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Texto de los términos' });
}

describe('textos legales', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sin permiso, la página no existe', async () => {
    server({ allowed: false });
    show();
    await screen.findByRole('heading', { name: 'Página no encontrada' });
  });

  it('muestra cada versión con cuántas personas, parte del texto vigente y no interpreta HTML', async () => {
    server();
    show();
    const card = await screen.findByRole('listitem', { name: 'Términos y condiciones' });
    expect(within(card).getByRole('row', { name: /7\.1.*4/ })).toBeTruthy();
    const area = await edit();
    expect(area.value).toBe('## Vigente inventado');
    expect(button('Guardar borrador').disabled).toBe(true);
    expect(button('Publicar').disabled).toBe(true);
    fireEvent.change(area, { target: { value: '<img src=x onerror=alert(1)>' } });
    const preview = screen.getByRole('group', { name: 'Cómo quedará' });
    expect(preview.querySelector('img')).toBeNull();
    expect(preview.textContent).toContain('<img src=x');
  });

  it('guarda el borrador y publica solo tras confirmar', async () => {
    const { sent } = server();
    show();
    const area = await edit();
    fireEvent.change(area, { target: { value: 'Texto nuevo inventado' } });
    fireEvent.click(button('Guardar borrador'));
    await screen.findByText('Borrador guardado. Nadie más lo ve todavía.');
    fireEvent.click(button('Publicar'));
    expect(sent.filter((s) => s.method === 'POST')).toHaveLength(0);
    fireEvent.click(button('Sí, publicar'));
    await screen.findByText('Se publicó la versión 7.2.');
    expect(sent.map((s) => [s.method, s.body])).toEqual([
      ['PUT', { content: 'Texto nuevo inventado', draftVersion: null }],
      ['POST', { draftVersion: 1 }],
    ]);
  });

  it('no pisa el borrador que otra persona guardó aunque la lista se actualice; después de avisar, sí deja', async () => {
    const { sent, other } = server();
    const { client } = show();
    const area = await edit();
    fireEvent.change(area, { target: { value: 'Lo que yo escribí' } });
    other('Lo de otra persona');
    await act(() => client.invalidateQueries());
    await screen.findByText('Hay un borrador sin publicar.');
    fireEvent.click(button('Guardar borrador'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('El borrador cambió'));
    expect(area.value).toBe('Lo que yo escribí');
    fireEvent.click(button('Guardar borrador'));
    await screen.findByText('Borrador guardado. Nadie más lo ve todavía.');
    expect(sent.map((s) => (s.body as { draftVersion: number | null }).draftVersion)).toEqual([null, 1]);
  });

  it('si no había escrito nada, muestra lo que guardó la otra persona', async () => {
    const { other } = server();
    const { client } = show();
    const area = await edit();
    other('Lo de otra persona');
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(area.value).toBe('Lo de otra persona'));
    expect(button('Guardar borrador').disabled).toBe(true);
  });

  it('cerrar el editor o perder la sesión no borra lo escrito', async () => {
    const { state } = server();
    show();
    fireEvent.change(await edit(), { target: { value: 'Media hora de trabajo' } });
    fireEvent.click(button('Cerrar editor'));
    const area = await edit();
    expect(area.value).toBe('Media hora de trabajo');
    // La sesión del personal vence a las 8 horas: el servidor responde como si nada existiera.
    state.allowed = false;
    fireEvent.click(button('Guardar borrador'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('sesión'));
    expect(area.value).toBe('Media hora de trabajo');
    expect(document.contains(area)).toBe(true);
  });

  it('salir con cambios sin guardar pide confirmar', async () => {
    server();
    const { router } = show();
    fireEvent.change(await edit(), { target: { value: 'Media hora de trabajo' } });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    fireEvent.click(screen.getByRole('link', { name: 'Volver al panel' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(router.state.location.pathname).toBe('/interno/textos-legales');
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: 'Volver al panel' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/interno'));
  });

  it('si el borrador cambió, lo dice y conserva lo escrito', async () => {
    server({ conflict: true });
    show();
    const area = await edit();
    fireEvent.change(area, { target: { value: 'Lo que yo escribí' } });
    fireEvent.click(button('Guardar borrador'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('El borrador cambió'));
    expect(area.value).toBe('Lo que yo escribí');
  });
});

describe('botones de formato', () => {
  it('título y lista van al principio de las líneas elegidas, y se quitan al repetir', () => {
    expect(applyFormat('heading', 'uno\ndos', 5, 5, 'x').text).toBe('uno\n## dos');
    expect(applyFormat('list', 'uno\ndos\ntres', 0, 7, 'x').text).toBe('- uno\n- dos\ntres');
    expect(applyFormat('list', '- uno\n- dos', 0, 11, 'x').text).toBe('uno\ndos');
    expect(applyFormat('heading', '', 0, 0, 'x').text).toBe('## ');
    // Entre párrafos hay una línea en blanco: no es un elemento.
    expect(applyFormat('list', 'uno\n\ndos', 0, 8, 'x').text).toBe('- uno\n\n- dos');
  });

  it('negrita envuelve lo elegido o un texto de ejemplo', () => {
    expect(applyFormat('bold', 'a b c', 2, 3, 'x').text).toBe('a **b** c');
    expect(applyFormat('bold', '', 0, 0, 'ejemplo').text).toBe('**ejemplo**');
  });
});
