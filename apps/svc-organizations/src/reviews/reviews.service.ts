// R2B T334 a T336 (spec 003, US4): lista, detalle, documentos, revisión y decisión. Toda acción se hace sobre las
// versiones que la persona tenía abiertas y con la fila del negocio y del expediente tomadas: de dos a la vez solo
// vale la primera (FR-024). Los estados cambian como dice FR-020; PostgreSQL lo vuelve a comprobar.
import { Inject, Injectable } from '@nestjs/common';
import {
  COMPANY_SUSPENDED,
  type CompanyDecision,
  type DocumentFormat,
  type DocumentReview,
  type DocumentType,
  type FinishReview,
  requiredDocuments,
  REVIEW_PAGE_SIZE,
  type ReviewDetail,
  type ReviewList,
  ReviewProblemCode,
  type ReviewSummary,
  type VerificationStatus,
} from '@spaceglobal/contracts';
import { ChangePermission, LOGGER, ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { ActivityService } from '../activity/activity.service.js';
import { STATUS_FROM_DB, TYPE_FROM_DB } from '../companies/companies.service.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { DOCUMENT_TO_DB, REPLACED, STATE_FROM_DB } from '../documents/document-types.js';
import { FILE_STORE, type FileStore } from '../documents/file-store.js';
import type { DocumentFile } from '../documents/send-document.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { isBusinessReason } from '../verification/verification.service.js';

const DOCUMENT_FROM_DB = Object.fromEntries(Object.entries(DOCUMENT_TO_DB).map(([api, db]) => [db, api])) as Record<
  string,
  DocumentType
>;

/** Lo que ve el personal: solo lo que el negocio envió y sigue contando. */
const SENT = { status: { notIn: [REPLACED, 'CARGADO'] } };

/** El personal ve un negocio desde que envía documentos por primera vez; antes no hay nada que revisar (principio IX). */
const EVER_SENT = { documents: { some: { sentAt: { not: null } } } };

const conflict = (code: string, title: string) => new ProblemException({ status: 409, code, title });
const changed = () => conflict(ReviewProblemCode.REVIEW_CHANGED, 'El negocio cambió; revisa cómo está ahora');
const notAllowed = () => conflict(ReviewProblemCode.REVIEW_NOT_ALLOWED, 'El estado actual no admite esa acción');
const incomplete = () => conflict(ReviewProblemCode.REVIEW_INCOMPLETE, 'Falta revisar algún documento');

/** Cada decisión: desde dónde se puede, qué se guarda y a qué estado lleva. */
const DECISIONS = {
  APPROVE: { from: 'POR_DECIDIR', type: 'APROBADA', to: 'VERIFICADA', reason: 'NEGOCIO_APROBADO' },
  REJECT: { from: 'POR_DECIDIR', type: 'RECHAZADA', to: 'RECHAZADA', reason: 'NEGOCIO_RECHAZADO' },
  SUSPEND: { from: 'VERIFICADA', type: 'SUSPENDIDA', to: 'SUSPENDIDA', reason: 'NEGOCIO_SUSPENDIDO' },
  REACTIVATE: { from: 'SUSPENDIDA', type: 'REACTIVADA', to: 'VERIFICADA', reason: 'NEGOCIO_REACTIVADO' },
} as const;

@Injectable()
export class ReviewsService {
  private readonly permission: ChangePermission;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly activity: ActivityService,
    @Inject(FILE_STORE) private readonly store: FileStore,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.permission = new ChangePermission(config.reservations, logger);
  }

  /** Del que más tiempo lleva en ese estado al más reciente (US4, escenario 1). Queda anotado quién la vio. */
  async list(userId: string, status: VerificationStatus, page: number): Promise<ReviewList> {
    const stored = Object.entries(STATUS_FROM_DB).find(([, api]) => api === status)?.[0] ?? 'EN_REVISION';
    const [rows, total] = await Promise.all([
      this.prisma.$queryRaw<{ empresa_id: string; since: Date }[]>`
        SELECT e.empresa_id, coalesce(max(v.ocurrido_en), e.actualizado_en) AS since
          FROM proveedores.expediente e LEFT JOIN proveedores.verificacion v ON v.expediente_id = e.id
         WHERE e.estado = ${stored}
           AND EXISTS (SELECT 1 FROM proveedores.documento_proveedor d WHERE d.expediente_id = e.id AND d.enviado_en IS NOT NULL)
         GROUP BY e.id ORDER BY since, e.empresa_id
         LIMIT ${REVIEW_PAGE_SIZE} OFFSET ${(page - 1) * REVIEW_PAGE_SIZE}`,
      this.prisma.verificationFile.count({ where: { status: stored, ...EVER_SENT } }),
    ]);
    const companies = await this.prisma.company.findMany({
      where: { id: { in: rows.map((r) => r.empresa_id) } },
      select: { id: true, legalNameEncrypted: true, taxpayerType: true },
    });
    if (rows.length > 0) {
      await this.activity.record({ type: 'NEGOCIOS_CONSULTADOS', actorUserId: userId, detail: { cantidad: rows.length } });
    }
    const byId = new Map(companies.map((c) => [c.id, c]));
    return {
      items: rows.flatMap((row) => {
        const company = byId.get(row.empresa_id);
        if (!company) return [];
        return {
          companyId: company.id,
          legalName: this.crypto.decrypt(company.legalNameEncrypted, 'empresa.razon_social'),
          taxpayerType: TYPE_FROM_DB[company.taxpayerType] ?? 'PRIVATE_COMPANY',
          status,
          since: row.since.toISOString(),
        };
      }),
      total,
      page,
    };
  }

  async summary(): Promise<ReviewSummary> {
    const [toReview, toDecide] = await Promise.all([
      this.prisma.verificationFile.count({ where: { status: 'EN_REVISION' } }),
      this.prisma.verificationFile.count({ where: { status: 'POR_DECIDIR' } }),
    ]);
    return { toReview, toDecide };
  }

  /** Sus datos son de otra persona: primero queda anotado quién los vio; si no se puede, no salen (US4, escenario 2). */
  async detail(userId: string, companyId: string): Promise<ReviewDetail> {
    const visible = await this.prisma.verificationFile.count({ where: { companyId, ...EVER_SENT } });
    if (visible === 0) throw Problems.notFound();
    await this.activity.record({ type: 'NEGOCIO_CONSULTADO', actorUserId: userId, companyId });
    // Una sola foto: los datos y sus versiones son del mismo momento.
    return this.prisma.$transaction((tx) => this.#detail(tx, companyId), { isolationLevel: 'RepeatableRead' });
  }

  /** Primero queda anotado quién, cuál y cuándo; si no se puede anotar, el archivo no sale (FR-018). */
  async document(userId: string, companyId: string, documentId: string): Promise<DocumentFile> {
    const found = await this.prisma.providerDocument.findFirst({
      where: { id: documentId, file: { companyId }, ...SENT },
      select: { id: true, storageId: true, format: true, type: true },
    });
    const type = found ? DOCUMENT_FROM_DB[found.type] : undefined;
    if (!found || !type) throw Problems.notFound();
    await this.activity.record({
      type: 'DOCUMENTO_CONSULTADO',
      actorUserId: userId,
      companyId,
      objectId: found.id,
      reason: found.type,
    });
    return { ...(await this.store.read(found.storageId)), format: found.format as DocumentFormat, type };
  }

  reviewDocument(userId: string, companyId: string, documentId: string, input: DocumentReview): Promise<ReviewDetail> {
    return this.#act(companyId, input, async (tx, file) => {
      if (file.status !== 'EN_REVISION') throw notAllowed();
      const document = await tx.providerDocument.findFirst({ where: { id: documentId, fileId: file.id, ...SENT } });
      if (!document) throw Problems.notFound();
      const observed = input.decision === 'OBSERVE';
      await tx.providerDocument.update({
        where: { id: document.id },
        data: {
          status: observed ? 'OBSERVADO' : 'APROBADO',
          observationEncrypted: observed ? this.crypto.encrypt(input.note, 'documento.observacion') : null,
          reviewedBy: userId,
          reviewedAt: new Date(),
        },
      });
      await tx.verificationFile.update({ where: { id: file.id }, data: { version: { increment: 1 } } });
      await this.activity.record(
        {
          type: 'DOCUMENTO_REVISADO',
          actorUserId: userId,
          companyId,
          objectId: document.id,
          reason: observed ? 'OBSERVADO' : 'APROBADO',
        },
        tx,
      );
    });
  }

  finish(userId: string, companyId: string, input: FinishReview): Promise<ReviewDetail> {
    return this.#act(companyId, input, async (tx, file, company) => {
      if (file.status !== 'EN_REVISION') throw notAllowed();
      const documents = await tx.providerDocument.findMany({ where: { fileId: file.id, ...SENT } });
      const outcome = reviewOutcome(company, documents);
      if (!outcome) throw incomplete();
      await tx.verificationFile.update({
        where: { id: file.id },
        data: { status: outcome, version: { increment: 1 } },
      });
      await tx.verification.create({
        data: {
          fileId: file.id,
          status: outcome,
          responsibleType: 'USUARIO',
          responsibleUserId: userId,
          reason: outcome === 'POR_DECIDIR' ? 'DOCUMENTOS_ACEPTADOS' : 'REVISION_CON_OBSERVACIONES',
        },
      });
      await this.activity.record(
        { type: 'REVISION_TERMINADA', actorUserId: userId, companyId, objectId: file.id, reason: outcome },
        tx,
      );
    });
  }

  /** R4 fase 9 (FR-025): mientras se guarda una suspensión, reservas no guarda ni confirma nada de ese negocio. */
  async decide(userId: string, companyId: string, input: CompanyDecision): Promise<ReviewDetail> {
    if (input.decision !== 'SUSPEND') return this.#decide(userId, companyId, input);
    const finish = await this.permission.closing(companyId);
    let applied = false;
    try {
      const detail = await this.#decide(userId, companyId, input);
      applied = true;
      return detail;
    } finally {
      await finish(applied);
    }
  }

  #decide(userId: string, companyId: string, input: CompanyDecision): Promise<ReviewDetail> {
    const rule = DECISIONS[input.decision];
    return this.#act(companyId, input, async (tx, file) => {
      if (file.status !== rule.from) throw notAllowed();
      // Con el RUC o el tipo cambiados durante la suspensión, reactivar es volver a empezar (FR-023).
      const restart = input.decision === 'REACTIVATE' && file.changedWhileSuspended;
      const status = restart ? 'PENDIENTE' : rule.to;
      const decision = await tx.providerDecision.create({
        data: {
          fileId: file.id,
          type: rule.type,
          reasonEncrypted: input.decision === 'APPROVE' ? null : this.crypto.encrypt(input.note, 'decision.motivo'),
          decidedBy: userId,
        },
        select: { id: true },
      });
      if (restart) {
        // Lo enviado antes queda como constancia y deja de contar.
        await tx.providerDocument.updateMany({ where: { fileId: file.id, ...SENT }, data: { status: REPLACED } });
      }
      await tx.verificationFile.update({
        where: { id: file.id },
        data: { status, changedWhileSuspended: false, version: { increment: 1 } },
      });
      await tx.verification.create({
        data: {
          fileId: file.id,
          status,
          responsibleType: 'USUARIO',
          responsibleUserId: userId,
          reason: restart ? 'REACTIVADO_CON_CAMBIOS' : rule.reason,
          decisionId: decision.id,
        },
      });
      await this.activity.record(
        { type: 'DECISION_TOMADA', actorUserId: userId, companyId, objectId: decision.id, reason: rule.type },
        tx,
      );
      if (input.decision === 'SUSPEND') {
        // El aviso, en la misma transacción. El turno deja su hora en el orden en que se confirman, que es el orden en
        // que reservas los repasa.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('avisos', 0))`;
        await tx.outboxEvent.create({
          data: { type: COMPANY_SUSPENDED, version: 1, companyId, data: { companyId } },
        });
      }
    });
  }

  /** Toma el negocio y su expediente, en el mismo orden que la corrección de datos, y comprueba lo que se vio. */
  #act(
    companyId: string,
    seen: { version: number; companyVersion: number },
    work: (
      tx: PrismaTx,
      file: { id: string; status: string; changedWhileSuspended: boolean },
      company: { countryCode: string; taxpayerType: string },
    ) => Promise<void>,
  ): Promise<ReviewDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizacion.empresa WHERE id = ${companyId}::uuid FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM proveedores.expediente WHERE empresa_id = ${companyId}::uuid FOR UPDATE`;
      const file = await tx.verificationFile.findUnique({ where: { companyId } });
      const company = await tx.company.findUnique({
        where: { id: companyId },
        select: { version: true, countryCode: true, taxpayerType: true },
      });
      if (!file || !company) throw Problems.notFound();
      if (file.version !== seen.version || company.version !== seen.companyVersion) throw changed();
      await work(tx, file, company);
      return this.#detail(tx, companyId);
    });
  }

  async #detail(tx: PrismaTx, companyId: string): Promise<ReviewDetail> {
    const company = await tx.company.findUnique({ where: { id: companyId } });
    const file = await tx.verificationFile.findUnique({
      where: { companyId },
      include: {
        documents: { where: SENT },
        verifications: { orderBy: { occurredAt: 'desc' }, include: { decision: true } },
      },
    });
    const taxpayerType = company ? TYPE_FROM_DB[company.taxpayerType] : undefined;
    if (!company || !file || !taxpayerType) throw Problems.notFound();
    const order = requiredDocuments(company.countryCode, taxpayerType);
    const documents = file.documents
      .flatMap((d) => {
        const type = DOCUMENT_FROM_DB[d.type];
        const state = STATE_FROM_DB[d.status];
        if (!type || !state || state === 'UPLOADED') return [];
        return {
          id: d.id,
          type,
          format: d.format as DocumentFormat,
          size: d.size,
          uploadedAt: d.uploadedAt.toISOString(),
          state,
          ...(state === 'OBSERVED' && d.observationEncrypted
            ? { observation: this.crypto.decrypt(d.observationEncrypted, 'documento.observacion') }
            : {}),
        };
      })
      .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
    return {
      companyId,
      legalName: this.crypto.decrypt(company.legalNameEncrypted, 'empresa.razon_social'),
      taxpayerType,
      taxId: this.crypto.decrypt(company.taxIdEncrypted, 'empresa.identificacion'),
      location: { country: company.countryCode, division: company.divisionCode, city: company.cityCode },
      address: this.crypto.decrypt(company.addressEncrypted, 'empresa.direccion'),
      status: STATUS_FROM_DB[file.status] ?? 'PENDING',
      version: file.version,
      companyVersion: company.version,
      changedWhileSuspended: file.changedWhileSuspended,
      canFinish: file.status === 'EN_REVISION' && reviewOutcome(company, file.documents) !== null,
      documents,
      history: file.verifications.map((v) => ({
        status: STATUS_FROM_DB[v.status] ?? 'PENDING',
        reason: v.reason,
        responsible: v.responsibleType !== 'USUARIO' ? 'SYSTEM' : isBusinessReason(v.reason) ? 'USER' : 'STAFF',
        occurredAt: v.occurredAt.toISOString(),
        ...(v.decision?.reasonEncrypted
          ? { note: this.crypto.decrypt(v.decision.reasonEncrypted, 'decision.motivo') }
          : {}),
      })),
    };
  }
}

/** Cómo termina la revisión, o nulo si todavía falta algún documento exigido por revisar. */
function reviewOutcome(
  company: { countryCode: string; taxpayerType: string },
  documents: ReadonlyArray<{ type: string; status: string }>,
): 'POR_DECIDIR' | 'CON_OBSERVACIONES' | null {
  const type = TYPE_FROM_DB[company.taxpayerType];
  if (!type) return null;
  const states = requiredDocuments(company.countryCode, type).map(
    (required) => documents.find((d) => d.type === DOCUMENT_TO_DB[required] && d.status !== REPLACED)?.status,
  );
  if (states.some((state) => state !== 'APROBADO' && state !== 'OBSERVADO')) return null;
  return states.includes('OBSERVADO') ? 'CON_OBSERVACIONES' : 'POR_DECIDIR';
}
