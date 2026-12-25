// R2 T148: una cuenta sin país debe completarlo antes de usar lo privado (FR-007; research.md §11). Va después de
// SessionGuard. Niega por defecto: solo pasa lo marcado con @AllowWithoutCountry().
import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { LocationProblemCode } from '@spaceglobal/contracts';
import type { Request } from 'express';
import { ProblemException, Problems } from '../infrastructure/http/problem.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

const ALLOWED = 'allowWithoutCountry';
export const AllowWithoutCountry = () => SetMetadata(ALLOWED, true);

@Injectable()
export class CountryRequiredGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.get<boolean>(ALLOWED, context.getHandler())) return true;
    const session = context.switchToHttp().getRequest<Request>().session;
    if (!session) throw Problems.unauthenticated();
    // R2B: el país es de la cuenta de cliente.
    if (session.accountType === 'INTERNAL') return true;
    const user = await this.prisma.user.findUnique({ where: { id: session.userId }, select: { countryCode: true } });
    if (!user?.countryCode) {
      throw new ProblemException({
        status: 403,
        code: LocationProblemCode.COUNTRY_REQUIRED,
        title: 'Elige tu país para continuar',
      });
    }
    return true;
  }
}
