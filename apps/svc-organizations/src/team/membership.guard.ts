// R2 T174: quién puede tocar un negocio (FR-010, FR-022, FR-023, RNF-020). Se lee en cada petición. Quien no
// pertenece recibe 404, sin saber si el negocio existe. Va después de SessionGuard.
import { type CanActivate, createParamDecorator, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CompanyProblemCode, type CompanyRole, type VerifiedSession } from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

const ADMIN_ONLY = 'adminOnly';
export const AdministratorOnly = () => SetMetadata(ADMIN_ONLY, true);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type WithMembership = Request & { verifiedSession?: VerifiedSession; companyRole?: CompanyRole };

@Injectable()
export class MembershipGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WithMembership>();
    const session = req.verifiedSession;
    if (!session) throw Problems.unauthenticated();
    const companyId = String(req.params['companyId'] ?? '');
    const member = UUID.test(companyId)
      ? await this.prisma.member.findFirst({
          where: { companyId, userId: session.userId, until: null },
          select: { role: true },
        })
      : null;
    if (!member) throw Problems.notFound();
    req.companyRole = member.role === 'ADMINISTRADORA' ? 'ADMINISTRATOR' : 'MEMBER';
    if (this.reflector.get<boolean>(ADMIN_ONLY, context.getHandler()) && req.companyRole !== 'ADMINISTRATOR') {
      throw new ProblemException({
        status: 403,
        code: CompanyProblemCode.FORBIDDEN_ROLE,
        title: 'Solo quien administra puede hacerlo',
      });
    }
    return true;
  }
}

export const MyRole = createParamDecorator((_: unknown, context: ExecutionContext): CompanyRole => {
  const role = context.switchToHttp().getRequest<WithMembership>().companyRole;
  if (!role) throw Problems.notFound();
  return role;
});
