// R3 T434: cliente de la API interna de svc-catalog. Reservas no guarda de quién es un recurso, dónde está ni cuáles son
// sus unidades: lo pregunta en cada petición.
import { Inject, Injectable } from '@nestjs/common';
import {
  type BookableOffer,
  bookableOfferSchema,
  businessNamesSchema,
  type ResourceAccess,
  resourceAccessSchema,
} from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal } from '../infrastructure/http/internal-call.js';

const PATH = '/internal/resources/access';
const BOOKABLE = '/internal/offers/bookable';
const NAMES = '/internal/companies/names';

@Injectable()
export class CatalogClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `null` si la oferta no se puede reservar: no está publicada o no se ve. */
  async bookable(offerId: string): Promise<BookableOffer | null> {
    const res = await postInternal(this.logger, 'el catálogo', this.config.catalog, BOOKABLE, { offerId });
    if (res.status === 404) return null;
    if (res.status === 200) {
      const parsed = bookableOfferSchema.safeParse(await res.json().catch(() => undefined));
      if (parsed.success) return parsed.data;
    }
    this.logger.error({ path: BOOKABLE, status: res.status }, 'respuesta inesperada del catálogo');
    throw Problems.unavailable();
  }

  /** El nombre público de cada negocio que lo tiene. */
  async businessNames(companyIds: string[]): Promise<Map<string, string>> {
    const res = await postInternal(this.logger, 'el catálogo', this.config.catalog, NAMES, { companyIds });
    const parsed = res.status === 200 ? businessNamesSchema.safeParse(await res.json().catch(() => undefined)) : null;
    if (parsed?.success) return new Map(parsed.data.names.map((n) => [n.companyId, n.publicName]));
    this.logger.error({ path: NAMES, status: res.status }, 'respuesta inesperada del catálogo');
    throw Problems.unavailable();
  }

  /** `null` si el recurso no existe o la persona no es de su negocio. */
  async resourceAccess(userId: string, resourceId: string): Promise<ResourceAccess | null> {
    const res = await postInternal(this.logger, 'el catálogo', this.config.catalog, PATH, { userId, resourceId });
    if (res.status === 404) return null;
    if (res.status === 200) {
      const parsed = resourceAccessSchema.safeParse(await res.json().catch(() => undefined));
      if (parsed.success) return parsed.data;
    }
    this.logger.error({ path: PATH, status: res.status }, 'respuesta inesperada del catálogo');
    throw Problems.unavailable();
  }
}
