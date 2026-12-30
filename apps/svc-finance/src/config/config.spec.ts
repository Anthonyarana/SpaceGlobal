import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const env = {
  RESERVATIONS_CALLER_TOKEN_FILE: 'token',
  DB_HOST: 'postgres',
  DB_USER: 'sg_finance_app',
  DB_PASSWORD_FILE: 'clave',
  REDIS_PASSWORD_FILE: 'redis',
};
const files: Record<string, string> = { token: 'x'.repeat(43), clave: 'secreta', redis: 'r'.repeat(43) };
const read = (path: string) => files[path] ?? '';

describe('configuración de svc-finance', () => {
  it('usa sg_finance y dos puertos distintos', () => {
    const config = loadConfig(env, read);
    expect(config.database.database).toBe('sg_finance');
    expect(config.internalPort).not.toBe(config.port);
  });

  it('no arranca con un token corto ni con los cobros en el puerto público', () => {
    expect(() => loadConfig(env, () => 'corto')).toThrow(/demasiado corto/);
    expect(() => loadConfig({ ...env, INTERNAL_PORT: '3000' }, read)).toThrow(/INTERNAL_PORT/);
  });

  it('lee la contraseña de redis-events y rechaza una corta', () => {
    expect(loadConfig(env, read).events?.url).toBe('redis://redis-events:6379');
    expect(() => loadConfig(env, (path) => (path === 'redis' ? 'corta' : read(path)))).toThrow(/Redis es demasiado corta/);
  });

  it('dice qué variable falta, sin valores', () => {
    expect(() => loadConfig({ ...env, DB_USER: undefined }, read)).toThrow('Configuración no válida en: DB_USER');
  });
});
