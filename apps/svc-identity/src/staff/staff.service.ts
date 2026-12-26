// R2B fase 3 (spec 003, US2): cuentas internas. Los cambios van por `asAdministrator`, que mantiene al menos un
// administrador general activo (FR-010) porque además nadie puede cambiarse a sí mismo (FR-011).
import { Inject, Injectable } from '@nestjs/common';
import {
  AccountProblemCode,
  type ActivationLink,
  type CreateStaff,
  type DeactivationReason,
  type StaffAccount,
  StaffProblemCode,
} from '@spaceglobal/contracts';
import { ActivationService } from '../activations/activation.service.js';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { Fingerprinter, PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { asAdministrator } from './as-administrator.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const conflict = (code: string, title: string) => new ProblemException({ status: 409, code, title });
const ownAccount = () => conflict(StaffProblemCode.OWN_ACCOUNT, 'No puedes hacer ese cambio en tu propia cuenta');
const deactivated = () => conflict(StaffProblemCode.ACCOUNT_DEACTIVATED, 'La cuenta está desactivada');
const emailTaken = () => conflict(AccountProblemCode.EMAIL_ALREADY_REGISTERED, 'Ese correo ya tiene una cuenta');

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activations: ActivationService,
    private readonly activity: ActivityService,
    private readonly cipher: PersonalDataCipher,
    private readonly fingerprinter: Fingerprinter,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'allowedOrigins'>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Nombre y correo son datos personales: la consulta queda registrada, y si no se puede, no se entrega. */
  async list(actorId: string): Promise<StaffAccount[]> {
    const users = await this.prisma.user.findMany({
      where: { userType: 'INTERNO' },
      select: {
        id: true,
        nameEncrypted: true,
        emailEncrypted: true,
        status: true,
        credential: { select: { invalidatedAt: true } },
        roles: { where: { validFrom: { lte: this.clock.now() }, validUntil: null }, select: { role: { select: { code: true } } } },
      },
    });
    const logins = await this.prisma.activityLog.groupBy({
      by: ['userId'],
      where: { action: ActivityAction.LOGIN_SUCCEEDED, userId: { in: users.map((u) => u.id) } },
      _max: { occurredAt: true },
    });
    const lastAccess = new Map(logins.map((l) => [l.userId, l._max.occurredAt]));
    await this.activity.record({
      action: ActivityAction.PERSONAL_DATA_READ,
      actorId,
      reason: 'LISTA_DE_CUENTAS_INTERNAS',
      detail: { cantidad: users.length },
    });
    return users
      .map((u): StaffAccount => ({
        id: u.id,
        fullName: this.cipher.decrypt(u.nameEncrypted, 'usuario.nombre'),
        email: this.cipher.decrypt(u.emailEncrypted, 'usuario.correo'),
        status:
          u.status !== 'ACTIVO' ? 'DEACTIVATED' : u.credential && !u.credential.invalidatedAt ? 'ACTIVE' : 'PENDING',
        roles: [...new Set(u.roles.map((r) => r.role.code))].sort(),
        lastAccessAt: lastAccess.get(u.id)?.toISOString() ?? null,
        self: u.id === actorId,
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
  }

  async create(actorId: string, input: CreateStaff): Promise<ActivationLink & { id: string }> {
    const emailIndex = toBytes(this.fingerprinter.email(input.email));
    try {
      return await this.change(actorId, async (tx) => {
        if (await tx.user.findUnique({ where: { emailIndex }, select: { id: true } })) throw emailTaken();
        const user = await tx.user.create({
          data: {
            userType: 'INTERNO',
            nameEncrypted: toBytes(this.cipher.encrypt(input.fullName, 'usuario.nombre')),
            emailEncrypted: toBytes(this.cipher.encrypt(input.email, 'usuario.correo')),
            emailIndex,
          },
          select: { id: true },
        });
        await this.activity.record({ action: ActivityAction.STAFF_CREATED, userId: user.id, actorId }, tx);
        await this.assign(tx, actorId, user.id, input.roles);
        return { id: user.id, ...this.link(await this.activations.issue(tx, user.id, actorId)) };
      });
    } catch (error) {
      // Alguien registró ese correo como cliente mientras tanto: decide la base.
      if ((error as { code?: string }).code === 'P2002') throw emailTaken();
      throw error;
    }
  }

  setRoles(actorId: string, userId: string, roles: string[]): Promise<void> {
    return this.change(actorId, async (tx) => {
      await this.other(tx, actorId, userId);
      const current = await tx.userRole.findMany({
        where: { userId, validUntil: null },
        select: { role: { select: { code: true } } },
      });
      const have = current.map((r) => r.role.code);
      await this.assign(tx, actorId, userId, roles.filter((r) => !have.includes(r)));
      for (const code of have.filter((c) => !roles.includes(c))) {
        // La fecha de fin es la de la base. GREATEST cumple la regla "fin posterior al inicio" si el rol es de este
        // mismo instante. Nada se borra.
        await tx.$executeRaw`
          UPDATE "identidad"."usuario_rol" ur
             SET "vigente_hasta" = GREATEST(clock_timestamp(), ur."vigente_desde" + interval '1 microsecond')
            FROM "identidad"."rol" r
           WHERE r."id" = ur."rol_id" AND r."codigo" = ${code}
             AND ur."usuario_id" = ${userId}::uuid AND ur."vigente_hasta" IS NULL`;
        await this.activity.record({ action: ActivityAction.ROLE_REMOVED, userId, actorId, reason: code }, tx);
      }
    });
  }

  /** Para quien olvidó su contraseña o perdió su enlace (FR-009). */
  newLink(actorId: string, userId: string): Promise<ActivationLink> {
    return this.change(actorId, async (tx) => {
      const target = await this.other(tx, actorId, userId);
      if (target.status !== 'ACTIVO') throw deactivated();
      return this.link(await this.activations.reset(tx, userId, actorId));
    });
  }

  deactivate(actorId: string, userId: string, reason: DeactivationReason): Promise<void> {
    return this.change(actorId, async (tx) => {
      const target = await this.other(tx, actorId, userId);
      if (target.status !== 'ACTIVO') throw deactivated();
      await tx.user.update({ where: { id: userId }, data: { status: 'SUSPENDIDO', version: { increment: 1 } } });
      await this.activations.annul(tx, userId);
      await this.activity.record({ action: ActivityAction.ACCOUNT_DEACTIVATED, userId, actorId, reason }, tx);
      await this.activations.closeSessions(tx, userId, actorId, 'CUENTA_DESACTIVADA');
    });
  }

  /** Vuelve con su misma contraseña y sus roles. Las sesiones que se cerraron siguen cerradas. */
  reactivate(actorId: string, userId: string): Promise<void> {
    return this.change(actorId, async (tx) => {
      const target = await this.other(tx, actorId, userId);
      if (target.status === 'ACTIVO') return;
      await tx.user.update({ where: { id: userId }, data: { status: 'ACTIVO', version: { increment: 1 } } });
      await this.activity.record({ action: ActivityAction.ACCOUNT_REACTIVATED, userId, actorId }, tx);
    });
  }

  private change<T>(actorId: string, work: (tx: PrismaTx) => Promise<T>): Promise<T> {
    return asAdministrator(this.prisma, this.clock, actorId, work);
  }

  /** La cuenta interna sobre la que se actúa, que no puede ser la propia. */
  private async other(tx: PrismaTx, actorId: string, userId: string) {
    const target = UUID.test(userId)
      ? await tx.user.findFirst({ where: { id: userId, userType: 'INTERNO' }, select: { id: true, status: true } })
      : null;
    if (!target) throw Problems.notFound();
    if (target.id === actorId) throw ownAccount();
    return target;
  }

  private async assign(tx: PrismaTx, actorId: string, userId: string, codes: string[]): Promise<void> {
    if (codes.length === 0) return;
    // Los roles salen de la base: activos y nunca el de cliente. Cambiar roles usa este mismo candado.
    const roles = await tx.role.findMany({
      where: { code: { in: codes, not: 'CLIENTE' }, active: true },
      select: { id: true, code: true },
    });
    if (roles.length !== codes.length) {
      throw conflict(StaffProblemCode.ROLE_UNAVAILABLE, 'Ese rol no existe o está desactivado');
    }
    for (const role of roles) {
      await tx.userRole.create({
        data: { userId, roleId: role.id, validFrom: this.clock.now(), assignedBy: actorId },
      });
      await this.activity.record({ action: ActivityAction.ROLE_ASSIGNED, userId, actorId, reason: role.code }, tx);
    }
  }

  private link({ token, expiresAt }: { token: string; expiresAt: Date }): ActivationLink {
    return { link: `${this.config.allowedOrigins[0]}/activar#t=${token}`, expiresAt: expiresAt.toISOString() };
  }
}
