// R4 T530 (FR-030, FR-031, FR-040): «Mis reservas» y el detalle: las horas son las del lugar, lo que falta no se anuncia
// cada segundo, lo vencido se lee «Vencida» y lo ajeno no se encuentra.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { BookingPage } from './booking-page';
import { BookingsPage } from './bookings-page';

const ID = '0193f3a8-6b5e-7cc2-9a65-000000000001';
const OTHER = '0193f3a8-6b5e-7cc2-9a65-000000000002';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** En Galápagos (UTC−6): 2027-03-01, de 09:00 a 11:00. */
const booking = (extra: object = {}) => ({
  id: ID,
  offerId: OTHER,
  status: 'HELD',
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  expiresInSeconds: 900,
  gapMinutes: 0,
  title: 'Sala Tortuga',
  from: '2027-03-01T15:00:00.000Z',
  to: '2027-03-01T17:00:00.000Z',
  timeZone: 'Pacific/Galapagos',
  quantity: 1,
  total: '20.00',
  currency: 'USD',
  breakdown: [{ hours: 2, discountPercent: 0, amount: '20.00' }],
  cancellation: 'FLEXIBLE',
  ...extra,
});
const expired = { status: 'EXPIRED', expiresAt: undefined, expiresInSeconds: undefined, gapMinutes: undefined };

type Sent = { attemptId: string; acceptedRules: boolean; simulate: string };

type Answer = { status?: number; body: object };

/** La de la última pantalla mostrada. */
let client: QueryClient;

function show(path: string, respond: (url: URL, sent?: Sent) => Answer | Promise<Answer>) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input as string, 'http://localhost');
    asked.push(url);
    const sent = init?.method === 'POST' ? (JSON.parse(init.body as string) as Sent) : undefined;
    const { status = 200, body } = await respond(url, sent);
    return new Response(JSON.stringify(body), { status });
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], { id: ID, accountType: 'CUSTOMER' });
  client.setQueryDefaults(['identity', 'me'], { staleTime: Infinity });
  const router = createMemoryRouter(
    [
      { path: '/cuenta/reservas', element: <BookingsPage /> },
      { path: '/cuenta/reservas/:bookingId', element: <BookingPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return asked;
}

const notLive = (element: Element) =>
  expect(element.closest('[aria-live], [role="status"], [role="alert"], [role="timer"]')).toBeNull();

describe('«Mis reservas»', () => {
  it('lo guardado sale con la hora del lugar y lo que falta, sin anunciarse', async () => {
    show('/cuenta/reservas', () => ({ body: { items: [booking()] } }));
    expect((await screen.findByRole('link', { name: 'Sala Tortuga' })).getAttribute('href')).toBe(`/cuenta/reservas/${ID}`);
    expect(screen.getByText('De 09:00 a 11:00')).toBeTruthy();
    expect(screen.getByText('Guardada')).toBeTruthy();
    notLive(screen.getByText('15:00'));
  });

  it('al acabarse el tiempo se lee «Vencida» sin recargar', async () => {
    show('/cuenta/reservas', () => ({ body: { items: [booking({ expiresInSeconds: 1 })] } }));
    await screen.findByText('Guardada');
    await waitFor(() => expect(screen.getByText('Vencida')).toBeTruthy(), { timeout: 3000 });
    expect(screen.queryByText(/Te quedan/)).toBeNull();
  });

  it('las pasadas y «Ver más» siguen desde el cursor', async () => {
    const asked = show('/cuenta/reservas', (url) => {
      if (url.searchParams.get('when') === 'upcoming') return { body: { items: [] } };
      return url.searchParams.has('cursor')
        ? { body: { items: [booking({ ...expired, id: OTHER, title: 'Sala Iguana' })] } }
        : { body: { items: [booking(expired)], nextCursor: 'sigue' } };
    });
    await screen.findByText('Todavía no hay reservas');
    expect(screen.getByRole('link', { name: 'Buscar un espacio' }).getAttribute('href')).toBe('/');
    fireEvent.click(screen.getByRole('button', { name: 'Pasadas', pressed: false }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ver más' }));
    const next = await screen.findByRole('link', { name: 'Sala Iguana' });
    expect(document.activeElement).toBe(next);
    expect(screen.getByRole('link', { name: 'Sala Tortuga' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver más' })).toBeNull();
    expect(asked.at(-1)!.searchParams.get('cursor')).toBe('sigue');
  });
});

describe('el detalle de una reserva', () => {
  const history = [{ status: 'HELD', at: '2027-02-20T18:00:00.000Z', by: 'PERSON' }];

  it('guardada: el foco va al aviso, el tiempo no se anuncia y el historial usa la hora del lugar', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({ body: { ...booking(), history } }));
    const kept = await screen.findByText('Guardamos este horario para ti.');
    expect(document.activeElement).toBe(kept.parentElement);
    notLive(screen.getByText('15:00'));
    expect(screen.getByText('Hora de Galápagos.')).toBeTruthy();
    expect(screen.getByText(/20 de febrero de 2027, 12:00/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mis reservas' }).getAttribute('href')).toBe('/cuenta/reservas');
  });

  it('si se acaba mientras la mira, el foco pasa al aviso', async () => {
    let reads = 0;
    show(`/cuenta/reservas/${ID}`, () => ({
      body: reads++ ? { ...booking(expired), history } : { ...booking({ expiresInSeconds: 1 }), history },
    }));
    const title = await screen.findByText('Se acabaron los 15 minutos', {}, { timeout: 3000 });
    expect(document.activeElement).toBe(title.parentElement);
    expect(screen.getByText('Vencida', { selector: 'span.inline-flex, span' })).toBeTruthy();
  });

  it('la de otra persona no se encuentra', async () => {
    show(`/cuenta/reservas/${OTHER}`, () => ({
      status: 404,
      body: { type: '/problems/NOT_FOUND', title: 'No', status: 404, code: 'NOT_FOUND', correlationId: ID },
    }));
    await screen.findByRole('heading', { name: 'No encontramos esa reserva' });
  });
});

describe('pagar', () => {
  const history = [{ status: 'HELD', at: '2027-02-20T18:00:00.000Z', by: 'PERSON' }];
  const problem = (status: number, code: string) => ({
    status,
    body: { type: `/problems/${code}`, title: 'No', status, code, correlationId: ID },
  });
  const confirmed = { ...expired, status: 'CONFIRMED' };
  const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Leí las reglas del lugar y las acepto' });
  const accept = async () => {
    await screen.findByRole('heading', { name: 'Confirmar y pagar' });
    fireEvent.click(box());
  };
  const approve = () => fireEvent.click(screen.getByRole('button', { name: /^Pagar .*\(simulado\)$/ }));

  it('dice que es simulado, no pide datos de pago y la casilla empieza sin marcar: sin marcarla no se envía', async () => {
    const sent: Sent[] = [];
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) sent.push(body);
      return { body: { ...booking({ conditions: 'No fumar.' }), history } };
    });
    await screen.findByRole('heading', { name: 'Confirmar y pagar' });
    expect(screen.getByText(/El pago es simulado/)).toBeTruthy();
    expect(screen.getByText(/verá tu nombre y tu correo/)).toBeTruthy();
    expect(screen.getByText('No fumar.')).toBeTruthy();
    expect(document.querySelectorAll('input')).toHaveLength(1);
    expect(box().checked).toBe(false);
    approve();
    expect((await screen.findByRole('alert')).textContent).toContain('marca que leíste las reglas');
    expect(document.activeElement).toBe(box());
    expect(sent).toHaveLength(0);
  });

  it('aprobado: queda «Confirmada», con el foco en el aviso y sin panel ni reloj', async () => {
    const sent: Sent[] = [];
    let paid = false;
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) {
        sent.push(body);
        paid = true;
        return { body: booking(confirmed) };
      }
      return { body: { ...booking(paid ? confirmed : {}), history } };
    });
    await accept();
    approve();
    const title = await screen.findByText('Tu reserva está confirmada.');
    expect(document.activeElement).toBe(title.parentElement);
    expect(screen.getByText('Confirmada')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Confirmar y pagar' })).toBeNull();
    expect(screen.queryByText('Te quedan')).toBeNull();
    expect(sent).toEqual([{ attemptId: expect.any(String) as string, acceptedRules: true, simulate: 'APPROVE' }]);
  });

  it('rechazado: lo dice, sigue guardada y el siguiente intento lleva otro id', async () => {
    const sent: Sent[] = [];
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (!body) return { body: { ...booking(), history } };
      sent.push(body);
      return problem(402, 'PAYMENT_REJECTED');
    });
    await accept();
    fireEvent.click(screen.getByRole('button', { name: 'Simular un pago rechazado' }));
    await screen.findByText(/fue rechazado/);
    expect(screen.getAllByText('Guardada').length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Simular un pago rechazado' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.attemptId).not.toBe(sent[0]!.attemptId);
  });

  // R4 fase 10: 10 pagos rechazados y ese guardado no admite más.
  const exhausted = /Van 10 pagos simulados rechazados/;

  it('con el décimo rechazo lo explica, sin ofrecer pagar ni «intentar otra vez»', async () => {
    let sent = false;
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (!body) return { body: { ...booking(), history, ...(sent ? { paymentsExhausted: true } : {}) } };
      sent = true;
      return problem(409, 'PAYMENT_LIMIT');
    });
    await accept();
    fireEvent.click(screen.getByRole('button', { name: 'Simular un pago rechazado' }));
    const title = await screen.findByText(exhausted);
    expect(document.activeElement).toBe(title.parentElement);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Confirmar y pagar' })).toBeNull());
    expect(screen.queryByText(/puedes intentar otra vez/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver la oferta' })).toBeTruthy();
  });

  it('al volver otro día sigue explicándolo mientras está guardada, y vencida ya no', async () => {
    let reads = 0;
    show(`/cuenta/reservas/${ID}`, () => ({
      body: reads++
        ? { ...booking(expired), history }
        : { ...booking({ expiresInSeconds: 1 }), history, paymentsExhausted: true },
    }));
    await screen.findByText(exhausted);
    expect(screen.queryByRole('button', { name: /^Pagar / })).toBeNull();
    await screen.findByText('Se acabaron los 15 minutos', {}, { timeout: 3000 });
    expect(screen.queryByText(exhausted)).toBeNull();
  });

  it('si no se sabe, no dice que se pagó ni que falló; «Comprobar pago» trae la respuesta', async () => {
    let state: object = {};
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) {
        state = { paymentPending: true, expiresInSeconds: 0 };
        return problem(503, 'SERVICE_UNAVAILABLE');
      }
      return { body: { ...booking(state), history } };
    });
    await accept();
    approve();
    const title = await screen.findByText('Estamos comprobando tu pago.');
    expect(document.activeElement).toBe(title.parentElement);
    expect(screen.queryByText(/confirmada|rechazado|No se hizo|Vencida/i)).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Confirmar y pagar' })).toBeNull();
    state = confirmed;
    fireEvent.click(screen.getByRole('button', { name: 'Comprobar pago' }));
    await screen.findByText('Tu reserva está confirmada.');
  });

  it('si ni siquiera llegó la respuesta y sigue guardada sin pago, el reintento lleva un id nuevo', async () => {
    const sent: Sent[] = [];
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (!body) return { body: { ...booking(), history } };
      sent.push(body);
      return problem(503, 'SERVICE_UNAVAILABLE');
    });
    await accept();
    approve();
    await screen.findByText(/No se hizo el pago/);
    approve();
    await waitFor(() => expect(sent).toHaveLength(2));
  });

  it('sin conexión no se sabe cómo quedó: ofrece comprobar y repite el mismo intento', async () => {
    const sent: Sent[] = [];
    let cut = false;
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) {
        sent.push(body);
        cut = true;
      }
      return cut ? problem(503, 'SERVICE_UNAVAILABLE') : { body: { ...booking(), history } };
    });
    await accept();
    approve();
    await screen.findByText(/No pudimos saber cómo quedó/);
    expect(screen.getByRole('button', { name: 'Comprobar pago' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /^Pagar .*\(simulado\)$/ }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.attemptId).toBe(sent[0]!.attemptId);
  });

  it('si ya no se puede reservar, lo dice y explica la devolución', async () => {
    let gone = false;
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) {
        gone = true;
        return problem(409, 'NOT_BOOKABLE');
      }
      return { body: { ...booking(gone ? expired : {}), history } };
    });
    await accept();
    approve();
    await screen.findByText(/ya no se puede reservar/);
    expect(screen.getByText(/queda anotada su devolución/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Confirmar y pagar' })).toBeNull();
  });

  it('si el tiempo se acaba mientras se envía el pago, no dice que venció ni que no se cobró', async () => {
    let answer!: () => void;
    const arrived = new Promise<void>((resolve) => (answer = resolve));
    let paid = false;
    show(`/cuenta/reservas/${ID}`, async (_url, body) => {
      if (body) {
        await arrived;
        paid = true;
        return { body: booking(confirmed) };
      }
      return { body: { ...booking(paid ? confirmed : { expiresInSeconds: 2 }), history } };
    });
    await accept();
    approve();
    await screen.findByText('0:00', {}, { timeout: 4000 });
    expect(screen.queryByText(/Se acabaron|No se te cobró|Vencida/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Pagando' })).toBeTruthy();
    answer();
    await screen.findByText('Tu reserva está confirmada.');
  });

  it('rechazado y después vencida: ya no dice que sigue guardada', async () => {
    const until = Date.now() + 2000;
    show(`/cuenta/reservas/${ID}`, (_url, body) =>
      body
        ? problem(402, 'PAYMENT_REJECTED')
        : { body: { ...booking(Date.now() < until ? { expiresInSeconds: 2 } : expired), history } },
    );
    await accept();
    fireEvent.click(screen.getByRole('button', { name: 'Simular un pago rechazado' }));
    await screen.findByText(/fue rechazado/);
    await screen.findByText('Se acabaron los 15 minutos', {}, { timeout: 4000 });
    expect(screen.queryByText(/sigue guardado/)).toBeNull();
  });

  it('no se supo cómo quedó y al volver la conexión está confirmada: solo dice eso', async () => {
    let state: 'held' | 'cut' | 'paid' = 'held';
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) state = 'cut';
      if (state === 'cut') return problem(503, 'SERVICE_UNAVAILABLE');
      return { body: { ...booking(state === 'paid' ? confirmed : {}), history } };
    });
    await accept();
    approve();
    await screen.findByText(/No pudimos saber cómo quedó/);
    state = 'paid';
    // Lo que hace el navegador al recuperar la conexión.
    await act(() => client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'identity' }));
    await screen.findByText('Tu reserva está confirmada.');
    expect(screen.queryByText(/No pudimos saber/)).toBeNull();
  });

  it('en la lista, con el pago en curso no se lee «Vencida»', async () => {
    show('/cuenta/reservas', () => ({ body: { items: [booking({ paymentPending: true, expiresInSeconds: 0 })] } }));
    await screen.findByText('Estamos comprobando tu pago.');
    expect(screen.getByText('Guardada')).toBeTruthy();
  });
});

describe('la dirección y el historial de una confirmada o completada', () => {
  const history = [
    { status: 'HELD', at: '2027-02-20T18:00:00.000Z', by: 'PERSON' },
    { status: 'CONFIRMED', at: '2027-02-20T18:05:00.000Z', by: 'PERSON' },
    { status: 'REASSIGNED', at: '2027-02-21T18:00:00.000Z', by: 'BUSINESS' },
  ];
  const confirmed = { ...expired, status: 'CONFIRMED' };
  const STREET = 'Calle Inventada 123, Quito, Pichincha';

  it('muestra la dirección exacta y quién dio cada paso, con la hora del lugar', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({ body: { ...booking(confirmed), history, address: STREET } }));
    expect(await screen.findByRole('heading', { name: 'Dirección exacta' })).toBeTruthy();
    expect(screen.getByText(STREET)).toBeTruthy();
    const steps = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(steps).toEqual([
      'Guardada20 de febrero de 2027, 12:00 · Tú',
      'Confirmada20 de febrero de 2027, 12:05 · Tú',
      'Pasó a otra unidad por un cambio del negocio21 de febrero de 2027, 12:00 · El negocio',
    ]);
  });

  it('completada: lo dice el historial y sigue la dirección', async () => {
    const done = [...history, { status: 'COMPLETED', at: '2027-03-01T17:00:00.000Z', by: 'SYSTEM' }];
    show(`/cuenta/reservas/${ID}`, () => ({
      body: { ...booking({ ...expired, status: 'COMPLETED' }), history: done, address: STREET },
    }));
    expect(await screen.findByText(STREET)).toBeTruthy();
    expect(screen.getAllByRole('listitem').at(-1)!.textContent).toBe('Completada1 de marzo de 2027, 11:00 · Automático');
    expect(screen.queryByRole('heading', { name: 'Confirmar y pagar' })).toBeNull();
  });

  it('sin confirmar no hay apartado de dirección', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({ body: { ...booking(), history: history.slice(0, 1) } }));
    await screen.findByRole('heading', { name: 'Historial' });
    expect(screen.queryByRole('heading', { name: 'Dirección exacta' })).toBeNull();
  });

  it('si la dirección no se pudo cargar lo dice y deja reintentar, con el foco en su apartado', async () => {
    let reads = 0;
    show(`/cuenta/reservas/${ID}`, () => ({
      body: { ...booking(confirmed), history, ...(++reads > 2 ? { address: STREET } : { addressUnavailable: true }) },
    }));
    await screen.findByText(/No pudimos cargar la dirección/);
    const card = screen.getByRole('region', { name: 'Dirección exacta' });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(screen.getByRole('button', { name: 'Reintentando' })).toHaveProperty('disabled', true);
    // Sigue sin poderse: se vuelve a decir y se puede insistir.
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(STREET)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(card));
  });

  it('soltarla al elegir otro horario no se lee como vencida', async () => {
    const steps = [history[0], { status: 'EXPIRED', at: '2027-02-20T18:03:00.000Z', by: 'PERSON' }];
    show(`/cuenta/reservas/${ID}`, () => ({ body: { ...booking(expired), history: steps } }));
    await screen.findByText('Soltada al elegir otro horario');
  });
});

// R4 fase 7 (FR-031): las reservas hechas a nombre de un negocio.
describe('reservas del negocio', () => {
  const company = '0193f3a8-6b5e-7cc2-9a65-0000000000b1';
  const of = { onBehalfOfCompanyId: company, onBehalfOf: 'Eventos del Puerto' };
  const companies = [
    { id: company, legalName: 'Eventos de Prueba', myRole: 'ADMINISTRATOR', verificationStatus: 'VERIFIED', canBook: true },
  ];
  const history = [{ status: 'HELD', at: '2027-02-20T18:00:00.000Z', by: 'PERSON' }];

  it('la lista dice a nombre de quién y quién reservó, y se puede ver solo las del negocio', async () => {
    const asked = show('/cuenta/reservas', (url) =>
      url.pathname.endsWith('/companies')
        ? { body: companies }
        : { body: { items: [booking({ ...of, byOther: true, bookedBy: 'Beto Inventado' })] } },
    );
    expect(await screen.findByText('A nombre de Eventos del Puerto')).toBeTruthy();
    expect(screen.getByText('Reservó Beto Inventado')).toBeTruthy();
    fireEvent.change(await screen.findByRole('combobox', { name: 'De quién' }), { target: { value: company } });
    await waitFor(() => expect(asked.at(-1)!.searchParams.get('companyId')).toBe(company));
  });

  it('si no se pudieron cargar las del negocio lo dice, también con la lista vacía, y deja reintentar', async () => {
    let down = true;
    show('/cuenta/reservas', (url) =>
      url.pathname.endsWith('/companies')
        ? { body: companies }
        : { body: down ? { items: [], businessUnavailable: true } : { items: [booking(of)] } },
    );
    expect(await screen.findByText(/a nombre de un negocio, no pudimos cargarlas/)).toBeTruthy();
    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('A nombre de Eventos del Puerto')).toBeTruthy();
    expect(screen.queryByText(/no pudimos cargarlas/)).toBeNull();
  });

  it('sin negocios no hay filtro', async () => {
    show('/cuenta/reservas', (url) => (url.pathname.endsWith('/companies') ? { body: [] } : { body: { items: [booking()] } }));
    await screen.findByText('Sala Tortuga');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('la que guardó otra persona se ve, sin poder pagarla', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({
      body: { ...booking({ ...of, byOther: true, bookedBy: 'Beto Inventado' }), history },
    }));
    expect(await screen.findByText('La guardó Beto Inventado. Solo esa persona puede pagarla.')).toBeTruthy();
    expect(screen.getByText('Eventos del Puerto')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Confirmar y pagar' })).toBeNull();
    expect(screen.queryByText('Guardamos este horario para ti.')).toBeNull();
    expect(screen.getByRole('listitem').textContent).toContain('Quien reservó');
  });

  it('la propia a nombre del negocio avisa que el negocio se verá, y dice si ya no puede pagar', async () => {
    show(`/cuenta/reservas/${ID}`, (_, sent) =>
      sent
        ? { status: 403, body: { type: '/problems/x', title: 'x', status: 403, code: 'NOT_AUTHORIZED_FOR_COMPANY', correlationId: ID } }
        : { body: { ...booking(of), history } },
    );
    expect(await screen.findByText(/y el nombre público de tu negocio/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /^Pagar / }));
    expect(await screen.findByText(/Ya no puedes pagar a nombre de ese negocio/)).toBeTruthy();
  });
});

// R4 9B (FR-025, FR-030): el motivo cuando el negocio no está disponible, y la devolución.
describe('el negocio no está disponible', () => {
  const history = [
    { status: 'HELD', at: '2027-02-20T18:00:00.000Z', by: 'PERSON' },
    { status: 'EXPIRED', at: '2027-02-20T18:05:00.000Z', by: 'SYSTEM' },
  ];
  const gone = { annulReason: 'BUSINESS_UNAVAILABLE' };
  const problem = (status: number, code: string) => ({
    status,
    body: { type: `/problems/${code}`, title: 'No', status, code, correlationId: ID },
  });
  const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Leí las reglas del lugar y las acepto' });
  const accept = async () => {
    await screen.findByRole('heading', { name: 'Confirmar y pagar' });
    fireEvent.click(box());
  };
  const approve = () => fireEvent.click(screen.getByRole('button', { name: /^Pagar .*\(simulado\)$/ }));

  it('la anulada dice por qué y cuánto se devuelve', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({
      body: {
        ...booking({ ...expired, ...gone, status: 'ANNULLED' }),
        refund: { amount: '20.00' },
        history: [history[0], { status: 'ANNULLED', at: '2027-02-21T18:00:00.000Z', by: 'SYSTEM' }],
      },
    }));
    await screen.findByText('El negocio no está disponible');
    expect(screen.getByText(/Se anuló la reserva y se devuelve todo: .*20[,.]00.*pago simulado/)).toBeTruthy();
    expect(screen.queryByText(/Se acabaron/)).toBeNull();
  });

  it('lo guardado que se soltó no dice que se acabó el tiempo ni que se cobró', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({ body: { ...booking({ ...expired, ...gone }), history } }));
    await screen.findByText('El negocio no está disponible');
    expect(screen.getByText('Soltamos el horario guardado. No se cobró nada.')).toBeTruthy();
    expect(screen.getByText('Soltada: el negocio no está disponible')).toBeTruthy();
    expect(screen.queryByText(/Se acabaron/)).toBeNull();
  });

  it('si la cuenta llega a cero mientras la mira y la habían soltado, lo dice y nunca «se acabaron»', async () => {
    let reads = 0;
    show(`/cuenta/reservas/${ID}`, () => ({
      body: reads++
        ? { ...booking({ ...expired, ...gone }), history }
        : { ...booking({ expiresInSeconds: 1 }), history: [history[0]] },
    }));
    const title = await screen.findByText('El negocio no está disponible', {}, { timeout: 3000 });
    expect(document.activeElement).toBe(title.parentElement);
    expect(screen.queryByText(/Se acabaron/)).toBeNull();
  });

  it('si se soltó con el pago enviado, dice la devolución', async () => {
    let sent = false;
    show(`/cuenta/reservas/${ID}`, (_url, body) => {
      if (body) {
        sent = true;
        return problem(409, 'NOT_BOOKABLE');
      }
      return {
        body: sent
          ? { ...booking({ ...expired, ...gone }), refund: { amount: '20.00' }, history }
          : { ...booking(), history: [history[0]] },
      };
    });
    await accept();
    approve();
    await screen.findByText(/Soltamos el horario guardado y se devuelve todo/);
    expect(screen.queryByText(/ya no se puede reservar|Se acabaron|No se cobró/)).toBeNull();
  });

  it('vencida, pero cobrada: al volver a verla dice cuánto se devuelve', async () => {
    show(`/cuenta/reservas/${ID}`, () => ({
      body: { ...booking(expired), refund: { amount: '20.00' }, history: [history[0]] },
    }));
    await screen.findByText('El horario guardado venció y se soltó.');
    expect(screen.getByText(/Se devuelve todo: .*20[,.]00.*pago simulado/)).toBeTruthy();
    expect(screen.queryByText(/No se te cobró|si el pago simulado se llegó a aprobar/)).toBeNull();
  });

  it('en la lista se lee el motivo', async () => {
    show('/cuenta/reservas', () => ({ body: { items: [booking({ ...expired, ...gone, status: 'ANNULLED' })] } }));
    await screen.findByRole('link', { name: 'Sala Tortuga' });
    expect(screen.getByText('El negocio no está disponible')).toBeTruthy();
  });
});
