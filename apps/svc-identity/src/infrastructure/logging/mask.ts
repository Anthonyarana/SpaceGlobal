// Enmascarado de datos personales en los registros (constitución, principio IX, regla 5; FR-027; SC-005).
// Dos defensas: (1) por nombre de campo, se oculta todo el valor; (2) en cualquier texto, se reemplazan
// correos, teléfonos y direcciones IP que aparezcan, aunque lleguen dentro de un mensaje o de un error.

export const MASK = '[oculto]';

/** Campos cuyo valor nunca se registra (comparación sin mayúsculas ni separadores). */
const SENSITIVE_KEYS = new Set(
  [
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
  ].map((k) => k.toLowerCase()),
);

const normalizeKey = (key: string) => key.replace(/[-_\s]/g, '').toLowerCase();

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

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(normalizeKey(key));
}

/** Copia profunda del valor con los datos personales ocultos. No modifica el original. */
export function sanitize(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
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
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1, seen));
  if (value instanceof Date) return value.toISOString();

  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = isSensitiveKey(key) ? MASK : sanitize(v, depth + 1, seen);
  }
  return out;
}
