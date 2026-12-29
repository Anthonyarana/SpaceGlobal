// R3 T406: cliente de la API interna de svc-organizations. El catálogo no guarda quién es de un negocio ni si está
// verificado: lo pregunta en cada petición, así una suspensión rige en la consulta siguiente (plan de R3, SC-005).
import { Inject, Injectable } from '@nestjs/common';
import {
  type CatalogAccess,
  catalogAccessSchema,
  type CatalogEstablishment,
  type CatalogPlacesQuery,
  catalogPlacesSchema,
  catalogVisibilitySchema,
  VISIBILITY_PAIRS_MAX,
} from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal, retryLater } from '../infrastructure/http/internal-call.js';

const PATH = '/internal/catalog/access';
const VISIBILITY = '/internal/catalog/visibility';
const PLACES = '/internal/catalog/places';

export interface Place {
  companyId: string;
  establishmentId: string;
}
export const placeKey = (p: Place) => `${p.companyId}:${p.establishmentId}`;

@Injectable()
export class OrganizationsClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `null` si la persona no es del negocio. */
  async access(userId: string, companyId: string): Promise<CatalogAccess | null> {
    const res = await postInternal(this.logger, 'organizaciones', this.config.organizations, PATH, { userId, companyId });
    if (res.status === 404) return null;
    if (res.status === 200) {
      const parsed = catalogAccessSchema.safeParse(await res.json().catch(() => undefined));
      if (parsed.success) return parsed.data;
    }
    this.logger.error({ path: PATH, status: res.status }, 'respuesta inesperada de organizaciones');
    throw retryLater();
  }

  /** Los establecimientos visibles de una ciudad (R4, FR-001). */
  async places(query: CatalogPlacesQuery): Promise<string[]> {
    const res = await postInternal(this.logger, 'organizaciones', this.config.organizations, PLACES, query);
    const parsed = res.status === 200 ? catalogPlacesSchema.safeParse(await res.json().catch(() => undefined)) : null;
    if (!parsed?.success) {
      this.logger.error({ path: PLACES, status: res.status }, 'respuesta inesperada de organizaciones');
      throw retryLater();
    }
    return parsed.data.establishmentIds;
  }

  /**
   * Cuáles de esos lugares se pueden mostrar al público (negocio verificado y establecimiento activo), con dónde están.
   * No se guarda la respuesta: una suspensión rige en la consulta siguiente (SC-005).
   */
  async visible(places: Place[]): Promise<Map<string, CatalogEstablishment>> {
    const pairs = [...new Map(places.map((p) => [placeKey(p), p])).values()].map((p) => ({
      companyId: p.companyId,
      establishmentId: p.establishmentId,
    }));
    const found = new Map<string, CatalogEstablishment>();
    for (let i = 0; i < pairs.length; i += VISIBILITY_PAIRS_MAX) {
      const body = { pairs: pairs.slice(i, i + VISIBILITY_PAIRS_MAX) };
      const res = await postInternal(this.logger, 'organizaciones', this.config.organizations, VISIBILITY, body);
      const parsed =
        res.status === 200 ? catalogVisibilitySchema.safeParse(await res.json().catch(() => undefined)) : null;
      if (!parsed?.success) {
        this.logger.error({ path: VISIBILITY, status: res.status }, 'respuesta inesperada de organizaciones');
        throw retryLater();
      }
      for (const place of parsed.data.visible) found.set(placeKey(place), place);
    }
    return found;
  }
}
