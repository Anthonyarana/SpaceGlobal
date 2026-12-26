// R2B T309 y T312: /activar (FR-009).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { ActivationPage } from './activation-page';

const TOKEN = 'c'.repeat(43);
const PASSWORD = 'mapa lento de una tarde violeta';
const person = { fullName: 'Persona Administradora', email: 'admin@ejemplo.com' };
const json = (status: number, body?: object) =>
  new Response(body ? JSON.stringify(body) : null, { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) => ({ type: 'about:blank', title: 'x', status, code, correlationId: 'c' });
const fetchMock = vi.fn<typeof fetch>();

function show(entry = `/activar#t=${TOKEN}`) {
  const router = createMemoryRouter(
    [
      { path: '/activar', element: <ActivationPage /> },
      { path: '/entrar', element: <p>Entrar</p> },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
const sent = (call: number) => JSON.parse(fetchMock.mock.calls[call]?.[1]?.body as string) as Record<string, string>;
const submit = (password: string) => {
  fireEvent.change(screen.getByLabelText(/^Contraseña nueva/), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Activar mi cuenta' }));
};

describe('activación', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('borra el enlace de la barra, no lo guarda, muestra la cuenta y al activar lleva a Entrar', async () => {
    fetchMock.mockResolvedValueOnce(json(200, person)).mockResolvedValueOnce(json(204));
    const router = show();
    await screen.findByText(person.email);
    expect(screen.getByText(person.fullName)).toBeTruthy();
    expect(router.state.location.hash).toBe('');
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
    expect(sent(0)).toEqual({ token: TOKEN });
    submit(PASSWORD);
    await screen.findByText('Entrar');
    expect(sent(1)).toEqual({ token: TOKEN, password: PASSWORD });
    expect(router.state.location.state).toEqual({ notice: 'activated' });
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
    for (const [url] of fetchMock.mock.calls) expect(url as string).not.toContain(TOKEN);
  });

  it.each(['/activar', '/activar#t=corto'])('sin un enlace con forma válida (%s) no pregunta nada', (entry) => {
    show(entry);
    expect(screen.getByRole('alert').textContent).toContain('Este enlace ya no sirve');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un enlace que ya no sirve no muestra ningún dato', async () => {
    fetchMock.mockResolvedValueOnce(json(404, problem(404, 'NOT_FOUND')));
    show();
    await screen.findByText('Este enlace ya no sirve');
    expect(screen.queryByText(person.email)).toBeNull();
  });

  it('una contraseña corta no se envía', async () => {
    fetchMock.mockResolvedValueOnce(json(200, person));
    show();
    await screen.findByText(person.email);
    submit('corta');
    await waitFor(() => expect(screen.getByLabelText(/^Contraseña nueva/).getAttribute('aria-invalid')).toBe('true'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
