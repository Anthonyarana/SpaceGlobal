// Registros en JSON (una línea por evento) que enmascaran datos personales. Cada servicio indica su nombre y,
// si quiere, campos sensibles adicionales (R2 research.md §7).
import type { LoggerService } from '@nestjs/common';
import { pino, type DestinationStream, type Logger } from 'pino';
import { currentCorrelationId } from '../http/request-context.js';
import { createMasker, maskString } from './mask.js';

export interface LoggerOptions {
  /** Nombre del servicio en cada línea, p. ej. "svc-identity". */
  service: string;
  /** Campos que se ocultan además de los comunes. */
  sensitiveKeys?: readonly string[];
}

export function createLogger(level: string, destination: DestinationStream | undefined, options: LoggerOptions): Logger {
  const masker = createMasker(options.sensitiveKeys);
  const pinoOptions = {
    level,
    base: { service: options.service },
    messageKey: 'msg',
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label: string) => ({ level: label }),
      log: (object: Record<string, unknown>) => masker.sanitize(object) as Record<string, unknown>,
    },
    // Une cada línea con la petición que la originó.
    mixin: () => {
      const correlationId = currentCorrelationId();
      return correlationId ? { correlationId } : {};
    },
    hooks: {
      // Enmascara también el texto del mensaje y los argumentos de interpolación.
      logMethod(this: Logger, args: unknown[], method: (...a: unknown[]) => void) {
        method.apply(
          this,
          args.map((a) => (typeof a === 'string' ? maskString(a) : a)),
        );
      },
    },
  };
  return destination ? pino(pinoOptions, destination) : pino(pinoOptions);
}

/** Adaptador para que NestJS escriba sus propios mensajes con el mismo formato. */
export class NestPinoLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }
  error(message: unknown, traceOrContext?: string, context?: string): void {
    this.write('error', message, context ?? traceOrContext);
  }
  warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }
  debug(message: unknown, context?: string): void {
    this.write('debug', message, context);
  }
  verbose(message: unknown, context?: string): void {
    this.write('trace', message, context);
  }
  fatal(message: unknown, context?: string): void {
    this.write('fatal', message, context);
  }

  private write(level: 'info' | 'error' | 'warn' | 'debug' | 'trace' | 'fatal', message: unknown, context?: string) {
    const ctx = typeof context === 'string' ? { context } : {};
    if (message instanceof Error) this.logger[level]({ ...ctx, err: message }, message.message);
    else if (typeof message === 'string') this.logger[level](ctx, message);
    else this.logger[level]({ ...ctx, data: message });
  }
}

export const LOGGER = Symbol('LOGGER');
