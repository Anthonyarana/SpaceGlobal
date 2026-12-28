// R3 T431 y T436: horario semanal y bloqueos (FR-010, FR-012, FR-040). La hora es siempre la del lugar, aunque el
// navegador esté en otra zona.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { BlocksSection } from './blocks-section';
import { ScheduleSection } from './schedule-section';

const ME = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const ID = '0193f3a8-6b5e-7cc2-9a65-000000000030';

beforeAll(() => {
  // El navegador en otra zona: nada de lo que se ve o se envía debe moverse.
  vi.stubEnv('TZ', 'Asia/Tokyo');
});
afterAll(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string, extra: object = {}) =>
  json(status, { type: 'about:blank', title: 'x', status, code, correlationId: ME, ...extra });

const range = (day: number, start: string, hours: number) => ({ day, start, durationMinutes: hours * 60 });

function server(initial: { ranges?: object[]; blocks?: object[]; timeZone?: string } = {}) {
  const timeZone = initial.timeZone ?? 'America/Guayaquil';
  const state = {
    schedule: { timeZone, ranges: initial.ranges ?? [], version: initial.ranges ? 1 : 0 },
    blocks: [...(initial.blocks ?? [])] as Array<Record<string, unknown>>,
    fail: [] as Array<() => Response | Promise<Response>>,
    sent: [] as Array<{ method: string; path: string; body: Record<string, unknown> }>,
  };
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input as string, 'http://localhost').pathname.replace(`/api/reservations/resources/${ID}`, '');
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
      if (path === '/schedule') return Promise.resolve(json(200, state.schedule));
      if (path === '/blocks') return Promise.resolve(json(200, { timeZone, items: state.blocks }));
      return Promise.resolve(problem(404, 'NOT_FOUND'));
    }
    const body = (typeof init?.body === 'string' ? JSON.parse(init.body) : {}) as Record<string, unknown>;
    state.sent.push({ method, path, body });
    const failure = state.fail.shift();
    if (failure) return Promise.resolve().then(failure);
    if (method === 'PUT') {
      state.schedule = { timeZone, ranges: body.ranges as object[], version: state.schedule.version + 1 };
      return Promise.resolve(json(200, state.schedule));
    }
    if (method === 'POST') {
      const { unitIds, ...rest } = body as { unitIds: string[] };
      const saved = { ...rest, unitCount: unitIds.length };
      state.blocks.push(saved);
      return Promise.resolve(json(201, saved));
    }
    state.blocks = state.blocks.filter((b) => !path.endsWith(b.id as string));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  return state;
}

function show(element: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ME });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return client;
}
const schedule = (canEdit = true) => show(<ScheduleSection resourceId={ID} canEdit={canEdit} />);
const blocks = (canEdit = true) =>
  show(<BlocksSection companyId="c" resourceId={ID} hasUnits={false} canEdit={canEdit} />);

const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);
const write = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const text = (value: string | RegExp) => screen.findByText(value, undefined, { timeout: 5000 });
const alertText = (value: string) => waitFor(() => expect(screen.getByRole('alert').textContent).toContain(value));

describe('horario semanal', () => {
  it('sábado de 18:00 a 02:00: dice que termina el domingo y envía solo tramos y versión', async () => {
    const state = server({ timeZone: 'Pacific/Galapagos' });
    schedule();
    expect(await text(/Hora de Galápagos/)).toBeTruthy();
    press('Añadir tramo');
    write('Día (tramo 1)', '6');
    write('Desde (tramo 1)', '18:00');
    write('Hasta (tramo 1)', '02:00');
    expect(await text('Termina el domingo a las 02:00.')).toBeTruthy();
    press('Guardar horario');
    expect(await text('Horario guardado.')).toBeTruthy();
    expect(state.sent).toEqual([
      { method: 'PUT', path: '/schedule', body: { ranges: [range(6, '18:00', 8)], version: 0 } },
    ]);
  });

  it('la misma hora de inicio y fin son 24 horas, y «Abierto siempre» llena la semana', async () => {
    const state = server();
    schedule();
    await text(/Hora de Ecuador continental/);
    press('Añadir tramo');
    write('Día (tramo 1)', '7');
    write('Desde (tramo 1)', '10:00');
    write('Hasta (tramo 1)', '10:00');
    expect(await text('24 horas: termina el lunes a las 10:00.')).toBeTruthy();
    press('Abierto siempre');
    press('Guardar horario');
    await text('Horario guardado.');
    expect(state.sent[0]?.body.ranges).toEqual([1, 2, 3, 4, 5, 6, 7].map((day) => range(day, '00:00', 24)));
  });

  it('con un choque muestra lo actual, conserva lo escrito y el siguiente guardado va sobre la versión nueva', async () => {
    const state = server({ ranges: [range(1, '09:00', 2)] });
    schedule();
    await text(/Hora de Ecuador/);
    write('Desde (tramo 1)', '10:00');
    const current = { timeZone: 'America/Guayaquil', ranges: [range(3, '08:00', 4)], version: 5 };
    state.fail.push(() => {
      state.schedule = current;
      return problem(409, 'VERSION_CONFLICT', { current });
    });
    press('Guardar horario');
    await alertText('Alguien cambió el horario');
    expect(screen.getByRole('list', { name: 'Horario guardado ahora' }).textContent).toContain(
      'Miércoles, de 08:00 a 12:00',
    );
    expect(field('Desde (tramo 1)').value).toBe('10:00');
    press('Guardar horario');
    await text('Horario guardado.');
    expect(state.sent[1]?.body.version).toBe(5);
  });

  it('añadir otro tramo propone el día siguiente con las mismas horas', async () => {
    server({ ranges: [range(7, '08:00', 4)] });
    schedule();
    await text(/Hora de Ecuador/);
    press('Añadir tramo');
    expect(field('Día (tramo 2)').value).toBe('1');
    expect(field('Desde (tramo 2)').value).toBe('08:00');
    expect(field('Hasta (tramo 2)').value).toBe('12:00');
  });

  it('sin respuesta dice que no se sabe si se guardó', async () => {
    const state = server({ ranges: [range(1, '09:00', 2)] });
    schedule();
    await text(/Hora de Ecuador/);
    state.fail.push(() => Promise.reject(new TypeError('sin red')));
    press('Guardar horario');
    await alertText('No sabemos si se guardó');
  });

  it('dice por qué no se guarda cuando no cabe el mínimo de la oferta', async () => {
    const state = server({ ranges: [range(1, '09:00', 8)] });
    schedule();
    await text(/Hora de Ecuador/);
    press('Quitar el tramo 1');
    state.fail.push(() => problem(422, 'MINIMUM_DOES_NOT_FIT'));
    press('Guardar horario');
    await alertText('pausa la oferta');
  });

  it('quien no puede cambiar solo lo lee', async () => {
    server({ ranges: [range(6, '18:00', 8), range(7, '22:00', 4)] });
    schedule(false);
    expect(await text('Sábado, de 18:00 a 02:00 del domingo')).toBeTruthy();
    expect(screen.getByText('Domingo, de 22:00 a 02:00 del lunes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Guardar horario' })).toBeNull();
  });
});

describe('bloqueos', () => {
  const year = new Date().getFullYear() + 1;
  const fill = () => {
    write(/^Empieza el/, `${year}-03-06`);
    write(/^Hora de inicio/, '18:00');
    write(/^Termina el/, `${year}-03-07`);
    write(/^Hora de fin/, '02:00');
    write(/^Tipo/, 'MAINTENANCE');
  };

  it('bloquea por mantenimiento en hora del lugar', async () => {
    const state = server();
    blocks();
    await text('No hay bloqueos por venir.');
    fill();
    press('Bloquear');
    expect(await text('Periodo bloqueado.')).toBeTruthy();
    expect(state.sent[0]?.body).toMatchObject({
      from: `${year}-03-06T18:00`,
      to: `${year}-03-07T02:00`,
      type: 'MAINTENANCE',
      unitIds: [],
    });
    expect(await text(new RegExp(`6 mar.*${year}.*18:00.*7 mar.*02:00`))).toBeTruthy();
  });

  it('avisa si termina antes de empezar, sin enviar', async () => {
    const state = server();
    blocks();
    await text('No hay bloqueos por venir.');
    fill();
    write(/^Termina el/, `${year}-03-05`);
    press('Bloquear');
    await alertText('Termina antes de empezar');
    expect(state.sent).toEqual([]);
  });

  it('un año mal escrito no se envía', async () => {
    const state = server();
    blocks();
    await text('No hay bloqueos por venir.');
    fill();
    write(/^Empieza el/, '0202-03-06');
    write(/^Termina el/, '0202-03-07');
    press('Bloquear');
    await alertText('Revisa el año');
    expect(state.sent).toEqual([]);
  });

  it('si no hay respuesta al anular, no dice que se guardó', async () => {
    const state = server({
      blocks: [{ id: ME, from: `${year}-03-06T18:00`, to: `${year}-03-07T02:00`, type: 'OTHER', unitCount: 0 }],
    });
    blocks();
    fireEvent.click(await screen.findByRole('button', { name: /^Anular el bloqueo/ }));
    state.fail.push(() => Promise.reject(new TypeError('sin red')));
    press('Sí, anular');
    await alertText('No sabemos si se anuló');
  });

  it('sin respuesta, reintentar manda el mismo id y no duplica', async () => {
    const state = server();
    blocks();
    await text('No hay bloqueos por venir.');
    fill();
    state.fail.push(() => Promise.reject(new TypeError('sin red')));
    press('Bloquear');
    await alertText('No sabemos si se guardó');
    press('Bloquear');
    await text('Periodo bloqueado.');
    expect(state.sent[1]?.body.id).toBe(state.sent[0]?.body.id);
  });

  it('anular pide confirmación', async () => {
    const id = '0193f3a8-6b5e-7cc2-9a65-000000000040';
    const state = server({
      blocks: [{ id, from: `${year}-03-06T18:00`, to: `${year}-03-07T02:00`, type: 'OTHER', unitCount: 0 }],
    });
    blocks();
    fireEvent.click(await screen.findByRole('button', { name: /^Anular el bloqueo/ }));
    expect(state.sent).toEqual([]);
    press('Sí, anular');
    expect(await text('Bloqueo anulado.')).toBeTruthy();
    expect(state.sent[0]).toMatchObject({ method: 'DELETE', path: `/blocks/${id}` });
  });

  it('quien no puede cambiar ve la lista sin formulario', async () => {
    server({
      blocks: [{ id: ID, from: `${year}-03-06T18:00`, to: `${year}-03-07T02:00`, type: 'INTERNAL_USE', unitCount: 1 }],
    });
    blocks(false);
    expect(await text(/Uso interno/)).toBeTruthy();
    expect(screen.getByText(/1 unidad/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
