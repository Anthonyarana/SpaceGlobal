// R2B fase 6: /customers (identity-api-r2b.yaml). Solo con CLIENTES_BLOQUEAR; a los demás, 404 (FR-005).
import { Body, Controller, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import {
  type BlockCustomer,
  blockCustomerSchema,
  type Customer,
  type CustomerSearchResult,
  type SearchCustomer,
  searchCustomerSchema,
  type UnblockCustomer,
  unblockCustomerSchema,
} from '@spaceglobal/contracts';
import { RequirePermission } from '@spaceglobal/service-kit';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { CustomersService } from './customers.service.js';

@Controller('customers')
@UseGuards(SessionGuard)
@RequirePermission('CLIENTES_BLOQUEAR')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Post('search')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  search(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(searchCustomerSchema)) body: SearchCustomer,
  ): Promise<CustomerSearchResult> {
    return this.customers.search(session.userId, body.email);
  }

  @Post(':id/block')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  block(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(blockCustomerSchema)) body: BlockCustomer,
  ): Promise<Customer> {
    return this.customers.block(session.userId, id, body.reason, body.version);
  }

  @Post(':id/unblock')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  unblock(
    @CurrentSession() session: ActiveSession,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(unblockCustomerSchema)) body: UnblockCustomer,
  ): Promise<Customer> {
    return this.customers.unblock(session.userId, id, body.version);
  }
}
