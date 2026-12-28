// Configuración de pruebas: valores inventados. No se compila en la imagen (tsconfig.build.json).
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
    identity: { url: 'http://127.0.0.1:9', token: 'token-del-catalogo-ante-identidad-0123456789' },
    organizations: { url: 'http://127.0.0.1:9', token: 'token-del-catalogo-ante-organizaciones-01234' },
    reservations: { url: 'http://127.0.0.1:9', token: 'token-del-catalogo-ante-reservas-0123456789' },
    internalPort: 0,
    reservationsCallerToken: 'token-de-reservas-ante-el-catalogo-0123456789',
    photosDir: path.join(tmpdir(), `sg-fotos-${randomBytes(8).toString('hex')}`),
    database: {
      host: '127.0.0.1',
      port: 5432,
      database: 'sg_catalog',
      user: 'sg_catalog_app',
      password: 'sin-base-en-pruebas-unitarias',
      ssl: false,
      max: 2,
    },
    ...overrides,
  };
}
