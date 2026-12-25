// R2 T168: registrar un negocio desde la pantalla (FR-011, FR-012, FR-036; historia 2, escenarios 4, 5, 8 y 13).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../i18n';
import { CompanyForm } from './company-form';
import type { CompanyFormProps } from './company-form';
import type { Company } from '@spaceglobal/contracts';
import { ApiError } from '@/features/account/api';

afterEach(cleanup);

const EXISTING = {
  id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
  legalName: 'Eventos de Prueba',
  myRole: 'ADMINISTRATOR',
  verificationStatus: 'PENDING',
  taxpayerType: 'PRIVATE_COMPANY',
  taxId: '1790000000001',
  location: { country: 'EC', division: '17', city: '1701' },
  address: 'Calle Inventada 123',
  version: 1,
} as const;

function renderForm(props: Partial<CompanyFormProps>) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <CompanyForm labelledBy="t" submitLabel="Enviar" onCancel={() => undefined} onSubmit={vi.fn()} {...props} />
      ),
    },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const send = () => fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
const fail = (status: number, code: string, retry: number | null = null) =>
  vi.fn(() =>
    Promise.reject(
      new ApiError(status, { type: 'about:blank', title: code, status, code, correlationId: EXISTING.id }, retry),
    ),
  );

describe('formulario de negocio', () => {
  it('muestra junto a cada campo lo que falta y no envía', async () => {
    const onSubmit = vi.fn();
    renderForm({ onSubmit, country: 'EC' });
    send();
    expect(await screen.findByText(/Escribe el nombre del negocio/)).toBeTruthy();
    for (const text of ['Elige el tipo de contribuyente.', 'Escribe el RUC.', 'Elige una ciudad de la lista.']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByLabelText('RUC')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('explica por qué no vale el RUC', async () => {
    renderForm({ company: { ...EXISTING, taxId: '1790000000002' } });
    send();
    expect(await screen.findByText('El RUC debe terminar en 001.')).toBeTruthy();
  });

  it('al corregir entrega solo lo que cambió', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    renderForm({ company: { ...EXISTING }, onSubmit });
    fireEvent.change(screen.getByLabelText('Dirección'), { target: { value: 'Otra calle 45' } });
    send();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith(expect.anything(), { address: 'Otra calle 45' });
  });

  it('avisa del largo del RUC aunque falten otros campos', async () => {
    renderForm({ country: 'EC' });
    fireEvent.change(screen.getByLabelText('RUC'), { target: { value: '123' } });
    send();
    expect(await screen.findByText('El RUC tiene 13 dígitos.')).toBeTruthy();
    expect(screen.getByText('Elige el tipo de contribuyente.')).toBeTruthy();
  });

  it('si el negocio cambió en otra ventana, muestra lo actual y conserva lo escrito', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    const form = (company: Company) => (
      <CompanyForm labelledBy="t" submitLabel="Enviar" onCancel={() => undefined} onSubmit={onSubmit} company={company} />
    );
    const { rerender } = render(form({ ...EXISTING }));
    fireEvent.change(screen.getByLabelText('Nombre o razón social del negocio'), { target: { value: 'Escrito aquí' } });
    rerender(form({ ...EXISTING, legalName: 'Escrito allá', address: 'Calle de la otra ventana 9', version: 2 }));
    await vi.waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('Dirección').value).toBe('Calle de la otra ventana 9'),
    );
    expect(screen.getByLabelText<HTMLInputElement>('Nombre o razón social del negocio').value).toBe('Escrito aquí');
    send();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.anything(), { legalName: 'Escrito aquí' }));
  });

  it.each([
    [409, 'TAX_ID_ALREADY_REGISTERED', null, /Pide una invitación/],
    [429, 'TOO_MANY_REQUESTS', 7200, /volver a intentar en 2 horas/],
  ])('con %i explica qué hacer', async (status, code, retry, text) => {
    renderForm({ company: { ...EXISTING }, onSubmit: fail(status, code, retry) });
    send();
    expect((await screen.findByRole('alert')).textContent).toMatch(text);
  });
});
