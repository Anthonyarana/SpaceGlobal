// R4 T513 (FR-004, FR-005, FR-040): el día, la cuadrícula con texto, el total con su desglose y la regla que no se
// cumple.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { addMinutes, type PublicOffer } from '@spaceglobal/contracts';
import { OfferPage } from './offer-page';

const ID = '0193f3a8-6b5e-7cc2-9a65-000000000001';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const offer: PublicOffer = {
  card: {
    id: ID,
    kind: 'SPACE',
    categoryCode: 'ROOM',
    title: 'Sala Cacao',
    country: 'EC',
    division: '12',
    city: '1205',
    price: { amount: '10.00', currency: 'USD' },
    businessName: 'Salas del Río',
    logoId: null,
    photo: null,
  },
  description: 'Mesa para ocho.',
  minimumHours: 1,
  cancellation: 'FLEXIBLE',
  discount: { percent: 30, days: [1, 2, 3, 4, 5, 6, 7], start: '14:00', durationMinutes: 120 },
  timeZone: 'America/Guayaquil',
  quantity: 1,
  space: { capacity: 8, features: [] },
  photos: [],
  weeklyHours: [],
  related: [],
};

const json = (body: object) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

interface Setup {
  me?: object | null;
  search?: string;
  /** Lo que responde cada POST /bookings, en orden. */
  answers?: Array<{ status: number; body: object; headers?: Record<string, string> }>;
  /** Lo que responde al preguntar por una reserva; sin él, no se encuentra. */
  detail?: object;
  /** El horario que el servidor dice que ya tiene guardado. */
  saved?: object | null;
  /** R4 fase 7: mis negocios. */
  companies?: object[];
  /** Antes de responder cada total: esperar, o fallar si devuelve `false`. */
  quoting?: () => Promise<boolean>;
  /** Mis negocios no se pueden cargar mientras sea cierto. */
  companiesDown?: () => boolean;
}

/** La de la última pantalla mostrada. */
let client: QueryClient;
const sent: Array<Record<string, unknown>> = [];

function show(reason?: string, allDay = false, { me = null, search = '', answers = [], saved = null, companies = [], companiesDown = () => false, quoting, detail }: Setup = {}) {
  let current = saved;
  /** Cuándo vence lo guardado, como lo sabría el servidor. */
  let ends = Infinity;
  const asked: URL[] = [];
  sent.length = 0;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input as string, 'http://localhost');
    asked.push(url);
    if (url.pathname.endsWith('/companies')) {
      return Promise.resolve(companiesDown() ? new Response('{}', { status: 503 }) : json(companies));
    }
    if (url.pathname.endsWith('/profile')) return Promise.resolve(json({ publicName: null, logoId: null, version: 0 }));
    if (url.pathname.endsWith('/bookings/current')) return Promise.resolve(json({ booking: Date.now() < ends ? current : null }));
    if (/\/bookings\/[0-9a-f-]{36}$/.test(url.pathname)) {
      return Promise.resolve(detail ? json(detail) : new Response('{}', { status: 404 }));
    }
    if (url.pathname.endsWith('/bookings')) {
      sent.push(JSON.parse(init!.body as string) as Record<string, unknown>);
      const { status, body, headers } = answers.shift()!;
      if (status === 201 && (body as { status: string }).status === 'HELD') {
        current = body;
        ends = Date.now() + (body as { expiresInSeconds: number }).expiresInSeconds * 1000;
      }
      return Promise.resolve(new Response(JSON.stringify(body), { status, ...(headers ? { headers } : {}) }));
    }
    if (url.pathname.endsWith('/availability')) {
      const date = url.searchParams.get('date')!;
      const slot = (time: string, state: string) => ({ start: `${date}T${time}`, state });
      const slots = [
        slot('13:00', 'FREE'),
        slot('13:30', 'FREE'),
        slot('14:00', 'OFF_PEAK'),
        slot('14:30', 'OFF_PEAK'),
        slot('15:00', 'TAKEN'),
      ];
      if (allDay) {
        const start = (i: number) => addMinutes(`${date}T00:00`, i * 30);
        slots.splice(0, slots.length, ...Array.from({ length: 96 }, (_, i) => ({ start: start(i), state: 'FREE' })));
      }
      return Promise.resolve(json({ timeZone: offer.timeZone, minimumHours: 1, slots }));
    }
    if (url.pathname.endsWith('/quote')) {
      return (quoting?.() ?? Promise.resolve(true)).then((works) => {
        if (!works) return new Response('{}', { status: 400 });
        return json({
          total: '17.00',
          currency: 'USD',
          breakdown: [
            { hours: 1, discountPercent: 0, amount: '10.00' },
            { hours: 1, discountPercent: 30, amount: '7.00' },
          ],
          available: !reason,
          ...(reason ? { reason } : {}),
        });
      });
    }
    return Promise.resolve(json(offer));
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['identity', 'me'], me);
  client.setQueryDefaults(['identity', 'me'], { staleTime: Infinity });
  router = createMemoryRouter(
    [
      { path: '/ofertas/:offerId', element: <OfferPage /> },
      { path: '/entrar', element: <p>Entrar</p> },
    ],
    { initialEntries: [`/ofertas/${ID}${search}`] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return asked;
}

let router: ReturnType<typeof createMemoryRouter>;
const slot = (name: string) => screen.findByRole('button', { name });

describe('las horas y el total en la ficha', () => {
  it('cada hora dice cómo está; al marcar la primera y la última sale el total con su desglose', async () => {
    const asked = show();
    expect((await slot('15:00 Ocupada')).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Elige un horario para ver el total.')).toBeTruthy();
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.click(await slot('14:30 Descuento'));
    expect(screen.getByText('De 13:00 a 15:00')).toBeTruthy();
    expect(await screen.findByText('1 hora con 30 % de descuento')).toBeTruthy();
    expect(screen.getByText('Total con impuestos').nextSibling?.textContent).toMatch(/17,00/);
    expect(screen.getAllByRole('button', { name: /Elegida/ })).toHaveLength(4);
    const quoted = asked.filter((u) => u.pathname.endsWith('/quote')).at(-1)!;
    expect(quoted.searchParams.get('from')).toMatch(/T13:00$/);
    expect(quoted.searchParams.get('to')).toMatch(/T15:00$/);
  });

  it('abierto todo el día: las del día siguiente salen al marcar una hora, hasta 24 horas después', async () => {
    show(undefined, true);
    fireEvent.click(await slot('22:00 Libre'));
    expect(screen.getByRole('heading', { name: 'Al día siguiente' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: / (Libre|Elegida)$/ })).toHaveLength(48 + 44);
    fireEvent.click(screen.getAllByRole('button', { name: '01:30 Libre' }).at(-1)!);
    expect(await screen.findByText('De 22:00 a 02:00 del día siguiente')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Al día siguiente' })).toBeTruthy();
    // Un horario que termina el mismo día las esconde otra vez.
    fireEvent.click(screen.getAllByRole('button', { name: '10:00 Libre' })[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: '11:00 Libre' })[0]!);
    expect(screen.queryByRole('heading', { name: 'Al día siguiente' })).toBeNull();
  });

  it('una fecha a medio escribir no se borra; al salir dice entre qué días se puede', async () => {
    const asked = show();
    expect(await slot('13:00 Libre')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Al día siguiente' })).toBeNull();
    const field = screen.getByLabelText<HTMLInputElement>('Otra fecha');
    const before = asked.length;
    fireEvent.change(field, { target: { value: '0002-01-15' } });
    expect(field.value).toBe('0002-01-15');
    expect(asked).toHaveLength(before);
    fireEvent.blur(field);
    expect(screen.getByRole('alert').textContent).toMatch(/^Elige un día del /);
    fireEvent.click(screen.getAllByRole('button', { pressed: false })[0]!);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('dice qué regla no se cumple', async () => {
    show('TOO_SOON');
    fireEvent.click(await slot('13:00 Libre'));
    expect(await screen.findByText(/el negocio pide más anticipación/)).toBeTruthy();
  });
});

// R4 T525: guardar el horario 15 minutos.
describe('«Reservar»', () => {
  const ME = { id: ID, accountType: 'CUSTOMER' };
  const booking = (extra: object = {}) => ({
    id: ID,
    offerId: ID,
    status: 'HELD',
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
    expiresInSeconds: 900,
    title: 'Sala Cacao',
    from: new Date().toISOString(),
    to: new Date().toISOString(),
    timeZone: offer.timeZone,
    quantity: 3,
    total: '17.00',
    currency: 'USD',
    breakdown: [{ hours: 2, discountPercent: 0, amount: '17.00' }],
    cancellation: 'FLEXIBLE',
    ...extra,
  });
  const problem = (status: number, code: string) => ({
    status,
    body: { type: `/problems/${code}`, title: code, status, code, correlationId: ID },
  });
  const pickAndBook = async () => {
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.click(await slot('13:30 Libre'));
    await screen.findByText('Total con impuestos');
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
  };

  it('mientras se calcula el total no se puede tocar: no queda un toque que no hace nada', async () => {
    let ready!: (works: boolean) => void;
    const total = new Promise<boolean>((resolve) => (ready = resolve));
    show(undefined, false, { me: ME, quoting: () => total, answers: [{ status: 201, body: booking() }] });
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.click(await slot('13:30 Libre'));
    await screen.findByText('Calculando el total');
    const book = screen.getByRole('button', { name: 'Reservar' });
    expect(book).toHaveProperty('disabled', true);
    ready(true);
    await waitFor(() => expect(book).toHaveProperty('disabled', false));
    fireEvent.click(book);
    await screen.findByText('Tu horario está guardado');
  });

  it('si el total no se pudo calcular, «Reservar» lo vuelve a pedir', async () => {
    let works = false;
    show(undefined, false, { me: ME, quoting: () => Promise.resolve(works), answers: [{ status: 201, body: booking() }] });
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.click(await slot('13:30 Libre'));
    await screen.findByText(/No se pudo calcular el total/);
    works = true;
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByText('Total con impuestos');
    expect(sent).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByText('Tu horario está guardado');
  });

  it('sin sesión pide entrar y la dirección de vuelta lleva la fecha, las horas y las personas', async () => {
    show();
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.change(screen.getByLabelText('Personas'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByText('Entrar');
    const back = new URL(new URLSearchParams(router.state.location.search).get('volver')!, 'http://x');
    expect(back.pathname).toBe(`/ofertas/${ID}`);
    expect(back.searchParams.get('desde')).toBe('13:00');
    expect(back.searchParams.get('hasta')).toBe('13:30');
    expect(back.searchParams.get('personas')).toBe('3');
    expect(back.searchParams.get('fecha')).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it('guarda lo elegido con el total visto; el aviso recibe el foco y el tiempo no está en una región viva', async () => {
    show(undefined, false, { me: ME, answers: [{ status: 201, body: booking() }] });
    await pickAndBook();
    const title = await screen.findByRole('heading', { name: 'Tu horario está guardado' });
    expect(document.activeElement).toBe(title.parentElement);
    expect(sent[0]).toMatchObject({ offerId: ID, quantity: 1, expectedTotal: '17.00' });
    const left = screen.getByText('15:00');
    expect(left.closest('[aria-live], [role="status"], [role="alert"], [role="timer"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Revisar y pagar' }).getAttribute('href')).toMatch(/^\/cuenta\/reservas\//);
  });

  it('si alguien se adelantó lo dice, pone el foco en el aviso y ofrece otras horas', async () => {
    show(undefined, true, { me: ME, answers: [problem(409, 'TAKEN')] });
    fireEvent.click(await slot('13:00 Libre'));
    await screen.findByText('Total con impuestos');
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    const notice = await screen.findByText('Alguien tomó ese horario antes. No se te cobró nada.');
    expect(document.activeElement).toBe(notice.parentElement);
    fireEvent.click(screen.getByRole('button', { name: '13:30 a 14:00' }));
    expect(screen.getByText('De 13:30 a 14:00')).toBeTruthy();
  });

  it('al elegir otra hora el rechazo desaparece y el foco pasa a «Reservar»', async () => {
    show(undefined, true, { me: ME, answers: [problem(409, 'TAKEN')] });
    fireEvent.click(await slot('13:00 Libre'));
    await screen.findByText('Total con impuestos');
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByText(/^Alguien tomó ese horario/);
    fireEvent.click(screen.getByRole('button', { name: '13:30 a 14:00' }));
    expect(screen.queryByText(/^Alguien tomó ese horario/)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reservar' }));
  });

  it('al volver a la oferta se sabe que lo ocupado es suyo, y se puede volver a ver', async () => {
    show(undefined, false, { me: ME, answers: [{ status: 201, body: booking({ from: at('13:00'), to: at('14:00') }) }] });
    await pickAndBook();
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a la oferta' }));
    const mine = await screen.findByText(/^Tienes guardado el .*, de 13:00 a 14:00\. Ese horario es tuyo: si guardas otro, este se suelta\.$/);
    expect(document.activeElement).toBe(mine.parentElement);
    expect(screen.getByText('Elige un horario para ver el total.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver mi horario guardado' }));
    expect(screen.getByRole('heading', { name: 'Tu horario está guardado' })).toBeTruthy();
  });

  it('si se acaba mientras mira la oferta, el aviso se quita y se vuelven a pedir las horas', async () => {
    const asked = show(undefined, false, { me: ME, answers: [{ status: 201, body: booking({ expiresInSeconds: 2 }) }] });
    await pickAndBook();
    fireEvent.click(await screen.findByRole('button', { name: 'Volver a la oferta' }));
    await screen.findByText(/^Tienes guardado/);
    await slot('13:00 Libre');
    const before = asked.filter((u) => u.pathname.endsWith('/availability')).length;
    await waitFor(() => expect(screen.queryByText(/^Tienes guardado/)).toBeNull(), { timeout: 4000 });
    await waitFor(() => expect(asked.filter((u) => u.pathname.endsWith('/availability')).length).toBeGreaterThan(before));
  });

  it('al pedir entrar manda lo elegido ahora, no lo que se había buscado', async () => {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: offer.timeZone }).format(Date.now() + 3 * 86_400_000);
    show(undefined, false, { search: `?fecha=${date}&desde=10:00&hasta=12:00&personas=5` });
    fireEvent.change(await screen.findByLabelText('Personas'), { target: { value: '1' } });
    fireEvent.click(await slot('13:00 Libre'));
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByText('Entrar');
    const back = new URL(new URLSearchParams(router.state.location.search).get('volver')!, 'http://x');
    expect(Object.fromEntries(back.searchParams)).toEqual({ fecha: date, desde: '13:00', hasta: '13:30' });
  });

  it('si el servidor no responde, repetir envía el mismo id', async () => {
    show(undefined, false, {
      me: ME,
      answers: [problem(503, 'SERVICE_UNAVAILABLE'), { status: 201, body: booking() }],
    });
    await pickAndBook();
    await screen.findByText(/No pudimos guardar el horario/);
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByRole('heading', { name: 'Tu horario está guardado' });
    expect(sent[1]!.id).toBe(sent[0]!.id);
  });

  it('vencido, lo dice y permite guardar otra vez con otro id', async () => {
    const expired = { status: 201, body: booking({ status: 'EXPIRED', expiresAt: undefined, expiresInSeconds: undefined }) };
    show(undefined, false, { me: ME, answers: [expired, { status: 201, body: booking() }] });
    await pickAndBook();
    await screen.findByRole('heading', { name: 'Se acabaron los 15 minutos' });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar el horario otra vez' }));
    await screen.findByRole('heading', { name: 'Tu horario está guardado' });
    expect(sent[1]!.id).not.toBe(sent[0]!.id);
  });

  it('si lo soltaron porque el negocio no está disponible, no dice que se acabó el tiempo', async () => {
    show(undefined, false, {
      me: ME,
      answers: [{ status: 201, body: booking({ expiresInSeconds: 1 }) }],
      detail: booking({
        status: 'EXPIRED',
        expiresAt: undefined,
        expiresInSeconds: undefined,
        annulReason: 'BUSINESS_UNAVAILABLE',
        history: [],
      }),
    });
    await pickAndBook();
    await screen.findByRole('heading', { name: 'El negocio no está disponible' }, { timeout: 4000 });
    expect(screen.queryByText(/Se acabaron/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar el horario otra vez' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Elegir otro horario' })).toBeTruthy();
  });

  it('si entretanto la pagó en otra pestaña, no dice que se soltó ni que no se cobró', async () => {
    show(undefined, false, {
      me: ME,
      answers: [{ status: 201, body: booking({ expiresInSeconds: 1 }) }],
      detail: booking({ status: 'CONFIRMED', expiresAt: undefined, expiresInSeconds: undefined, history: [] }),
    });
    await pickAndBook();
    await screen.findByRole('heading', { name: 'Tu reserva está confirmada.' }, { timeout: 4000 });
    expect(screen.queryByText(/Se acabaron|No se te cobró/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar el horario otra vez' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ver mi reserva' }).getAttribute('href')).toMatch(/^\/cuenta\/reservas\//);
  });

  // Fase 4B. El horario guardado, tal como lo devuelve el servidor: mañana de 14:30 a 15:30 en el lugar.
  const tomorrow = () =>
    addMinutes(`${new Intl.DateTimeFormat('en-CA', { timeZone: offer.timeZone }).format(new Date())}T00:00`, 1440).slice(0, 10);
  const at = (time: string) => new Date(`${tomorrow()}T${time}:00-05:00`).toISOString();
  const saved = (extra: object = {}) => booking({ from: at('14:30'), to: at('15:30'), gapMinutes: 0, ...extra });

  it('al abrir la ficha avisa que ese horario es suyo, con las horas del lugar, y lo deja elegir', async () => {
    show(undefined, false, { me: ME, saved: saved() });
    await screen.findByText(/^Tienes guardado el .*, de 14:30 a 15:30\. Ese horario es tuyo/);
    // Al cargar la página nadie pidió ir ahí: no se mueve el foco ni se baja la página.
    expect(document.activeElement).toBe(document.body);
    expect((await slot('15:00 Tu horario')).hasAttribute('disabled')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Ver mi horario guardado' }));
    expect(screen.getByRole('heading', { name: 'Tu horario está guardado' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver Mis reservas' }).getAttribute('href')).toBe('/cuenta/reservas');
  });

  it('lo ocupado por otra persona sigue sin poderse elegir aunque tenga un horario en otra hora', async () => {
    show(undefined, false, { me: ME, saved: saved({ from: at('08:00'), to: at('09:00') }) });
    await screen.findByText(/^Tienes guardado el /);
    expect((await slot('15:00 Ocupada')).hasAttribute('disabled')).toBe(true);
  });

  it('un horario que se cruza con el suyo se puede reservar aunque el total diga que está ocupado', async () => {
    show('TAKEN', false, { me: ME, saved: saved(), answers: [{ status: 201, body: saved({ to: at('15:00') }) }] });
    await screen.findByText(/^Tienes guardado el /);
    fireEvent.click(await slot('14:00 Descuento'));
    fireEvent.click(await slot('14:30 Descuento'));
    await screen.findByText('Total con impuestos');
    expect(screen.queryByText(/^No está libre de principio a fin/)).toBeNull();
    const button = screen.getByRole('button', { name: 'Reservar' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    await screen.findByRole('heading', { name: 'Tu horario está guardado' });
    expect(sent[0]).toMatchObject({ offerId: ID });
  });

  it('si el horario guardado es de otra oferta, avisa que se soltará', async () => {
    const other = '0193f3a8-6b5e-7cc2-9a65-000000000002';
    show(undefined, false, { me: ME, saved: saved({ offerId: other, title: 'Sala Mango' }) });
    await screen.findByText('Ya tienes guardado un horario en Sala Mango. Si guardas otro, ese se suelta.');
    expect(screen.getByRole('link', { name: 'Ver ese horario' }).getAttribute('href')).toBe(`/cuenta/reservas/${ID}`);
  });

  it('el aviso de la otra oferta se quita cuando ese horario vence', async () => {
    const other = '0193f3a8-6b5e-7cc2-9a65-000000000002';
    show(undefined, false, { me: ME, saved: saved({ offerId: other, title: 'Sala Mango', expiresInSeconds: 1 }) });
    await screen.findByText(/^Ya tienes guardado un horario en Sala Mango/);
    await waitFor(() => expect(screen.queryByText(/^Ya tienes guardado/)).toBeNull(), { timeout: 3000 });
  });

  it('con diez en una hora dice cuánto falta', async () => {
    const limit = { ...problem(429, 'HOLD_LIMIT'), headers: { 'Retry-After': '1500' } };
    show(undefined, false, { me: ME, answers: [limit] });
    await pickAndBook();
    const notice = await screen.findByText(/Podrás guardar otro en 25 minutos\./);
    expect(document.activeElement).toBe(notice.parentElement);
  });

  // R4 fase 7: a nombre de un negocio (FR-020).
  const business = (extra: object = {}) => ({
    id: '0193f3a8-6b5e-7cc2-9a65-0000000000b1',
    legalName: 'Eventos de Prueba',
    myRole: 'ADMINISTRATOR',
    verificationStatus: 'PENDING',
    canBook: true,
    ...extra,
  });
  const forBusiness = { onBehalfOfCompanyId: business().id, onBehalfOf: 'Eventos del Puerto' };

  it('sin negocio por el que reservar no pregunta quién reserva', async () => {
    show(undefined, false, { me: ME, companies: [business({ canBook: false, myRole: 'MEMBER' })] });
    await slot('13:00 Libre');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reservar' })).toBeTruthy());
    expect(screen.queryByRole('group', { name: '¿Quién reserva?' })).toBeNull();
  });

  it('se elige quién reserva y lo guardado dice a nombre de quién', async () => {
    show(undefined, false, { me: ME, companies: [business()], answers: [{ status: 201, body: booking(forBusiness) }] });
    const mine = await screen.findByRole('radio', { name: 'Yo' });
    expect((mine as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Eventos de Prueba' }));
    await pickAndBook();
    expect(await screen.findByText('Eventos del Puerto')).toBeTruthy();
    expect(screen.getByText('A nombre de')).toBeTruthy();
    expect(sent[0]).toMatchObject({ onBehalfOfCompanyId: business().id });
  });

  it('a nombre propio no se envía negocio', async () => {
    show(undefined, false, { me: ME, companies: [business()], answers: [{ status: 201, body: booking() }] });
    await screen.findByRole('radio', { name: 'Yo' });
    await pickAndBook();
    await screen.findByText('Tu horario está guardado');
    expect(sent[0]).not.toHaveProperty('onBehalfOfCompanyId');
  });

  it('si no se pueden cargar sus negocios lo dice, y deja reintentar', async () => {
    let down = true;
    show(undefined, false, { me: ME, companies: [business()], companiesDown: () => down });
    await screen.findByText(/No pudimos cargar tus negocios/);
    down = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('radio', { name: 'Eventos de Prueba' })).toBeTruthy();
    expect(screen.queryByText(/No pudimos cargar tus negocios/)).toBeNull();
  });

  it('si pierde el permiso con el negocio elegido, no se guarda a su nombre sin decirlo', async () => {
    const companies = [business()];
    show(undefined, false, {
      me: ME,
      companies,
      answers: [problem(403, 'NOT_AUTHORIZED_FOR_COMPANY'), { status: 201, body: booking() }],
    });
    fireEvent.click(await screen.findByRole('radio', { name: 'Eventos de Prueba' }));
    await slot('13:00 Libre');
    // Otra pantalla, o volver a la pestaña, vuelve a leer sus negocios: ya no está.
    companies.length = 0;
    await act(() => client.invalidateQueries({ queryKey: ['companies'] }));
    await waitFor(() => expect(screen.queryByRole('group', { name: '¿Quién reserva?' })).toBeNull());
    await pickAndBook();
    await screen.findByText(/Ya no puedes reservar a nombre de ese negocio/);
    expect(sent[0]).toMatchObject({ onBehalfOfCompanyId: business().id });
    // Ya avisado, la siguiente es a su nombre.
    fireEvent.click(screen.getByRole('button', { name: 'Reservar' }));
    await screen.findByText('Tu horario está guardado');
    expect(sent[1]).not.toHaveProperty('onBehalfOfCompanyId');
  });

  it('sin nombre público, quien administra lo escribe ahí mismo', async () => {
    show(undefined, false, { me: ME, companies: [business()], answers: [problem(422, 'PUBLIC_NAME_REQUIRED')] });
    fireEvent.click(await screen.findByRole('radio', { name: 'Eventos de Prueba' }));
    await pickAndBook();
    expect(await screen.findByText(/necesita un nombre público/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Elegir nombre público' })).toBeTruthy();
  });

  it('sin nombre público, a un miembro se le dice a quién pedirlo', async () => {
    show(undefined, false, {
      me: ME,
      companies: [business({ myRole: 'MEMBER' })],
      answers: [problem(422, 'PUBLIC_NAME_REQUIRED')],
    });
    fireEvent.click(await screen.findByRole('radio', { name: 'Eventos de Prueba' }));
    await pickAndBook();
    expect(await screen.findByText(/Pide a quien administra/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Elegir nombre público' })).toBeNull();
  });
});
