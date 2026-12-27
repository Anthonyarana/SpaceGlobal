// R2B fase 6 (spec 003, US5; FR-026 y FR-027): el historial de lo que hizo el personal en cuentas. El de negocios lo
// entrega svc-organizations: ningún servicio lee la base del otro. La tabla solo admite insertar y leer.
// Nunca salen correos, contraseñas, enlaces ni valores: solo códigos y nombres.
import { Injectable } from '@nestjs/common';
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityEntry,
  type ActivityList,
  type ActivityQuery,
  staffTerms,
  VIEW_ACTIONS,
} from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { StaffRolesService } from './staff-roles.service.js';

/** Lo que hizo alguien con el comando del servidor: no hay una cuenta que lo firme. */
const SERVER_REASONS = ['PRIMER_ADMINISTRADOR', 'RECUPERACION_DESDE_EL_SERVIDOR'];
/** En estas acciones el motivo guardado es el código de un rol. */
const ROLE_ACTIONS = new Set<string>([
  ActivityAction.ROLE_CREATED,
  ActivityAction.ROLE_CHANGED,
  ActivityAction.ROLE_DEACTIVATED,
  ActivityAction.ROLE_REACTIVATED,
  ActivityAction.ROLE_ASSIGNED,
  ActivityAction.ROLE_REMOVED,
]);

const codes = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);

@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly cipher: PersonalDataCipher,
    private readonly staffRoles: StaffRolesService,
  ) {}

  async list(actorId: string, query: ActivityQuery): Promise<ActivityList> {
    const roles = await this.staffRoles.list();
    const terms = staffTerms(roles, query);
    const internal = await this.prisma.user.findMany({
      where: { userType: 'INTERNO' },
      select: { id: true, nameEncrypted: true },
    });
    const where = {
      AND: [
        { OR: [{ actorId: { in: internal.map((u) => u.id) } }, { actorId: null, reason: { in: SERVER_REASONS } }] },
        query.person ? { actorId: query.person } : {},
        terms
          ? {
              OR: [
                // Un cargo que nadie ha tenido no muestra nada: Prisma ignora una lista vacía dentro de AND.
                { actorId: { in: [] } },
                ...terms.map((term) => ({
                  actorId: term.userId,
                  occurredAt: { gte: new Date(term.from), ...(term.until ? { lt: new Date(term.until) } : {}) },
                })),
              ],
            }
          : {},
        query.action ? { action: query.action } : {},
        query.onlyChanges ? { action: { notIn: [...VIEW_ACTIONS] } } : {},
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
    const [rows, total] = await Promise.all([
      this.prisma.activityLog.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * ACTIVITY_PAGE_SIZE,
        take: ACTIVITY_PAGE_SIZE,
      }),
      this.prisma.activityLog.count({ where }),
    ]);
    const subjects = await this.prisma.user.findMany({
      where: { id: { in: rows.flatMap((r) => (r.userId && r.userId !== r.actorId ? [r.userId] : [])) } },
      select: { id: true, nameEncrypted: true },
    });
    const names = new Map(
      [...internal, ...subjects].map((u) => [u.id, this.cipher.decrypt(u.nameEncrypted, 'usuario.nombre')]),
    );
    const roleNames = new Map(roles.map((r) => [r.code, r.name]));
    const items = rows.map((row): ActivityEntry => {
      const ofRole = ROLE_ACTIONS.has(row.action);
      const detail = row.detail as { agregados?: unknown; quitados?: unknown };
      return {
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        person: row.actorId ? (names.get(row.actorId) ?? null) : null,
        action: row.action,
        reason: ofRole ? null : row.reason,
        subject: row.userId && row.userId !== row.actorId ? (names.get(row.userId) ?? null) : null,
        place: null,
        role: ofRole && row.reason ? (roleNames.get(row.reason) ?? null) : null,
        added: codes(detail.agregados),
        removed: codes(detail.quitados),
      };
    });
    // Ver el historial también queda registrado; si no se puede, no se entrega.
    await this.activity.record({ action: ActivityAction.HISTORY_VIEWED, actorId, reason: 'HISTORIAL_DE_CUENTAS' });
    return {
      items,
      total,
      page: query.page,
      roles: roles.map(({ code, name, level }) => ({ code, name, level })),
      people: internal
        .filter((u) => terms?.some((term) => term.userId === u.id))
        .map((u) => ({ id: u.id, name: names.get(u.id) ?? '' }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    };
  }
}
