// T067: corrección de los datos propios con control de versión (historia 4; FR-018, FR-019, FR-023, FR-025, FR-027).
// - Solo actúa sobre la cuenta de la sesión: el id nunca llega desde la petición (FR-023).
// - Control de versión optimista: UPDATE ... WHERE id = ? AND version = ? sube la versión. Si otra ventana guardó
//   antes, no hay fila que coincida y se responde 409, sin sobrescribir (edge case de dos ventanas). PostgreSQL
//   decide: aunque lleguen varias correcciones a la vez con la misma versión, solo una se guarda (principio IV).
// - Nombre y teléfono se cifran antes de guardarse (FR-025). El registro de actividad nombra los campos, nunca los
//   valores (FR-027), y va en la misma transacción.
import { Inject, Injectable } from '@nestjs/common';
import { type Me, MeProblemCode, type UpdateMe } from '@spaceglobal/contracts';
import { ActivityAction, ActivityService, type TrackedField } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { toBytes } from '../infrastructure/persistence/bytes.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AccountsRepository } from './accounts.repository.js';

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
}
