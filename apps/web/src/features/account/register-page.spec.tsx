// /registro: campos obligatorios marcados y textos legales que cambian mientras la persona llena el formulario.
// La API se sustituye por un servidor en memoria que publica una versión nueva de los términos a mitad del
// registro y responde como el real: 409 LEGAL_DOCUMENT_NOT_CURRENT si se envía una versión que ya no rige.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { RegisterPage } from './register-page';

const PRIVACY = {
  id: '7b0a3f43-34f1-4d6c-9a0e-2f9a3c1b5d01',
  type: 'PRIVACY',
  version: '0.1',
  locale: 'es',
  content: '# Aviso de privacidad\n\nTexto del aviso.',
  isDraft: true,
};
const TERMS_01 = {
  id: '1d7e9b2a-5c4f-4e3a-8b6d-0a1f2e3d4c01',
  type: 'TERMS',
  version: '0.1',
  locale: 'es',
  content: '# Términos\n\nTexto de la versión 0.1: espacios para eventos.',
  isDraft: true,
};
const TERMS_02 = {
  ...TERMS_01,
  id: '1d7e9b2a-5c4f-4e3a-8b6d-0a1f2e3d4c02',
  version: '0.2',
  content: '# Términos\n\nTexto de la versión 0.2: horarios ociosos.',
};
const PASSWORD = 'caballo correcto batería grapa';
const TERMS = 'Acepto los términos y condiciones';

const json = (status: number, body: unknown, type = 'application/json') =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } });

function fakeServer() {
  const state = { terms: TERMS_01, legalRequests: 0, posts: [] as Array<Record<string, unknown>> };
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.endsWith('/legal-documents')) {
      state.legalRequests += 1;
      return Promise.resolve(json(200, [state.terms, PRIVACY]));
    }
    if (url.endsWith('/accounts') && init?.method === 'POST') {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      state.posts.push(body);
      if (body['termsDocumentId'] !== state.terms.id) {
        return Promise.resolve(
          json(
            409,
            {
              type: 'about:blank',
              title: 'Los textos legales cambiaron; vuelve a leerlos',
              status: 409,
              code: 'LEGAL_DOCUMENT_NOT_CURRENT',
              correlationId: '0f4c7a3e-9d2b-4c1a-8e5f-6b7a8c9d0e1f',
            },
            'application/problem+json',
          ),
        );
      }
      return Promise.resolve(
        json(201, {
          id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
          fullName: body['fullName'],
          email: body['email'],
          emailConfirmed: false,
          phone: body['phone'],
          locale: 'es',
          timeZone: 'America/Guayaquil',
          location: { country: 'EC', division: null, city: null },
          countryRequired: false,
          roles: ['CLIENTE'],
          version: 1,
        }),
      );
    }
    return Promise.resolve(json(404, {}));
  });
  return { state, fetchMock };
}

function renderRegister() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/registro', element: <RegisterPage /> },
      { path: '/cuenta', element: <h1>Mi cuenta</h1> },
      { path: '/bienvenida', element: <h1>Bienvenida</h1> },
    ],
    { initialEntries: ['/registro'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });

let server: ReturnType<typeof fakeServer>;

beforeEach(() => {
  server = fakeServer();
  vi.stubGlobal('fetch', server.fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/registro', () => {
  it('marca visiblemente los campos obligatorios y los declara obligatorios', async () => {
    renderRegister();
    await screen.findByRole('button', { name: 'Crear cuenta' });

    expect(screen.getByText(/Los campos marcados con \* son obligatorios/)).toBeDefined();
    for (const name of [
      'Nombre completo',
      'Correo electrónico',
      /^Contraseña$/,
      'Declaro que tengo 18 años o más',
      'Acepto los términos y condiciones',
    ]) {
      const input = field(name);
      expect(input.required, String(name)).toBe(true);
      const label = document.querySelector(`label[for="${input.id}"]`);
      // El asterisco se ve junto a la etiqueta, fuera de ella para no cambiar el nombre accesible del campo, y no
      // se lee: el lector ya anuncia "obligatorio" por `required`.
      expect(label?.textContent).not.toContain('*');
      const mark = label?.parentElement?.querySelector('[data-required-mark]');
      expect(mark?.textContent, String(name)).toBe('*');
      expect(mark?.getAttribute('aria-hidden')).toBe('true');
    }

    const phone = field('Teléfono (opcional)');
    expect(phone.required).toBe(false);
    expect(document.querySelector(`label[for="${phone.id}"]`)?.parentElement?.querySelector('[data-required-mark]')).toBeNull();
  });

  it('no se puede aceptar sin llegar al final, y cerrar no acepta', async () => {
    // Un texto que no entra en la ventana: 1000 de alto, 300 a la vista.
    const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000);
    const visible = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    renderRegister();
    await screen.findByRole('button', { name: 'Crear cuenta' });
    fireEvent.click(field(TERMS));
    expect(field(TERMS).checked).toBe(false);
    // Los dos textos, en la misma ventana.
    expect(screen.getByRole('dialog').textContent).toContain('Texto de la versión 0.1');
    expect(screen.getByRole('dialog').textContent).toContain('Texto del aviso.');

    const accept = screen.getByRole('button', { name: 'He leído y estoy de acuerdo' });
    expect(accept.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(accept);
    expect(screen.getByRole('dialog')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(field(TERMS).checked).toBe(false);

    fireEvent.click(field(TERMS));
    const text = screen.getByRole('group', { name: 'Términos y condiciones' });
    text.scrollTop = 690;
    fireEvent.scroll(text);
    fireEvent.click(screen.getByRole('button', { name: 'He leído y estoy de acuerdo' }));
    await waitFor(() => expect(field(TERMS).checked).toBe(true));
    height.mockRestore();
    visible.mockRestore();
  });

  it('si cambia la versión de los términos, los vuelve a cargar, pide aceptarlos y termina el registro sin recargar', async () => {
    const router = renderRegister();
    await screen.findByRole('button', { name: 'Crear cuenta' });
    // Los textos no están en la página: se ven al marcar la aceptación.
    expect(screen.queryByText(/versión 0\.1/)).toBeNull();

    type('Nombre completo', 'Ana Pérez');
    type('Correo electrónico', 'ana.cambio@ejemplo.com');
    type('Teléfono (opcional)', '+593991234567');
    fireEvent.click(screen.getByRole('combobox', { name: /País/ }));
    fireEvent.click(await screen.findByRole('option', { name: 'Ecuador' }));
    type(/^Contraseña$/, PASSWORD);
    fireEvent.click(field('Declaro que tengo 18 años o más'));
    fireEvent.click(field(TERMS));
    expect(screen.getByText(/versión 0\.1/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'He leído y estoy de acuerdo' }));
    await waitFor(() => expect(field(TERMS).checked).toBe(true));

    // Se publica la versión 0.2 mientras la persona llenaba el formulario.
    server.state.terms = TERMS_02;
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Los textos legales se actualizaron');
    // Desmarca la aceptación de los términos y conserva lo escrito, salvo la contraseña.
    await waitFor(() => expect(field(TERMS).checked).toBe(false));
    await waitFor(() => expect(server.state.legalRequests).toBe(2));
    expect(field('Declaro que tengo 18 años o más').checked).toBe(true);
    expect(field('Nombre completo').value).toBe('Ana Pérez');
    expect(field('Correo electrónico').value).toBe('ana.cambio@ejemplo.com');
    expect(field('Teléfono (opcional)').value).toBe('+593991234567');
    expect(field(/^Contraseña$/).value).toBe('');

    // Acepta la versión nueva y termina el registro sin recargar la página.
    type(/^Contraseña$/, PASSWORD);
    fireEvent.click(field(TERMS));
    // Muestra la versión nueva, no la que había aceptado.
    await screen.findByText(/versión 0\.2/);
    expect(screen.queryByText(/versión 0\.1/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'He leído y estoy de acuerdo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/bienvenida'));
    expect(server.state.posts.map((p) => p['termsDocumentId'])).toEqual([TERMS_01.id, TERMS_02.id]);
    expect(server.state.posts[1]).toMatchObject({ fullName: 'Ana Pérez', email: 'ana.cambio@ejemplo.com', isAdult: true });
  });
});
