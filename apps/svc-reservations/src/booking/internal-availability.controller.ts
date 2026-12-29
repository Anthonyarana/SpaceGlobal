// R4 T512: POST /internal/availability (internal-api.yaml). El catálogo lo pide para la cuadrícula y el total.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type Availability, type AvailabilityQuery, availabilityQuerySchema } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CatalogTokenGuard } from '../schedules/catalog-token.guard.js';
import { AvailabilityService } from './availability.service.js';

@Controller('internal/availability')
@UseGuards(CatalogTokenGuard)
export class InternalAvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  of(@Body(new ZodValidationPipe(availabilityQuerySchema)) body: AvailabilityQuery): Promise<Availability> {
    return this.availability.of(body);
  }
}
