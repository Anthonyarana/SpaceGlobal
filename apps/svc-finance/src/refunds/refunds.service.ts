// R4 T561 (FR-013, FR-025): devolución total simulada del cobro aprobado de una reserva. La clave de la tabla es la
// reserva: repetida, por Redis o por la ruta, no devuelve dos veces.
import { Injectable } from '@nestjs/common';
import type { RefundReason } from '@spaceglobal/contracts';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

@Injectable()
export class RefundsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `false` si esa reserva nunca se cobró: no hay qué devolver. */
  async refund(bookingId: string, reason: RefundReason): Promise<boolean> {
    const charge = await this.prisma.charge.findFirst({ where: { bookingId, status: 'APPROVED' } });
    if (!charge) return false;
    await this.prisma.refund.createMany({
      data: { bookingId, reason, amount: charge.amount!, currency: charge.currency! },
      skipDuplicates: true,
    });
    return true;
  }
}
