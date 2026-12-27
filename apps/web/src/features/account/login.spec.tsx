// Historia 2 en la web: /entrar, el cierre de sesión y las rutas privadas (T056, T057).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { LoginPage, LogoutButton } from './login-page';
import { RequireSession, safeReturnPath } from './require-session';

const ME = {
  id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  fullName: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  location: { country: 'EC', division: null, city: null },
  countryRequired: false,
  roles: ['CLIENTE'],
  version: 1,
};
const PROBLEM = (status: number, code: string) => ({
  type: `/problems/${code.toLowerCase()}`,
  title: code,
  status,
  code,
  correlationId: '0f4c7a3e-9d2b-4c1a-8e5f-6b7a8c9d0e1f',
});
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });

describe('safeReturnPath (T057): solo se vuelve a páginas del sitio', () => {
  it.each([
    ['/cuenta', '/cuenta'],
    ['/cuenta/seguridad?pestana=correo#cambio', '/cuenta/seguridad?pestana=correo#cambio'],
    [null, '/cuenta'],
    ['', '/cuenta'],
    ['cuenta', '/cuenta'],
    ['https://evil.example/robar', '/cuenta'],
    ['//evil.example/robar', '/cuenta'],
    ['/\\evil.example', '/cuenta'],
    ['/%5Cevil.example', '/%5Cevil.example'],
    ['javascript:alert(1)', '/cuenta'],
    ['/\tjavascript:alert(1)', '/cuenta'],
    ['/entrar', '/cuenta'],
    ['/entrar?volver=%2Fcuenta', '/cuenta'],
    // Rutas que, al normalizar "." y "..", quedan como "//otro.sitio" (otro sitio para el navegador).
    ['/.//evil.example/x', '/cuenta'],
    ['/a/..//evil.example/x', '/cuenta'],
    ['/..//evil.example', '/cuenta'],
    ['/%2e//evil.example/x', '/cuenta'],
    ['/a/b/../..//evil.example', '/cuenta'],
    ['/./entrar', '/cuenta'],
    // Normalizar sin cambiar de sitio sigue siendo válido.
    ['/a/../cuenta', '/cuenta'],
    ['/./cuenta/seguridad', '/cuenta/seguridad'],
    ['/cuenta/./seguridad?x=1', '/cuenta/seguridad?x=1'],
  ])('%s → %s', (input, expected) => {
    expect(safeReturnPath(input)).toBe(expected);
  });
});

describe('/entrar y rutas privadas', () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  let meStatus = 401;
  let loginStatus = 200;

  beforeEach(() => {
    calls.length = 0;
    meStatus = 401;
    loginStatus = 200;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? 'GET';
        calls.push({ url, method, ...(typeof init?.body === 'string' ? { body: init.body } : {}) });
        if (url.endsWith('/me')) {
          return Promise.resolve(meStatus === 200 ? json(200, ME) : json(meStatus, PROBLEM(meStatus, 'UNAUTHENTICATED')));
        }
        if (url.endsWith('/sessions') && method === 'POST') {
          if (loginStatus === 429) {
            return Promise.resolve(
              new Response(JSON.stringify(PROBLEM(429, 'TOO_MANY_REQUESTS')), {
                status: 429,
                headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '540' },
              }),
            );
          }
          if (loginStatus === 200) meStatus = 200;
          return Promise.resolve(
            loginStatus === 200
              ? json(200, ME)
              : json(loginStatus, PROBLEM(loginStatus, loginStatus === 403 ? 'ACCOUNT_BLOCKED' : 'INVALID_CREDENTIALS')),
          );
        }
        if (url.endsWith('/sessions/current') && method === 'DELETE') {
          meStatus = 401;
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(json(404, PROBLEM(404, 'NOT_FOUND')));
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function renderAt(path: string) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(
      [
        { path: '/entrar', element: <LoginPage /> },
        {
          element: (
            <RequireSession>
              <Outlet />
            </RequireSession>
          ),
          children: [
            {
              path: '/cuenta',
              element: (
                <>
                  <h1>Mi cuenta</h1>
                  <LogoutButton />
                </>
              ),
            },
            { path: '/cuenta/seguridad', element: <h1>Seguridad</h1> },
          ],
        },
      ],
      { initialEntries: [path] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    return router;
  }

  const type = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('sin sesión, una ruta privada lleva a /entrar recordando la página y, al entrar, vuelve a ella', async () => {
    const router = renderAt('/cuenta/seguridad?pestana=correo');
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.pathname).toBe('/entrar');
    expect(new URLSearchParams(router.state.location.search).get('volver')).toBe('/cuenta/seguridad?pestana=correo');
    expect(screen.getByRole('status').textContent).toContain('Inicia sesión para ver esa página.');

    type('Correo electrónico', '  ana@ejemplo.com ');
    type(/^Contraseña$/, 'caballo correcto batería grapa');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    await screen.findByRole('heading', { level: 1, name: 'Seguridad' });
    expect(router.state.location.pathname + router.state.location.search).toBe('/cuenta/seguridad?pestana=correo');
    const post = calls.find((c) => c.method === 'POST');
    expect(JSON.parse(post?.body ?? '{}')).toEqual({ email: 'ana@ejemplo.com', password: 'caballo correcto batería grapa' });
  });

  it('un acceso fallido muestra el mensaje uniforme, conserva el correo y borra la contraseña', async () => {
    loginStatus = 401;
    renderAt('/entrar');
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    type('Correo electrónico', 'ana@ejemplo.com');
    type(/^Contraseña$/, 'otra contraseña');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'Correo o contraseña incorrectos. Tras 5 intentos fallidos, el acceso se bloquea 15 minutos.',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Correo electrónico').value).toBe('ana@ejemplo.com');
    expect(screen.getByLabelText<HTMLInputElement>(/^Contraseña$/).value).toBe('');
  });

  it('a la persona bloqueada, con su contraseña correcta, le dice que su cuenta está bloqueada (R2B, US6)', async () => {
    loginStatus = 403;
    renderAt('/entrar');
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    type('Correo electrónico', 'ana@ejemplo.com');
    type(/^Contraseña$/, 'la contraseña correcta');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'Tu cuenta está bloqueada. No puedes entrar. Si crees que es un error, comunícate con SpaceGlobal.',
    );
    expect(screen.getByLabelText<HTMLInputElement>('Correo electrónico').value).toBe('ana@ejemplo.com');
    expect(screen.getByLabelText<HTMLInputElement>(/^Contraseña$/).value).toBe('');
  });

  it('explica la regla de bloqueo antes de intentar entrar (T063)', async () => {
    renderAt('/entrar');
    const rule = await screen.findByText(
      'Por seguridad, tras 5 intentos fallidos seguidos el acceso a la cuenta se bloquea durante 15 minutos.',
    );
    // La regla forma parte de la descripción del formulario, para que el lector de pantalla la anuncie.
    const form = rule.closest('section')?.querySelector('form');
    expect(form?.getAttribute('aria-describedby')?.split(' ')).toContain(rule.id);
  });

  it('con demasiados intentos desde la conexión, dice cuánto falta para volver a intentar (T063, FR-017)', async () => {
    loginStatus = 429;
    renderAt('/entrar');
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    type('Correo electrónico', 'ana@ejemplo.com');
    type(/^Contraseña$/, 'otra contraseña');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    const alert = await screen.findByRole('alert');
    // Retry-After: 540 s = 9 minutos.
    expect(alert.textContent).toBe('Hubo demasiados intentos desde tu conexión. Vuelve a intentarlo en 9 minutos.');
    expect(screen.getByLabelText<HTMLInputElement>(/^Contraseña$/).value).toBe('');
  });

  it('el tiempo de espera usa singular para un minuto', async () => {
    renderAt('/entrar');
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    vi.mocked(fetch).mockImplementationOnce(() =>
      Promise.resolve(
        new Response(JSON.stringify(PROBLEM(429, 'TOO_MANY_REQUESTS')), {
          status: 429,
          headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '30' },
        }),
      ),
    );
    type('Correo electrónico', 'ana@ejemplo.com');
    type(/^Contraseña$/, 'otra contraseña');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Hubo demasiados intentos desde tu conexión. Vuelve a intentarlo en 1 minuto.',
    );
  });

  it('valida en la pantalla antes de enviar: el correo y la contraseña son obligatorios', async () => {
    renderAt('/entrar');
    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByText('Escribe un correo válido, por ejemplo ana@ejemplo.com.');
    expect(screen.getByText('Escribe tu contraseña.')).toBeDefined();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('cerrar sesión llama a la API, olvida los datos y lleva a /entrar con un aviso', async () => {
    meStatus = 200;
    const router = renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));

    await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' });
    expect(router.state.location.pathname).toBe('/entrar');
    expect(screen.getByRole('status').textContent).toContain('Cerraste la sesión.');
    expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/sessions/current'))).toBe(true);

    // Volver a /cuenta consulta otra vez al servidor, que ya no reconoce la sesión.
    await router.navigate('/cuenta');
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });
});
