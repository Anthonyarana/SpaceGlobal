// T054: acceso con respuesta uniforme y cierre inmediato (historia 2; FR-009, FR-010, FR-012, FR-013, FR-027).
// plan.md, "Acceso":
// 1. Buscar la cuenta por la huella del correo (el correo nunca se guarda ni se compara en claro).
// 2. Si no existe, hacer un cálculo de Argon2id equivalente con un hash ficticio: el tiempo no delata si el correo
//    está registrado (research.md §7).
// 3. Verificar la contraseña exactamente como se escribió.
// 4. Cualquier fallo (correo desconocido, contraseña equivocada o cuenta no activa) responde el mismo 401
//    INVALID_CREDENTIALS. El motivo real solo queda en el registro de actividad, como código.
// 5. Si es correcta, abrir una sesión nueva, sin cerrar las de otros dispositivos (FR-013).
// T062 (historia 3) agrega, antes de buscar la cuenta y antes de verificar:
// - Límite por origen (FR-017): se reserva un intento fallido antes de comprobar nada; si el acceso resulta
//   correcto, se devuelve. Así, como máximo 20 fallos cada 15 minutos, también con peticiones simultáneas.
// - Bloqueo de la cuenta (FR-015, FR-016): se reserva el intento en la base antes de verificar (T061). Con la
//   cuenta bloqueada no se verifica la contraseña guardada, pero se hace el cálculo ficticio para que el tiempo
//   sea el mismo, y la respuesta es el mismo 401 (FR-010). Un acceso correcto vuelve a cero el contador.
import { Inject, Injectable } from '@nestjs/common';
import { type Login, type Me, SessionProblemCode } from '@spaceglobal/contracts';
import { AccountsRepository } from '../accounts/accounts.repository.js';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { PasswordHasher } from '../infrastructure/crypto/password-hasher.js';
import { Fingerprinter } from '../infrastructure/crypto/personal-data-cipher.js';
import type { ClientInfo } from '../infrastructure/http/client-info.js';
import { FAILED_LOGIN_WAIT_MS, type LimitSlot, OriginLimitService } from '../infrastructure/http/origin-limit.service.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { AttemptRepository } from './attempt.repository.js';
import { accountTypeOf, type ActiveSession, type CreatedSession, SessionService } from './session.service.js';

/** Motivos internos de un acceso fallido. Nunca se muestran a la persona (FR-010). */
export const LoginFailure = {
  UNKNOWN_EMAIL: 'CORREO_DESCONOCIDO',
  WRONG_PASSWORD: 'CONTRASENA_INCORRECTA',
  INACTIVE_ACCOUNT: 'CUENTA_NO_ACTIVA',
  ACCOUNT_LOCKED: 'CUENTA_BLOQUEADA',
  INVALIDATED_PASSWORD: 'CONTRASENA_INVALIDADA',
} as const;

/** La única respuesta de un acceso fallido, idéntica en todos los casos. */
export const invalidCredentials = () =>
  new ProblemException({
    status: 401,
    code: SessionProblemCode.INVALID_CREDENTIALS,
    title: 'Correo o contraseña incorrectos',
  });

/** Solo la ve quien escribió la contraseña correcta (spec 003, US6, escenario 4). */
const accountBlocked = () =>
  new ProblemException({ status: 403, code: SessionProblemCode.ACCOUNT_BLOCKED, title: 'Tu cuenta está bloqueada' });

export interface LoginResult {
  me: Me;
  session: CreatedSession;
}

@Injectable()
export class LoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsRepository,
    private readonly activity: ActivityService,
    private readonly sessions: SessionService,
    private readonly hasher: PasswordHasher,
    private readonly fingerprinter: Fingerprinter,
    private readonly attempts: AttemptRepository,
    private readonly originLimit: OriginLimitService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async login(input: Login, client: ClientInfo): Promise<LoginResult> {
    // Con el cupo lleno se espera un poco: puede estar ocupado por accesos en curso que resulten correctos.
    const limit = await this.originLimit.consume('ACCESO_FALLIDO', client.ip, { waitMs: FAILED_LOGIN_WAIT_MS });
    if (!limit.allowed) throw Problems.tooManyRequests(limit.retryAfterSeconds);
    try {
      return await this.attempt(input, client, limit.slot);
    } finally {
      // Fallido o con error: el intento queda contado y deja de estar "en curso". Si ya se devolvió, no hace nada.
      await this.originLimit.settle(limit.slot, { refund: false });
    }
  }

  private async attempt(input: Login, client: ClientInfo, slot: LimitSlot): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { emailIndex: toBytes(this.fingerprinter.email(input.email)) },
      select: { id: true, status: true, userType: true, credential: { select: { passwordHash: true, invalidatedAt: true } } },
    });

    if (!user?.credential) {
      await this.hasher.verifyAgainstDummy(input.password);
      return this.fail(null, LoginFailure.UNKNOWN_EMAIL);
    }

    // Se generó un enlace nuevo: la contraseña anterior ya no sirve. Misma respuesta y mismo tiempo de cálculo.
    if (user.credential.invalidatedAt) {
      await this.hasher.verifyAgainstDummy(input.password);
      return this.fail(user.id, LoginFailure.INVALIDATED_PASSWORD);
    }

    const reservation = await this.attempts.reserve(user.id, this.clock.now());
    if (!reservation.reserved) {
      await this.hasher.verifyAgainstDummy(input.password);
      return this.fail(user.id, LoginFailure.ACCOUNT_LOCKED);
    }

    // Se verifica también si la cuenta no está activa, para que el tiempo sea el mismo en todos los casos.
    const matches = await this.hasher.verify(user.credential.passwordHash, input.password);
    if (!matches) {
      if (reservation.locksAccount) {
        await this.activity.record({ action: ActivityAction.ACCOUNT_LOCKED, userId: user.id, reason: 'INTENTOS_FALLIDOS' });
      }
      return this.fail(user.id, LoginFailure.WRONG_PASSWORD);
    }
    // Una cuenta interna desactivada responde como siempre; a un cliente bloqueado se le dice.
    if (user.status !== 'ACTIVO') {
      if (user.userType === 'INTERNO') return this.fail(user.id, LoginFailure.INACTIVE_ACCOUNT);
      return this.blocked(user.id, slot);
    }

    // Un acceso correcto no cuenta para el límite por origen (FR-017). Se devuelve en cuanto se sabe, para que
    // quien espera un hueco no tenga que aguardar a que se abra la sesión.
    await this.originLimit.settle(slot, { refund: true });

    const session = await this.prisma.$transaction(async (tx) => {
      // Mientras se verificaba, la cuenta pudo desactivarse o recibir un enlace nuevo. La fila de la cuenta queda
      // tomada hasta abrir la sesión: esos cambios esperan y después la cierran (principio IV).
      const current = await tx.$queryRaw<Array<{ ok: boolean }>>`
        SELECT u."estado" = 'ACTIVO' AS ok FROM "identidad"."usuario" u WHERE u."id" = ${user.id}::uuid FOR SHARE`;
      const credential = await tx.credential.findUnique({ where: { userId: user.id }, select: { invalidatedAt: true } });
      if (!current[0]?.ok || !credential || credential.invalidatedAt) return null;
      await this.attempts.reset(tx, user.id, this.clock.now());
      const created = await this.sessions.create(user.id, client, tx, accountTypeOf(user.userType));
      await this.activity.record(
        { action: ActivityAction.LOGIN_SUCCEEDED, userId: user.id, actorId: user.id, reason: 'CONTRASENA_CORRECTA' },
        tx,
      );
      return created;
    });

    // La bloquearon mientras se verificaba: la contraseña era correcta.
    if (!session) {
      if (user.userType === 'INTERNO') return this.fail(user.id, LoginFailure.INACTIVE_ACCOUNT);
      return this.blocked(user.id, slot);
    }
    const me = await this.accounts.findMe(user.id);
    if (!me) throw invalidCredentials();
    return { me, session };
  }

  /** Cierra solo la sesión actual (FR-012, FR-013). La revocación y su registro van en la misma transacción. */
  async logout(session: ActiveSession): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.sessions.revoke(session.id, tx);
      if (!revoked) return;
      await this.activity.record(
        { action: ActivityAction.LOGOUT, userId: session.userId, actorId: session.userId, reason: 'CIERRE_POR_LA_PERSONA' },
        tx,
      );
    });
  }

  /** La contraseña es correcta: no cuenta como intento fallido ni para la cuenta ni para el origen. */
  private async blocked(userId: string, slot: LimitSlot): Promise<never> {
    await this.originLimit.settle(slot, { refund: true });
    await this.prisma.$transaction((tx) => this.attempts.reset(tx, userId, this.clock.now()));
    await this.activity.record({ action: ActivityAction.LOGIN_FAILED, userId, actorId: userId, reason: LoginFailure.INACTIVE_ACCOUNT });
    throw accountBlocked();
  }

  private async fail(userId: string | null, reason: string): Promise<never> {
    // Quien falló no está identificado: puede no ser la persona dueña de la cuenta.
    await this.activity.record({ action: ActivityAction.LOGIN_FAILED, userId, actorId: null, reason });
    throw invalidCredentials();
  }
}
