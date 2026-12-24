// Enmascarado de datos personales en los registros (constitución, principio IX, regla 5).
// Dos defensas: (1) por nombre de campo, se oculta todo el valor; (2) en cualquier texto, se reemplazan
// correos, teléfonos y direcciones IP que aparezcan, aunque lleguen dentro de un mensaje o de un error.
// Cada servicio puede ampliar la lista de campos (R2 research.md §7), nunca reducirla.

export const MASK = '[oculto]';

/** Campos cuyo valor nunca se registra en ningún servicio (comparación sin mayúsculas ni separadores). */
export const DEFAULT_SENSITIVE_KEYS: readonly string[] = [
  'password',
  'currentPassword',
  'newPassword',
  'contrasena',
  'hashContrasena',
  'passwordHash',
  'token',
  'sessionToken',
  'cookie',
  'setCookie',
  'authorization',
  'email',
  'newEmail',
  'correo',
  'fullName',
  'nombre',
  'phone',
  'telefono',
  'ip',
  'remoteAddress',
  'xForwardedFor',
  'xRealIp',
  'userAgent',
  'agenteUsuario',
];

/** Nombre de campo comparable: sin separadores, sin tildes y en minúsculas ("razón_social" = "razonSocial"). */
const normalizeKey = (key: string) =>
  key
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[-_\s]/g, '')
    .toLowerCase();

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
// Teléfonos: un "+" seguido de 7 a 15 dígitos (E.164), con espacios o guiones opcionales.
const PHONE = /\+\d[\d\s-]{6,17}\d/g;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
// IPv6 completa (4 a 8 grupos, para no confundirla con una hora "14:56:39") o abreviada con "::".
const IPV6 = /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b|(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{0,4}::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?/gi;

export function maskString(value: string): string {
  return value
    .replace(EMAIL, '[correo]')
    .replace(PHONE, '[teléfono]')
    .replace(IPV4, '[ip]')
    .replace(IPV6, '[ip]');
}

export interface Masker {
  isSensitiveKey(key: string): boolean;
  /** Copia profunda del valor con los datos personales ocultos. No modifica el original. */
  sanitize(value: unknown): unknown;
}

/** Enmascarador con los campos comunes más los que agregue el servicio. */
export function createMasker(extraKeys: readonly string[] = []): Masker {
  const keys = new Set([...DEFAULT_SENSITIVE_KEYS, ...extraKeys].map(normalizeKey));
  const isSensitive = (key: string) => keys.has(normalizeKey(key));

  const walk = (value: unknown, depth: number, seen: WeakSet<object>): unknown => {
    if (typeof value === 'string') return maskString(value);
    if (value === null || typeof value !== 'object') return value;
    if (depth > 8) return '[profundidad]';
    if (seen.has(value)) return '[circular]';
    seen.add(value);

    if (value instanceof Error) {
      return {
        type: value.name,
        message: maskString(value.message),
        ...(value.stack ? { stack: maskString(value.stack) } : {}),
      };
    }
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return `[${value.length} bytes]`;
    if (Array.isArray(value)) return value.map((v) => walk(v, depth + 1, seen));
    if (value instanceof Date) return value.toISOString();

    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      out[key] = isSensitive(key) ? MASK : walk(v, depth + 1, seen);
    }
    return out;
  };

  return { isSensitiveKey: isSensitive, sanitize: (value) => walk(value, 0, new WeakSet<object>()) };
}

const defaultMasker = createMasker();

export function isSensitiveKey(key: string): boolean {
  return defaultMasker.isSensitiveKey(key);
}

/** Copia profunda del valor con los datos personales ocultos, con los campos comunes. No modifica el original. */
export function sanitize(value: unknown): unknown {
  return defaultMasker.sanitize(value);
}
