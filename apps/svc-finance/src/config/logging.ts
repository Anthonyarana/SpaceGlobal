// Registrador de svc-finance: los campos comunes de @spaceglobal/service-kit ya ocultan lo sensible.
import { createLogger as createServiceLogger } from '@spaceglobal/service-kit';
import type { DestinationStream, Logger } from 'pino';

export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return createServiceLogger(level, destination, { service: 'svc-finance' });
}
