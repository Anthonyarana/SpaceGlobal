// Ayudas de las pruebas de integración de svc-organizations (R2 T124).
import pg from 'pg';
import { inject } from 'vitest';
import type { AppConfig } from '../src/config/config.js';
import { testConfig } from '../src/test-support/test-config.js';
import type { RoleCredentials } from './setup.js';

/** Configuración del servicio conectada a sg_organizations como sg_organizations_app. */
export function integrationConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const db = inject('db');
  return testConfig({
    database: {
      host: db.host,
      port: db.port,
      database: 'sg_organizations',
      user: db.app.user,
      password: db.app.password,
      ssl: false,
      max: 3,
    },
    ...overrides,
  });
}

/** Intenta conectar con un rol a una base. Devuelve el cliente, o el código de error de PostgreSQL. */
export async function connectAs(
  role: RoleCredentials,
  database: string,
): Promise<{ ok: true; client: pg.Client } | { ok: false; code: string; message: string }> {
  const db = inject('db');
  const client = new pg.Client({ host: db.host, port: db.port, database, user: role.user, password: role.password });
  try {
    await client.connect();
    return { ok: true, client };
  } catch (error) {
    await client.end().catch(() => undefined);
    const e = error as { code?: string; message?: string };
    return { ok: false, code: e.code ?? 'desconocido', message: e.message ?? '' };
  }
}
