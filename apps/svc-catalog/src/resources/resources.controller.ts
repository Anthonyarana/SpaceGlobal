// R3 T418: /categories y /companies/{companyId}/resources (catalog-api.yaml).
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  type CatalogAccess,
  type Category,
  type Resource,
  type ResourceInput,
  resourceInputSchema,
  type ResourceSummary,
  type ResourceUpdate,
  resourceUpdateSchema,
  type MovementInput,
  movementInputSchema,
  type MovementList,
  movementPageQuerySchema,
  type MovementResult,
  type VerifiedSession,
  type UnitList,
  unitPageQuerySchema,
  type InventoryUnit,
  type UnitUpdate,
  unitUpdateSchema,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { Access, AdministratorOnly, ChangesCatalog, CompanyAccessGuard } from '../access/company-access.guard.js';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { InventoryService } from './inventory.service.js';
import { ResourcesService } from './resources.service.js';
import { UnitsService } from './units.service.js';

@Controller('categories')
@UseGuards(SessionGuard)
export class CategoriesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(): Promise<{ items: Category[] }> {
    return { items: await this.resources.categories() };
  }
}

@Controller('companies/:companyId/resources')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Param('companyId') companyId: string, @Access() access: CatalogAccess): Promise<{ items: ResourceSummary[] }> {
    return { items: await this.resources.list(companyId, access) };
  }

  @Post()
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  create(
    @Param('companyId') companyId: string,
    @CurrentSession() session: VerifiedSession,
    @Access() access: CatalogAccess,
    @Body(new ZodValidationPipe(resourceInputSchema)) body: ResourceInput,
  ): Promise<Resource> {
    return this.resources.create(companyId, session.userId, access, body);
  }

  @Get(':resourceId')
  @Header('Cache-Control', 'no-store')
  get(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Access() access: CatalogAccess,
  ): Promise<Resource> {
    return this.resources.get(companyId, resourceId, access);
  }

  @Patch(':resourceId')
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  update(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @CurrentSession() session: VerifiedSession,
    @Access() access: CatalogAccess,
    @Body(new ZodValidationPipe(resourceUpdateSchema)) body: ResourceUpdate,
  ): Promise<Resource> {
    return this.resources.update(companyId, resourceId, session.userId, access, body);
  }

  @Delete(':resourceId')
  @ChangesCatalog()
  @HttpCode(204)
  archive(@Param('companyId') companyId: string, @Param('resourceId') resourceId: string): Promise<void> {
    return this.resources.archive(companyId, resourceId);
  }
}

/** R3 T423: las unidades de equipos y mobiliario, y su código. */
@Controller('companies/:companyId')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class UnitsController {
  constructor(private readonly units: UnitsService) {}

  @Get('resources/:resourceId/units')
  @Header('Cache-Control', 'no-store')
  list(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Access() access: CatalogAccess,
    @Query(new ZodValidationPipe(unitPageQuerySchema)) query: { page: number },
  ): Promise<UnitList> {
    return this.units.list(companyId, resourceId, access, query.page);
  }

  @Patch('units/:unitId')
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  rename(
    @Param('companyId') companyId: string,
    @Param('unitId') unitId: string,
    @Access() access: CatalogAccess,
    @Body(new ZodValidationPipe(unitUpdateSchema)) body: UnitUpdate,
  ): Promise<InventoryUnit> {
    return this.units.rename(companyId, unitId, access, body);
  }
}

/** R3 T428: el historial de inventario, que solo ve y toca quien administra (FR-005, FR-042). */
@Controller('companies/:companyId/resources/:resourceId/movements')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class MovementsController {
  constructor(private readonly inventory: InventoryService) {}

  @Get()
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  list(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @CurrentSession() session: VerifiedSession,
    @Access() access: CatalogAccess,
    @Query(new ZodValidationPipe(movementPageQuerySchema)) query: { page: number },
  ): Promise<MovementList> {
    return this.inventory.history(companyId, resourceId, session.userId, access, query.page);
  }

  @Post()
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  register(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @CurrentSession() session: VerifiedSession,
    @Access() access: CatalogAccess,
    @Body(new ZodValidationPipe(movementInputSchema)) body: MovementInput,
  ): Promise<MovementResult> {
    return this.inventory.register(companyId, resourceId, session.userId, access, body);
  }

  @Delete(':movementId/note')
  @ChangesCatalog()
  @HttpCode(204)
  removeNote(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Param('movementId') movementId: string,
  ): Promise<void> {
    return this.inventory.removeNote(companyId, resourceId, movementId);
  }
}
