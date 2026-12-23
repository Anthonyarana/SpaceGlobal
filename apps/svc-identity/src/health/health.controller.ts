// T029: GET /health (operationId: health). 200 {status:"ok"} si la base responde; 503 {status:"error"} si no.
// No requiere sesión ni revela detalles internos. El gateway lo publica como /api/identity/health.
import { Controller, Get, Header, Res } from '@nestjs/common';
import type { Health } from '@spaceglobal/contracts';
import type { Response } from 'express';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(@Res({ passthrough: true }) res: Response): Promise<Health> {
    const ok = await this.prisma.isHealthy();
    res.status(ok ? 200 : 503);
    return { status: ok ? 'ok' : 'error' };
  }
}
