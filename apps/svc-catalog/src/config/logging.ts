// Registrador de svc-catalog: los campos comunes de @spaceglobal/service-kit ya ocultan sesión, correo y nombre.
import { createLogger as createServiceLogger } from '@spaceglobal/service-kit';
import type { DestinationStream, Logger } from 'pino';

export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return createServiceLogger(level, destination, { service: 'svc-catalog', sensitiveKeys: ['publicName', 'nombrePublico'] });
}
