// R4 T541 (FR-013): la pasarela de pago detrás de una interfaz. La única que existe es la simulada: no hay tarjeta ni
// dinero. Una real tendría que anotar el intento antes de cobrar y poder preguntar después qué pasó.
import { Injectable } from '@nestjs/common';
import type { ChargeRequest } from '@spaceglobal/contracts';

export type ChargeResult = 'APPROVED' | 'REJECTED';

export abstract class PaymentGateway {
  abstract charge(request: ChargeRequest): Promise<ChargeResult>;
}

@Injectable()
export class SimulatedGateway extends PaymentGateway {
  charge({ simulate }: ChargeRequest): Promise<ChargeResult> {
    return Promise.resolve(simulate === 'APPROVE' ? 'APPROVED' : 'REJECTED');
  }
}
