// T069: historial de consentimientos propios (historia 4, escenario 1; FR-018, FR-023, FR-026).
// Cada fila dice qué texto, qué versión, si se aceptó o se informó, y cuándo. Solo los de la cuenta de la sesión.
// Las filas no se modifican nunca (T019): una aceptación nueva se agrega sin sobrescribir las anteriores.
import { Injectable } from '@nestjs/common';
import type { Consent } from '@spaceglobal/contracts';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { CONSENT_ACTION_TO_API, LEGAL_TYPE_TO_API } from './legal-documents.service.js';

@Injectable()
export class ConsentsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Del más reciente al más antiguo. */
  async listOwn(userId: string): Promise<Consent[]> {
    const rows = await this.prisma.consent.findMany({
      where: { userId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
      select: {
        action: true,
        occurredAt: true,
        documentId: true,
        document: { select: { type: true, version: true } },
      },
    });
    return rows.map((row) => ({
      type: LEGAL_TYPE_TO_API[row.document.type] ?? 'TERMS',
      action: CONSENT_ACTION_TO_API[row.action as keyof typeof CONSENT_ACTION_TO_API] ?? 'INFORMED',
      documentId: row.documentId,
      documentVersion: row.document.version,
      occurredAt: row.occurredAt.toISOString(),
    }));
  }
}
