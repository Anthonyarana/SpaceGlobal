// T045: registro de una cuenta (historia 1; FR-001 a FR-008, FR-017, FR-024 a FR-027). plan.md, "Registro":
// 1. Validar los datos (Zod, en el controlador) y la política de contraseñas; comprobar los textos legales.
// 2. Reservar el intento en el límite por origen. Los datos inválidos no cuentan; un correo repetido sí, porque
//    responder "ya existe" permite averiguar correos (spec.md, supuestos) y el límite reduce ese abuso.
// 3. Calcular el hash de la contraseña y cifrar los datos personales, fuera de la transacción.
// 4. En una sola transacción: usuario, credencial, rol, consentimientos, actividad y sesión.
// 5. Si la huella del correo ya existe, la restricción única rechaza la segunda cuenta aunque lleguen a la vez.
import { Inject, Injectable } from '@nestjs/common';
import { AccountProblemCode, type CreateAccount, type Me } from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { ConsentsRepository } from '../consents/consents.repository.js';
import { LegalDocumentsService } from '../consents/legal-documents.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { PasswordHasher } from '../infrastructure/crypto/password-hasher.js';
import type { ClientInfo } from '../infrastructure/http/client-info.js';
import { OriginLimitService } from '../infrastructure/http/origin-limit.service.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { type CreatedSession, SessionService } from '../sessions/session.service.js';
import { AccountsRepository, isUniqueEmailViolation } from './accounts.repository.js';
import { toLocationColumns } from './location.js';
import { checkPassword } from './password-policy.js';

export interface RegistrationResult {
  me: Me;
  session: CreatedSession;
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsRepository,
    private readonly legal: LegalDocumentsService,
    private readonly consents: ConsentsRepository,
    private readonly activity: ActivityService,
    private readonly sessions: SessionService,
    private readonly hasher: PasswordHasher,
    private readonly originLimit: OriginLimitService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async register(input: CreateAccount, client: ClientInfo): Promise<RegistrationResult> {
    const issues = checkPassword(input.password);
    if (issues.length > 0) throw Problems.validation(issues.map((code) => ({ field: 'password', code })));

    const location = toLocationColumns(input.location);

    const docs = await this.legal.forRegistration(input.termsDocumentId, input.privacyDocumentId);

    const decision = await this.originLimit.consume('REGISTRO', client.ip);
    if (!decision.allowed) throw Problems.tooManyRequests(decision.retryAfterSeconds);

    const passwordHash = await this.hasher.hash(input.password);
    const now = this.clock.now();

    let userId: string;
    let session: CreatedSession;
    try {
      ({ userId, session } = await this.prisma.$transaction(async (tx) => {
        const id = await this.accounts.insert(
          tx,
          {
            fullName: input.fullName,
            email: input.email,
            phone: input.phone ?? null,
            locale: input.locale,
            timeZone: input.timeZone,
            passwordHash,
            location,
          },
          now,
        );
        await this.consents.recordRegistration(tx, id, docs, now);
        await this.activity.record({ action: ActivityAction.ACCOUNT_CREATED, userId: id, actorId: id }, tx);
        const created = await this.sessions.create(id, client, tx);
        await this.activity.record(
          { action: ActivityAction.LOGIN_SUCCEEDED, userId: id, actorId: id, reason: 'REGISTRO' },
          tx,
        );
        return { userId: id, session: created };
      }));
    } catch (error) {
      if (isUniqueEmailViolation(error)) {
        throw new ProblemException({
          status: 409,
          code: AccountProblemCode.EMAIL_ALREADY_REGISTERED,
          title: 'Ya existe una cuenta con ese correo; inicia sesión',
        });
      }
      throw error;
    }

    const me = await this.accounts.findMe(userId);
    if (!me) throw new Error('La cuenta recién creada no se encontró');
    return { me, session };
  }

  async me(userId: string): Promise<Me> {
    const me = await this.accounts.findMe(userId);
    if (!me) throw Problems.unauthenticated();
    return me;
  }
}
