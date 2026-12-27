// R3 T407: el personal ve el nombre público y los anteriores, con fecha (FR-035).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { StaffPublicName } from './staff-public-name';

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const show = (status: number, body: object) => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StaffPublicName companyId={ID} />
    </QueryClientProvider>,
  );
};

describe('nombre público en el panel', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('muestra el vigente y los anteriores', async () => {
    show(200, {
      publicName: 'Salones del Puerto',
      history: [
        { publicName: 'Salones del Puerto', since: '2027-01-03T12:00:00.000Z' },
        { publicName: 'Salones del Río', since: '2027-01-02T12:00:00.000Z' },
      ],
    });
    const items = await screen.findAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Salones del Puerto'),
      expect.stringContaining('Salones del Río'),
    ]);
    expect(items[0]?.textContent).toContain('Actual');
    expect(items[1]?.textContent).toMatch(/2027/);
  });

  it('sin nombre lo dice', async () => {
    show(200, { publicName: null, history: [] });
    expect(await screen.findByText('Este negocio todavía no tiene nombre público.')).toBeTruthy();
  });

  it('si no se puede consultar, avisa', async () => {
    show(503, {});
    expect(await screen.findByText('No se pudo cargar el nombre público.')).toBeTruthy();
  });
});
