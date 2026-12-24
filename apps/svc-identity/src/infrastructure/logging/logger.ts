// T025: registros en JSON (una línea por evento) que enmascaran datos personales.
// La implementación vive en @spaceglobal/service-kit (R2 T106); aquí se fija el nombre del servicio.
import { createLogger as createServiceLogger } from '@spaceglobal/service-kit';
import type { DestinationStream, Logger } from 'pino';

export { LOGGER, NestPinoLogger } from '@spaceglobal/service-kit';

export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return createServiceLogger(level, destination, { service: 'svc-identity' });
}
