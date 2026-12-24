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

/** Espera máxima de un acceso cuando el cupo está ocupado por reservas en curso (FR-017). */
export const FAILED_LOGIN_WAIT_MS = 2000;
const RETRY_MIN_MS = 40;
const RETRY_JITTER_MS = 40;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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

  /**
   * Reserva un intento. Si la ventana ya está llena, no lo cuenta y devuelve la espera.
   * Con `waitMs`, antes de rendirse reintenta durante ese tiempo: el cupo puede estar ocupado por reservas de
   * accesos aún en curso que, si resultan correctos, se devuelven enseguida (FR-017: un acceso correcto no cuenta).
   * El tope no se relaja: solo se pasa si una reserva se devolvió de verdad.
   */
  async consume(
    action: OriginLimitAction,
    ip: string | undefined,
    options: { waitMs?: number } = {},
  ): Promise<LimitDecision> {
    const deadline = performance.now() + (options.waitMs ?? 0);
    for (;;) {
      const decision = await this.tryConsume(action, ip);
      const remaining = deadline - performance.now();
      if (decision.allowed || remaining <= 0) return decision;
      // Espera corta con algo de azar, para que las peticiones que esperan no reintenten todas a la vez.
      await sleep(Math.min(remaining, RETRY_MIN_MS + Math.random() * RETRY_JITTER_MS));
    }
  }

  private async tryConsume(action: OriginLimitAction, ip: string | undefined): Promise<LimitDecision> {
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
   * La tabla exige `cantidad > 0` (data-model.md): si era el único intento, la fila se borra.
   * Sin devoluciones perdidas aunque coincidan muchas: cada sentencia vuelve a evaluar su condición sobre la versión
   * vigente de la fila mientras la tiene bloqueada. Primero se resta si quedan más de uno; si no, se borra si
   * queda exactamente uno; si otra petición cambió la fila entre medias, se repite.
   */
  async refund(slot: LimitSlot): Promise<void> {
    for (let i = 0; i < REFUND_TRIES; i += 1) {
      const decremented = await this.prisma.$executeRaw`
        UPDATE "identidad"."limite_origen"
        SET "cantidad" = "cantidad" - 1
        WHERE "origen_hash" = ${slot.originHash}
          AND "accion" = ${slot.action}
          AND "ventana_inicio" = ${slot.windowStart}
          AND "cantidad" > 1`;
      if (decremented > 0) return;
      const deleted = await this.prisma.$executeRaw`
        DELETE FROM "identidad"."limite_origen"
        WHERE "origen_hash" = ${slot.originHash}
          AND "accion" = ${slot.action}
          AND "ventana_inicio" = ${slot.windowStart}
          AND "cantidad" = 1`;
      if (deleted > 0) return;
      // Ni más de uno ni exactamente uno: la fila ya no existe (nada que devolver) o una reserva la subió a 2
      // entre las dos sentencias; en ese caso se vuelve a intentar.
      const exists = await this.prisma.$queryRaw<Array<{ uno: number }>>`
        SELECT 1 AS uno FROM "identidad"."limite_origen"
        WHERE "origen_hash" = ${slot.originHash}
          AND "accion" = ${slot.action}
          AND "ventana_inicio" = ${slot.windowStart}`;
      if (exists.length === 0) return;
    }
  }
}

const REFUND_TRIES = 5;
