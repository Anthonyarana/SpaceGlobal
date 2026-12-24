// T068: cambio de correo y de contraseña (historia 4; FR-002, FR-020, FR-021, FR-024, FR-025, FR-027).
// - Ambos exigen la contraseña actual (FR-020). Su comprobación pasa por el mismo bloqueo que el acceso (T061): el
//   intento se reserva antes de verificar, y 5 fallos seguidos bloquean la cuenta 15 minutos. Así, quien tenga una
//   sesión robada no puede probar contraseñas sin límite desde aquí.
// - Quien llama ya tiene una sesión de esa cuenta, así que se puede decir qué falló: 401
//   CURRENT_PASSWORD_INCORRECT, o 429 ACCOUNT_LOCKED con el tiempo que falta.
// - El correo nuevo se exige único por su huella; la restricción única de PostgreSQL decide (FR-002). Queda sin
//   confirmar, como al registrarse (supuestos: R5 confirma correos).
// - Al cambiar la contraseña se cierran las demás sesiones de la cuenta y se conserva la actual (FR-021).
import { Inject, Injectable } from '@nestjs/common';
import { AccountProblemCode, type ChangeEmail, type ChangePassword, type Me, MeProblemCode } from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { PasswordHasher } from '../infrastructure/crypto/password-hasher.js';
import { Fingerprinter, PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { AttemptRepository } from '../sessions/attempt.repository.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { SessionService } from '../sessions/session.service.js';
import { AccountsRepository, isUniqueEmailViolation } from './accounts.repository.js';
import { AccountLimitService } from './account-limit.service.js';
import { checkPassword } from './password-policy.js';

const currentPasswordIncorrect = () =>
  new ProblemException({
    status: 401,
    code: MeProblemCode.CURRENT_PASSWORD_INCORRECT,
    title: 'La contraseña actual no es correcta',
  });

const emailChangeLimitReached = (retryAfterSeconds: number) =>
  new ProblemException({
    status: 429,
    code: MeProblemCode.EMAIL_CHANGE_LIMIT_REACHED,
    title: 'Se agotaron los intentos de cambio de correo de esta hora',
    headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))) },
  });

const accountLocked = (retryAfterSeconds: number) =>
  new ProblemException({
    status: 429,
    code: MeProblemCode.ACCOUNT_LOCKED,
    title: 'La cuenta está bloqueada por intentos fallidos',
    headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))) },
  });

@Injectable()
export class CredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsRepository,
    private readonly attempts: AttemptRepository,
    private readonly sessions: SessionService,
    private readonly hasher: PasswordHasher,
    private readonly cipher: PersonalDataCipher,
    private readonly fingerprinter: Fingerprinter,
    private readonly activity: ActivityService,
    private readonly accountLimit: AccountLimitService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async changeEmail(session: ActiveSession, input: ChangeEmail): Promise<Me> {
    // FR-031: el intento cuenta antes de nada y con cualquier resultado (cambiado, 409 o contraseña equivocada).
    // Con el límite alcanzado no se comprueba nada más, así un 429 no revela si el correo existe.
    const limit = await this.accountLimit.consume(session.userId, 'CAMBIO_CORREO');
    if (!limit.allowed) throw emailChangeLimitReached(limit.retryAfterSeconds);

    await this.verifyCurrentPassword(session.userId, input.currentPassword);
    const now = this.clock.now();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: session.userId },
          data: {
            emailEncrypted: toBytes(this.cipher.encrypt(input.newEmail, 'usuario.correo')),
            emailIndex: toBytes(this.fingerprinter.email(input.newEmail)),
            emailConfirmedAt: null,
            version: { increment: 1 },
            updatedAt: now,
          },
        });
        await this.activity.record(
          { action: ActivityAction.EMAIL_CHANGED, userId: session.userId, actorId: session.userId, fields: ['correo'] },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueEmailViolation(error)) {
        throw new ProblemException({
          status: 409,
          code: AccountProblemCode.EMAIL_ALREADY_REGISTERED,
          title: 'Ese correo ya pertenece a otra cuenta',
        });
      }
      throw error;
    }
    const me = await this.accounts.findMe(session.userId);
    if (!me) throw Problems.unauthenticated();
    return me;
  }

  async changePassword(session: ActiveSession, input: ChangePassword): Promise<void> {
    // La política se revisa antes que la contraseña actual: un dato inválido no gasta un intento.
    const issues = checkPassword(input.newPassword);
    if (issues.length > 0) throw Problems.validation(issues.map((code) => ({ field: 'newPassword', code })));

    const verifiedHash = await this.verifyCurrentPassword(session.userId, input.currentPassword);
    const passwordHash = await this.hasher.hash(input.newPassword);
    const now = this.clock.now();

    await this.prisma.$transaction(async (tx) => {
      // Dos cambios simultáneos desde dos sesiones verificarían los dos la contraseña anterior. Se bloquea la fila de
      // la credencial y se comprueba, ya en exclusiva, que la contraseña verificada y esta sesión siguen vigentes:
      // el primero en llegar cambia la contraseña y cierra la otra sesión; el segundo se rechaza (principio IV).
      const locked = await tx.$queryRaw<Array<{ hash_contrasena: string }>>`
        SELECT "hash_contrasena" FROM "identidad"."credencial"
        WHERE "usuario_id" = ${session.userId}::uuid
        FOR UPDATE`;
      const stillActive = await tx.session.count({
        where: { id: session.id, revokedAt: null, expiresAt: { gt: now } },
      });
      if (stillActive === 0) throw Problems.unauthenticated();
      if (locked[0]?.hash_contrasena !== verifiedHash) throw currentPasswordIncorrect();

      await tx.credential.update({
        where: { userId: session.userId },
        data: { passwordHash, failedAttempts: 0, lockedUntil: null, updatedAt: now },
      });
      const revoked = await this.sessions.revokeOthers(session.userId, session.id, tx);
      await this.activity.record(
        { action: ActivityAction.PASSWORD_CHANGED, userId: session.userId, actorId: session.userId, fields: ['contrasena'] },
        tx,
      );
      await this.activity.record(
        {
          action: ActivityAction.SESSIONS_REVOKED,
          userId: session.userId,
          actorId: session.userId,
          reason: revoked > 0 ? 'CAMBIO_DE_CONTRASENA' : 'CAMBIO_DE_CONTRASENA_SIN_OTRAS',
        },
        tx,
      );
    });
  }

  /**
   * Comprueba la contraseña actual con el mismo bloqueo que el acceso (FR-015, T061). Si es correcta, vuelve a cero
   * los intentos (FR-016) y devuelve el hash que se verificó; si no, el intento queda contado y, si era el quinto, la
   * cuenta queda bloqueada.
   */
  private async verifyCurrentPassword(userId: string, password: string): Promise<string> {
    const now = this.clock.now();
    const reservation = await this.attempts.reserve(userId, now);
    const credential = await this.prisma.credential.findUniqueOrThrow({
      where: { userId },
      select: { passwordHash: true, lockedUntil: true },
    });
    if (!reservation.reserved) {
      throw accountLocked(((credential.lockedUntil?.getTime() ?? now.getTime()) - now.getTime()) / 1000);
    }
    if (!(await this.hasher.verify(credential.passwordHash, password))) {
      await this.activity.record({ action: ActivityAction.LOGIN_FAILED, userId, actorId: userId, reason: 'CONTRASENA_ACTUAL_INCORRECTA' });
      if (reservation.locksAccount) {
        await this.activity.record({ action: ActivityAction.ACCOUNT_LOCKED, userId, reason: 'INTENTOS_FALLIDOS' });
      }
      throw currentPasswordIncorrect();
    }
    await this.prisma.$transaction((tx) => this.attempts.reset(tx, userId, this.clock.now()));
    return credential.passwordHash;
  }
}
