// R3 T411: limpieza diaria de fotos sin registro (una carga que se cortó antes de anotarse, o un borrado que falló),
// como la de documentos en svc-organizations. No toca lo de la última hora ni lo que se está guardando ahora.
// Se ejecuta un minuto después de arrancar y luego cada 24 horas. Si falla, se registra y se reintenta.
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { PHOTO_STORE, type PhotoStore } from './photo-store.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ORPHAN_AGE_MS = 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 60 * 1000;

/** `known` dice cuáles de esos ids tienen registro. Devuelve cuántas fotos y restos borró. */
export async function removeOrphans(
  store: PhotoStore,
  known: (ids: string[]) => Promise<Set<string>>,
  now: number,
): Promise<number> {
  const olderThan = new Date(now - ORPHAN_AGE_MS);
  let removed = await store.removeTemporary(olderThan);
  const old = (await store.list()).filter((f) => f.modifiedAt < olderThan);
  for (let i = 0; i < old.length; i += 500) {
    const ids = old.slice(i, i + 500).map((f) => f.id);
    const kept = await known(ids);
    for (const id of ids) {
      if (kept.has(id) || store.isHeld(id)) continue;
      await store.remove(id);
      removed += 1;
    }
  }
  return removed;
}

@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  #first: ReturnType<typeof setTimeout> | undefined;
  #interval: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(PHOTO_STORE) private readonly store: PhotoStore,
  ) {}

  onApplicationBootstrap(): void {
    this.#first = setTimeout(() => {
      void this.safeRun();
      this.#interval = setInterval(() => void this.safeRun(), DAY_MS);
      this.#interval.unref();
    }, FIRST_RUN_DELAY_MS);
    this.#first.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.#first);
    clearInterval(this.#interval);
  }

  runOnce(): Promise<number> {
    // Con registro: los logos y las fotos de recursos, también las de los archivados.
    const known = async (ids: string[]) => {
      const [logos, photos] = await Promise.all([
        this.prisma.publicProfile.findMany({ where: { logoId: { in: ids } }, select: { logoId: true } }),
        this.prisma.resourcePhoto.findMany({ where: { fileId: { in: ids } }, select: { fileId: true } }),
      ]);
      return new Set([...logos.map((r) => String(r.logoId)), ...photos.map((r) => r.fileId)]);
    };
    return removeOrphans(this.store, known, Date.now());
  }

  private async safeRun(): Promise<void> {
    try {
      const orphanPhotos = await this.runOnce();
      this.logger.info({ event: 'limpieza_fotos', orphanPhotos }, 'Limpieza de fotos sin registro');
    } catch (error) {
      this.logger.error({ event: 'limpieza_fotos_fallida', err: error }, 'No se pudo limpiar las fotos sin registro');
    }
  }
}
