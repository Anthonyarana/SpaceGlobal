// Servidores falsos de las API internas de identidad y del catálogo (contracts/internal-api.yaml de 004). Exigen su
// token como los reales, que se prueban en sus propios servicios.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BookableOffer, ResourceAccess } from '@spaceglobal/contracts';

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

async function serve(token: string, handle: (path: string, body: unknown) => Answer | Promise<Answer>) {
  const state = { down: false };
  const server = createServer((req, res) => {
    void (async () => {
      const body = await readJson(req);
      const answer: Answer = state.down
        ? { status: 503 }
        : req.headers.authorization !== `Bearer ${token}`
          ? { status: 403 }
          : await handle(req.url ?? '', body);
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
  const server = await serve(token, (path, body) => {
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
  /** Para hacer algo mientras reservas espera la respuesta. */
  const hooks: { beforeOffer?: () => Promise<void>; afterOffer?: () => Promise<void> } = {};
  const server = await serve(token, async (path, body) => {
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
    hooks,
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}

export async function startOrganizationsStub() {
  const token = 'token-de-reservas-ante-organizaciones-012345';
  const members = new Map<string, { role: 'ADMINISTRATOR' | 'MEMBER'; verified: boolean }>();
  const server = await serve(token, (path, body) => {
    if (path !== '/internal/reservations/booker') return { status: 404 };
    const { userId, offeringCompanyId } = body as { userId: string; offeringCompanyId: string };
    const found = members.get(`${offeringCompanyId}:${userId}`);
    return { status: 200, body: { offering: found ?? { role: null, verified: false } } };
  });
  return {
    token,
    url: server.url,
    close: server.close,
    members,
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}
