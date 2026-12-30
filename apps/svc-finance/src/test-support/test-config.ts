// Configuración de pruebas: valores inventados. No se compila en la imagen (tsconfig.build.json).
import type { AppConfig } from '../config/config.js';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test',
    appEnv: 'test',
    port: 0,
    internalPort: 0,
    logLevel: 'silent',
    reservationsCallerToken: 'token-de-reservas-ante-finanzas-0123456789',
    database: {
      host: '127.0.0.1',
      port: 5432,
      database: 'sg_finance',
      user: 'sg_finance_app',
      password: 'sin-base-en-pruebas-unitarias',
      ssl: false,
      max: 2,
    },
    ...overrides,
  };
}
