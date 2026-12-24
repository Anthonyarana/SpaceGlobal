// T067: corrección de los datos propios con control de versión (historia 4; FR-018, FR-019, FR-023, FR-025, FR-027).
// - Solo actúa sobre la cuenta de la sesión: el id nunca llega desde la petición (FR-023).
// - Control de versión optimista: UPDATE ... WHERE id = ? AND version = ? sube la versión. Si otra ventana guardó
//   antes, no hay fila que coincida y se responde 409, sin sobrescribir (edge case de dos ventanas). PostgreSQL
//   decide: aunque lleguen varias correcciones a la vez con la misma versión, solo una se guarda (principio IV).
// - Nombre y teléfono se cifran antes de guardarse (FR-025). El registro de actividad nombra los campos, nunca los
//   valores (FR-027), y va en la misma transacción.
import { Inject, Injectable } from '@nestjs/common';
import {
  type Me,
  MeProblemCode,
  type UpdateMe,
  type UpdateMyLocation,
} from '@spaceglobal/contracts';
import { ActivityAction, ActivityService, type TrackedField } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { LegalDocumentsService } from '../consents/legal-documents.service.js';
import { AccountsRepository } from './accounts.repository.js';
import { toLocationColumns } from './location.js';

export const versionConflict = () =>
  new ProblemException({
    status: 409,
    code: MeProblemCode.VERSION_CONFLICT,
    title: 'Los datos cambiaron desde que se leyeron; vuelve a cargarlos',
  });

@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsRepository,
    private readonly cipher: PersonalDataCipher,
    private readonly activity: ActivityService,
    private readonly legal: LegalDocumentsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async update(userId: string, input: UpdateMe): Promise<Me> {
    const data: Prisma.UserUpdateManyMutationInput = {};
    const fields: TrackedField[] = [];
    if (input.fullName !== undefined) {
      data.nameEncrypted = toBytes(this.cipher.encrypt(input.fullName, 'usuario.nombre'));
      fields.push('nombre');
    }
    if (input.phone !== undefined) {
      data.phoneEncrypted = input.phone === null ? null : toBytes(this.cipher.encrypt(input.phone, 'usuario.telefono'));
      fields.push('telefono');
    }
    if (input.locale !== undefined) {
      data.preferredLanguage = input.locale;
      fields.push('idioma_preferido');
    }
    if (input.timeZone !== undefined) {
      data.timeZone = input.timeZone;
      fields.push('zona_horaria');
    }

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: userId, version: input.version },
        data: { ...data, version: { increment: 1 }, updatedAt: this.clock.now() },
      });
      if (count === 0) throw versionConflict();
      await this.activity.record(
        { action: ActivityAction.PROFILE_UPDATED, userId, actorId: userId, reason: 'CORRECCION_POR_LA_PERSONA', fields },
        tx,
      );
    });

    const me = await this.accounts.findMe(userId);
    if (!me) throw Problems.unauthenticated();
    return me;
  }

  /**
   * R2 T149: completar o corregir la ubicación, con el mismo control de versión. Si la cuenta no tenía país, exige el
   * aviso vigente y guarda el consentimiento INFORMADO en la misma transacción (FR-045).
   */
  async updateLocation(userId: string, input: UpdateMyLocation): Promise<Me> {
    const location = toLocationColumns(input.location);
    const current = await this.prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
    if (!current) throw Problems.unauthenticated();
    // Si otra petición cambia la cuenta después de esta lectura, la versión ya no coincide y no se guarda nada.
    const noticeId = current.countryCode ? null : await this.legal.currentPrivacyId(input.privacyDocumentId);

    await this.prisma.$transaction(async (tx) => {
      const now = this.clock.now();
      const { count } = await tx.user.updateMany({
        where: { id: userId, version: input.version },
        data: { ...location, version: { increment: 1 }, updatedAt: now },
      });
      if (count === 0) throw versionConflict();
      if (noticeId) {
        await tx.consent.create({ data: { userId, documentId: noticeId, action: 'INFORMADO', occurredAt: now } });
      }
      await this.activity.record(
        {
          action: ActivityAction.LOCATION_UPDATED,
          userId,
          actorId: userId,
          reason: 'CORRECCION_POR_LA_PERSONA',
          fields: ['pais_codigo', 'division_codigo', 'ciudad_codigo'],
        },
        tx,
      );
    });

    const me = await this.accounts.findMe(userId);
    if (!me) throw Problems.unauthenticated();
    return me;
  }
}
