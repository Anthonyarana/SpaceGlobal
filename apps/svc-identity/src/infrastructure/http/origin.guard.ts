// T026: comprobación del encabezado Origin en toda operación que cambia datos (research.md §5).
// Complementa la cookie SameSite=Lax: una página de otro sitio no puede crear cuentas, abrir o cerrar sesiones
// ni cambiar datos en nombre de la persona. Las lecturas (GET, HEAD, OPTIONS) no se comprueban.
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { Problems } from './problem.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isOriginAllowed(method: string, origin: string | undefined, allowed: readonly string[]): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  // Sin Origin no se acepta: los navegadores actuales lo envían siempre en POST, PATCH, PUT y DELETE.
  if (!origin || origin === 'null') return false;
  let normalized: string;
  try {
    normalized = new URL(origin).origin;
  } catch {
    return false;
  }
  return normalized === origin && allowed.includes(normalized);
}

@Injectable()
export class OriginGuard implements CanActivate {
  readonly #allowed: readonly string[];

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.#allowed = config.allowedOrigins.map((o) => new URL(o).origin);
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    if (!isOriginAllowed(req.method, req.headers.origin, this.#allowed)) throw Problems.originNotAllowed();
    return true;
  }
}
