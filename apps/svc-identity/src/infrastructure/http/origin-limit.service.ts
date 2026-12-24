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

/** Intento reservado: identifica la ventana en que se contó, para devolverlo con `refund`. */
export interface LimitSlot {
  action: OriginLimitAction;
  originHash: Uint8Array<ArrayBuffer>;
  windowStart: Date;
}

export type LimitDecision = { allowed: true; slot: LimitSlot } | { allowed: false; retryAfterSeconds: number };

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
    return rows.length > 0
      ? { allowed: true, slot: { action, originHash, windowStart: window.start } }
      : { allowed: false, retryAfterSeconds: window.retryAfterSeconds };
  }

  /**
   * Devuelve un intento reservado que al final no debía contar, p. ej. un acceso correcto (FR-017: solo cuentan
   * los fallidos). Se resta en la misma ventana en que se contó. Reservar antes y devolver después mantiene el
   * tope aunque lleguen muchas peticiones a la vez.
   * La tabla exige `cantidad > 0` (data-model.md): si era el único intento, la fila se borra. Si dos devoluciones
   * de la misma ventana coinciden, una puede no restar; el error queda siempre del lado de limitar de más.
   */
  async refund(slot: LimitSlot): Promise<void> {
    await this.prisma.$executeRaw`
      WITH borrada AS (
        DELETE FROM "identidad"."limite_origen"
        WHERE "origen_hash" = ${slot.originHash}
          AND "accion" = ${slot.action}
          AND "ventana_inicio" = ${slot.windowStart}
          AND "cantidad" = 1
        RETURNING 1
      )
      UPDATE "identidad"."limite_origen"
      SET "cantidad" = "cantidad" - 1
      WHERE "origen_hash" = ${slot.originHash}
        AND "accion" = ${slot.action}
        AND "ventana_inicio" = ${slot.windowStart}
        AND "cantidad" > 1
        AND NOT EXISTS (SELECT 1 FROM borrada)`;
  }
}
