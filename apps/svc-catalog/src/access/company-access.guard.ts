// R3 T406: quién puede tocar el catálogo de un negocio (FR-001, RNF-020). Quien no es del negocio recibe 404. Cambiar
// algo exige administrar un negocio verificado. Va después de SessionGuard.
import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CatalogProblemCode, type CatalogAccess, type VerifiedSession } from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';

const CHANGES = 'changesCatalog';
/** La ruta cambia datos del negocio. */
export const ChangesCatalog = () => SetMetadata(CHANGES, true);

type AccessRequest = Request & { verifiedSession?: VerifiedSession; companyAccess?: CatalogAccess };

/** Lo que organizaciones respondió para esta petición: el papel, la verificación y los establecimientos. */
export const Access = createParamDecorator((_: unknown, context: ExecutionContext): CatalogAccess => {
  const { companyAccess } = context.switchToHttp().getRequest<AccessRequest>();
  if (!companyAccess) throw Problems.notFound();
  return companyAccess;
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class CompanyAccessGuard implements CanActivate {
  constructor(
    private readonly organizations: OrganizationsClient,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AccessRequest>();
    const session = req.verifiedSession;
    if (!session) throw Problems.unauthenticated();
    const companyId = String(req.params['companyId'] ?? '');
    const access = UUID.test(companyId) ? await this.organizations.access(session.userId, companyId) : null;
    if (!access) throw Problems.notFound();
    req.companyAccess = access;
    if (this.reflector.get<boolean>(CHANGES, context.getHandler())) {
      const forbidden = (code: string, title: string) => new ProblemException({ status: 403, code, title });
      if (access.role !== 'ADMINISTRATOR') {
        throw forbidden(CatalogProblemCode.FORBIDDEN_ROLE, 'Solo quien administra puede hacerlo');
      }
      if (!access.verified) {
        throw forbidden(CatalogProblemCode.COMPANY_NOT_VERIFIED, 'El negocio todavía no está verificado');
      }
    }
    return true;
  }
}
