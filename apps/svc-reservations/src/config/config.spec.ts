// R3 T433: la configuración falla al arrancar, sin mostrar secretos, si falta algo o un token no es válido.
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const content: Record<string, string> = {
  '/s/db': 'contrasena-de-prueba',
  '/s/identity': 'token-de-reservas-ante-identidad-0123456789',
  '/s/catalog': 'token-de-reservas-ante-el-catalogo-0123456789',
  '/s/caller': 'token-del-catalogo-ante-reservas-0123456789',
  '/s/organizations': 'token-de-reservas-ante-organizaciones-012345',
  '/s/finance': 'token-de-reservas-ante-finanzas-0123456789',
  '/s/organizations-caller': 'token-de-organizaciones-ante-reservas-01234',
  '/s/redis': 'contrasena-de-redis-para-las-pruebas-012345',
  '/s/short': 'corto',
};
const read = (path: string) => {
  const value = content[path];
  if (value === undefined) throw new Error(`no existe ${path}`);
  return value;
};
const env = {
  ALLOWED_ORIGINS: 'https://localhost',
  DB_HOST: 'postgres',
  DB_USER: 'sg_reservations_app',
  DB_PASSWORD_FILE: '/s/db',
  IDENTITY_TOKEN_FILE: '/s/identity',
  CATALOG_TOKEN_FILE: '/s/catalog',
  CATALOG_CALLER_TOKEN_FILE: '/s/caller',
  ORGANIZATIONS_CALLER_TOKEN_FILE: '/s/organizations-caller',
  ORGANIZATIONS_TOKEN_FILE: '/s/organizations',
  FINANCE_TOKEN_FILE: '/s/finance',
  REDIS_PASSWORD_FILE: '/s/redis',
};

describe('loadConfig de svc-reservations', () => {
  it('usa su base y los puertos internos por defecto', () => {
    const config = loadConfig(env, read);
    expect(config.database).toMatchObject({ database: 'sg_reservations', user: 'sg_reservations_app' });
    expect(config.identity.url).toBe('http://svc-identity:3001');
    expect(config.catalog.url).toBe('http://svc-catalog:3001');
    expect(config.organizations.url).toBe('http://svc-organizations:3001');
    expect(config.finance.url).toBe('http://svc-finance:3001');
    expect(config.internalPort).toBe(3001);
    expect(config.events?.url).toBe('redis://redis-events:6379');
  });

  it('rechaza un token corto o el mismo token para dos pares', () => {
    expect(() => loadConfig({ ...env, CATALOG_TOKEN_FILE: '/s/short' }, read)).toThrow(/demasiado corto/);
    expect(() => loadConfig({ ...env, CATALOG_CALLER_TOKEN_FILE: '/s/short' }, read)).toThrow(/demasiado corto/);
    expect(() => loadConfig({ ...env, CATALOG_CALLER_TOKEN_FILE: '/s/catalog' }, read)).toThrow(/distinto/);
    expect(() => loadConfig({ ...env, ORGANIZATIONS_TOKEN_FILE: '/s/catalog' }, read)).toThrow(/distinto/);
    expect(() => loadConfig({ ...env, ORGANIZATIONS_CALLER_TOKEN_FILE: '/s/short' }, read)).toThrow(/demasiado corto/);
    expect(() => loadConfig({ ...env, ORGANIZATIONS_CALLER_TOKEN_FILE: '/s/caller' }, read)).toThrow(/distinto/);
    expect(() => loadConfig({ ...env, FINANCE_TOKEN_FILE: '/s/organizations' }, read)).toThrow(/distinto/);
    expect(() => loadConfig({ ...env, FINANCE_TOKEN_FILE: '/s/short' }, read)).toThrow(/demasiado corto/);
  });

  it('rechaza una contraseña de Redis corta', () => {
    expect(() => loadConfig({ ...env, REDIS_PASSWORD_FILE: '/s/short' }, read)).toThrow(/Redis es demasiado corta/);
  });

  it('nombra lo que falta, sin mostrar valores', () => {
    expect(() => loadConfig({ ...env, DB_HOST: undefined }, read)).toThrow(/DB_HOST/);
  });
});
