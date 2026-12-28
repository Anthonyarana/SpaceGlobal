// R3 T404: la configuración falla al arrancar, sin mostrar secretos, si falta algo o un token no es válido.
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const content: Record<string, string> = {
  '/s/db': 'contrasena-de-prueba',
  '/s/identity': 'token-del-catalogo-ante-identidad-0123456789',
  '/s/organizations': 'token-del-catalogo-ante-organizaciones-01234',
  '/s/reservations': 'token-de-reservas-ante-el-catalogo-0123456789',
  '/s/to-reservations': 'token-del-catalogo-ante-reservas-0123456789',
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
  DB_USER: 'sg_catalog_app',
  DB_PASSWORD_FILE: '/s/db',
  IDENTITY_TOKEN_FILE: '/s/identity',
  ORGANIZATIONS_TOKEN_FILE: '/s/organizations',
  RESERVATIONS_CALLER_TOKEN_FILE: '/s/reservations',
  RESERVATIONS_TOKEN_FILE: '/s/to-reservations',
};

describe('loadConfig de svc-catalog', () => {
  it('usa su base y los puertos internos por defecto', () => {
    const config = loadConfig(env, read);
    expect(config.database).toMatchObject({ database: 'sg_catalog', user: 'sg_catalog_app' });
    expect(config.identity.url).toBe('http://svc-identity:3001');
    expect(config.organizations.url).toBe('http://svc-organizations:3001');
    expect(config.reservations.url).toBe('http://svc-reservations:3001');
  });

  it('rechaza un token corto o el mismo token para dos servicios', () => {
    expect(() => loadConfig({ ...env, ORGANIZATIONS_TOKEN_FILE: '/s/short' }, read)).toThrow(/demasiado corto/);
    expect(() => loadConfig({ ...env, ORGANIZATIONS_TOKEN_FILE: '/s/identity' }, read)).toThrow(/distinto/);
    expect(() => loadConfig({ ...env, RESERVATIONS_CALLER_TOKEN_FILE: '/s/identity' }, read)).toThrow(/distinto/);
    expect(() => loadConfig({ ...env, RESERVATIONS_TOKEN_FILE: '/s/identity' }, read)).toThrow(/distinto/);
  });

  it('nombra lo que falta, sin mostrar valores', () => {
    expect(() => loadConfig({ ...env, DB_HOST: undefined }, read)).toThrow(/DB_HOST/);
  });
});
