// Configuración de pruebas: valores inventados. No se compila en la imagen (tsconfig.build.json).
import type { AppConfig } from '../config/config.js';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test',
    appEnv: 'test',
    port: 0,
    internalPort: 0,
    logLevel: 'silent',
    allowedOrigins: ['https://localhost'],
    trustProxyHops: 1,
    identity: { url: 'http://127.0.0.1:9', token: 'token-de-reservas-ante-identidad-0123456789' },
    catalog: { url: 'http://127.0.0.1:9', token: 'token-de-reservas-ante-el-catalogo-0123456789' },
    organizations: { url: 'http://127.0.0.1:9', token: 'token-de-reservas-ante-organizaciones-012345' },
    finance: { url: 'http://127.0.0.1:9', token: 'token-de-reservas-ante-finanzas-0123456789' },
    catalogCallerToken: 'token-del-catalogo-ante-reservas-0123456789',
    organizationsCallerToken: 'token-de-organizaciones-ante-reservas-01234',
    database: {
      host: '127.0.0.1',
      port: 5432,
      database: 'sg_reservations',
      user: 'sg_reservations_app',
      password: 'sin-base-en-pruebas-unitarias',
      ssl: false,
      max: 2,
    },
    ...overrides,
  };
}
