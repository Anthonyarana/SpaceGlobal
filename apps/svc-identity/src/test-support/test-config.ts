import { randomBytes } from 'node:crypto';
import type { AppConfig } from '../config/config.js';

/** Configuración de prueba con claves aleatorias. Nunca usa secretos reales (principio IX, regla 8). */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test',
    port: 0,
    logLevel: 'silent',
    allowedOrigins: ['https://localhost'],
    trustProxyHops: 1,
    passwordHashConcurrency: 4,
    database: {
      host: '127.0.0.1',
      port: 5432,
      database: 'sg_identity',
      user: 'sg_identity_app',
      password: 'sin-uso',
      ssl: false,
      max: 2,
    },
    piiKeys: { current: 1, keys: new Map([[1, randomBytes(32)]]) },
    emailIndexKey: randomBytes(32),
    originKey: randomBytes(32),
    ...overrides,
  };
}
