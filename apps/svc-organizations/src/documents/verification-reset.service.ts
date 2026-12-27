// R2B T322: corregir el RUC o el tipo de contribuyente devuelve el negocio a pendiente y hay que enviar otra vez
// los documentos (spec 003, FR-020 y US3 escenario 6). Un negocio suspendido sigue suspendido (FR-023).
import { Inject, Injectable } from '@nestjs/common';
import type { DocumentType } from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { DOCUMENT_TO_DB, REPLACED } from './document-types.js';
import { FILE_STORE, type FileStore } from './file-store.js';

export interface VerificationResetInput {
  userId: string;
  companyId: string;
  reason: 'RUC_CORREGIDO' | 'TIPO_CORREGIDO';
  /** Lo que se pide después de la corrección. */
  required: readonly DocumentType[];
}

@Injectable()
export class VerificationResetService {
  constructor(
    @Inject(FILE_STORE) private readonly store: FileStore,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Dentro de la transacción de la corrección. Devuelve los archivos que hay que borrar cuando se confirme. */
  async apply(tx: PrismaTx, input: VerificationResetInput): Promise<string[]> {
    await tx.$queryRaw`SELECT id FROM proveedores.expediente WHERE empresa_id = ${input.companyId}::uuid FOR UPDATE`;
    const file = await tx.verificationFile.findUniqueOrThrow({
      where: { companyId: input.companyId },
      include: { documents: { where: { status: { not: REPLACED } } } },
    });

    // Un borrador de un documento que ya no se pide no tiene motivo para quedarse (principio IX).
    const needed = new Set(input.required.map((type) => DOCUMENT_TO_DB[type]));
    const unused = file.documents.filter((d) => !d.sentAt && !needed.has(d.type));
    if (unused.length) await tx.providerDocument.deleteMany({ where: { id: { in: unused.map((d) => d.id) } } });
    const obsolete = unused.map((d) => d.storageId);

    // Cambiar solo el tipo antes de enviar nada no altera el estado; el RUC sí deja constancia siempre (R2 FR-043).
    const resets = file.status !== 'SUSPENDIDA' && (input.reason === 'RUC_CORREGIDO' || file.status !== 'PENDIENTE');
    if (resets) {
      // Lo que ya se envió queda como constancia y deja de contar.
      await tx.providerDocument.updateMany({
        where: { fileId: file.id, status: { notIn: [REPLACED, 'CARGADO'] } },
        data: { status: REPLACED },
      });
      // El responsable es quien corrigió, no el sistema.
      await tx.verification.create({
        data: {
          fileId: file.id,
          status: 'PENDIENTE',
          responsibleType: 'USUARIO',
          responsibleUserId: input.userId,
          reason: input.reason,
        },
      });
    }
    await tx.verificationFile.update({
      where: { id: file.id },
      data: {
        ...(resets ? { status: 'PENDIENTE' } : {}),
        // Sigue suspendido, pero al reactivarlo tendrá que enviar otra vez sus documentos.
        ...(file.status === 'SUSPENDIDA' ? { changedWhileSuspended: true } : {}),
        version: { increment: 1 },
      },
    });
    return obsolete;
  }

  async discard(storageIds: readonly string[]): Promise<void> {
    for (const id of storageIds) {
      await this.store.remove(id).catch((error: unknown) => {
        this.logger.error({ event: 'documento_sin_borrar', err: error }, 'No se pudo borrar un archivo sin registro');
      });
    }
  }
}
