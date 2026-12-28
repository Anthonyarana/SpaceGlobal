// R3 T435: quién puede tocar el horario de un recurso (FR-001, RNF-020). Quien no es del negocio recibe 404. Cambiar
// exige administrar un negocio verificado. Va después de SessionGuard.
import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ReservationProblemCode, type ResourceAccess, type VerifiedSession } from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { CatalogClient } from '../catalog-client/catalog-client.js';

const CHANGES = 'changesSchedule';
/** La ruta cambia el horario o los bloqueos. */
export const ChangesSchedule = () => SetMetadata(CHANGES, true);

type AccessRequest = Request & { verifiedSession?: VerifiedSession; resourceAccess?: ResourceAccess };

/** Lo que el catálogo respondió para esta petición. */
export const Access = createParamDecorator((_: unknown, context: ExecutionContext): ResourceAccess => {
  const { resourceAccess } = context.switchToHttp().getRequest<AccessRequest>();
  if (!resourceAccess) throw Problems.notFound();
  return resourceAccess;
});

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ResourceAccessGuard implements CanActivate {
  constructor(
    private readonly catalog: CatalogClient,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AccessRequest>();
    const session = req.verifiedSession;
    if (!session) throw Problems.unauthenticated();
    const resourceId = String(req.params['resourceId'] ?? '');
    const access = UUID.test(resourceId) ? await this.catalog.resourceAccess(session.userId, resourceId) : null;
    if (!access) throw Problems.notFound();
    req.resourceAccess = access;
    if (!this.reflector.get<boolean>(CHANGES, context.getHandler())) return true;
    const forbidden = (code: string, title: string) => new ProblemException({ status: 403, code, title });
    if (access.role !== 'ADMINISTRATOR') {
      throw forbidden(ReservationProblemCode.FORBIDDEN_ROLE, 'Solo quien administra puede hacerlo');
    }
    if (!access.canEdit) {
      throw forbidden(ReservationProblemCode.COMPANY_NOT_VERIFIED, 'El negocio todavía no está verificado');
    }
    return true;
  }
}
