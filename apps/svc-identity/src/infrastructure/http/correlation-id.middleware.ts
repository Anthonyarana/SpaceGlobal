// Identificador de correlación: une la petición, sus registros y su registro de actividad (FR-027).
// Si el cliente envía un X-Correlation-Id con formato uuid se reutiliza; si no, se genera uno nuevo.
import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from './request-context.js';

export const CORRELATION_HEADER = 'X-Correlation-Id';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      correlationId?: string;
    }
  }
}

export function resolveCorrelationId(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  return value && UUID.test(value) ? value.toLowerCase() : randomUUID();
}

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const correlationId = resolveCorrelationId(req.headers['x-correlation-id']);
    req.correlationId = correlationId;
    res.setHeader(CORRELATION_HEADER, correlationId);
    requestContext.run({ correlationId }, next);
  }
}
