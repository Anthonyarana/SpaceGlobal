// T042: consulta de los textos legales vigentes y comprobación de los que se aceptaron (FR-005, FR-006, FR-026).
// El texto de cada versión se guarda una sola vez y es común para todas las personas.
import { Inject, Injectable } from '@nestjs/common';
import {
  AccountProblemCode,
  type LegalDocument,
  type LegalDocumentType,
  type LegalTextType,
  LocationProblemCode,
} from '@spaceglobal/contracts';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { ProblemException } from '../infrastructure/http/problem.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

/** Nombres de la base (data-model.md) y del contrato (identity-api.yaml). */
export const LEGAL_TYPE_TO_API: Record<string, LegalDocumentType> = {
  TERMINOS: 'TERMS',
  PRIVACIDAD: 'PRIVACY',
  MAYORIA_EDAD: 'ADULTHOOD',
};
export const CONSENT_ACTION_TO_API = { ACEPTADO: 'ACCEPTED', INFORMADO: 'INFORMED' } as const;

export interface LegalDocumentRow {
  id: string;
  type: string;
  version: string;
  language: string;
  content: string;
  isDraft: boolean;
  effectiveFrom: Date;
}

export interface RegistrationDocuments {
  terms: LegalDocumentRow;
  privacy: LegalDocumentRow;
  adulthood: LegalDocumentRow;
}

export function toApi(doc: LegalDocumentRow): LegalDocument {
  return {
    id: doc.id,
    type: LEGAL_TYPE_TO_API[doc.type] ?? 'TERMS',
    version: doc.version,
    locale: doc.language,
    content: doc.content,
    isDraft: doc.isDraft,
  };
}

@Injectable()
export class LegalDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** La versión vigente de cada tipo y cada idioma: la más reciente que ya empezó a regir. */
  async current(): Promise<LegalDocumentRow[]> {
    const docs = await this.prisma.legalDocument.findMany({
      where: { effectiveFrom: { lte: this.clock.now() } },
      orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
    });
    const latest = new Map<string, LegalDocumentRow>();
    for (const doc of docs) {
      const key = `${doc.type}|${doc.language}`;
      if (!latest.has(key)) latest.set(key, doc);
    }
    return [...latest.values()].sort((a, b) => a.type.localeCompare(b.type) || a.language.localeCompare(b.language));
  }

  /**
   * Lo que una persona todavía debe aceptar (términos) o ver (aviso), sin mirar el idioma (spec 003, FR-041). No lee
   * el contenido: se consulta en cada petición de un cliente.
   */
  async pendingFor(userId: string): Promise<LegalTextType[]> {
    const docs = await this.prisma.legalDocument.findMany({
      where: { effectiveFrom: { lte: this.clock.now() }, type: { in: ['TERMINOS', 'PRIVACIDAD'] } },
      orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
      select: { id: true, type: true, language: true },
    });
    const current = new Map<string, { id: string; type: string }>();
    for (const doc of docs) {
      const key = `${doc.type}|${doc.language}`;
      if (!current.has(key)) current.set(key, doc);
    }
    const vigentes = [...current.values()];
    const found = await this.prisma.consent.findMany({
      where: { userId, documentId: { in: vigentes.map((d) => d.id) } },
      select: { documentId: true, action: true },
    });
    const pending: LegalTextType[] = [];
    for (const type of ['TERMINOS', 'PRIVACIDAD'] as const) {
      const ids = vigentes.filter((d) => d.type === type).map((d) => d.id);
      // Los términos hay que aceptarlos; del aviso basta que conste.
      const done = found.some((c) => ids.includes(c.documentId) && (type === 'PRIVACIDAD' || c.action === 'ACEPTADO'));
      if (ids.length > 0 && !done) pending.push(type === 'TERMINOS' ? 'TERMS' : 'PRIVACY');
    }
    return pending;
  }

  /** R2 FR-045: el aviso que se mostró debe ser el vigente. */
  async currentPrivacyId(shownId: string | undefined): Promise<string> {
    if (!shownId) {
      throw new ProblemException({
        status: 400,
        code: LocationProblemCode.PRIVACY_NOTICE_REQUIRED,
        title: 'Falta el aviso de privacidad que se mostró',
      });
    }
    const found = (await this.current()).find((d) => d.id === shownId && d.type === 'PRIVACIDAD');
    if (!found) {
      throw new ProblemException({
        status: 409,
        code: AccountProblemCode.LEGAL_DOCUMENT_NOT_CURRENT,
        title: 'Los textos legales cambiaron; vuelve a leerlos',
      });
    }
    return found.id;
  }

  /**
   * Comprueba que los textos aceptados o mostrados son los vigentes, en un mismo idioma, y agrega la declaración
   * de mayoría de edad de ese idioma. Si cambiaron mientras la persona llenaba el formulario, responde 409 para
   * que vuelva a leerlos.
   */
  async forRegistration(termsDocumentId: string, privacyDocumentId: string): Promise<RegistrationDocuments> {
    const current = await this.current();
    const terms = current.find((d) => d.id === termsDocumentId && d.type === 'TERMINOS');
    const privacy = current.find(
      (d) => d.id === privacyDocumentId && d.type === 'PRIVACIDAD' && d.language === terms?.language,
    );
    const adulthood = current.find((d) => d.type === 'MAYORIA_EDAD' && d.language === terms?.language);
    if (!terms || !privacy || !adulthood) {
      throw new ProblemException({
        status: 409,
        code: AccountProblemCode.LEGAL_DOCUMENT_NOT_CURRENT,
        title: 'Los textos legales cambiaron; vuelve a leerlos',
      });
    }
    return { terms, privacy, adulthood };
  }
}
