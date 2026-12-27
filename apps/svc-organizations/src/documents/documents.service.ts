// R2B T327: subir, reemplazar, ver y enviar los documentos de un negocio (spec 003, FR-015 a FR-024).
// Orden de una carga: permiso, aviso de privacidad, estado, turno (dos a la vez), límite por cuenta, lectura,
// contenido, archivo cifrado y, al final, la base. Si algo falla, lo anterior queda como estaba.
import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type CompanyDocuments,
  CompanyProblemCode,
  DOCUMENT_MAX_BYTES,
  type DocumentFormat,
  DocumentProblemCode,
  type DocumentType,
  requiredDocuments,
} from '@spaceglobal/contracts';
import { LOGGER, ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import type { Logger } from 'pino';
import { ActivityService } from '../activity/activity.service.js';
import { AttemptLimitService } from '../companies/attempt-limit.service.js';
import { STATUS_FROM_DB, TYPE_FROM_DB } from '../companies/companies.service.js';
import { CompanyCrypto } from '../companies/company-crypto.js';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { canReplace, canSubmit, DOCUMENT_TO_DB, REPLACED, STATE_FROM_DB } from './document-types.js';
import { FILE_STORE, type FileStore } from './file-store.js';
import { inspectFile } from './file-type.js';
import { BodyError, readBody } from './request-body.js';

export const MAX_SIMULTANEOUS_UPLOADS = 2;

const problem = (status: number, code: string, title: string, headers?: Record<string, string>) =>
  new ProblemException({ status, code, title, ...(headers ? { headers } : {}) });

const locked = () => problem(409, DocumentProblemCode.DOCUMENTS_LOCKED, 'Ahora no se pueden cambiar los documentos');
const notRequired = () =>
  problem(409, DocumentProblemCode.DOCUMENT_NOT_REQUIRED, 'Ese documento no se pide a este negocio');
const tooLarge = () => problem(413, DocumentProblemCode.DOCUMENT_TOO_LARGE, 'El archivo pasa de 5 MB');

export interface DocumentFile {
  content: Buffer;
  format: DocumentFormat;
}

@Injectable()
export class DocumentsService {
  #uploading = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CompanyCrypto,
    private readonly identity: IdentityClient,
    private readonly limits: AttemptLimitService,
    private readonly activity: ActivityService,
    @Inject(FILE_STORE) private readonly store: FileStore,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async list(companyId: string): Promise<CompanyDocuments> {
    const { status, version, types, current } = await this.#load(this.prisma, companyId);
    const documents = types.map((type) => {
      const found = current.get(DOCUMENT_TO_DB[type]);
      const stored = found ? STATE_FROM_DB[found.status] : undefined;
      // Mientras el agente revisa puede cambiar de opinión: el resultado se ve cuando termina (spec 003, US4).
      const state = stored && status === 'EN_REVISION' ? 'SENT' : stored;
      return {
        type,
        canUpload: canReplace(status, found?.status),
        ...(found && state
          ? {
              file: {
                format: found.format as DocumentFormat,
                size: found.size,
                uploadedAt: found.uploadedAt.toISOString(),
                state,
                ...(state === 'OBSERVED' && found.observationEncrypted
                  ? { observation: this.crypto.decrypt(found.observationEncrypted, 'documento.observacion') }
                  : {}),
              },
            }
          : {}),
      };
    });
    return {
      status: STATUS_FROM_DB[status] ?? 'PENDING',
      version,
      canSubmit: canSubmit(
        status,
        types.map((type) => current.get(DOCUMENT_TO_DB[type])?.status),
      ),
      documents,
    };
  }

  async view(companyId: string, type: DocumentType): Promise<DocumentFile> {
    const found = await this.prisma.providerDocument.findFirst({
      where: { file: { companyId }, type: DOCUMENT_TO_DB[type], status: { not: REPLACED } },
      select: { storageId: true, format: true },
    });
    if (!found) throw Problems.notFound();
    return { content: await this.store.read(found.storageId), format: found.format as DocumentFormat };
  }

  async upload(userId: string, companyId: string, type: DocumentType, req: Request): Promise<CompanyDocuments> {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (!req.is('application/octet-stream')) {
      throw problem(415, 'UNSUPPORTED_MEDIA_TYPE', 'El archivo se envía como application/octet-stream');
    }
    if (declared > DOCUMENT_MAX_BYTES) throw tooLarge();

    const before = await this.#load(this.prisma, companyId);
    this.#assertAllowed(before, type);
    if (!(await this.identity.privacyNoticeShown(userId))) {
      throw problem(409, DocumentProblemCode.PRIVACY_NOTICE_NOT_SHOWN, 'Falta ver el aviso de privacidad');
    }
    if (this.#uploading >= MAX_SIMULTANEOUS_UPLOADS) {
      throw problem(503, DocumentProblemCode.UPLOADS_BUSY, 'Hay otras cargas en curso', { 'Retry-After': '5' });
    }
    this.#uploading += 1;
    try {
      await this.limits.consume(userId, 'CARGA_DOCUMENTO');
      const content = await this.#receive(req);
      const inspection = inspectFile(content);
      if (!inspection.ok) {
        throw inspection.problem === 'TYPE'
          ? problem(400, DocumentProblemCode.DOCUMENT_TYPE_NOT_ALLOWED, 'Solo se admiten PDF, JPG o PNG')
          : problem(400, DocumentProblemCode.DOCUMENT_DAMAGED, 'El archivo está dañado');
      }
      await this.#keep(userId, companyId, type, content, inspection.format);
    } finally {
      this.#uploading -= 1;
    }
    return this.list(companyId);
  }

  async submit(userId: string, companyId: string, version: number): Promise<CompanyDocuments> {
    await this.prisma.$transaction(async (tx) => {
      await this.#lock(tx, companyId);
      const { fileId, status, version: currentVersion, types, current } = await this.#load(tx, companyId);
      // Solo se envía lo que quien envía tenía a la vista.
      if (currentVersion !== version) {
        throw problem(409, CompanyProblemCode.VERSION_CONFLICT, 'Los documentos cambiaron');
      }
      if (!['PENDIENTE', 'CON_OBSERVACIONES', 'RECHAZADA'].includes(status)) throw locked();
      const required = types.map((type) => current.get(DOCUMENT_TO_DB[type]));
      if (
        !canSubmit(
          status,
          required.map((d) => d?.status),
        )
      ) {
        throw problem(409, DocumentProblemCode.DOCUMENTS_MISSING, 'Faltan documentos por cargar o corregir');
      }
      await tx.providerDocument.updateMany({
        where: { id: { in: required.flatMap((d) => (d?.status === 'CARGADO' ? [d.id] : [])) } },
        data: { status: 'ENVIADO', sentAt: new Date() },
      });
      await tx.verificationFile.update({
        where: { id: fileId },
        data: { status: 'EN_REVISION', version: { increment: 1 } },
      });
      await tx.verification.create({
        data: {
          fileId,
          status: 'EN_REVISION',
          responsibleType: 'USUARIO',
          responsibleUserId: userId,
          reason: 'DOCUMENTOS_ENVIADOS',
        },
      });
      await this.activity.record(
        { type: 'DOCUMENTOS_ENVIADOS', actorUserId: userId, companyId, objectId: fileId },
        tx,
      );
    });
    return this.list(companyId);
  }

  async #receive(req: Request): Promise<Buffer> {
    try {
      return await readBody(req, DOCUMENT_MAX_BYTES);
    } catch (error) {
      if (!(error instanceof BodyError)) throw error;
      if (error.problem === 'TOO_LARGE') throw tooLarge();
      throw problem(400, DocumentProblemCode.DOCUMENT_INCOMPLETE, 'El archivo no llegó completo');
    }
  }

  /** Guarda el archivo y después la fila; el anterior solo se quita cuando la base ya confirmó. */
  async #keep(userId: string, companyId: string, type: DocumentType, content: Buffer, format: DocumentFormat) {
    const storageId = randomUUID();
    await this.store.save(storageId, content);
    let obsolete: string | null;
    try {
      obsolete = await this.prisma.$transaction(async (tx) => {
        await this.#lock(tx, companyId);
        const state = await this.#load(tx, companyId);
        // Pudo enviarse o cambiar mientras llegaba el archivo.
        this.#assertAllowed(state, type);
        const previous = state.current.get(DOCUMENT_TO_DB[type]);
        let removed: string | null = null;
        if (previous && !previous.sentAt) {
          await tx.providerDocument.delete({ where: { id: previous.id } });
          removed = previous.storageId;
        } else if (previous) {
          await tx.providerDocument.update({ where: { id: previous.id }, data: { status: REPLACED } });
        }
        const document = await tx.providerDocument.create({
          data: {
            fileId: state.fileId,
            type: DOCUMENT_TO_DB[type],
            storageId,
            format,
            size: content.length,
            digest: new Uint8Array(createHash('sha256').update(content).digest()),
            uploadedBy: userId,
          },
          select: { id: true },
        });
        await tx.verificationFile.update({ where: { id: state.fileId }, data: { version: { increment: 1 } } });
        await this.activity.record(
          {
            type: 'DOCUMENTO_CARGADO',
            actorUserId: userId,
            companyId,
            objectId: document.id,
            reason: DOCUMENT_TO_DB[type],
          },
          tx,
        );
        return removed;
      });
    } catch (error) {
      await this.#discard(storageId);
      throw error;
    }
    if (obsolete) await this.#discard(obsolete);
  }

  /** Si no se puede borrar ahora, la limpieza diaria lo encuentra sin registro. */
  async #discard(storageId: string): Promise<void> {
    await this.store.remove(storageId).catch((error: unknown) => {
      this.logger.error({ event: 'documento_sin_borrar', err: error }, 'No se pudo borrar un archivo sin registro');
    });
  }

  async #lock(tx: PrismaTx, companyId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM proveedores.expediente WHERE empresa_id = ${companyId}::uuid FOR UPDATE`;
  }

  async #load(client: PrismaTx | PrismaService, companyId: string) {
    const file = await client.verificationFile.findUnique({
      where: { companyId },
      include: { documents: { where: { status: { not: REPLACED } } } },
    });
    const company = await client.company.findUnique({
      where: { id: companyId },
      select: { countryCode: true, taxpayerType: true },
    });
    const taxpayerType = company ? TYPE_FROM_DB[company.taxpayerType] : undefined;
    if (!file || !company || !taxpayerType) throw Problems.notFound();
    return {
      fileId: file.id,
      status: file.status,
      version: file.version,
      types: requiredDocuments(company.countryCode, taxpayerType),
      current: new Map(file.documents.map((d) => [d.type, d])),
    };
  }

  #assertAllowed(state: { status: string; types: readonly DocumentType[]; current: Map<string, { status: string }> }, type: DocumentType) {
    if (!state.types.includes(type)) throw notRequired();
    if (!canReplace(state.status, state.current.get(DOCUMENT_TO_DB[type])?.status)) throw locked();
  }
}
