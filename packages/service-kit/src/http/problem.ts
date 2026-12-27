// Errores con formato RFC 9457 (application/problem+json). Contrato: components.schemas.Problem.
// Un problema nunca incluye datos personales ni los valores recibidos: solo códigos y nombres de campo.
import { HttpException } from '@nestjs/common';
import type { FieldError } from '@spaceglobal/contracts';

export interface ProblemOptions {
  status: number;
  code: string;
  title: string;
  errors?: FieldError[];
  /** R3: en un 409, los datos actuales, para compararlos con lo escrito. */
  current?: unknown;
  /** Cabeceras adicionales, p. ej. Retry-After en 429 (FR-017). */
  headers?: Record<string, string>;
}

export class ProblemException extends HttpException {
  readonly code: string;
  readonly title: string;
  readonly errors: FieldError[] | undefined;
  readonly headers: Record<string, string>;
  readonly current: unknown;

  constructor(options: ProblemOptions) {
    super(options.title, options.status);
    this.code = options.code;
    this.title = options.title;
    this.errors = options.errors;
    this.headers = options.headers ?? {};
    this.current = options.current;
  }
}

/** URI de tipo del problema: relativa al servicio, estable y legible. */
export function problemType(code: string): string {
  return `/problems/${code.toLowerCase().replaceAll('_', '-')}`;
}

export const Problems = {
  validation: (errors: FieldError[]) =>
    new ProblemException({ status: 400, code: 'VALIDATION_FAILED', title: 'Datos no válidos', errors }),
  unauthenticated: () =>
    new ProblemException({ status: 401, code: 'UNAUTHENTICATED', title: 'Se necesita iniciar sesión' }),
  originNotAllowed: () =>
    new ProblemException({ status: 403, code: 'ORIGIN_NOT_ALLOWED', title: 'Origen no permitido' }),
  notFound: () => new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'No encontrado' }),
  tooManyRequests: (retryAfterSeconds: number) =>
    new ProblemException({
      status: 429,
      code: 'TOO_MANY_REQUESTS',
      title: 'Demasiados intentos',
      headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))) },
    }),
  unavailable: () =>
    new ProblemException({ status: 503, code: 'SERVICE_UNAVAILABLE', title: 'Servicio no disponible' }),
} as const;
