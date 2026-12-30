// R4 T541: GET /health (operationId: health). 200 {status:"ok"} si sg_finance responde; 503 {status:"error"}
// si no. No requiere sesión ni revela detalles. El gateway lo publica como (sin ruta en el gateway: solo la red interna).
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
