// R3 T404: cliente de la API interna de svc-identity, como el de svc-organizations. El token del catálogo solo sirve
// para verificar sesiones y pedir nombres para el historial de inventario.
import { Inject, Injectable } from '@nestjs/common';
import { type VerifiedSession, verifiedSessionSchema } from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal } from '../infrastructure/http/internal-call.js';

const SESSION_TOKEN_MAX = 64;
const PATH = '/internal/sessions/verify';

@Injectable()
export class IdentityClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `null` si la sesión no vale. */
  async verifySession(sessionToken: string): Promise<VerifiedSession | null> {
    if (sessionToken.length > SESSION_TOKEN_MAX) return null;
    const res = await postInternal(this.logger, 'identidad', this.config.identity, PATH, { sessionToken });
    if (res.status === 401) return null;
    if (res.status === 200) {
      const parsed = verifiedSessionSchema.safeParse(await res.json().catch(() => undefined));
      if (parsed.success) return parsed.data;
    }
    // Solo el estado: el cuerpo puede traer datos personales.
    this.logger.error({ path: PATH, status: res.status }, 'respuesta inesperada de identidad');
    throw Problems.unavailable();
  }
}
