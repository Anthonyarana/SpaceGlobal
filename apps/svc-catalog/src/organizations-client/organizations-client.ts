// R3 T406: cliente de la API interna de svc-organizations. El catálogo no guarda quién es de un negocio ni si está
// verificado: lo pregunta en cada petición, así una suspensión rige en la consulta siguiente (plan de R3, SC-005).
import { Inject, Injectable } from '@nestjs/common';
import { type CatalogAccess, catalogAccessSchema } from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal } from '../infrastructure/http/internal-call.js';

const PATH = '/internal/catalog/access';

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
    throw Problems.unavailable();
  }
}
