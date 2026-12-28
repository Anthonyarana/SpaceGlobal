// R3 T423: ver las unidades de un recurso, por páginas, y cambiar su código (FR-004). Todo se busca por negocio: lo de
// otro no existe.
import { Injectable } from '@nestjs/common';
import {
  type CatalogAccess,
  CatalogProblemCode,
  type InventoryUnit,
  type UnitList,
  UNITS_PAGE_SIZE,
  type UnitUpdate,
} from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { UUID } from './uuid.js';
import { codeKey, lockCodes, LONG_TRANSACTION } from './unit-codes.js';

const toUnit = (access: CatalogAccess, u: { id: string; code: string; establishmentId: string }): InventoryUnit => ({
  id: u.id,
  code: u.code,
  establishmentId: u.establishmentId,
  establishmentName: access.establishments.find((e) => e.establishmentId === u.establishmentId)?.name ?? null,
});

@Injectable()
export class UnitsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(companyId: string, resourceId: string, access: CatalogAccess, page: number): Promise<UnitList> {
    const found =
      UUID.test(resourceId) &&
      (await this.prisma.resource.count({ where: { id: resourceId, companyId, archivedAt: null } })) > 0;
    if (!found) throw Problems.notFound();
    // Las retiradas conservan su código, pero ya no están: se ven en el historial.
    const where = { resourceId, companyId, removedAt: null };
    const [total, rows] = await Promise.all([
      this.prisma.inventoryUnit.count({ where }),
      this.prisma.inventoryUnit.findMany({
        where,
        orderBy: { number: 'asc' },
        skip: (page - 1) * UNITS_PAGE_SIZE,
        take: UNITS_PAGE_SIZE,
      }),
    ]);
    return { items: rows.map((u) => toUnit(access, u)), total, page, pageSize: UNITS_PAGE_SIZE };
  }

  async rename(companyId: string, unitId: string, access: CatalogAccess, input: UnitUpdate): Promise<InventoryUnit> {
    if (!UUID.test(unitId)) throw Problems.notFound();
    return this.prisma.$transaction(async (tx) => {
      await lockCodes(tx, companyId);
      const unit = await tx.inventoryUnit.findFirst({
        where: { id: unitId, companyId, resource: { archivedAt: null } },
      });
      if (!unit) throw Problems.notFound();
      if (unit.removedAt) {
        throw new ProblemException({
          status: 409,
          code: CatalogProblemCode.UNIT_NOT_AVAILABLE,
          title: 'Esa unidad ya no está en el inventario',
        });
      }
      // Ya está así: también cuando se repite porque se perdió la respuesta.
      if (unit.code === input.code) return toUnit(access, unit);
      if (unit.code !== input.previousCode) {
        throw new ProblemException({
          status: 409,
          code: CatalogProblemCode.VERSION_CONFLICT,
          title: 'El código cambió',
          current: toUnit(access, unit),
        });
      }
      const key = codeKey(input.code);
      if (await tx.inventoryUnit.count({ where: { companyId, codeKey: key, id: { not: unitId } } })) {
        throw new ProblemException({ status: 409, code: CatalogProblemCode.CODE_TAKEN, title: 'Ese código ya se usa' });
      }
      return toUnit(
        access,
        await tx.inventoryUnit.update({ where: { id: unitId }, data: { code: input.code, codeKey: key } }),
      );
    }, LONG_TRANSACTION);
  }
}
