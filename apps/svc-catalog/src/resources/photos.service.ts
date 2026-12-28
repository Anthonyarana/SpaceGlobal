// R3 T419: fotos de un recurso (FR-024, FR-032, FR-040). Hasta 10. El id de cada foto lo crea el navegador: repetir una
// subida no la duplica. Los cambios de un mismo recurso se hacen de uno en uno (se bloquea su fila), así dos a la vez no
// pasan del máximo. Nada de esto cambia la versión del recurso: no hay choques falsos con sus datos.
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CatalogProblemCode,
  isService,
  OfferProblemCode,
  PHOTO_MAX_BYTES,
  type PhotoSize,
  type PhotoUpdate,
  PHOTOS_MAX,
  type ResourceKind,
  type ResourcePhoto,
} from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { processImage, RESOURCE_SIZES } from '../images/image.js';
import { asPhotoProblem, photoProblem } from '../images/photo-problems.js';
import { PHOTO_STORE, type PhotoStore } from '../images/photo-store.js';
import { receivePhoto } from '../images/receive.js';
import { Turnstile } from '../images/turn.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { photoOrder, toPhoto, UUID } from './resources.service.js';

const limit = () =>
  new ProblemException({ status: 409, code: CatalogProblemCode.PHOTO_LIMIT, title: `Ya hay ${PHOTOS_MAX} fotos` });

@Injectable()
export class ResourcePhotosService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PHOTO_STORE) private readonly store: PhotoStore,
    private readonly turns: Turnstile,
  ) {}

  async put(companyId: string, resourceId: string, photoId: string, req: Request, signal: AbortSignal): Promise<ResourcePhoto> {
    await this.resource(companyId, resourceId);
    if (!UUID.test(photoId)) throw Problems.notFound();
    if (Number(req.headers['content-length'] ?? 0) > PHOTO_MAX_BYTES) throw photoProblem('TOO_LARGE');
    try {
      return await receivePhoto(this.turns, req, signal, (body) => this.add(companyId, resourceId, photoId, body));
    } catch (error) {
      throw asPhotoProblem(error);
    }
  }

  async change(companyId: string, resourceId: string, photoId: string, input: PhotoUpdate): Promise<ResourcePhoto[]> {
    return this.locked(companyId, resourceId, async (tx) => {
      const photos = await tx.resourcePhoto.findMany({ where: { resourceId }, orderBy: photoOrder() });
      const from = photos.findIndex((p) => p.id === photoId);
      const photo = photos[from];
      if (!photo) throw Problems.notFound();
      if (input.altText !== undefined) {
        photo.altText = input.altText;
        await tx.resourcePhoto.update({ where: { id: photoId }, data: { altText: input.altText } });
      }
      if (input.position !== undefined) {
        photos.splice(from, 1);
        photos.splice(input.position - 1, 0, photo);
        await this.renumber(tx, photos);
      }
      return photos.map(toPhoto);
    });
  }

  async remove(companyId: string, resourceId: string, photoId: string): Promise<void> {
    const fileId = await this.locked(companyId, resourceId, async (tx) => {
      const photos = await tx.resourcePhoto.findMany({ where: { resourceId }, orderBy: photoOrder() });
      const photo = photos.find((p) => p.id === photoId);
      if (!photo) throw Problems.notFound();
      // Publicada, un espacio, un equipo o un mobiliario no se queda sin foto (FR-024).
      if (photos.length === 1 && (await this.needsPhoto(tx, resourceId))) {
        throw new ProblemException({
          status: 409,
          code: OfferProblemCode.PHOTO_REQUIRED,
          title: 'Es la única foto de una oferta publicada',
        });
      }
      await tx.resourcePhoto.delete({ where: { id: photoId } });
      await this.renumber(
        tx,
        photos.filter((p) => p.id !== photoId),
      );
      return photo.fileId;
    });
    // El cambio ya se guardó: si el borrado falla, lo hace la limpieza.
    await this.store.remove(fileId).catch(() => undefined);
  }

  async open(companyId: string, resourceId: string, photoId: string, size: PhotoSize) {
    await this.resource(companyId, resourceId);
    const photo = UUID.test(photoId)
      ? await this.prisma.resourcePhoto.findFirst({ where: { id: photoId, resourceId }, select: { fileId: true } })
      : null;
    if (!photo) throw Problems.notFound();
    return { id: photo.fileId, read: () => this.store.open(photo.fileId, size) };
  }

  /** Con el turno tomado. Primero se mira si ya está o si no cabe, para no abrir la imagen en vano. */
  private async add(companyId: string, resourceId: string, photoId: string, body: Buffer): Promise<ResourcePhoto> {
    const before = await this.locked(companyId, resourceId, (tx) => this.place(tx, resourceId, photoId));
    if (before.existing) return toPhoto(before.existing);
    const images = await processImage(body, RESOURCE_SIZES);
    const page = images.find((i) => i.size === 'page');
    const fileId = randomUUID();
    const release = this.store.hold(fileId);
    try {
      await this.store.save(fileId, images);
      // Se vuelve a mirar al guardar: el recurso pudo archivarse o llenarse mientras tanto.
      const saved = await this.locked(companyId, resourceId, async (tx) => {
        const now = await this.place(tx, resourceId, photoId);
        if (now.existing) return { kept: false, photo: toPhoto(now.existing) };
        const photo = await tx.resourcePhoto.create({
          data: { id: photoId, resourceId, fileId, order: now.order, width: page?.width ?? 0, height: page?.height ?? 0 },
        });
        return { kept: true, photo: toPhoto(photo) };
      }).catch(async (error: unknown) => {
        // Si la base falla sin decir si guardó, los archivos quedan y los revisa la limpieza.
        if (error instanceof ProblemException) await this.store.remove(fileId);
        throw error;
      });
      if (!saved.kept) await this.store.remove(fileId);
      return saved.photo;
    } finally {
      release();
    }
  }

  /** La foto, si ya está en este recurso; si no, el lugar que le toca. El id de una foto de otro recurso no existe. */
  private async place(tx: PrismaTx, resourceId: string, photoId: string) {
    const existing = await tx.resourcePhoto.findUnique({ where: { id: photoId } });
    if (existing && existing.resourceId !== resourceId) throw Problems.notFound();
    if (existing) return { existing, order: existing.order };
    const count = await tx.resourcePhoto.count({ where: { resourceId } });
    if (count >= PHOTOS_MAX) throw limit();
    return { existing: null, order: count + 1 };
  }

  private async needsPhoto(tx: PrismaTx, resourceId: string): Promise<boolean> {
    const resource = await tx.resource.findUnique({
      where: { id: resourceId },
      select: { kind: true, offer: { select: { status: true } } },
    });
    return resource?.offer?.status === 'PUBLISHED' && !isService(resource.kind as ResourceKind);
  }

  private async renumber(tx: PrismaTx, photos: Array<{ id: string; order: number }>): Promise<void> {
    for (const [i, photo] of photos.entries()) {
      if (photo.order !== i + 1) await tx.resourcePhoto.update({ where: { id: photo.id }, data: { order: i + 1 } });
    }
  }

  private async resource(companyId: string, resourceId: string): Promise<void> {
    const found = UUID.test(resourceId)
      ? await this.prisma.resource.count({ where: { id: resourceId, companyId, archivedAt: null } })
      : 0;
    if (!found) throw Problems.notFound();
  }

  /** Ejecuta `work` con la fila del recurso bloqueada: nadie más cambia sus fotos ni lo archiva entretanto. */
  private async locked<T>(companyId: string, resourceId: string, work: (tx: PrismaTx) => Promise<T>): Promise<T> {
    if (!UUID.test(resourceId)) throw Problems.notFound();
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM catalogo.recurso
        WHERE id = ${resourceId}::uuid AND empresa_id = ${companyId}::uuid AND archivado_en IS NULL
        FOR UPDATE`;
      if (rows.length === 0) throw Problems.notFound();
      return work(tx);
    });
  }
}
