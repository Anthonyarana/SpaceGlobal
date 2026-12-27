// Toda respuesta de error sale como application/problem+json con su identificador de correlación.
import { randomUUID } from 'node:crypto';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Inject } from '@nestjs/common';
import { PROBLEM_CONTENT_TYPE, type Problem } from '@spaceglobal/contracts';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { LOGGER } from '../logging/logger.js';
import { ProblemException, problemType } from './problem.js';

const GENERIC: Record<number, { code: string; title: string }> = {
  400: { code: 'BAD_REQUEST', title: 'Petición no válida' },
  401: { code: 'UNAUTHENTICATED', title: 'Se necesita iniciar sesión' },
  403: { code: 'FORBIDDEN', title: 'Acceso denegado' },
  404: { code: 'NOT_FOUND', title: 'No encontrado' },
  405: { code: 'METHOD_NOT_ALLOWED', title: 'Método no permitido' },
  413: { code: 'PAYLOAD_TOO_LARGE', title: 'Petición demasiado grande' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', title: 'Tipo de contenido no admitido' },
  429: { code: 'TOO_MANY_REQUESTS', title: 'Demasiados intentos' },
  500: { code: 'INTERNAL_ERROR', title: 'Error interno' },
  503: { code: 'SERVICE_UNAVAILABLE', title: 'Servicio no disponible' },
};

function genericFor(status: number) {
  return GENERIC[status] ?? (status >= 500 ? GENERIC[500] : GENERIC[400]) ?? { code: 'ERROR', title: 'Error' };
}

/** Errores de la base de datos que indican que no está disponible (edge case: "el servicio de datos no está disponible"). */
function isDatabaseUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  return (
    // P2024 y P2028: no hubo conexión libre a tiempo o la transacción tardó demasiado; no se guardó nada.
    ['P1001', 'P1002', 'P1017', 'P2024', 'P2028', 'ECONNREFUSED', 'ETIMEDOUT', '57P01', '57P03'].includes(String(code)) ||
    error.name === 'PrismaClientInitializationError' ||
    /connect(ion)? (refused|terminated|timeout)|Can't reach database/i.test(error.message)
  );
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const correlationId = req.correlationId ?? randomUUID();

    let problem: Problem;
    let headers: Record<string, string> = {};

    if (exception instanceof ProblemException) {
      problem = {
        type: problemType(exception.code),
        title: exception.title,
        status: exception.getStatus(),
        code: exception.code,
        correlationId,
        ...(exception.errors ? { errors: exception.errors } : {}),
        ...(exception.current === undefined ? {} : { current: exception.current }),
      };
      headers = exception.headers;
    } else if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const g = genericFor(status);
      problem = { type: problemType(g.code), title: g.title, status, code: g.code, correlationId };
    } else if (isDatabaseUnavailable(exception)) {
      const g = genericFor(503);
      problem = { type: problemType(g.code), title: g.title, status: 503, code: g.code, correlationId };
      this.logger.error({ err: exception }, 'base de datos no disponible');
    } else {
      const g = genericFor(500);
      problem = { type: problemType(g.code), title: g.title, status: 500, code: g.code, correlationId };
      this.logger.error({ err: exception }, 'error no controlado');
    }

    if (problem.status >= 500 && exception instanceof HttpException) {
      this.logger.error({ err: exception }, 'error del servidor');
    }

    res.status(problem.status);
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    res.setHeader('Cache-Control', 'no-store');
    res.type(PROBLEM_CONTENT_TYPE).send(JSON.stringify(problem));
  }
}
