// R2B fase 2: una ruta marcada para el personal (o la cuenta propia) sin SessionGuard quedaría abierta. Aquí se
// recorren todos los controladores del servicio.
import { Controller, Get, type Type, UseGuards } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { RequirePermission, unguardedRoutes } from '@spaceglobal/service-kit';
import { describe, expect, it } from 'vitest';
import { AppModule } from './app.module.js';
import { SessionGuard } from './identity-client/session.guard.js';
import { PrismaService } from './infrastructure/persistence/prisma.service.js';
import { testConfig } from './test-support/test-config.js';

describe('todas las rutas marcadas tienen SessionGuard', () => {
  it('en los controladores reales del servicio', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(testConfig())] })
      .overrideProvider(PrismaService)
      .useValue({ onModuleDestroy: () => Promise.resolve() })
      .compile();
    const controllers = [...moduleRef.get(ModulesContainer, { strict: false }).values()].flatMap((m) =>
      [...m.controllers.values()].map((c) => c.metatype as Type),
    );
    expect(controllers.map((c) => c.name)).toContain('SchedulesController');
    expect(controllers.map((c) => c.name)).toContain('SettingsController');
    expect(controllers.map((c) => c.name)).toContain('BookingsController');
    expect(controllers.map((c) => c.name)).toContain('ReceivedController');
    expect(controllers.map((c) => c.name)).toContain('StaffController');
    expect(unguardedRoutes(controllers, SessionGuard)).toEqual([]);
    await moduleRef.close();
  });

  it('detecta una ruta a la que se le olvidó la guarda', () => {
    @Controller('x')
    @RequirePermission('NEGOCIOS_VER')
    class Forgotten {
      @Get('a')
      open() {}
    }
    @Controller('y')
    @UseGuards(SessionGuard)
    class Guarded {
      @Get('a')
      @RequirePermission('NEGOCIOS_VER')
      closed() {}
    }
    expect(unguardedRoutes([Forgotten, Guarded], SessionGuard)).toEqual(['Forgotten.open']);
  });
});
