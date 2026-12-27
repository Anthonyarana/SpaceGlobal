// T069: historial de consentimientos propios (historia 4, escenario 1; FR-018, FR-023, FR-026).
// Cada fila dice qué texto, qué versión, si se aceptó o se informó, y cuándo. Solo los de la cuenta de la sesión.
// Las filas no se modifican nunca (T019): una aceptación nueva se agrega sin sobrescribir las anteriores.
import { Inject, Injectable } from '@nestjs/common';
import { AccountProblemCode, type Consent, type LegalAcceptance } from '@spaceglobal/contracts';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { ProblemException } from '../infrastructure/http/problem.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { ConsentsRepository } from './consents.repository.js';
import { CONSENT_ACTION_TO_API, LEGAL_TYPE_TO_API, LegalDocumentsService } from './legal-documents.service.js';

@Injectable()
export class ConsentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly legal: LegalDocumentsService,
    private readonly repository: ConsentsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Si ya consta que vio el aviso de privacidad vigente, en cualquier idioma. */
  async hasCurrentPrivacyNotice(userId: string): Promise<boolean> {
    const current = (await this.legal.current()).filter((d) => d.type === 'PRIVACIDAD').map((d) => d.id);
    const found = await this.prisma.consent.findFirst({
      where: { userId, documentId: { in: current } },
      select: { id: true },
    });
    return found !== null;
  }

  /** Deja constancia de que se le mostró el aviso vigente (spec 003, FR-019). Repetirlo no agrega filas. */
  async acknowledgePrivacyNotice(userId: string, shownId: string): Promise<void> {
    const documentId = await this.legal.currentPrivacyId(shownId);
    await this.prisma.$transaction(async (tx) => {
      // Dos clics a la vez no dejan dos constancias.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`aviso:${userId}`}, 0))`;
      const found = await tx.consent.findFirst({ where: { userId, documentId }, select: { id: true } });
      if (!found) await this.repository.recordPrivacyNotice(tx, userId, documentId, this.clock.now());
    });
  }

  /**
   * La persona leyó los textos vigentes: términos aceptados y aviso informado (spec 003, FR-041). Solo agrega filas y
   * solo para la cuenta de su sesión (FR-042). Repetirlo no agrega nada.
   */
  async accept(userId: string, input: LegalAcceptance): Promise<void> {
    const current = await this.legal.current();
    const check = (id: string | undefined, type: string) => {
      if (!id) return null;
      if (current.some((d) => d.id === id && d.type === type)) return id;
      throw new ProblemException({
        status: 409,
        code: AccountProblemCode.LEGAL_DOCUMENT_NOT_CURRENT,
        title: 'Los textos legales cambiaron; vuelve a leerlos',
      });
    };
    const rows = [
      { documentId: check(input.termsDocumentId, 'TERMINOS'), action: 'ACEPTADO' },
      { documentId: check(input.privacyDocumentId, 'PRIVACIDAD'), action: 'INFORMADO' },
    ];
    await this.prisma.$transaction(async (tx) => {
      // Dos clics a la vez no dejan dos constancias.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`aviso:${userId}`}, 0))`;
      for (const { documentId, action } of rows) {
        if (!documentId) continue;
        const found = await tx.consent.findFirst({ where: { userId, documentId, action }, select: { id: true } });
        if (!found) await tx.consent.create({ data: { userId, documentId, action, occurredAt: this.clock.now() } });
      }
    });
  }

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
