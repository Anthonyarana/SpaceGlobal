// R2B T330: documentos de un negocio en pantalla (historia 3; spec 003, FR-017, FR-019, FR-021).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import type { CompanyDocuments } from '@spaceglobal/contracts';
import { VerificationPage } from './verification-page';

const NOTICE = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-000000000002';
const COMPANY = '00000000-0000-4000-8000-000000000003';

const documents = (changes: Partial<CompanyDocuments> = {}): CompanyDocuments => ({
  status: 'PENDING',
  version: 3,
  canSubmit: false,
  documents: [
    { type: 'RUC', canUpload: true },
    { type: 'NATIONAL_ID', canUpload: true },
  ],
  ...changes,
});

interface Server {
  role?: 'ADMINISTRATOR' | 'MEMBER';
  documents?: CompanyDocuments;
  noticeSeen?: boolean;
  submit?: () => Response;
  upload?: () => Response;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const problem = (status: number, code: string) =>
  json({ type: '/problems/x', title: 'x', status, code, correlationId: NOTICE }, status);

function serve(server: Server) {
  const calls: Array<{ method: string; url: string; init?: RequestInit }> = [];
  let seen = server.noticeSeen ?? true;
  const current = server.documents ?? documents();
  const answer = (url: string, init?: RequestInit): Response => {
    const method = init?.method ?? 'GET';
    calls.push({ method, url, ...(init ? { init } : {}) });
    if (url === '/api/identity/me') {
      return json({
        id: USER,
        fullName: 'Ana Pérez',
        email: 'ana@example.com',
        emailConfirmed: false,
        roles: ['CLIENTE'],
        phone: null,
        locale: 'es-EC',
        timeZone: 'America/Guayaquil',
        version: 1,
        location: { country: 'EC', division: null, city: null },
        countryRequired: false,
        accountType: 'CUSTOMER',
        permissions: [],
      });
    }
    if (url === '/api/identity/legal-documents') {
      return json([{ id: NOTICE, type: 'PRIVACY', version: '0.3', locale: 'es', content: '# Aviso\n\nTexto.', isDraft: true }]);
    }
    if (url === '/api/identity/me/consents') {
      return json(
        seen
          ? [{ type: 'PRIVACY', action: 'INFORMED', documentId: NOTICE, documentVersion: '0.3', occurredAt: '2026-12-26T12:00:00Z' }]
          : [],
      );
    }
    if (url === '/api/identity/me/privacy-notice') {
      seen = true;
      return new Response(null, { status: 204 });
    }
    if (url === `/api/organizations/companies/${COMPANY}`) {
      return json({
        id: COMPANY,
        legalName: 'Eventos de Prueba',
        myRole: server.role ?? 'ADMINISTRATOR',
        verificationStatus: current.status,
        taxpayerType: 'NATURAL_PERSON',
        taxId: '1710000000001',
        location: { country: 'EC', division: '17', city: '1701' },
        address: 'Calle Inventada 1',
        version: 1,
      });
    }
    if (url.endsWith('/verification')) return json({ status: current.status, explanation: 'x' });
    if (url.endsWith('/verification/submit')) return server.submit?.() ?? json(current);
    if (url.endsWith('/documents')) return json(current);
    if (method === 'PUT') return server.upload?.() ?? problem(400, 'DOCUMENT_DAMAGED');
    return problem(404, 'NOT_FOUND');
  };
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => Promise.resolve(answer(url, init)));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/negocios/${COMPANY}/verificacion`]}>
        <Routes>
          <Route path="/negocios/:companyId/verificacion" element={<VerificationPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}

const file = (size = 10) => new File([new Uint8Array(size)], 'cedula.pdf', { type: 'application/pdf' });

describe('pantalla de verificación', () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('pide ver el aviso antes de dejar subir, y deja constancia', async () => {
    const calls = serve({ noticeSeen: false });
    const button = await screen.findByRole('button', { name: 'He leído el aviso' });
    expect(screen.queryByRole('button', { name: /^Subir/ })).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: /^Subir.*Cédula/ })).toBeTruthy();
    const post = calls.find((c) => c.url === '/api/identity/me/privacy-notice');
    expect(JSON.parse(post?.init?.body as string)).toEqual({ privacyDocumentId: NOTICE });
  });

  it('sube el archivo como cuerpo binario y explica por qué se rechazó', async () => {
    const calls = serve({});
    fireEvent.change(await screen.findByLabelText('Archivo para Cédula'), { target: { files: [file()] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('está dañado'));
    const put = calls.find((c) => c.method === 'PUT');
    expect(put?.url).toBe(`/api/organizations/companies/${COMPANY}/documents/NATIONAL_ID`);
    expect(put?.init?.headers).toMatchObject({ 'Content-Type': 'application/octet-stream' });
    expect(put?.init?.body).toBeInstanceOf(File);
  });

  it('si Nginx ya atiende demasiadas subidas, pide esperar', async () => {
    serve({ upload: () => new Response('<html>503</html>', { status: 503 }) });
    fireEvent.change(await screen.findByLabelText('Archivo para Cédula'), { target: { files: [file()] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Espera unos segundos'));
  });

  it('no envía un archivo de más de 5 MB', async () => {
    const calls = serve({});
    fireEvent.change(await screen.findByLabelText('Archivo para Cédula'), {
      target: { files: [file(5 * 1024 * 1024 + 1)] },
    });
    expect((await screen.findByRole('alert')).textContent).toContain('pasa de 5 MB');
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('muestra la observación y deja cambiar solo ese documento', async () => {
    const uploadedAt = '2026-12-26T12:00:00Z';
    serve({
      documents: documents({
        status: 'OBSERVED',
        documents: [
          {
            type: 'RUC',
            canUpload: true,
            file: { format: 'PNG', size: 2048, uploadedAt, state: 'OBSERVED', observation: 'La foto está borrosa' },
          },
          { type: 'NATIONAL_ID', canUpload: false, file: { format: 'PDF', size: 2048, uploadedAt, state: 'SENT' } },
        ],
      }),
    });
    const ruc = await screen.findByRole('listitem', { name: 'Certificado del RUC' });
    expect(ruc.textContent).toContain('La foto está borrosa');
    expect(await within(ruc).findByRole('button', { name: /^Reemplazar/ })).toBeTruthy();
    fireEvent.click(within(ruc).getByRole('button', { name: /^Ver/ }));
    expect(within(ruc).getByRole('img').getAttribute('src')).toContain('/documents/RUC?v=');
    const id = screen.getByRole('listitem', { name: 'Cédula' });
    expect(within(id).queryByRole('button', { name: /^Reemplazar/ })).toBeNull();
    expect(within(id).getByRole('link', { name: /^Descargar/ })).toBeTruthy();
  });

  it('si los documentos cambiaron al enviar, lo dice', async () => {
    const calls = serve({
      documents: documents({ canSubmit: true }),
      submit: () => problem(409, 'VERSION_CONFLICT'),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar a revisión' }));
    expect((await screen.findByRole('alert')).textContent).toContain('cambiaron mientras los veías');
    expect(JSON.parse(calls.find((c) => c.url.endsWith('/submit'))?.init?.body as string)).toEqual({ version: 3 });
  });

  it('un miembro ve el estado y no pide documentos', async () => {
    const calls = serve({ role: 'MEMBER' });
    expect(await screen.findByText('Los documentos solo los ve quien administra el negocio.')).toBeTruthy();
    expect(await screen.findByText('Pendiente de verificación')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Documentos' })).toBeNull();
    expect(calls.some((c) => c.url.includes('/documents'))).toBe(false);
  });
});
