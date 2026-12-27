// R2B fase 6 (spec 003, US5 y US6): el historial de lo que hizo el personal con los negocios y cuántos negocios tiene
// una persona. Los nombres de las personas los da svc-identity por su API: este servicio no lee su base.
// Nunca salen los motivos escritos (van cifrados en otras tablas) ni correos: solo códigos y nombres.
import { Injectable } from '@nestjs/common';
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityEntry,
  type ActivityList,
  type ActivityQuery,
  type CustomerCompanies,
  STAFF_ORGANIZATION_ACTIONS,
} from '@spaceglobal/contracts';
import { ActivityService } from '../activity/activity.service.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

/** El máximo de personas por consulta a identidad. */
const CHUNK = 200;

@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly activity: ActivityService,
    private readonly identity: IdentityClient,
  ) {}

  async list(userId: string, query: ActivityQuery): Promise<ActivityList> {
    const staff = { type: { in: [...STAFF_ORGANIZATION_ACTIONS] } };
    const where = {
      AND: [
        staff,
        query.person ? { actorUserId: query.person } : {},
        query.action ? { type: query.action } : {},
        query.from || query.to
          ? {
              occurredAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lt: new Date(query.to) } : {}),
              },
            }
          : {},
      ],
    };
    const [rows, total, actors] = await Promise.all([
      this.prisma.activityLog.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * ACTIVITY_PAGE_SIZE,
        take: ACTIVITY_PAGE_SIZE,
      }),
      this.prisma.activityLog.count({ where }),
      this.prisma.activityLog.findMany({
        where: { ...staff, actorUserId: { not: null } },
        distinct: ['actorUserId'],
        select: { actorUserId: true },
      }),
    ]);
    const names = await this.names(
      userId,
      actors.flatMap((a) => (a.actorUserId ? [a.actorUserId] : [])),
    );
    const companies = await this.companyNames(rows.flatMap((r) => (r.companyId ? [r.companyId] : [])));
    const items = rows.map(
      (row): ActivityEntry => ({
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        person: row.actorUserId ? (names.get(row.actorUserId) ?? null) : null,
        action: row.type,
        reason: row.reason,
        subject: row.companyId ? (companies.get(row.companyId) ?? null) : null,
        role: null,
        added: [],
        removed: [],
      }),
    );
    // Ver el historial también queda registrado; si no se puede, no se entrega.
    await this.activity.record({ type: 'HISTORIAL_CONSULTADO', actorUserId: userId });
    return {
      items,
      total,
      page: query.page,
      people: [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es')),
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

  private async companyNames(ids: string[]): Promise<Map<string, string>> {
    const companies = await this.prisma.company.findMany({
      where: { id: { in: ids } },
      select: { id: true, legalNameEncrypted: true },
    });
    const names = new Map<string, string>();
    for (const company of companies) {
      try {
        names.set(company.id, this.crypto.decrypt(company.legalNameEncrypted, 'empresa.razon_social'));
      } catch {
        // Un nombre que no se puede leer no impide ver quién hizo qué.
      }
    }
    return names;
  }
}
