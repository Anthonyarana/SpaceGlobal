// Historia 4 en la web: corregir datos y ver consentimientos en /cuenta (T071) y /cuenta/seguridad (T072).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { AccountPage } from './account-page';
import { SecurityPage } from './security-page';

const ME = {
  id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  fullName: 'Ana Pérez',
  email: 'ana@ejemplo.com',
  emailConfirmed: false,
  phone: '+593991234567',
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  location: { country: 'EC', division: null, city: null },
  countryRequired: false,
  roles: ['CLIENTE'],
  version: 3,
};
const CONSENTS = [
  {
    type: 'TERMS',
    action: 'ACCEPTED',
    documentId: '1d7e9b2a-5c4f-4e3a-8b6d-0a1f2e3d4c02',
    documentVersion: '0.2',
    occurredAt: '2026-12-23T22:10:00.000Z',
  },
  {
    type: 'PRIVACY',
    action: 'INFORMED',
    documentId: '7b0a3f43-34f1-4d6c-9a0e-2f9a3c1b5d01',
    documentVersion: '0.1',
    occurredAt: '2026-12-23T22:10:00.000Z',
  },
];
const problem = (status: number, code: string, headers: Record<string, string> = {}) =>
  new Response(
    JSON.stringify({ type: '/problems/x', title: code, status, code, correlationId: '0f4c7a3e-9d2b-4c1a-8e5f-6b7a8c9d0e1f' }),
    { status, headers: { 'Content-Type': 'application/problem+json', ...headers } },
  );
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

let server: { me: typeof ME; patch: (body: Record<string, unknown>) => Response | null; put: (url: string, body: Record<string, unknown>) => Response };
const calls: Array<{ method: string; url: string; body?: Record<string, unknown> }> = [];

beforeEach(() => {
  calls.length = 0;
  server = { me: { ...ME }, patch: () => null, put: () => new Response(null, { status: 204 }) };
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      calls.push({ method, url, ...(body ? { body } : {}) });
      if (url.endsWith('/me/consents')) return Promise.resolve(json(CONSENTS));
      if (url.endsWith('/me') && method === 'GET') return Promise.resolve(json(server.me));
      if (url.endsWith('/me') && method === 'PATCH' && body) {
        const custom = server.patch(body);
        if (custom) return Promise.resolve(custom);
        if (body['version'] !== server.me.version) return Promise.resolve(problem(409, 'VERSION_CONFLICT'));
        const { version: _v, ...changes } = body;
        server.me = { ...server.me, ...changes, version: server.me.version + 1 };
        return Promise.resolve(json(server.me));
      }
      if (method === 'PUT' && body) return Promise.resolve(server.put(url, body));
      return Promise.resolve(problem(404, 'NOT_FOUND'));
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
      { path: '/cuenta', element: <AccountPage /> },
      { path: '/cuenta/seguridad', element: <SecurityPage /> },
      { path: '/entrar', element: <h1>Iniciar sesión</h1> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

const change = (scope: Pick<typeof screen, "getByLabelText">, label: string | RegExp, value: string) =>
  fireEvent.change(scope.getByLabelText(label), { target: { value } });

describe('/cuenta: consentimientos (T071, escenario 1)', () => {
  it('muestra cada consentimiento con su documento, versión, acción y fecha', async () => {
    renderAt('/cuenta');
    const table = await screen.findByRole('table', { name: 'Mis consentimientos' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3); // cabecera y dos filas
    expect(rows[1]?.textContent).toContain('Términos y condiciones');
    expect(rows[1]?.textContent).toContain('0.2');
    expect(rows[1]?.textContent).toContain('Aceptado');
    expect(rows[2]?.textContent).toContain('Aviso de privacidad');
    expect(rows[2]?.textContent).toContain('Informado');
    // La fecha se muestra en la zona horaria de la persona: 22:10 UTC son las 17:10 en Guayaquil.
    expect(within(table).getAllByText(/17:10/)).toHaveLength(2);
    const time = rows[1]?.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe('2026-12-23T22:10:00.000Z');
  });
});

describe('/cuenta: corregir los datos (T071, escenario 2)', () => {
  it('envía solo los campos cambiados con la versión leída, y muestra los datos nuevos', async () => {
    renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir mis datos' }));
    const form = within(screen.getByRole('form', { name: 'Corregir mis datos' }));
    expect(form.getByLabelText<HTMLInputElement>('Nombre completo').value).toBe('Ana Pérez');

    change(form, 'Nombre completo', 'Ana María Pérez');
    change(form, 'Teléfono (opcional)', '');
    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));

    expect((await screen.findByRole('status')).textContent).toBe('Se guardaron tus datos.');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ fullName: 'Ana María Pérez', phone: null, version: 3 });
    expect(screen.queryByRole('form', { name: 'Corregir mis datos' })).toBeNull();
    expect(screen.getByText('Ana María Pérez')).toBeDefined();
    expect(screen.getByText('Sin teléfono')).toBeDefined();
  });

  it('sin cambios no envía nada y lo dice', async () => {
    renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir mis datos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect((await screen.findByRole('status')).textContent).toBe('No cambiaste ningún dato.');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('valida en la pantalla con los mismos esquemas: un nombre corto se rechaza junto al campo', async () => {
    renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir mis datos' }));
    const form = within(screen.getByRole('form', { name: 'Corregir mis datos' }));
    change(form, 'Nombre completo', 'A');
    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));
    expect(await form.findByText('Escribe tu nombre completo (al menos 2 caracteres).')).toBeDefined();
    expect(form.getByLabelText('Nombre completo').getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('si los datos cambiaron en otra ventana, avisa, muestra los actuales y conserva lo escrito', async () => {
    renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir mis datos' }));
    // Otra ventana guarda antes.
    server.me = { ...server.me, fullName: 'Desde Otra Ventana', version: 4 };

    const form = within(screen.getByRole('form', { name: 'Corregir mis datos' }));
    change(form, 'Nombre completo', 'Desde Esta Ventana');
    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Tus datos cambiaron en otra ventana o dispositivo');
    await screen.findByText('Desde Otra Ventana');
    expect(form.getByLabelText<HTMLInputElement>('Nombre completo').value).toBe('Desde Esta Ventana');

    // Al guardar otra vez se usa la versión nueva, y ya no hay conflicto.
    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));
    expect((await screen.findByRole('status')).textContent).toBe('Se guardaron tus datos.');
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches.map((p) => p.body?.['version'])).toEqual([3, 4]);
  });

  it('tras un aviso de cambios, no revierte lo que guardó otra ventana: envía solo lo tocado y actualiza lo demás', async () => {
    renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir mis datos' }));
    // Otra ventana cambia el teléfono y la zona horaria; esta solo toca el nombre.
    server.me = { ...server.me, phone: '+593987654321', timeZone: 'America/Bogota', version: 4 };

    const form = within(screen.getByRole('form', { name: 'Corregir mis datos' }));
    change(form, 'Nombre completo', 'Ana María Pérez');
    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByRole('alert');

    // Los campos que la persona no tocó muestran ahora los datos actuales; lo que escribió se conserva.
    await waitFor(() => expect(form.getByLabelText<HTMLInputElement>('Teléfono (opcional)').value).toBe('+593987654321'));
    expect(form.getByLabelText<HTMLInputElement>('Zona horaria').value).toBe('America/Bogota');
    expect(form.getByLabelText<HTMLInputElement>('Nombre completo').value).toBe('Ana María Pérez');

    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));
    expect((await screen.findByRole('status')).textContent).toBe('Se guardaron tus datos.');
    const patches = calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
    expect(patches).toEqual([
      { fullName: 'Ana María Pérez', version: 3 },
      { fullName: 'Ana María Pérez', version: 4 },
    ]);
    // Lo de la otra ventana sigue guardado.
    expect(server.me).toMatchObject({ fullName: 'Ana María Pérez', phone: '+593987654321', timeZone: 'America/Bogota' });
  });

  it('un campo que la persona dejó como estaba al abrir no se envía, aunque los datos actuales sean otros', async () => {
    renderAt('/cuenta');
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir mis datos' }));
    const form = within(screen.getByRole('form', { name: 'Corregir mis datos' }));
    // Escribe y luego deja el teléfono como estaba: no cuenta como cambio.
    change(form, 'Teléfono (opcional)', '+593900000000');
    change(form, 'Teléfono (opcional)', '+593991234567');
    change(form, 'Idioma', 'en-US');
    fireEvent.click(form.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByRole('status');
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ locale: 'en-US', version: 3 });
  });

  it('enlaza la pantalla de seguridad', async () => {
    renderAt('/cuenta');
    const link = await screen.findByRole('link', { name: 'Cambiar el correo o la contraseña' });
    expect(link.getAttribute('href')).toBe('/cuenta/seguridad');
  });
});

describe('/cuenta/seguridad (T072, escenarios 3 y 4)', () => {
  const region = (name: string) => within(screen.getByRole('region', { name }));

  it('cambia el correo con la contraseña actual y actualiza los datos guardados', async () => {
    server.put = (url, body) =>
      url.endsWith('/me/email') ? json({ ...server.me, email: body['newEmail'] }) : new Response(null, { status: 204 });
    const { queryClient } = renderAt('/cuenta/seguridad');
    await screen.findByRole('heading', { level: 1, name: 'Seguridad de la cuenta' });
    const email = region('Cambiar el correo');
    change(email, 'Correo nuevo', ' nueva@ejemplo.com ');
    change(email, /^Contraseña actual$/, 'caballo correcto batería grapa');
    fireEvent.click(email.getByRole('button', { name: 'Cambiar el correo' }));

    expect((await email.findByRole('status')).textContent).toBe('Se cambió tu correo. Desde ahora entra con el correo nuevo.');
    expect(calls.find((c) => c.url.endsWith('/me/email'))?.body).toEqual({
      newEmail: 'nueva@ejemplo.com',
      currentPassword: 'caballo correcto batería grapa',
    });
    expect((queryClient.getQueryData(['identity', 'me']) as typeof ME).email).toBe('nueva@ejemplo.com');
    expect(email.getByLabelText<HTMLInputElement>(/^Contraseña actual$/).value).toBe('');
  });

  it.each([
    ['CURRENT_PASSWORD_INCORRECT', 401, {}, 'La contraseña actual no es correcta. Tras 5 intentos fallidos, el acceso se bloquea 15 minutos.'],
    ['EMAIL_ALREADY_REGISTERED', 409, {}, 'Ese correo ya pertenece a otra cuenta.'],
    ['ACCOUNT_LOCKED', 429, { 'Retry-After': '600' }, 'Por seguridad, la cuenta está bloqueada. Vuelve a intentarlo en 10 minutos.'],
    [
      'EMAIL_CHANGE_LIMIT_REACHED',
      429,
      { 'Retry-After': '2400' },
      'Ya hiciste 5 intentos de cambiar el correo en esta hora. Vuelve a intentarlo en 40 minutos.',
    ],
  ])('cambio de correo con %s muestra su motivo', async (code, status, headers, text) => {
    server.put = () => problem(status, code, headers);
    renderAt('/cuenta/seguridad');
    await screen.findByRole('heading', { level: 1, name: 'Seguridad de la cuenta' });
    const email = region('Cambiar el correo');
    change(email, 'Correo nuevo', 'nueva@ejemplo.com');
    change(email, /^Contraseña actual$/, 'una contraseña');
    fireEvent.click(email.getByRole('button', { name: 'Cambiar el correo' }));
    expect((await email.findByRole('alert')).textContent).toBe(text);
    // La sesión sigue: un 401 de verificación no lleva a /entrar.
    expect(screen.getByRole('heading', { level: 1, name: 'Seguridad de la cuenta' })).toBeDefined();
  });

  it('cambia la contraseña con la actual, avisa del cierre en otros dispositivos y vacía los campos', async () => {
    renderAt('/cuenta/seguridad');
    await screen.findByRole('heading', { level: 1, name: 'Seguridad de la cuenta' });
    const password = region('Cambiar la contraseña');
    change(password, /^Contraseña actual$/, 'caballo correcto batería grapa');
    change(password, /^Contraseña nueva$/, 'otra frase larga para mi cuenta');
    fireEvent.click(password.getByRole('button', { name: 'Cambiar la contraseña' }));

    expect((await password.findByRole('status')).textContent).toBe(
      'Se cambió tu contraseña. Se cerraron las sesiones de tus otros dispositivos.',
    );
    expect(password.getByLabelText<HTMLInputElement>(/^Contraseña nueva$/).value).toBe('');
    expect(password.getByLabelText<HTMLInputElement>(/^Contraseña actual$/).value).toBe('');
  });

  it('la contraseña nueva se valida en la pantalla y el servidor puede rechazarla por común', async () => {
    renderAt('/cuenta/seguridad');
    await screen.findByRole('heading', { level: 1, name: 'Seguridad de la cuenta' });
    const password = region('Cambiar la contraseña');
    change(password, /^Contraseña actual$/, 'x');
    change(password, /^Contraseña nueva$/, 'corta123');
    fireEvent.click(password.getByRole('button', { name: 'Cambiar la contraseña' }));
    expect(await password.findByText('La contraseña debe tener al menos 12 caracteres.')).toBeDefined();
    expect(calls.some((c) => c.url.endsWith('/me/password'))).toBe(false);

    server.put = () =>
      new Response(
        JSON.stringify({
          type: '/problems/validation-failed',
          title: 'Datos no válidos',
          status: 400,
          code: 'VALIDATION_FAILED',
          correlationId: '0f4c7a3e-9d2b-4c1a-8e5f-6b7a8c9d0e1f',
          errors: [{ field: 'newPassword', code: 'PASSWORD_TOO_COMMON' }],
        }),
        { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
      );
    change(password, /^Contraseña actual$/, 'x');
    change(password, /^Contraseña nueva$/, 'qwerty123456');
    fireEvent.click(password.getByRole('button', { name: 'Cambiar la contraseña' }));
    expect(await password.findByText('Esta contraseña es muy común. Elige otra más difícil de adivinar.')).toBeDefined();
  });

  it('los dos formularios tienen campos con nombres propios y vuelve a "Mi cuenta"', async () => {
    renderAt('/cuenta/seguridad');
    await screen.findByRole('heading', { level: 1, name: 'Seguridad de la cuenta' });
    const ids = Array.from(document.querySelectorAll('input')).map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(screen.getByRole('link', { name: 'Volver a Mi cuenta' }).getAttribute('href')).toBe('/cuenta');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/me'))).toBe(true));
  });
});
