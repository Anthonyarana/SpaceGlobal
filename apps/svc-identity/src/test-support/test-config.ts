import { randomBytes } from 'node:crypto';
import { type AppConfig, DEFAULT_ORIGIN_LIMITS } from '../config/config.js';

/** Configuración de prueba con claves aleatorias. Nunca usa secretos reales (principio IX, regla 8). */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test',
    appEnv: 'test',
    // Mismos límites que producción: las pruebas usan una dirección de red distinta cuando lo necesitan.
    originLimits: {
      registration: { ...DEFAULT_ORIGIN_LIMITS.registration },
      failedLogin: { ...DEFAULT_ORIGIN_LIMITS.failedLogin },
      activation: { ...DEFAULT_ORIGIN_LIMITS.activation },
    },
    port: 0,
    internalPort: 0,
    organizationsToken: randomBytes(32).toString('base64url'),
    catalogToken: randomBytes(32).toString('base64url'),
    reservationsToken: randomBytes(32).toString('base64url'),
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
