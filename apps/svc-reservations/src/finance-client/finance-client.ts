// R4 6A: cliente de la API interna de svc-finance. Si no responde, o responde algo que no se entiende, no se sabe qué pasó
// con el cobro: termina en 503 y quien llama no da nada por hecho.
import { Inject, Injectable } from '@nestjs/common';
import {
  type ChargeRequest,
  type ChargeState,
  chargeStateSchema,
  type RefundReason,
  refundStateSchema,
} from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { callInternal } from '../infrastructure/http/internal-call.js';

const PATH = '/internal/charges';

export type ChargeStatus = ChargeState['status'];

@Injectable()
export class FinanceClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `CLOSED`: la reserva ya se soltó en finanzas y no se cobró. Un rechazo dice cuántos van. */
  async charge(order: ChargeRequest): Promise<ChargeState> {
    const res = await this.call(PATH, order);
    if (res.status === 409) {
      const body = (await res.json().catch(() => undefined)) as { code?: unknown } | undefined;
      if (body?.code === 'CLOSED') return { status: 'CLOSED' };
    }
    return this.read(PATH, res);
  }

  /** Antes de soltar un horario con un pago en curso: `APPROVED` si ya se cobró; si no, ya no se cobrará. */
  async close(bookingId: string): Promise<ChargeStatus> {
    const path = `${PATH}/${bookingId}/close`;
    return (await this.read(path, await this.call(path, {}))).status;
  }

  /** `null` si finanzas no sabe de ningún cobro. */
  async state(bookingId: string): Promise<ChargeStatus | null> {
    const path = `${PATH}/${bookingId}`;
    const res = await this.call(path);
    return res.status === 404 ? null : (await this.read(path, res)).status;
  }

  /** R4 9B: `false` si finanzas no tiene un cobro que devolver. Repetible. */
  async refund(bookingId: string, reason: RefundReason): Promise<boolean> {
    const path = '/internal/refunds';
    const res = await callInternal(this.logger, 'finanzas', this.config.finance, path, { bookingId, reason });
    if (res.status === 404) return false;
    if (res.status === 200 && refundStateSchema.safeParse(await res.json().catch(() => undefined)).success) return true;
    this.logger.error({ path, status: res.status }, 'respuesta inesperada de finanzas');
    throw Problems.unavailable();
  }

  private call(path: string, body?: object) {
    return callInternal(this.logger, 'finanzas', this.config.finance, path, body);
  }

  private async read(path: string, res: Response): Promise<ChargeState> {
    const parsed = res.status === 200 ? chargeStateSchema.safeParse(await res.json().catch(() => undefined)) : null;
    if (parsed?.success) return parsed.data;
    this.logger.error({ path, status: res.status }, 'respuesta inesperada de finanzas');
    throw Problems.unavailable();
  }
}
