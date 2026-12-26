// T043: límite de intentos por origen (FR-017; research.md §8), con la espera de T062 y la corrección de T081.
// La lógica vive en @spaceglobal/service-kit (R2 T109). Aquí solo se configura para este servicio: tabla
// "identidad"."limite_origen" y las reglas de la configuración (10 registros por hora y 20 accesos fallidos cada
// 15 minutos).
import { Inject, Injectable } from '@nestjs/common';
import {
  OriginLimitService as ServiceOriginLimitService,
  type LimitDecision as ServiceLimitDecision,
  type LimitSlot as ServiceLimitSlot,
} from '@spaceglobal/service-kit';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { type Clock, CLOCK } from '../clock.js';
import { Fingerprinter } from '../crypto/personal-data-cipher.js';
import { PrismaService } from '../persistence/prisma.service.js';

export { FAILED_LOGIN_WAIT_MS, windowFor } from '@spaceglobal/service-kit';

export type OriginLimitAction = 'REGISTRO' | 'ACCESO_FALLIDO' | 'ACTIVACION';

/** Intento reservado: identifica la ventana en que se contó, para devolverlo con `settle`. */
export type LimitSlot = ServiceLimitSlot<OriginLimitAction>;

export type LimitDecision = ServiceLimitDecision<OriginLimitAction>;

@Injectable()
export class OriginLimitService extends ServiceOriginLimitService<OriginLimitAction> {
  constructor(
    prisma: PrismaService,
    fingerprinter: Fingerprinter,
    @Inject(CLOCK) clock: Clock,
    @Inject(APP_CONFIG) config: Pick<AppConfig, 'originLimits'>,
  ) {
    super(prisma, fingerprinter, clock, {
      schema: 'identidad',
      rules: {
        REGISTRO: config.originLimits.registration,
        ACCESO_FALLIDO: config.originLimits.failedLogin,
        ACTIVACION: config.originLimits.activation,
      },
    });
  }
}
