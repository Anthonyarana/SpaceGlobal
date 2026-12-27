// R2 T162: cliente de la API interna de svc-identity (identity-api-r2.yaml, /internal/*). Este servicio no lee la
// base de identidad (principio III). Si identidad no responde como se espera, la petición termina en 503.
import { Inject, Injectable } from '@nestjs/common';
import {
  type DisplayedUser,
  displayedUsersSchema,
  type DisplayUsers,
  privacyNoticeStatusSchema,
  type StaffRole,
  staffRolesSchema,
  type VerifiedSession,
  verifiedSessionSchema,
} from '@spaceglobal/contracts';
import { currentCorrelationId, LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import type { z } from 'zod';
import { APP_CONFIG, type AppConfig } from '../config/config.js';

const TIMEOUT_MS = 3000;
const SESSION_TOKEN_MAX = 64;

@Injectable()
export class IdentityClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `null` si la sesión no vale. */
  async verifySession(sessionToken: string): Promise<VerifiedSession | null> {
    if (sessionToken.length > SESSION_TOKEN_MAX) return null;
    const res = await this.post('/internal/sessions/verify', { sessionToken });
    if (res.status === 401) return null;
    return this.read('/internal/sessions/verify', res, verifiedSessionSchema);
  }

  /** Nombre y, si se pide, correo. Las cuentas que no existen no vienen en la respuesta. */
  async displayUsers(query: DisplayUsers): Promise<DisplayedUser[]> {
    const res = await this.post('/internal/users/display', query);
    return this.read('/internal/users/display', res, displayedUsersSchema);
  }

  /** Si la persona ya vio el aviso de privacidad vigente (spec 003, FR-019). */
  async privacyNoticeShown(userId: string): Promise<boolean> {
    const res = await this.post('/internal/users/privacy-notice', { userId });
    return (await this.read('/internal/users/privacy-notice', res, privacyNoticeStatusSchema)).shown;
  }

  /** Los cargos del personal y quién los tuvo, sin nombres de personas (spec 003, FR-027). */
  async staffRoles(): Promise<StaffRole[]> {
    const res = await this.post('/internal/users/staff-roles', {});
    return this.read('/internal/users/staff-roles', res, staffRolesSchema);
  }

  private async post(path: string, body: object): Promise<Response> {
    const correlationId = currentCorrelationId();
    try {
      return await fetch(`${this.config.identity.url}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.identity.token}`,
          'Content-Type': 'application/json',
          ...(correlationId ? { 'X-Correlation-Id': correlationId } : {}),
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error({ path, reason: error instanceof Error ? error.name : 'desconocido' }, 'identidad no responde');
      throw Problems.unavailable();
    }
  }

  private async read<T>(path: string, res: Response, schema: z.ZodType<T>): Promise<T> {
    if (res.status === 200) {
      const parsed = schema.safeParse(await res.json().catch(() => undefined));
      if (parsed.success) return parsed.data;
    }
    // Solo el estado: el cuerpo puede traer datos personales.
    this.logger.error({ path, status: res.status }, 'respuesta inesperada de identidad');
    throw Problems.unavailable();
  }
}
