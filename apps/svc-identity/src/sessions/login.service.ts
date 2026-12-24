// T054: acceso con respuesta uniforme y cierre inmediato (historia 2; FR-009, FR-010, FR-012, FR-013, FR-027).
// plan.md, "Acceso":
// 1. Buscar la cuenta por la huella del correo (el correo nunca se guarda ni se compara en claro).
// 2. Si no existe, hacer un cálculo de Argon2id equivalente con un hash ficticio: el tiempo no delata si el correo
//    está registrado (research.md §7).
// 3. Verificar la contraseña exactamente como se escribió.
// 4. Cualquier fallo (correo desconocido, contraseña equivocada o cuenta no activa) responde el mismo 401
//    INVALID_CREDENTIALS. El motivo real solo queda en el registro de actividad, como código.
// 5. Si es correcta, abrir una sesión nueva, sin cerrar las de otros dispositivos (FR-013).
// El bloqueo por intentos (FR-015, FR-016) y el límite por origen (FR-017) se agregan aquí en la historia 3
// (T061, T062): el intento se reservará antes del paso 3.
import { Injectable } from '@nestjs/common';
import { type Login, type Me, SessionProblemCode } from '@spaceglobal/contracts';
import { AccountsRepository } from '../accounts/accounts.repository.js';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { PasswordHasher } from '../infrastructure/crypto/password-hasher.js';
import { Fingerprinter } from '../infrastructure/crypto/personal-data-cipher.js';
import type { ClientInfo } from '../infrastructure/http/client-info.js';
import { ProblemException } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { type ActiveSession, type CreatedSession, SessionService } from './session.service.js';

/** Motivos internos de un acceso fallido. Nunca se muestran a la persona (FR-010). */
export const LoginFailure = {
  UNKNOWN_EMAIL: 'CORREO_DESCONOCIDO',
  WRONG_PASSWORD: 'CONTRASENA_INCORRECTA',
  INACTIVE_ACCOUNT: 'CUENTA_NO_ACTIVA',
} as const;

/** La única respuesta de un acceso fallido, idéntica en todos los casos. */
export const invalidCredentials = () =>
  new ProblemException({
    status: 401,
    code: SessionProblemCode.INVALID_CREDENTIALS,
    title: 'Correo o contraseña incorrectos',
  });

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
  ) {}

  async login(input: Login, client: ClientInfo): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({
      where: { emailIndex: toBytes(this.fingerprinter.email(input.email)) },
      select: { id: true, status: true, credential: { select: { passwordHash: true } } },
    });

    if (!user?.credential) {
      await this.hasher.verifyAgainstDummy(input.password);
      return this.fail(null, LoginFailure.UNKNOWN_EMAIL);
    }
    // Se verifica también si la cuenta no está activa, para que el tiempo sea el mismo en todos los casos.
    const matches = await this.hasher.verify(user.credential.passwordHash, input.password);
    if (!matches) return this.fail(user.id, LoginFailure.WRONG_PASSWORD);
    if (user.status !== 'ACTIVO') return this.fail(user.id, LoginFailure.INACTIVE_ACCOUNT);

    const session = await this.prisma.$transaction(async (tx) => {
      const created = await this.sessions.create(user.id, client, tx);
      await this.activity.record(
        { action: ActivityAction.LOGIN_SUCCEEDED, userId: user.id, actorId: user.id, reason: 'CONTRASENA_CORRECTA' },
        tx,
      );
      return created;
    });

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

  private async fail(userId: string | null, reason: string): Promise<never> {
    // Quien falló no está identificado: puede no ser la persona dueña de la cuenta.
    await this.activity.record({ action: ActivityAction.LOGIN_FAILED, userId, actorId: null, reason });
    throw invalidCredentials();
  }
}
