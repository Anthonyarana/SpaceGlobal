import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const k = () => randomBytes(32).toString('base64');
const files: Record<string, string> = {
  '/s/db': 'contraseña-db\n',
  '/s/pii': JSON.stringify({ current: 2, keys: { 1: k(), 2: k() } }),
  '/s/email': k(),
  '/s/origin': k(),
  '/s/token': k(),
  '/s/catalog-token': 'token-del-catalogo-solo-para-pruebas-987654321',
  '/s/reservations-token': 'token-de-reservas-solo-para-pruebas-1122334455',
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
  ORGANIZATIONS_TOKEN_FILE: '/s/token',
  CATALOG_TOKEN_FILE: '/s/catalog-token',
  RESERVATIONS_TOKEN_FILE: '/s/reservations-token',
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

  describe('límites por origen (FR-017)', () => {
    it('por defecto: 10 registros por hora y 20 accesos fallidos cada 15 minutos', () => {
      const { appEnv, originLimits } = loadConfig(env, read);
      expect(appEnv).toBe('production');
      expect(originLimits).toEqual({
        registration: { max: 10, windowSeconds: 3600 },
        failedLogin: { max: 20, windowSeconds: 900 },
        activation: { max: 30, windowSeconds: 900 },
      });
    });

    it('en producción admite límites más estrictos', () => {
      const { originLimits } = loadConfig(
        { ...env, ORIGIN_LIMIT_REGISTRATION_MAX: '5', ORIGIN_LIMIT_FAILED_LOGIN_WINDOW_SECONDS: '1800' },
        read,
      );
      expect(originLimits.registration.max).toBe(5);
      expect(originLimits.failedLogin.windowSeconds).toBe(1800);
    });

    it.each([
      ['ORIGIN_LIMIT_REGISTRATION_MAX', '11'],
      ['ORIGIN_LIMIT_REGISTRATION_WINDOW_SECONDS', '3599'],
      ['ORIGIN_LIMIT_FAILED_LOGIN_MAX', '21'],
      ['ORIGIN_LIMIT_FAILED_LOGIN_WINDOW_SECONDS', '600'],
    ])('en producción se niega a arrancar con %s=%s, más permisivo que el valor por defecto', (name, value) => {
      expect(() => loadConfig({ ...env, [name]: value }, read)).toThrow(new RegExp(name));
    });

    it.each(['local', 'test'])('en el entorno %s admite valores más altos', (appEnv) => {
      const { originLimits } = loadConfig(
        { ...env, APP_ENV: appEnv, ORIGIN_LIMIT_REGISTRATION_MAX: '1000', ORIGIN_LIMIT_FAILED_LOGIN_MAX: '1000' },
        read,
      );
      expect(originLimits.registration.max).toBe(1000);
      expect(originLimits.failedLogin.max).toBe(1000);
    });

    it('rechaza valores no numéricos o nulos', () => {
      expect(() => loadConfig({ ...env, APP_ENV: 'local', ORIGIN_LIMIT_REGISTRATION_MAX: '0' }, read)).toThrow();
      expect(() => loadConfig({ ...env, ORIGIN_LIMIT_FAILED_LOGIN_MAX: 'muchos' }, read)).toThrow();
      expect(() => loadConfig({ ...env, APP_ENV: 'staging' }, read)).toThrow(/APP_ENV/);
    });
  });

  it('activa TLS verificado hacia PostgreSQL cuando DB_SSL=true', () => {
    expect(loadConfig({ ...env, DB_SSL: 'true' }, read).database.ssl).toEqual({ rejectUnauthorized: true });
  });
});
