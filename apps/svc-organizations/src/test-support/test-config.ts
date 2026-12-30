// Configuración de pruebas: claves aleatorias y valores inventados. No se compila en la imagen (tsconfig.build.json).
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AppConfig } from '../config/config.js';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test',
    appEnv: 'test',
    port: 0,
    logLevel: 'silent',
    allowedOrigins: ['https://localhost'],
    trustProxyHops: 1,
    internalPort: 0,
    catalogToken: randomBytes(32).toString('base64url'),
    reservationsToken: randomBytes(32).toString('base64url'),
    identity: { url: 'http://127.0.0.1:9', token: 'token-de-servicio-solo-para-pruebas-0123456789' },
    reservations: { url: 'http://127.0.0.1:9', token: 'token-de-organizaciones-ante-reservas-01234' },
    database: {
      host: '127.0.0.1',
      port: 5432,
      database: 'sg_organizations',
      user: 'sg_organizations_app',
      password: 'sin-base-en-pruebas-unitarias',
      ssl: false,
      max: 2,
    },
    piiKeys: { current: 1, keys: new Map([[1, randomBytes(32)]]) },
    rucIndexKey: randomBytes(32),
    originKey: randomBytes(32),
    filesKey: randomBytes(32),
    documentsDir: path.join(tmpdir(), `sg-documentos-${randomBytes(8).toString('hex')}`),
    ...overrides,
  };
}
