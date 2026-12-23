import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import type { AppConfig } from '../src/config/config.js';
import { testConfig } from '../src/test-support/test-config.js';

/** Configuración del servicio conectada a la base de integración como sg_identity_app. */
export function integrationConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const db = inject('db');
  return testConfig({
    database: {
      host: db.host,
      port: db.port,
      database: db.database,
      user: db.appUser,
      password: db.appPassword,
      ssl: false,
      max: 5,
    },
    ...overrides,
  });
}

/** Cliente pg directo con el rol del servicio, para comprobar permisos y restricciones. */
export async function appClient(): Promise<pg.Client> {
  const db = inject('db');
  const client = new pg.Client({
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.appUser,
    password: db.appPassword,
  });
  await client.connect();
  return client;
}

/** Bytes aleatorios con el tamaño de las huellas (32) o de un dato cifrado mínimo. */
export const bytes = (n = 32) => randomBytes(n);
