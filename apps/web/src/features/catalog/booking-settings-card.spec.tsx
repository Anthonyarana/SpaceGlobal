// R4 T513 (FR-022, FR-023): las reglas para reservar, en el negocio.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { BookingSettingsCard } from './booking-settings-card';

const ID = '0193f3a8-6b5e-7cc2-9a65-000000000001';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function show(canManage = true, conflict = false, downAfterConflict = false) {
  const sent: unknown[] = [];
  let current = { noticeHours: 24, gapMinutes: 0, version: 0 };
  vi.stubGlobal('fetch', (_: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') {
      return Promise.resolve(downAfterConflict && sent.length > 0 ? json(503, {}) : json(200, current));
    }
    const body = JSON.parse(init.body as string) as typeof current;
    sent.push(body);
    if (conflict && sent.length === 1) {
      current = { noticeHours: 48, gapMinutes: 60, version: 3 };
      return Promise.resolve(
        json(409, { type: 'about:blank', title: 'x', status: 409, code: 'VERSION_CONFLICT', correlationId: ID }),
      );
    }
    current = { ...body, version: body.version + 1 };
    return Promise.resolve(json(200, current));
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ID });
  render(
    <QueryClientProvider client={client}>
      <BookingSettingsCard companyId={ID} canManage={canManage} verified />
    </QueryClientProvider>,
  );
  return Object.assign(sent, {
    refetch: () => client.refetchQueries(),
    change: (next: typeof current) => {
      current = next;
    },
  });
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar reglas' }));

describe('reglas para reservar', () => {
  it('rechaza una anticipación fuera de 2 a 168 y guarda lo válido', async () => {
    const sent = show();
    const notice = await screen.findByLabelText<HTMLInputElement>(/^Anticipación mínima/);
    fireEvent.change(notice, { target: { value: '1' } });
    save();
    expect(await screen.findByText('Escribe un número entero de 2 a 168.')).toBeTruthy();
    expect([...sent]).toEqual([]);
    fireEvent.change(notice, { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Tiempo libre entre reservas'), { target: { value: '30' } });
    save();
    expect(await screen.findByText('Se guardaron las reglas.')).toBeTruthy();
    expect([...sent]).toEqual([{ noticeHours: 4, gapMinutes: 30, version: 0 }]);
  });

  it('con un choque dice cómo están, conserva lo escrito y guarda sobre la versión nueva', async () => {
    const sent = show(true, true);
    const notice = await screen.findByLabelText<HTMLInputElement>(/^Anticipación mínima/);
    fireEvent.change(notice, { target: { value: '5' } });
    save();
    expect(await screen.findByText(/anticipación 48 horas; tiempo libre: 60 minutos/)).toBeTruthy();
    expect(notice.value).toBe('5');
    expect(document.activeElement?.contains(screen.getByRole('alert'))).toBe(true);
    save();
    expect(await screen.findByText('Se guardaron las reglas.')).toBeTruthy();
    expect(sent.at(-1)).toEqual({ noticeHours: 5, gapMinutes: 0, version: 3 });
  });

  it('si con el choque no se pueden pedir las de ahora, no enseña las viejas como si fueran las actuales', async () => {
    show(true, true, true);
    fireEvent.change(await screen.findByLabelText(/^Anticipación mínima/), { target: { value: '5' } });
    save();
    expect(await screen.findByText(/No se pudo completar ahora/)).toBeTruthy();
    expect(screen.queryByText(/Así están guardadas ahora/)).toBeNull();
  });

  it('guarda sobre la versión que se abrió, aunque los datos se hayan vuelto a pedir', async () => {
    const sent = show();
    const notice = await screen.findByLabelText<HTMLInputElement>(/^Anticipación mínima/);
    sent.change({ noticeHours: 72, gapMinutes: 0, version: 4 });
    await sent.refetch();
    fireEvent.change(notice, { target: { value: '5' } });
    save();
    expect(await screen.findByText('Se guardaron las reglas.')).toBeTruthy();
    expect(sent[0]).toMatchObject({ version: 0 });
  });

  it('un miembro solo las lee', async () => {
    show(false);
    expect(await screen.findByText(/anticipación 24 horas; tiempo libre: Sin tiempo libre/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
