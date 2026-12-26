import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';
import type { AppConfig } from '../src/config/config.js';
import { testConfig } from '../src/test-support/test-config.js';

// Los archivos de prueba comparten la base: con una clave distinta en cada uno, la lista de cuentas internas no podría
// leer las que creó otro archivo, y el resultado dependería del orden. No protege nada real.
const SHARED_PII_KEY = Buffer.alloc(32, 7);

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
    piiKeys: { current: 1, keys: new Map([[1, SHARED_PII_KEY]]) },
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
