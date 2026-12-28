// Servidores falsos de las API internas de identidad y de organizaciones (contracts/internal-api.yaml de 004). Exigen
// su token como los reales, que se prueban en sus propios servicios.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CatalogEstablishment, CompanyRole } from '@spaceglobal/contracts';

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

async function serve(token: string, handle: (path: string, body: unknown) => Answer) {
  const state = { down: false };
  const server = createServer((req, res) => {
    void (async () => {
      const body = await readJson(req);
      const answer: Answer = state.down
        ? { status: 503 }
        : req.headers.authorization !== `Bearer ${token}`
          ? { status: 403 }
          : handle(req.url ?? '', body);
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
  const token = 'token-del-catalogo-ante-identidad-0123456789';
  const sessions = new Map<string, StubSession>();
  /** Los nombres que identidad conoce; `asked` anota lo que se le pide. */
  const names = new Map<string, string>();
  const asked: Array<{ purpose: string; fields: string[]; userIds: string[]; requesterUserId?: string }> = [];
  const display = { down: false };
  const server = await serve(token, (path, body) => {
    if (path === '/internal/users/display') {
      if (display.down) return { status: 503 };
      const query = body as (typeof asked)[number];
      asked.push(query);
      return { status: 200, body: query.userIds.flatMap((id) => (names.has(id) ? [{ userId: id, name: names.get(id) }] : [])) };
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
    asked,
    set namesDown(value: boolean) {
      display.down = value;
    },
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}

export async function startOrganizationsStub() {
  const token = 'token-del-catalogo-ante-organizaciones-01234';
  const members = new Map<string, { role: CompanyRole; verified: boolean }>();
  const places = new Map<string, CatalogEstablishment[]>();
  const server = await serve(token, (path, body) => {
    if (path !== '/internal/catalog/access') return { status: 404 };
    const { userId, companyId } = body as { userId: string; companyId: string };
    const found = members.get(`${companyId}:${userId}`);
    return found ? { status: 200, body: { ...found, establishments: places.get(companyId) ?? [] } } : { status: 404 };
  });
  return {
    token,
    url: server.url,
    close: server.close,
    /** Devuelve la lista viva: cambiarla simula que el negocio desactivó o corrigió un establecimiento. */
    establishments(companyId: string) {
      const list = places.get(companyId) ?? [];
      places.set(companyId, list);
      return list;
    },
    add(companyId: string, userId: string, role: CompanyRole, verified: boolean) {
      members.set(`${companyId}:${userId}`, { role, verified });
    },
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}
