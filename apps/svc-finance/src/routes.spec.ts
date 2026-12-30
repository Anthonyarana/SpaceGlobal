// R4 T539: todas las rutas de cobro viven bajo /internal (solo el puerto de la red de Docker) y exigen el token de reservas.
import 'reflect-metadata';
import type { Type } from '@nestjs/common';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { AppModule } from './app.module.js';
import { ReservationsCallerGuard } from './charges/caller.guard.js';
import { PrismaService } from './infrastructure/persistence/prisma.service.js';
import { testConfig } from './test-support/test-config.js';

describe('rutas de svc-finance', () => {
  it('fuera de /health, todo es interno y con su guarda', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(testConfig())] })
      .overrideProvider(PrismaService)
      .useValue({ onModuleDestroy: () => Promise.resolve() })
      .compile();
    const controllers = [...moduleRef.get(ModulesContainer, { strict: false }).values()].flatMap((m) =>
      [...m.controllers.values()].map((c) => c.metatype as Type),
    );
    const others = controllers.filter((c) => c.name !== 'HealthController');
    expect(others.map((c) => c.name)).toEqual(['ChargesController', 'RefundsController']);
    for (const controller of others) {
      expect(String(Reflect.getMetadata(PATH_METADATA, controller))).toMatch(/^internal\//);
      expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(ReservationsCallerGuard);
    }
    await moduleRef.close();
  });
});
