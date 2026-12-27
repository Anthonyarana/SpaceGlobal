// R2 T124: servidor falso de la API interna de svc-identity (contracts/identity-api-r2.yaml, /internal/*), para las
// pruebas de integración de svc-organizations. Exige el token de servicio como el real y responde lo que cada
// prueba le indique. La API real y sus pruebas llegan en la Fase 7.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { StaffRole } from '@spaceglobal/contracts';

export interface StubSession {
  userId: string;
  accountType?: 'CUSTOMER' | 'INTERNAL';
  permissions?: string[];
  countryRequired?: boolean;
  legalPending?: boolean;
  expiresAt?: string;
}

export interface StubUser {
  userId: string;
  name: string;
  email?: string;
}

export interface IdentityStub {
  url: string;
  token: string;
  /** Sesiones vigentes por valor de la cookie. */
  sessions: Map<string, StubSession>;
  users: Map<string, StubUser>;
  /** Los cargos del personal y quién los tuvo. */
  staffRoles: StaffRole[];
  /** Cuentas que todavía no vieron el aviso de privacidad vigente. */
  withoutNotice: Set<string>;
  /** Peticiones recibidas, para comprobar qué se pidió (sin guardar el token de servicio). */
  calls: Array<{ path: string; body: unknown }>;
  /** Simula que identidad no responde. */
  down: boolean;
  close(): Promise<void>;
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as unknown) : null;
}

export async function startIdentityStub(token = 'token-de-servicio-solo-para-pruebas-0123456789'): Promise<IdentityStub> {
  const stub: Omit<IdentityStub, 'url' | 'close'> = { token, sessions: new Map(), users: new Map(), staffRoles: [], withoutNotice: new Set(), calls: [], down: false };

  const server: Server = createServer((req, res) => {
    void (async () => {
      const send = (status: number, body?: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(body === undefined ? '' : JSON.stringify(body));
      };
      if (stub.down) return send(503);
      if (req.headers.authorization !== `Bearer ${stub.token}`) return send(403);
      const body = await readJson(req);
      stub.calls.push({ path: req.url ?? '', body });

      if (req.method === 'POST' && req.url === '/internal/sessions/verify') {
        const token = (body as { sessionToken?: unknown } | null)?.sessionToken;
        const session = typeof token === 'string' ? stub.sessions.get(token) : undefined;
        if (!session) return send(401);
        return send(200, {
          userId: session.userId,
          countryRequired: session.countryRequired ?? false,
          legalPending: session.legalPending ?? false,
          accountType: session.accountType ?? 'CUSTOMER',
          permissions: session.permissions ?? [],
          expiresAt: session.expiresAt ?? new Date(Date.now() + 3600_000).toISOString(),
        });
      }
      if (req.method === 'POST' && req.url === '/internal/users/display') {
        const { userIds = [], fields = [] } = (body ?? {}) as { userIds?: string[]; fields?: string[] };
        const out = userIds.flatMap((id) => {
          const user = stub.users.get(id);
          if (!user) return [];
          return [{ userId: user.userId, name: user.name, ...(fields.includes('email') && user.email ? { email: user.email } : {}) }];
        });
        return send(200, out);
      }
      if (req.method === 'POST' && req.url === '/internal/users/staff-roles') return send(200, stub.staffRoles);
      if (req.method === 'POST' && req.url === '/internal/users/privacy-notice') {
        const { userId = '' } = (body ?? {}) as { userId?: string };
        return send(200, { shown: !stub.withoutNotice.has(userId) });
      }
      return send(404);
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return Object.assign(stub, {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  });
}
