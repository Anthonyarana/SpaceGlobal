// R4 T541 (FR-013, SC-002). Cada reserva tiene como máximo una fila que no sea un rechazo: su cobro aprobado o su cierre.
// Lo decide el índice único, así que no importa en qué orden ni cuántas veces lleguen las peticiones.
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ChargeRequest, ChargeState } from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { PaymentGateway } from './gateway.js';

const closed = () => new ProblemException({ status: 409, code: 'CLOSED', title: 'La reserva ya se soltó sin cobrar' });

@Injectable()
export class ChargesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: PaymentGateway,
  ) {}

  async charge(request: ChargeRequest): Promise<ChargeState> {
    const { bookingId, attemptId } = request;
    const before = await this.of(bookingId, attemptId);
    if (before) return before;

    const result = await this.gateway.charge(request);
    // Si otro intento o un cierre llegó antes, no se anota: vale lo que ya está.
    await this.prisma.charge.createMany({
      data: {
        bookingId,
        attemptId,
        status: result,
        amount: request.amount,
        currency: request.currency,
        country: request.country,
        timeZone: request.timeZone,
      },
      skipDuplicates: true,
    });
    const after = await this.of(bookingId, attemptId);
    if (!after) throw Problems.unavailable();
    return after;
  }

  /** Antes de que reservas suelte un horario con un pago en curso: o ya estaba cobrado, o nunca lo estará. Repetible. */
  async close(bookingId: string): Promise<ChargeState> {
    await this.prisma.charge.createMany({
      data: { bookingId, attemptId: randomUUID(), status: 'CLOSED' },
      skipDuplicates: true,
    });
    const final = await this.final(bookingId);
    if (!final) throw Problems.unavailable();
    return { status: final.status as ChargeState['status'] };
  }

  /** Cómo está el cobro de una reserva; 404 si nunca lo hubo. */
  async state(bookingId: string): Promise<ChargeState> {
    const found =
      (await this.final(bookingId)) ?? (await this.prisma.charge.findFirst({ where: { bookingId, status: 'REJECTED' } }));
    if (!found) throw Problems.notFound();
    return { status: found.status as ChargeState['status'] };
  }

  private final(bookingId: string) {
    return this.prisma.charge.findFirst({ where: { bookingId, status: { not: 'REJECTED' } } });
  }

  /**
   * Lo que se responde a un intento, o `null` si todavía no se sabe nada de él. Con la reserva cobrada, cualquier intento
   * está cobrado; cerrada, un intento nuevo se rechaza.
   */
  private async of(bookingId: string, attemptId: string): Promise<ChargeState | null> {
    const final = await this.final(bookingId);
    if (final?.status === 'APPROVED') return { status: 'APPROVED' };
    const own = await this.prisma.charge.findUnique({ where: { bookingId_attemptId: { bookingId, attemptId } } });
    if (own?.status === 'REJECTED') {
      // Cuántos van: reservas corta en el límite. Repetir un intento no suma, porque no agrega filas.
      const rejections = await this.prisma.charge.count({ where: { bookingId, status: 'REJECTED' } });
      return { status: 'REJECTED', rejections };
    }
    if (final) throw closed();
    return null;
  }
}
