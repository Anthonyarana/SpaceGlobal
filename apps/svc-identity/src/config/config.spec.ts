import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const k = () => randomBytes(32).toString('base64');
const files: Record<string, string> = {
  '/s/db': 'contraseña-db\n',
  '/s/pii': JSON.stringify({ current: 2, keys: { 1: k(), 2: k() } }),
  '/s/email': k(),
  '/s/origin': k(),
};
const read = (p: string) => {
  const v = files[p];
  if (v === undefined) throw new Error(`no existe ${p}`);
  return v.trim();
};
const env = {
  ALLOWED_ORIGINS: 'https://localhost, https://spaceglobal.example',
  DB_HOST: 'postgres',
  DB_USER: 'sg_identity_app',
  DB_PASSWORD_FILE: '/s/db',
  PII_KEYS_FILE: '/s/pii',
  EMAIL_INDEX_KEY_FILE: '/s/email',
  ORIGIN_KEY_FILE: '/s/origin',
};

describe('loadConfig', () => {
  it('lee los secretos de archivos y aplica valores por defecto', () => {
    const config = loadConfig(env, read);
    expect(config.database.password).toBe('contraseña-db');
    expect(config.allowedOrigins).toEqual(['https://localhost', 'https://spaceglobal.example']);
    expect(config.passwordHashConcurrency).toBe(4);
    expect(config.piiKeys.current).toBe(2);
    expect(config.piiKeys.keys.size).toBe(2);
    expect(config.database.ssl).toBe(false);
  });

  it('el error nombra los campos que faltan, sin mostrar valores', () => {
    expect(() => loadConfig({ ...env, DB_HOST: undefined }, read)).toThrow(/DB_HOST/);
  });

  it('rechaza claves de tamaño incorrecto', () => {
    files['/s/short'] = randomBytes(16).toString('base64');
    expect(() => loadConfig({ ...env, EMAIL_INDEX_KEY_FILE: '/s/short' }, read)).toThrow(/32 bytes/);
  });

  it('activa TLS verificado hacia PostgreSQL cuando DB_SSL=true', () => {
    expect(loadConfig({ ...env, DB_SSL: 'true' }, read).database.ssl).toEqual({ rejectUnauthorized: true });
  });
});
