// R2B T342: /interno/historial (spec 003, US5; FR-026 a FR-028). Todo es inventado.
import { ACTIVITY_PAGE_SIZE, BLOCK_REASONS, IDENTITY_ACTIONS, ORGANIZATION_ACTIONS } from '@spaceglobal/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { routes } from '@/app';
import staff from '@/locales/es/staff.json';
import { isDay, startOfDay } from './history-dates';

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const me = {
  id: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  fullName: 'Auditora de Prueba',
  email: 'auditora@ejemplo.com',
  emailConfirmed: false,
  phone: null,
  locale: 'es-EC',
  timeZone: 'America/Guayaquil',
  roles: ['ADMIN_GENERAL'],
  version: 1,
  location: null,
  countryRequired: false,
  accountType: 'INTERNAL',
  permissions: ['HISTORIAL_VER'],
};
const PERSON = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5f';
const entry = (id: string, action: string, over: object = {}) => ({
  id,
  occurredAt: '2026-12-20T15:00:00.000Z',
  person: 'Persona Inventada',
  action,
  reason: null,
  subject: null,
  role: null,
  added: [],
  removed: [],
  ...over,
});

let asked: string[] = [];
function server(status = 200) {
  asked = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = input as string;
    if (url.endsWith('/me')) return Promise.resolve(json(200, me));
    if (url.includes('-activity?')) {
      asked.push(url);
      if (status !== 200) return Promise.resolve(json(status, { type: 'about:blank', title: 'x', status, code: 'NOT_FOUND', correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d60' }));
      const accounts = url.startsWith('/api/identity/staff-activity');
      return Promise.resolve(
        json(200, {
          items: accounts
            ? [
                entry('1', 'ROL_CAMBIADO', { role: 'Agente', added: ['NEGOCIOS_DECIDIR'] }),
                entry('2', 'CLIENTE_BLOQUEADO', { reason: 'SOSPECHA_DE_FRAUDE', subject: 'Cliente Inventado' }),
                entry('3', 'TEXTO_LEGAL_PUBLICADO', { reason: 'TERMINOS_0_4' }),
                entry('4', 'ALGO_NUEVO_SIN_TEXTO', { person: null, reason: 'MOTIVO_NUEVO_SIN_TEXTO' }),
              ]
            : [entry('5', 'DOCUMENTO_CONSULTADO', { reason: 'CEDULA', subject: 'Negocio Inventado' })],
          total: accounts ? ACTIVITY_PAGE_SIZE + 1 : 1,
          page: 1,
          people: [{ id: PERSON, name: 'Persona Inventada' }],
        }),
      );
    }
    return Promise.resolve(json(404, {}));
  });
}

function show(entryPath = '/interno/historial') {
  const router = createMemoryRouter(routes, { initialEntries: [entryPath] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('textos del historial', () => {
  // FR-027: agregar un tipo de acción sin su texto hace fallar esta prueba.
  it('cada acción de los dos servicios tiene su texto en español', () => {
    const texts: Record<string, string> = staff.history.action;
    const missing = [...IDENTITY_ACTIONS, ...ORGANIZATION_ACTIONS].filter((code) => !texts[code]);
    expect(missing).toEqual([]);
    expect(Object.values(texts).filter((text) => /[A-Z]_[A-Z]/.test(text))).toEqual([]);
  });

  it('cada motivo de bloqueo tiene su texto', () => {
    const texts: Record<string, string> = staff.history.reason;
    expect(BLOCK_REASONS.filter((code) => !texts[code])).toEqual([]);
  });

  it('una fecha a medias, imposible o fuera de rango no es un día', () => {
    expect(['2026-12-26', '2028-02-29'].filter(isDay)).toHaveLength(2);
    expect(['', '0002-12-26', '2026-02-30', '2026-13-01', '9999-12-31', 'ayer'].filter(isDay)).toEqual([]);
  });

  it('un día empieza a la medianoche de la zona de quien mira, también con cambio de hora', () => {
    expect(startOfDay('2026-12-20', 'America/Guayaquil')).toBe('2026-12-20T05:00:00.000Z');
    expect(startOfDay('2026-12-20', 'America/Guayaquil', 1)).toBe('2026-12-21T05:00:00.000Z');
    expect(startOfDay('2026-03-29', 'Europe/Madrid')).toBe('2026-03-28T23:00:00.000Z');
    expect(startOfDay('2026-03-30', 'Europe/Madrid')).toBe('2026-03-29T22:00:00.000Z');
  });
});

describe('/interno/historial', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('muestra nombres y acciones en español, sin ningún código', async () => {
    server();
    show();
    await screen.findByRole('heading', { name: 'Cambió un rol' });
    expect(screen.getByRole('heading', { name: 'Bloqueó una cuenta de cliente' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Otra acción' })).toBeTruthy();
    const page = document.body.textContent ?? '';
    for (const text of ['Sospecha de fraude o suplantación', 'Cliente Inventado', 'Términos, versión 0.4', 'Aprobar, rechazar', 'Desde el servidor']) {
      expect(page).toContain(text);
    }
    expect(page).not.toMatch(/[A-ZÁ]{3,}_[A-Z]/);
    expect(screen.getByRole('link', { name: 'Cuentas' }).getAttribute('aria-current')).toBe('page');
  });

  it('cada pestaña pide su historial y los filtros van al servidor', async () => {
    server();
    const router = show('/interno/historial?pagina=2');
    await screen.findByRole('heading', { name: 'Cambió un rol' });
    expect(asked).toEqual(['/api/identity/staff-activity?page=2']);
    fireEvent.click(screen.getByRole('link', { name: 'Negocios' }));
    await screen.findByRole('heading', { name: 'Abrió un documento' });
    expect(asked.at(-1)).toBe('/api/organizations/reviews-activity?page=1');
    expect(screen.getByText('Cédula')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: PERSON } });
    fireEvent.change(screen.getByLabelText('Acción'), { target: { value: 'DOCUMENTO_CONSULTADO' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-20' } });
    await waitFor(() => {
      const last = new URL(asked.at(-1)!, 'http://x').searchParams;
      expect(last.get('person')).toBe(PERSON);
      expect(last.get('action')).toBe('DOCUMENTO_CONSULTADO');
      expect(last.get('from')).toBe('2026-12-20T05:00:00.000Z');
      expect(last.get('to')).toBe('2026-12-21T05:00:00.000Z');
    });
    expect(router.state.location.search).toContain('pestana=negocios');
  });

  it('escribir el año cifra por cifra no consulta hasta tener la fecha completa', async () => {
    server();
    const router = show();
    await screen.findByRole('heading', { name: 'Cambió un rol' });
    const field = screen.getByLabelText<HTMLInputElement>('Desde');
    for (const value of ['0002-12-26', '0020-12-26', '0202-12-26']) {
      fireEvent.change(field, { target: { value } });
      expect(field.value).toBe(value);
    }
    expect(asked).toHaveLength(1);
    fireEvent.change(field, { target: { value: '2026-12-26' } });
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]).toContain('from=2026-12-26T05');
    expect(router.state.location.search).toBe('?desde=2026-12-26');
    fireEvent.change(field, { target: { value: '' } });
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('sin permiso la página no existe', async () => {
    server(404);
    show();
    expect(await screen.findByRole('heading', { name: /no encontrada/i })).toBeTruthy();
  });
});
