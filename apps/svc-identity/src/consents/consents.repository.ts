// T042: registro de consentimientos (FR-005, FR-006, FR-026). Solo se agregan filas: la tabla no admite
// UPDATE ni DELETE para el servicio (T019), así ninguna aceptación anterior se sobrescribe.
import { Injectable } from '@nestjs/common';
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import type { RegistrationDocuments } from './legal-documents.service.js';

@Injectable()
export class ConsentsRepository {
  /** Términos y mayoría de edad: aceptados. Aviso de privacidad: informado (se mostró). */
  async recordRegistration(tx: PrismaTx, userId: string, docs: RegistrationDocuments, at: Date): Promise<void> {
    await tx.consent.createMany({
      data: [
        { userId, documentId: docs.terms.id, action: 'ACEPTADO', occurredAt: at },
        { userId, documentId: docs.adulthood.id, action: 'ACEPTADO', occurredAt: at },
        { userId, documentId: docs.privacy.id, action: 'INFORMADO', occurredAt: at },
      ],
    });
  }

  /** R2B fase 4: la persona vio un aviso de privacidad después de registrarse. */
  async recordPrivacyNotice(tx: PrismaTx, userId: string, documentId: string, at: Date): Promise<void> {
    await tx.consent.create({ data: { userId, documentId, action: 'INFORMADO', occurredAt: at } });
  }
}
