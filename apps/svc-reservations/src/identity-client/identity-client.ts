// R3 T433: cliente de la API interna de svc-identity. El token de reservas sirve para verificar sesiones y, desde R4
// fase 7, para pedir el nombre de quien reservó por un negocio.
import { Inject, Injectable } from '@nestjs/common';
import { displayedUsersSchema, type VerifiedSession, verifiedSessionSchema } from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal } from '../infrastructure/http/internal-call.js';

const SESSION_TOKEN_MAX = 64;
const PATH = '/internal/sessions/verify';
const DISPLAY = '/internal/users/display';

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

  /** Los nombres, o ninguno si identidad no responde: la lista se muestra igual. Identidad registra cada consulta. */
  async names(requesterUserId: string, userIds: string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    try {
      const body = { requesterUserId, purpose: 'COMPANY_BOOKINGS', fields: ['name'], userIds };
      const res = await postInternal(this.logger, 'identidad', this.config.identity, DISPLAY, body);
      const parsed = res.status === 200 ? displayedUsersSchema.safeParse(await res.json().catch(() => undefined)) : null;
      if (!parsed?.success) this.logger.error({ path: DISPLAY, status: res.status }, 'respuesta inesperada de identidad');
      for (const { userId, name } of parsed?.data ?? []) if (name) found.set(userId, name);
    } catch {
      // Ya quedó en el registro que no responde.
    }
    return found;
  }
}
