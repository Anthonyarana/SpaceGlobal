// Comprobación del encabezado Origin en toda operación que cambia datos (R1 research.md §5; R2 research.md §10).
// Complementa la cookie SameSite=Lax: una página de otro sitio no puede cambiar datos en nombre de la persona.
// Las lecturas (GET, HEAD, OPTIONS) no se comprueban. Cada servicio crea su guarda con sus orígenes permitidos.
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { ACCESS_RULE, type AccessRule, isStaffRule } from './access.js';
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

/** Guarda base: recibe los orígenes permitidos. Cada servicio la extiende con su configuración. */
export class BaseOriginGuard implements CanActivate {
  readonly #allowed: readonly string[];

  constructor(allowedOrigins: readonly string[]) {
    this.#allowed = allowedOrigins.map((o) => new URL(o).origin);
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    if (isOriginAllowed(req.method, req.headers.origin, this.#allowed)) return true;
    // R2B FR-005: en una ruta del personal, un 403 delataría que existe.
    const rule = (Reflect.getMetadata(ACCESS_RULE, context.getHandler()) ??
      Reflect.getMetadata(ACCESS_RULE, context.getClass())) as AccessRule | undefined;
    throw isStaffRule(rule) ? Problems.notFound() : Problems.originNotAllowed();
  }
}
