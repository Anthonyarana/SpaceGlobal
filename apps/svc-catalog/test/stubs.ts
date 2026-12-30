// Servidores falsos de las API internas de identidad y de organizaciones (contracts/internal-api.yaml de 004). Exigen
// su token como los reales, que se prueban en sus propios servicios.
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  type AvailabilityQuery,
  type CatalogEstablishment,
  type CompanyRole,
  halfHoursBetween,
  isOpen,
  type SlotReason,
} from '@spaceglobal/contracts';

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
  /** Lo que organizaciones sabe de cada negocio para el catálogo público. */
  const verifiedCompanies = new Set<string>();
  const suspendedCompanies = new Set<string>();
  /** Cuántos pares trajo cada consulta de visibilidad. */
  const visibility: number[] = [];
  const placesAsked: Array<{ country: string; division: string; city: string }> = [];
  const server = await serve(token, (path, body) => {
    if (path === '/internal/catalog/places') {
      const query = body as { country: string; division: string; city: string };
      placesAsked.push(query);
      const establishmentIds = [...places.entries()].flatMap(([companyId, list]) =>
        verifiedCompanies.has(companyId)
          ? list
              .filter((p) => p.active && p.country === query.country && p.division === query.division && p.city === query.city)
              .map((p) => p.establishmentId)
          : [],
      );
      return { status: 200, body: { establishmentIds } };
    }
    if (path === '/internal/catalog/visibility') {
      const { pairs } = body as { pairs: Array<{ companyId: string; establishmentId: string }> };
      visibility.push(pairs.length);
      if (pairs.length > 100) return { status: 400 };
      const visible = pairs.flatMap(({ companyId, establishmentId }) =>
        verifiedCompanies.has(companyId)
          ? (places.get(companyId) ?? []).filter((p) => p.establishmentId === establishmentId && p.active)
          : [],
      );
      return { status: 200, body: { visible } };
    }
    if (path !== '/internal/catalog/access') return { status: 404 };
    const { userId, companyId } = body as { userId: string; companyId: string };
    const found = members.get(`${companyId}:${userId}`);
    const suspended = suspendedCompanies.has(companyId);
    return found
      ? { status: 200, body: { ...found, suspended, establishments: places.get(companyId) ?? [] } }
      : { status: 404 };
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
    /** Suspendido por el personal: ni verificado ni puede poner su nombre. */
    suspend(companyId: string) {
      suspendedCompanies.add(companyId);
      this.verify(companyId, false);
    },
    visibility,
    /** Las ciudades por las que se preguntó. */
    placesAsked,
    /** Suspende o devuelve la verificación, como haría el personal. */
    verify(companyId: string, verified: boolean) {
      if (verified) verifiedCompanies.add(companyId);
      else verifiedCompanies.delete(companyId);
      for (const [key, member] of members) if (key.startsWith(`${companyId}:`)) member.verified = verified;
    },
    add(companyId: string, userId: string, role: CompanyRole, verified: boolean) {
      if (verified) verifiedCompanies.add(companyId);
      members.set(`${companyId}:${userId}`, { role, verified });
    },
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}

/** R3 fase 7: el resumen de horarios de svc-reservations. Sin horario puesto, el recurso no tiene tramos. */
export async function startReservationsStub() {
  const token = 'token-del-catalogo-ante-reservas-0123456789';
  const schedules = new Map<string, Array<{ day: number; start: string; durationMinutes: number }>>();
  /** `${recurso}:${media hora}` → por qué no se puede usar. */
  const reasons = new Map<string, SlotReason>();
  const busy = new Map<string, Array<{ from: string; to: string; unitIds: string[] }>>();
  /** Lo que el catálogo preguntó sobre periodos. */
  const asked: AvailabilityQuery[] = [];
  /** R4 fase 5: los permisos pedidos antes de un cambio, en orden. */
  const changes: {
    asked: Array<Record<string, unknown>>;
    finished: Array<{ changeId: string; applied: boolean }>;
    /** Con qué se responde en lugar de dar el permiso. */
    refuse?: Answer;
    /** Para hacer algo mientras el catálogo espera el permiso. */
    meanwhile?: () => Promise<void> | void;
    /** Como reservas: un cambio a la vez por recurso. */
    open: Map<string, string>;
  } = { asked: [], finished: [], open: new Map() };
  const busyAnswer = { status: 503, body: { code: 'CHANGE_BUSY' } };
  let version = 0;
  const server = await serve(token, async (path, body) => {
    if (path === '/internal/changes/version') {
      const { scope } = body as { scope: { resourceId: string } };
      return changes.open.has(scope.resourceId) ? busyAnswer : { status: 200, body: { version } };
    }
    if (path === '/internal/changes/prepare') {
      const { resourceId } = (body as { scope: { resourceId: string } }).scope;
      if (changes.open.has(resourceId)) return busyAnswer;
      changes.asked.push(body as Record<string, unknown>);
      if (changes.refuse) return changes.refuse;
      const changeId = randomUUID();
      changes.open.set(resourceId, changeId);
      version += 1;
      await changes.meanwhile?.();
      return { status: 200, body: { changeId } };
    }
    if (path === '/internal/changes/finish') {
      const done = body as { changeId: string; applied: boolean };
      changes.finished.push(done);
      for (const [resourceId, open] of changes.open) if (open === done.changeId) changes.open.delete(resourceId);
      return { status: 204 };
    }
    if (path === '/internal/availability') {
      asked.push(body as AvailabilityQuery);
      const { resources, from, to } = body as AvailabilityQuery;
      const answer = resources.map(({ resourceId }) => ({
        resourceId,
        slots: halfHoursBetween(from, to)
          .filter((start) => isOpen(schedules.get(resourceId) ?? [], start))
          .map((start) => {
            const reason = reasons.get(`${resourceId}:${start}`);
            return { start, ...(reason ? { reason } : {}) };
          }),
        busy: (busy.get(resourceId) ?? []).filter((b) => b.from < to && b.to > from),
      }));
      return { status: 200, body: { resources: answer } };
    }
    if (path !== '/internal/schedules/summary') return { status: 404 };
    const ranges = schedules.get((body as { resourceId: string }).resourceId) ?? [];
    return {
      status: 200,
      body: { ranges, longestMinutes: Math.max(0, ...ranges.map((r) => r.durationMinutes)) },
    };
  });
  return {
    token,
    url: server.url,
    close: server.close,
    schedules,
    reasons,
    busy,
    asked,
    changes,
    set down(value: boolean) {
      server.state.down = value;
    },
  };
}
