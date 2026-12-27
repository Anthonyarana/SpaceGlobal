// R2B fase 6 (spec 003, US5 y US6): el historial de lo que hizo el personal con los negocios y cuántos negocios tiene
// una persona. Los nombres de las personas los da svc-identity por su API: este servicio no lee su base.
// Nunca salen los motivos escritos (van cifrados en otras tablas) ni correos: solo códigos y nombres.
import { Injectable } from '@nestjs/common';
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityEntry,
  type ActivityList,
  type CompanyActivityQuery,
  type CustomerCompanies,
  STAFF_ORGANIZATION_ACTIONS,
  staffTerms,
  VIEW_ACTIONS,
} from '@spaceglobal/contracts';
import { ActivityService } from '../activity/activity.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

/** El máximo de personas por consulta a identidad. */
const CHUNK = 200;

interface Row {
  id: string;
  occurredAt: Date;
  actorUserId: string | null;
  type: string;
  reason: string | null;
  legalName: Uint8Array | null;
  country: string | null;
  division: string | null;
  city: string | null;
}

@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly activity: ActivityService,
    private readonly identity: IdentityClient,
  ) {}

  async list(userId: string, query: CompanyActivityQuery): Promise<ActivityList> {
    const roles = await this.identity.staffRoles();
    const terms = staffTerms(roles, query);
    const filters = [Prisma.sql`a.tipo = ANY(${[...STAFF_ORGANIZATION_ACTIONS]})`];
    if (query.person) filters.push(Prisma.sql`a.actor_usuario_id = ${query.person}::uuid`);
    if (terms) {
      filters.push(Prisma.sql`EXISTS (
        SELECT 1 FROM unnest(
          ${terms.map((term) => term.userId)}::uuid[],
          ${terms.map((term) => term.from)}::timestamptz[],
          ${terms.map((term) => term.until)}::timestamptz[]
        ) AS cargo(persona, desde, hasta)
        WHERE cargo.persona = a.actor_usuario_id AND a.ocurrido_en >= cargo.desde
          AND (cargo.hasta IS NULL OR a.ocurrido_en < cargo.hasta))`);
    }
    if (query.action) filters.push(Prisma.sql`a.tipo = ${query.action}`);
    if (query.onlyChanges) filters.push(Prisma.sql`NOT a.tipo = ANY(${[...VIEW_ACTIONS]})`);
    if (query.from) filters.push(Prisma.sql`a.ocurrido_en >= ${query.from}::timestamptz`);
    if (query.to) filters.push(Prisma.sql`a.ocurrido_en < ${query.to}::timestamptz`);
    if (query.country) filters.push(Prisma.sql`e.pais_codigo = ${query.country}`);
    if (query.division) filters.push(Prisma.sql`e.division_codigo = ${query.division}`);
    if (query.city) filters.push(Prisma.sql`e.ciudad_codigo = ${query.city}`);
    // Lo que no es de un negocio concreto (abrir la lista, ver el historial) no tiene lugar: con ese filtro no sale.
    const source = Prisma.sql`FROM organizacion.registro_actividad a
      LEFT JOIN organizacion.empresa e ON e.id = a.empresa_id
      WHERE ${Prisma.join(filters, ' AND ')}`;
    const [rows, [count]] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`
        SELECT a.id, a.ocurrido_en AS "occurredAt", a.actor_usuario_id AS "actorUserId", a.tipo AS "type",
               a.motivo AS "reason", e.razon_social_cifrada AS "legalName", e.pais_codigo AS "country",
               e.division_codigo AS "division", e.ciudad_codigo AS "city"
        ${source}
        ORDER BY a.ocurrido_en DESC, a.id DESC
        LIMIT ${ACTIVITY_PAGE_SIZE} OFFSET ${(query.page - 1) * ACTIVITY_PAGE_SIZE}`,
      this.prisma.$queryRaw<Array<{ total: number }>>`SELECT count(*)::int AS total ${source}`,
    ]);
    // Solo los nombres que se van a mostrar: los de esta página y, si se eligió un cargo, los de quienes lo tuvieron.
    const holders = new Set(terms?.map((term) => term.userId));
    const names = await this.names(userId, [
      ...new Set([...holders, ...rows.flatMap((r) => (r.actorUserId ? [r.actorUserId] : []))]),
    ]);
    const items = rows.map(
      (row): ActivityEntry => ({
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        person: row.actorUserId ? (names.get(row.actorUserId) ?? null) : null,
        action: row.type,
        reason: row.reason,
        subject: this.companyName(row.legalName),
        place:
          row.country && row.division && row.city
            ? { country: row.country, division: row.division, city: row.city }
            : null,
        role: null,
        added: [],
        removed: [],
      }),
    );
    // Ver el historial también queda registrado; si no se puede, no se entrega.
    await this.activity.record({ type: 'HISTORIAL_CONSULTADO', actorUserId: userId });
    return {
      items,
      total: count?.total ?? 0,
      page: query.page,
      roles: roles.map(({ code, name, level }) => ({ code, name, level })),
      people: [...names]
        .filter(([id]) => holders.has(id))
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    };
  }

  /** Cuántos negocios tiene ahora una persona (spec 003, US6, escenario 1). */
  async companiesOf(userId: string): Promise<CustomerCompanies> {
    return { companies: await this.prisma.member.count({ where: { userId, until: null } }) };
  }

  private async names(requesterUserId: string, ids: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let start = 0; start < ids.length; start += CHUNK) {
      const users = await this.identity.displayUsers({
        requesterUserId,
        purpose: 'STAFF_ACTIVITY',
        fields: ['name'],
        userIds: ids.slice(start, start + CHUNK),
      });
      for (const user of users) if (user.name) names.set(user.userId, user.name);
    }
    return names;
  }

  private companyName(encrypted: Uint8Array | null): string | null {
    if (!encrypted) return null;
    try {
      return this.crypto.decrypt(encrypted, 'empresa.razon_social');
    } catch {
      // Un nombre que no se puede leer no impide ver quién hizo qué.
      return null;
    }
  }
}
