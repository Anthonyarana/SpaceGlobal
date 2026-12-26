// R2B fase 2 (spec 003, FR-007 y FR-009): el primer administrador general y la activación por enlace.
// El valor del enlace solo existe en la respuesta de quien lo genera: la base guarda su SHA-256 y nada lo registra.
import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ActivateAccount, ActivationPreview } from '@spaceglobal/contracts';
import { checkPassword } from '../accounts/password-policy.js';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { PasswordHasher } from '../infrastructure/crypto/password-hasher.js';
import { Fingerprinter, PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const ACTIVATION_TTL_MS = 48 * 60 * 60 * 1000;
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const ADMIN = 'ADMIN_GENERAL';
const hashOf = (token: string) => new Uint8Array(createHash('sha256').update(token, 'utf8').digest());

export type FirstAdminResult =
  | { outcome: 'created' | 'renewed'; token: string; expiresAt: Date }
  /** Ya hay un administrador general activo: los demás se crean desde el panel. */
  | { outcome: 'activeExists' }
  /** Hay uno sin activar con otro correo. */
  | { outcome: 'pendingOtherEmail' }
  | { outcome: 'emailTaken' };

/**
 * Candado de los cambios sobre cuentas internas (FR-010): se hacen de uno en uno, así cada uno ve el resultado del
 * anterior. Dura hasta que termina la transacción.
 */
export async function lockAdministrators(tx: PrismaTx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('identidad.ultimo_administrador'))`;
}

@Injectable()
export class ActivationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly hasher: PasswordHasher,
    private readonly cipher: PersonalDataCipher,
    private readonly fingerprinter: Fingerprinter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** `fullName` y `email` ya validados. El candado hace que dos ejecuciones a la vez no creen dos. */
  createFirstAdmin(input: { fullName: string; email: string }): Promise<FirstAdminResult> {
    return this.prisma.$transaction(async (tx) => {
      await lockAdministrators(tx);
      const now = this.clock.now();
      const admins = await tx.user.findMany({
        where: {
          userType: 'INTERNO',
          status: 'ACTIVO',
          roles: {
            some: { role: { code: ADMIN }, validFrom: { lte: now }, validUntil: null },
          },
        },
        select: { id: true, emailIndex: true, credential: { select: { invalidatedAt: true } } },
      });
      // Sin contraseña que sirva todavía no está activo (no ha abierto su enlace).
      if (admins.some((a) => a.credential && !a.credential.invalidatedAt)) return { outcome: 'activeExists' };

      const emailIndex = toBytes(this.fingerprinter.email(input.email));
      if (admins.length > 0) {
        const same = admins.find((a) => Buffer.from(a.emailIndex).equals(Buffer.from(emailIndex)));
        if (!same) return { outcome: 'pendingOtherEmail' };
        return { outcome: 'renewed', ...(await this.issue(tx, same.id, null)) };
      }
      if (await tx.user.findUnique({ where: { emailIndex }, select: { id: true } })) return { outcome: 'emailTaken' };

      const role = await tx.role.findUniqueOrThrow({ where: { code: ADMIN }, select: { id: true } });
      const user = await tx.user.create({
        data: {
          userType: 'INTERNO',
          nameEncrypted: toBytes(this.cipher.encrypt(input.fullName, 'usuario.nombre')),
          emailEncrypted: toBytes(this.cipher.encrypt(input.email, 'usuario.correo')),
          emailIndex,
        },
        select: { id: true },
      });
      await tx.userRole.create({ data: { userId: user.id, roleId: role.id, validFrom: now, assignedBy: user.id } });
      await this.activity.record(
        { action: ActivityAction.STAFF_CREATED, userId: user.id, reason: 'PRIMER_ADMINISTRADOR' },
        tx,
      );
      return { outcome: 'created', ...(await this.issue(tx, user.id, null)) };
    });
  }

  /**
   * Recuperación desde el servidor: el único administrador general olvidó su contraseña y nadie puede generarle un
   * enlace desde el panel. Solo para un administrador general que ya existe y no está desactivado.
   */
  recoverAdmin(input: { email: string }): Promise<{ token: string; expiresAt: Date } | null> {
    return this.prisma.$transaction(async (tx) => {
      await lockAdministrators(tx);
      const admin = await tx.user.findFirst({
        where: {
          emailIndex: toBytes(this.fingerprinter.email(input.email)),
          userType: 'INTERNO',
          status: 'ACTIVO',
          roles: { some: { role: { code: ADMIN }, validFrom: { lte: this.clock.now() }, validUntil: null } },
        },
        select: { id: true },
      });
      return admin ? this.reset(tx, admin.id, null, 'RECUPERACION_DESDE_EL_SERVIDOR') : null;
    });
  }

  /**
   * Para quien ya tenía contraseña o ya tenía un enlace (FR-009): la contraseña anterior deja de servir, se cierran
   * sus sesiones y se genera un enlace nuevo. Siempre dentro de una transacción con `lockAdministrators`.
   */
  async reset(tx: PrismaTx, userId: string, createdBy: string | null, reason: string | null = null) {
    const now = this.clock.now();
    await tx.credential.updateMany({ where: { userId, invalidatedAt: null }, data: { invalidatedAt: now } });
    await this.closeSessions(tx, userId, createdBy, 'ENLACE_NUEVO');
    return this.issue(tx, userId, createdBy, reason);
  }

  /** Deja sin valor cualquier enlace sin usar de esa cuenta. */
  async annul(tx: PrismaTx, userId: string): Promise<void> {
    await tx.accountActivation.updateMany({
      where: { userId, usedAt: null, annulledAt: null },
      data: { annulledAt: this.clock.now() },
    });
  }

  /** Cierra todas las sesiones abiertas de esa cuenta y lo registra. */
  async closeSessions(tx: PrismaTx, userId: string, actorId: string | null, reason: string): Promise<void> {
    const now = this.clock.now();
    const { count } = await tx.session.updateMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    if (count > 0) {
      await this.activity.record({ action: ActivityAction.SESSIONS_REVOKED, userId, actorId, reason }, tx);
    }
  }

  /** Anula el enlace anterior y genera otro. */
  async issue(tx: PrismaTx, userId: string, createdBy: string | null, reason: string | null = null) {
    const now = this.clock.now();
    await this.annul(tx, userId);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + ACTIVATION_TTL_MS);
    await tx.accountActivation.create({
      data: { userId, tokenHash: hashOf(token), createdBy, createdAt: now, expiresAt },
    });
    await this.activity.record(
      { action: ActivityAction.ACTIVATION_LINK_CREATED, userId, actorId: createdBy, reason },
      tx,
    );
    return { token, expiresAt };
  }

  /** La activación vigente de ese valor. Usada, anulada, vencida o inexistente responden igual: 404. */
  private async live(token: string) {
    const found = TOKEN_FORMAT.test(token)
      ? await this.prisma.accountActivation.findFirst({
          where: {
            tokenHash: hashOf(token),
            usedAt: null,
            annulledAt: null,
            expiresAt: { gt: this.clock.now() },
            user: { status: 'ACTIVO' },
          },
          select: { id: true, userId: true, user: { select: { nameEncrypted: true, emailEncrypted: true } } },
        })
      : null;
    if (!found) throw Problems.notFound();
    return found;
  }

  async preview(token: string): Promise<ActivationPreview> {
    const { user } = await this.live(token);
    return {
      fullName: this.cipher.decrypt(user.nameEncrypted, 'usuario.nombre'),
      email: this.cipher.decrypt(user.emailEncrypted, 'usuario.correo'),
    };
  }

  /** Guarda la contraseña elegida y gasta el enlace. No abre sesión: la persona entra después. */
  async activate(input: ActivateAccount): Promise<void> {
    const { id, userId } = await this.live(input.token);
    const issues = checkPassword(input.password);
    if (issues.length > 0) throw Problems.validation(issues.map((code) => ({ field: 'password', code })));
    const passwordHash = await this.hasher.hash(input.password);

    await this.prisma.$transaction(async (tx) => {
      const now = this.clock.now();
      // PostgreSQL decide: de dos envíos a la vez, solo uno encuentra el enlace sin usar (principio IV).
      const { count } = await tx.accountActivation.updateMany({
        where: { id, usedAt: null, annulledAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (count === 0) throw Problems.notFound();
      // Con una contraseña anterior (enlace nuevo) se reemplaza y desaparece el bloqueo por intentos.
      const credential = { passwordHash, failedAttempts: 0, lockedUntil: null, invalidatedAt: null, updatedAt: now };
      await tx.credential.upsert({ where: { userId }, create: { userId, ...credential }, update: credential });
      await this.closeSessions(tx, userId, userId, 'ACTIVACION');
      await this.activity.record({ action: ActivityAction.ACCOUNT_ACTIVATED, userId, actorId: userId }, tx);
    });
  }
}
