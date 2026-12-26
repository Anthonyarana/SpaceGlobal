// R2B fase 2: una ruta marcada para el personal (o la cuenta propia) sin SessionGuard quedaría abierta. Aquí se
// recorren todos los controladores del servicio.
import { Controller, Get, type Type, UseGuards } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { InternalAccount, RequirePermission, unguardedRoutes } from '@spaceglobal/service-kit';
import { describe, expect, it, vi } from 'vitest';
import { AppModule } from './app.module.js';
import { PrismaService } from './infrastructure/persistence/prisma.service.js';
import { SessionGuard } from './sessions/session.guard.js';
import { testConfig } from './test-support/test-config.js';

describe('todas las rutas marcadas tienen SessionGuard', () => {
  it('en los controladores reales del servicio', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(testConfig())] })
      .overrideProvider(PrismaService)
      .useValue({ $connect: vi.fn(), $disconnect: vi.fn() })
      .compile();
    const controllers = [...moduleRef.get(ModulesContainer, { strict: false }).values()].flatMap((m) =>
      [...m.controllers.values()].map((c) => c.metatype as Type),
    );
    // Si el recorrido no encontrara nada, la prueba no protegería nada.
    expect(controllers.map((c) => c.name)).toEqual(expect.arrayContaining(['MeController', 'PanelController']));
    expect(unguardedRoutes(controllers, SessionGuard)).toEqual([]);
    await moduleRef.close();
  });

  it('detecta una ruta a la que se le olvidó la guarda', () => {
    @Controller('x')
    class Forgotten {
      @Get('a')
      @RequirePermission('HISTORIAL_VER')
      open() {}

      @Get('b')
      @InternalAccount()
      @UseGuards(SessionGuard)
      closed() {}
    }
    expect(unguardedRoutes([Forgotten], SessionGuard)).toEqual(['Forgotten.open']);
  });
});
