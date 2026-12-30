// Servidores falsos de las API internas de identidad y del catálogo (contracts/internal-api.yaml de 004). Exigen su
// token como los reales, que se prueban en sus propios servicios.
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BookableOffer, BookerQuery, PlaceAddressQuery, ChargeRequest, ResourceAccess } from '@spaceglobal/contracts';

export interface StubSession {
  userId: string;
  accountType?: 'CUSTOMER' | 'INTERNAL';
  permissions?: string[];
  countryRequired?: boolean;
  legalPending?: boolean;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return chunks.length ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown) : null;
}

type Answer = { status: number; body?: unknown };

async function serve(token: string, handle: (path: string, body: unknown, method: string) => Answer | Promise<Answer>) {
  const state = { down: false };
  const server = createServer((req, res) => {
    void (async () => {
      const body = await readJson(req);
      const answer: Answer = state.down
        ? { status: 503 }
        : req.headers.authorization !== `Bearer ${token}`
          ? { status: 403 }
          : await handle(req.url ?? '', body, req.method ?? '');
      res.writeHead(answer.status, { 'Content-Type': 'application/json' });
      res.end(answer.body === undefined ? '' : JSON.stringify(answer.body));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    state,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

export async function startIdentityStub() {
  const token = 'token-de-reservas-ante-identidad-0123456789';
  const sessions = new Map<string, StubSession>();
  /** R4 fase 7: los nombres que identidad entrega, sin correo. */
  const names = new Map<string, string>();
  /** R4 fase 8: los correos, que solo salen para las reservas recibidas. */
  const emails = new Map<string, string>();
  /** Identidad sigue verificando sesiones, pero no entrega datos de personas. */
  const failing = { names: false };
  const server = await serve(token, (path, body) => {
    if (path === '/internal/users/display') {
      const { purpose, fields, userIds } = body as { purpose: string; fields: string[]; userIds: string[] };
      const allowed =
        purpose === 'RESERVATION_RECEIVED' ? 'name,email' : purpose === 'COMPANY_BOOKINGS' ? 'name' : null;
      if (allowed !== fields.join()) return { status: 403 };
      if (failing.names) return { status: 503 };
      const email = (userId: string) => (fields.includes('email') ? { email: emails.get(userId) } : {});
      return {
        status: 200,
        body: userIds.flatMap((userId) =>
          names.has(userId) ? [{ userId, name: names.get(userId), ...email(userId) }] : [],
        ),
      };
    }
    if (path !== '/internal/sessions/verify') return { status: 404 };
    const session = sessions.get((body as { sessionToken: string }).sessionToken);
    if (!session) return { status: 401 };
    return {
      status: 200,
      body: {
        userId: session.userId,
        countryRequired: session.countryRequired ?? false,
        legalPending: session.legalPending ?? false,
        accountType: session.accountType ?? 'CUSTOMER',
        permissions: session.permissions ?? [],
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    };
  });
  return {
    token,
    url: server.url,
    close: server.close,
    sessions,
    names,
    emails,
    set namesDown(value: boolean) {
      failing.names = value;
    },
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}

export async function startCatalogStub() {
  const token = 'token-de-reservas-ante-el-catalogo-0123456789';
  /** Lo que el catálogo respondería, por persona y recurso. */
  const resources = new Map<string, ResourceAccess>();
  /** R4: las ofertas que hoy se pueden guardar. Sin ella, 404 como una pausada o de un negocio suspendido. */
  const offers = new Map<string, BookableOffer>();
  /** R4 fase 7: el nombre público de cada negocio que lo tiene. */
  const names = new Map<string, string>();
  /** Para hacer algo mientras reservas espera la respuesta. */
  const hooks: { beforeOffer?: () => Promise<void>; afterOffer?: () => Promise<void> } = {};
  const server = await serve(token, async (path, body) => {
    if (path === '/internal/companies/names') {
      const { companyIds } = body as { companyIds: string[] };
      const found = companyIds.flatMap((companyId) =>
        names.has(companyId) ? [{ companyId, publicName: names.get(companyId) }] : [],
      );
      return { status: 200, body: { names: found } };
    }
    if (path === '/internal/offers/bookable') {
      await hooks.beforeOffer?.();
      const offer = offers.get((body as { offerId: string }).offerId);
      // La respuesta ya está decidida: lo que pase aquí, reservas no lo ve en ella.
      await hooks.afterOffer?.();
      return offer ? { status: 200, body: offer } : { status: 404 };
    }
    if (path !== '/internal/resources/access') return { status: 404 };
    const { userId, resourceId } = body as { userId: string; resourceId: string };
    const found = resources.get(`${resourceId}:${userId}`);
    return found ? { status: 200, body: found } : { status: 404 };
  });
  return {
    token,
    url: server.url,
    close: server.close,
    resources,
    offers,
    names,
    hooks,
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}

export const STUB_ADDRESS = 'Calle Inventada 123 y Pasaje Dos, Ciudad de Prueba, Provincia de Prueba';

export interface StubMember {
  role: 'ADMINISTRATOR' | 'MEMBER';
  verified: boolean;
  /** R4 fase 7: autorizado a reservar a nombre del negocio. */
  canBook?: boolean;
}

export async function startOrganizationsStub() {
  const token = 'token-de-reservas-ante-organizaciones-012345';
  /** Por `negocio:persona`. */
  const members = new Map<string, StubMember>();
  const suspended = new Set<string>();
  /** R4 fase 9: los avisos de suspensión que organizaciones tiene guardados, en orden. */
  const suspensions: Array<{ eventId: string; companyId: string; occurredAt: string }> = [];
  /** R4 6B: cada vez que reservas pidió una dirección; la real lo deja registrado. */
  const addressAsks: PlaceAddressQuery[] = [];
  const server = await serve(token, (path, body) => {
    if (path === '/internal/reservations/address') {
      addressAsks.push(body as PlaceAddressQuery);
      return { status: 200, body: { address: STUB_ADDRESS } };
    }
    if (path === '/internal/reservations/suspended') {
      const after = (body as { afterEventId?: string }).afterEventId;
      const from = suspensions.findIndex((e) => e.eventId === after) + 1;
      const events = suspensions.slice(from, from + 100);
      const next = from + 100 < suspensions.length ? events.at(-1)!.eventId : undefined;
      return { status: 200, body: { events, ...(next ? { next } : {}) } };
    }
    if (path !== '/internal/reservations/booker') return { status: 404 };
    const { userId, offeringCompanyId, onBehalfOfCompanyId } = body as BookerQuery;
    const offering = offeringCompanyId ? members.get(`${offeringCompanyId}:${userId}`) : undefined;
    const memberships = [...members]
      .filter(([key]) => key.endsWith(`:${userId}`))
      .map(([key, { role }]) => ({ companyId: key.split(':')[0]!, role }));
    let onBehalfOf: object | undefined;
    if (onBehalfOfCompanyId) {
      const own = members.get(`${onBehalfOfCompanyId}:${userId}`);
      const reason = !own || (own.role !== 'ADMINISTRATOR' && !own.canBook) ? 'NOT_AUTHORIZED' : suspended.has(onBehalfOfCompanyId) ? 'SUSPENDED' : null;
      onBehalfOf = reason ? { allowed: false, reason } : { allowed: true };
    }
    return {
      status: 200,
      body: {
        offering: offering ? { role: offering.role, verified: offering.verified } : { role: null, verified: false },
        ...(onBehalfOf ? { onBehalfOf } : {}),
        memberships,
      },
    };
  });
  return {
    token,
    url: server.url,
    close: server.close,
    members,
    suspended,
    addressAsks,
    suspensions,
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}

export interface StubCharge {
  attemptId: string;
  status: 'APPROVED' | 'REJECTED' | 'CLOSED';
  amount?: string;
}

/**
 * R4 6A: finanzas, con las mismas reglas que la real (un solo cobro aprobado por reserva, repetir un intento da lo mismo,
 * cerrar impide cobrar después), que se prueban en svc-finance.
 */
export async function startFinanceStub() {
  const token = 'token-de-reservas-ante-finanzas-0123456789';
  const charges = new Map<string, StubCharge[]>();
  /** Lo que reservas mandó, tal cual. */
  const orders: ChargeRequest[] = [];
  const hooks: {
    /** Antes de anotar el cobro: el pedido va de camino. */
    beforeCharge?: (order: ChargeRequest) => Promise<void>;
    /** Ya anotado: la respuesta va de vuelta. */
    afterCharge?: (order: ChargeRequest) => Promise<void>;
    /** La respuesta se pierde después de anotar. */
    lose?: boolean;
    /** R4 fase 9B: finanzas no atiende devoluciones. */
    refundsDown?: boolean;
  } = {};
  /** Lo devuelto, y cuántas veces se pidió cada cosa. */
  const refunds = new Map<string, number>();
  const of = (bookingId: string) => {
    const found = charges.get(bookingId) ?? [];
    charges.set(bookingId, found);
    return found;
  };
  const final = (bookingId: string) => of(bookingId).find((c) => c.status !== 'REJECTED');
  const refused: Answer = { status: 409, body: { code: 'CLOSED' } };

  const server = await serve(token, async (path, body, method) => {
    const [, bookingId, close] = /^\/internal\/charges\/([^/]+)(\/close)?$/.exec(path) ?? [];
    if (bookingId && close) {
      if (!final(bookingId)) of(bookingId).push({ attemptId: randomUUID(), status: 'CLOSED' });
      return { status: 200, body: { status: final(bookingId)!.status } };
    }
    if (bookingId) {
      const found = final(bookingId) ?? of(bookingId)[0];
      return found ? { status: 200, body: { status: found.status } } : { status: 404 };
    }
    if (path === '/internal/refunds' && method === 'POST') {
      if (hooks.refundsDown) return { status: 503 };
      const { bookingId: id } = body as { bookingId: string };
      if (final(id)?.status !== 'APPROVED') return { status: 404 };
      refunds.set(id, (refunds.get(id) ?? 0) + 1);
      return { status: 200, body: { status: 'REFUNDED' } };
    }
    if (path !== '/internal/charges' || method !== 'POST') return { status: 404 };
    const order = body as ChargeRequest;
    orders.push(order);
    await hooks.beforeCharge?.(order);
    const answer = (): Answer => {
      if (final(order.bookingId)?.status === 'APPROVED') return { status: 200, body: { status: 'APPROVED' } };
      const own = of(order.bookingId).find((c) => c.attemptId === order.attemptId);
      const rejected = () => ({ status: 'REJECTED', rejections: of(order.bookingId).filter((c) => c.status === 'REJECTED').length });
      if (own?.status === 'REJECTED') return { status: 200, body: rejected() };
      if (final(order.bookingId)) return refused;
      const status = order.simulate === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      of(order.bookingId).push({ attemptId: order.attemptId, status, amount: order.amount });
      return { status: 200, body: status === 'REJECTED' ? rejected() : { status } };
    };
    const given = answer();
    await hooks.afterCharge?.(order);
    return hooks.lose ? { status: 500 } : given;
  });
  return {
    token,
    url: server.url,
    close: server.close,
    orders,
    refunds,
    /** Como si finanzas hubiera perdido ese cobro. */
    forget: (bookingId: string) => charges.delete(bookingId),
    hooks,
    /** Los cobros aprobados de una reserva. */
    approved: (bookingId: string) => of(bookingId).filter((c) => c.status === 'APPROVED'),
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}
