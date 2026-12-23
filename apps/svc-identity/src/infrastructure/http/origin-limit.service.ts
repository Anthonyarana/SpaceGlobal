// T043: límite de intentos por origen (FR-017; research.md §8). Contador por ventana fija en PostgreSQL:
// - La dirección de red se guarda solo como huella HMAC con clave (dato personal, principio IX).
// - Cada intento se reserva con una única sentencia atómica (INSERT ... ON CONFLICT DO UPDATE ... WHERE):
//   aunque lleguen muchas peticiones a la vez, nunca pasan más de `max` por ventana (principio IV).
// - Al llenarse la ventana, el contador deja de crecer y se informa cuántos segundos faltan (Retry-After).
// Los límites vienen de la configuración: 10 registros por hora y 20 accesos fallidos cada 15 minutos.
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig, type OriginLimitRule } from '../../config/config.js';
import { type Clock, CLOCK } from '../clock.js';
import { Fingerprinter } from '../crypto/personal-data-cipher.js';
import { PrismaService } from '../persistence/prisma.service.js';

export type OriginLimitAction = 'REGISTRO' | 'ACCESO_FALLIDO';

export type LimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** Ventana fija alineada a múltiplos de su duración, y segundos que faltan para la siguiente. */
export function windowFor(now: Date, windowSeconds: number): { start: Date; retryAfterSeconds: number } {
  const ms = windowSeconds * 1000;
  const start = Math.floor(now.getTime() / ms) * ms;
  return { start: new Date(start), retryAfterSeconds: Math.max(1, Math.ceil((start + ms - now.getTime()) / 1000)) };
}

/** Sin dirección conocida, todas las peticiones comparten un mismo contador: se limita de más, nunca de menos. */
const UNKNOWN_ORIGIN = 'origen-desconocido';

@Injectable()
export class OriginLimitService {
  readonly #rules: Record<OriginLimitAction, OriginLimitRule>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly fingerprinter: Fingerprinter,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) config: Pick<AppConfig, 'originLimits'>,
  ) {
    this.#rules = { REGISTRO: config.originLimits.registration, ACCESO_FALLIDO: config.originLimits.failedLogin };
  }

  /** Reserva un intento. Si la ventana ya está llena, no lo cuenta y devuelve la espera. */
  async consume(action: OriginLimitAction, ip: string | undefined): Promise<LimitDecision> {
    const rule = this.#rules[action];
    const window = windowFor(this.clock.now(), rule.windowSeconds);
    const originHash = new Uint8Array(this.fingerprinter.origin(ip ?? UNKNOWN_ORIGIN));
    const rows = await this.prisma.$queryRaw<Array<{ cantidad: number }>>`
      INSERT INTO "identidad"."limite_origen" ("origen_hash", "accion", "ventana_inicio", "cantidad")
      VALUES (${originHash}, ${action}, ${window.start}, 1)
      ON CONFLICT ("origen_hash", "accion", "ventana_inicio")
        DO UPDATE SET "cantidad" = "limite_origen"."cantidad" + 1
        WHERE "limite_origen"."cantidad" < ${rule.max}
      RETURNING "cantidad"`;
    return rows.length > 0 ? { allowed: true } : { allowed: false, retryAfterSeconds: window.retryAfterSeconds };
  }
}
