// R3 T412: logo del negocio (FR-034). Se pone o se quita sobre la versión que se abrió. Una carga cortada o una foto
// rechazada no cambian nada: el logo anterior sigue.
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PHOTO_MAX_BYTES, type PhotoSize, type Profile } from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { logChange } from '../offers/offer.js';
import { ProfileService } from '../profile/profile.service.js';
import { LOGO_SIZES, processImage } from './image.js';
import { asPhotoProblem, photoProblem } from './photo-problems.js';
import { PHOTO_STORE, type PhotoStore } from './photo-store.js';
import { receivePhoto } from './receive.js';
import { Turnstile } from './turn.js';

@Injectable()
export class LogoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: ProfileService,
    @Inject(PHOTO_STORE) private readonly store: PhotoStore,
    /** El mismo que usan las fotos de recursos: una foto a la vez en todo el servicio. */
    private readonly turns: Turnstile,
  ) {}

  /** `signal` se cancela si quien envía la foto se va. */
  async put(companyId: string, userId: string, version: number, req: Request, signal: AbortSignal): Promise<Profile> {
    if (Number(req.headers['content-length'] ?? 0) > PHOTO_MAX_BYTES) throw photoProblem('TOO_LARGE');
    try {
      return await receivePhoto(this.turns, req, signal, (body) => this.replace(companyId, userId, version, body));
    } catch (error) {
      throw asPhotoProblem(error);
    }
  }

  async remove(companyId: string, userId: string, version: number): Promise<void> {
    const current = await this.profiles.get(companyId);
    // Ya no hay logo: también cuando se repite porque se perdió la respuesta.
    if (!current.logoId) return;
    const removed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.publicProfile.updateMany({
        where: { companyId, version },
        data: { logoId: null, version: { increment: 1 } },
      });
      if (count > 0) await logChange(tx, { companyId, userId, action: 'LOGO_REMOVED' });
      return count > 0;
    });
    if (!removed) throw await this.profiles.conflict(companyId);
    await this.discard(current.logoId);
  }

  async open(companyId: string, size: PhotoSize) {
    const { logoId } = await this.profiles.get(companyId);
    if (!logoId) throw Problems.notFound();
    return { id: logoId, read: () => this.store.open(logoId, size) };
  }

  private async replace(companyId: string, userId: string, version: number, body: Buffer): Promise<Profile> {
    const current = await this.profiles.get(companyId);
    if (current.version !== version) throw await this.profiles.conflict(companyId);
    const images = await processImage(body, LOGO_SIZES);
    const logoId = randomUUID();
    const release = this.store.hold(logoId);
    try {
      await this.store.save(logoId, images);
      // Si la base falla sin decir si guardó, los archivos quedan y los revisa la limpieza.
      if (!(await this.point(companyId, userId, version, logoId))) {
        await this.store.remove(logoId);
        throw await this.profiles.conflict(companyId);
      }
    } finally {
      release();
    }
    if (current.logoId) await this.discard(current.logoId);
    return { publicName: current.publicName, logoId, version: version + 1 };
  }

  private async point(companyId: string, userId: string, version: number, logoId: string): Promise<boolean> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (version === 0) {
          await tx.publicProfile.create({ data: { companyId, logoId } });
        } else {
          const { count } = await tx.publicProfile.updateMany({
            where: { companyId, version },
            data: { logoId, version: { increment: 1 } },
          });
          if (count === 0) return false;
        }
        await logChange(tx, { companyId, userId, action: 'LOGO_SET' });
        return true;
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === 'P2002') return false;
      throw error;
    }
  }

  /** El cambio ya se guardó: si el borrado falla, lo hace la limpieza. */
  private async discard(logoId: string): Promise<void> {
    await this.store.remove(logoId).catch(() => undefined);
  }
}
