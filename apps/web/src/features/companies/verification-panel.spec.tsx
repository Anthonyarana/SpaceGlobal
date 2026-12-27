// R2 T180: panel de verificación (historia 5, escenarios 4 y 5).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { Verification } from '@spaceglobal/contracts';
import * as account from '@/features/account/api';
import * as api from './api';
import { VerificationPanel } from './verification-panel';

const base: Verification = { status: 'PENDING', explanation: 'VERIFICATION_PENDING' };

function show(result: Partial<ReturnType<typeof api.useVerification>>) {
  vi.spyOn(account, 'useMe').mockReturnValue({ data: { timeZone: 'Pacific/Galapagos' } } as ReturnType<
    typeof account.useMe
  >);
  vi.spyOn(api, 'useVerification').mockReturnValue(result as ReturnType<typeof api.useVerification>);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VerificationPanel companyId="1" />
    </QueryClientProvider>,
  );
}

describe('panel de verificación', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('muestra el estado, lo que permite y el historial a quien administra', () => {
    show({
      isPending: false,
      data: {
        ...base,
        history: [
          {
            status: 'PENDING',
            responsible: 'USER',
            responsibleName: 'Ana Pérez',
            reason: 'RUC_CORREGIDO',
            occurredAt: '2026-12-24T15:00:00.000Z',
          },
          {
            status: 'PENDING',
            responsible: 'SYSTEM',
            reason: 'COMPROBACIONES_AUTOMATICAS_SUPERADAS',
            occurredAt: '2026-12-23T15:00:00.000Z',
          },
        ],
      },
    });
    expect(screen.getByText('Pendiente de verificación')).toBeTruthy();
    expect(screen.getByText(/Podrás alquilar\. Para publicar/)).toBeTruthy();
    const entries = screen.getAllByRole('listitem');
    expect(entries).toHaveLength(2);
    expect(entries[0]?.textContent).toContain('RUC corregido');
    expect(entries[0]?.textContent).toContain('Ana Pérez');
    // 15:00 UTC son las 9:00 en Galápagos, la zona de la cuenta.
    expect(entries[0]?.textContent).toMatch(/9:00/);
    expect(entries[1]?.textContent).toContain('Comprobaciones automáticas superadas');
    expect(entries[1]?.textContent).toContain('El sistema');
  });

  it('muestra el motivo de una decisión como de SpaceGlobal', () => {
    show({
      isPending: false,
      data: {
        ...base,
        status: 'SUSPENDED',
        history: [
          {
            status: 'SUSPENDED',
            responsible: 'STAFF',
            reason: 'NEGOCIO_SUSPENDIDO',
            occurredAt: '2027-01-02T15:00:00.000Z',
            note: 'Dejó de cumplir las condiciones',
          },
        ],
      },
    });
    const entry = screen.getByRole('listitem').textContent;
    expect(entry).toContain('Motivo: Dejó de cumplir las condiciones');
    expect(entry).toContain('SpaceGlobal');
  });

  it('quien no administra ve el estado, sin historial', () => {
    show({ isPending: false, data: base });
    expect(screen.getByText('Pendiente de verificación')).toBeTruthy();
    expect(screen.queryByText('Historial')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('mientras carga lo anuncia, y si falla permite reintentar', () => {
    show({ isPending: true });
    expect(screen.getByRole('status').textContent).toContain('Cargando la verificación');
    cleanup();
    show({ isPending: false, data: undefined });
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });
});
