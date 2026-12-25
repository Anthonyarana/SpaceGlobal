// R2 T204 y T206: invitar, ver, aceptar, rechazar y cancelar (FR-017 a FR-020, FR-040, FR-046). El valor del
// enlace solo existe en la respuesta de creación y en el cuerpo de quien lo abre; nunca se guarda ni se registra.
import { Inject, Injectable } from '@nestjs/common';
import {
  CompanyProblemCode,
  type CompanyRole,
  type CompanySummary,
  type CreatedInvitation,
  type DisplayPurpose,
  type Invitation,
  type InvitationInput,
  type InvitationPreview,
  type InvitationStatus,
} from '@spaceglobal/contracts';
import { type Clock, CLOCK, ProblemException, Problems } from '@spaceglobal/service-kit';
import { ActivityService } from '../activity/activity.service.js';
import { CompaniesService } from '../companies/companies.service.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { hashInvitationToken, newInvitationToken } from './invitation-token.js';
import { lockCompany, PENDING, resolvePending } from './invitations.repository.js';

const WEEK_MS = 7 * 24 * 3600 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN = 'ADMINISTRADORA';
const DISPLAY_BATCH = 200;

const toRole = (value: string): CompanyRole => (value === ADMIN ? 'ADMINISTRATOR' : 'MEMBER');

const problem = (status: number, code: string, title: string) => new ProblemException({ status, code, title });
/** Aceptada, rechazada, vencida, cancelada o inexistente responden igual (FR-040). */
const notAvailable = () =>
  problem(404, CompanyProblemCode.INVITATION_NOT_AVAILABLE, 'La invitación no está disponible');

const STATUS: Record<string, InvitationStatus> = {
  ACEPTADA: 'ACCEPTED',
  RECHAZADA: 'REJECTED',
  CANCELADA: 'CANCELLED',
};

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityClient,
    private readonly activity: ActivityService,
    private readonly companies: CompaniesService,
    private readonly crypto: CompanyCrypto,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(userId: string, companyId: string, input: InvitationInput): Promise<CreatedInvitation> {
    const { token, hash } = newInvitationToken();
    const row = await this.asAdministrator(companyId, userId, async (tx) => {
      const now = this.clock.now();
      const created = await tx.invitation.create({
        data: {
          companyId,
          tokenHash: hash,
          role: input.role === 'ADMINISTRATOR' ? ADMIN : 'MIEMBRO',
          createdBy: userId,
          createdAt: now,
          expiresAt: new Date(now.getTime() + WEEK_MS),
        },
      });
      await this.activity.record(
        { type: 'INVITACION_CREADA', actorUserId: userId, companyId, objectId: created.id, detail: { papel: created.role } },
        tx,
      );
      return created;
    });
    return {
      id: row.id,
      link: `${this.config.allowedOrigins[0]}/invitacion#t=${token}`,
      role: toRole(row.role),
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  async list(userId: string, companyId: string): Promise<Invitation[]> {
    const rows = await this.prisma.invitation.findMany({
      where: { companyId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const acceptedBy = (row: (typeof rows)[number]) => (row.status === 'ACEPTADA' ? row.resolvedBy : null);
    const names = await this.names(
      'INVITATION_LIST',
      rows.flatMap((r) => [r.createdBy, acceptedBy(r)]),
      userId,
    );
    const now = this.clock.now();
    return rows.map((row) => {
      const accepted = acceptedBy(row);
      return {
        id: row.id,
        role: toRole(row.role),
        status: STATUS[row.status] ?? (row.expiresAt > now ? 'PENDING' : 'EXPIRED'),
        createdByName: names.get(row.createdBy) ?? '',
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        ...(accepted ? { acceptedByName: names.get(accepted) ?? '' } : {}),
        ...(row.resolvedAt ? { resolvedAt: row.resolvedAt.toISOString() } : {}),
      };
    });
  }

  async cancel(userId: string, companyId: string, invitationId: string): Promise<void> {
    await this.asAdministrator(companyId, userId, async (tx) => {
      const row = UUID.test(invitationId)
        ? await tx.invitation.findFirst({ where: { id: invitationId, companyId } })
        : null;
      if (!row) throw Problems.notFound();
      const now = this.clock.now();
      if (row.expiresAt <= now || !(await resolvePending(tx, row.id, 'CANCELADA', userId, now))) {
        throw problem(409, CompanyProblemCode.INVITATION_NOT_PENDING, 'La invitación ya no está pendiente');
      }
      await this.activity.record(
        {
          type: 'INVITACION_CANCELADA',
          actorUserId: userId,
          companyId,
          objectId: row.id,
          reason: 'CANCELADA_POR_ADMINISTRADORA',
        },
        tx,
      );
    });
  }

  async preview(token: string): Promise<InvitationPreview> {
    const row = await this.prisma.invitation.findFirst({
      where: { tokenHash: hashInvitationToken(token), status: PENDING, expiresAt: { gt: this.clock.now() } },
      include: { company: true },
    });
    if (!row) throw notAvailable();
    const names = await this.names('INVITATION_PREVIEW', [row.createdBy]);
    return {
      legalName: this.crypto.decrypt(row.company.legalNameEncrypted, 'empresa.razon_social'),
      role: toRole(row.role),
      invitedByName: names.get(row.createdBy) ?? '',
    };
  }

  async accept(userId: string, token: string): Promise<CompanySummary> {
    const companyId = await this.resolve(token, async (tx, invitation, now) => {
      const member = await tx.member.findFirst({ where: { companyId: invitation.companyId, userId, until: null } });
      // La invitación sigue pendiente para otra persona.
      if (member) throw problem(409, CompanyProblemCode.ALREADY_MEMBER, 'Ya perteneces a este negocio');
      if (!(await resolvePending(tx, invitation.id, 'ACEPTADA', userId, now))) throw notAvailable();
      const created = await tx.member.create({
        data: { companyId: invitation.companyId, userId, role: invitation.role, since: now },
      });
      await this.activity.record(
        {
          type: 'INVITACION_ACEPTADA',
          actorUserId: userId,
          companyId: invitation.companyId,
          objectId: invitation.id,
          detail: { miembro: created.id, papel: invitation.role },
        },
        tx,
      );
    });
    const summary = (await this.companies.list(userId)).find((c) => c.id === companyId);
    if (!summary) throw Problems.notFound();
    return summary;
  }

  async reject(userId: string, token: string): Promise<void> {
    await this.resolve(token, async (tx, invitation, now) => {
      if (!(await resolvePending(tx, invitation.id, 'RECHAZADA', userId, now))) throw notAvailable();
      await this.activity.record(
        { type: 'INVITACION_RECHAZADA', actorUserId: userId, companyId: invitation.companyId, objectId: invitation.id },
        tx,
      );
    });
  }

  /** Busca la invitación del enlace y trabaja con ella, ya con el negocio bloqueado. Devuelve el negocio. */
  private async resolve(
    token: string,
    work: (tx: PrismaTx, invitation: { id: string; companyId: string; role: string }, now: Date) => Promise<void>,
  ): Promise<string> {
    const tokenHash = hashInvitationToken(token);
    const found = await this.prisma.invitation.findUnique({ where: { tokenHash }, select: { companyId: true } });
    if (!found) throw notAvailable();
    await this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, found.companyId);
      const now = this.clock.now();
      const invitation = await tx.invitation.findFirst({
        where: { tokenHash, status: PENDING, expiresAt: { gt: now } },
      });
      if (!invitation) throw notAvailable();
      await work(tx, invitation, now);
    });
    return found.companyId;
  }

  /** Con el negocio bloqueado, y el papel leído después del bloqueo: no se invita durante el propio retiro. */
  private asAdministrator<T>(companyId: string, userId: string, work: (tx: PrismaTx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const actor = await tx.member.findFirst({ where: { companyId, userId, until: null } });
      if (!actor) throw Problems.notFound();
      if (actor.role !== ADMIN) throw problem(403, CompanyProblemCode.FORBIDDEN_ROLE, 'No puedes hacerlo');
      return work(tx);
    });
  }

  private async names(purpose: DisplayPurpose, ids: (string | null)[], requesterUserId?: string) {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))];
    const names = new Map<string, string>();
    for (let i = 0; i < unique.length; i += DISPLAY_BATCH) {
      const found = await this.identity.displayUsers({
        ...(requesterUserId ? { requesterUserId } : {}),
        purpose,
        fields: ['name'],
        userIds: unique.slice(i, i + DISPLAY_BATCH),
      });
      for (const user of found) if (user.name) names.set(user.userId, user.name);
    }
    return names;
  }
}
