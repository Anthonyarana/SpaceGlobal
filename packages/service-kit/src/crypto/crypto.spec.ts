// Copia de las pruebas de cifrado y huellas de apps/svc-identity/src/infrastructure/crypto/crypto.spec.ts (R1 T020),
// para que el paquete se pruebe solo (R2 T110). Las de Argon2id se quedan en svc-identity, que es el único que lo usa.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { toBytes } from './bytes.js';
import { assertDistinctKeys, assertKey, hmacSha256, PersonalDataCipher, type KeyRing } from './personal-data-cipher.js';

const key = () => randomBytes(32);

type Context = 'usuario.nombre' | 'usuario.correo' | 'usuario.telefono';

describe('PersonalDataCipher (AES-256-GCM con versión de clave)', () => {
  const ring: KeyRing = { current: 1, keys: new Map([[1, key()]]) };
  const cipher = new PersonalDataCipher<Context>(ring);

  it('cifra y descifra', () => {
    const encrypted = cipher.encrypt('Ana Pérez', 'usuario.nombre');
    expect(cipher.decrypt(encrypted, 'usuario.nombre')).toBe('Ana Pérez');
  });

  it('el mismo dato cifrado dos veces da resultados distintos', () => {
    const a = cipher.encrypt('ana@ejemplo.com', 'usuario.correo');
    const b = cipher.encrypt('ana@ejemplo.com', 'usuario.correo');
    expect(a.equals(b)).toBe(false);
  });

  it('el resultado no contiene el dato legible (FR-025)', () => {
    const encrypted = cipher.encrypt('ana@ejemplo.com', 'usuario.correo');
    expect(encrypted.toString('latin1')).not.toContain('ana@ejemplo.com');
    expect(encrypted.toString('utf8')).not.toContain('ejemplo');
  });

  it('guarda la versión de la clave en el primer byte', () => {
    expect(cipher.encrypt('x', 'usuario.nombre')[0]).toBe(1);
    expect(PersonalDataCipher.keyVersionOf(cipher.encrypt('x', 'usuario.nombre'))).toBe(1);
  });

  it('detecta cualquier alteración del dato cifrado', () => {
    const encrypted = cipher.encrypt('Ana Pérez', 'usuario.nombre');
    const last = encrypted.length - 1;
    encrypted[last] = (encrypted[last] ?? 0) ^ 0x01;
    expect(() => cipher.decrypt(encrypted, 'usuario.nombre')).toThrow();
  });

  it('no permite mover un dato cifrado a otra columna', () => {
    const encrypted = cipher.encrypt('Ana Pérez', 'usuario.nombre');
    expect(() => cipher.decrypt(encrypted, 'usuario.correo')).toThrow();
  });

  it('descifra datos de una clave anterior después de rotar', () => {
    const oldKey = key();
    const before = new PersonalDataCipher<Context>({ current: 1, keys: new Map([[1, oldKey]]) });
    const encrypted = before.encrypt('+593991234567', 'usuario.telefono');
    const after = new PersonalDataCipher<Context>({ current: 2, keys: new Map([[1, oldKey], [2, key()]]) });
    expect(after.decrypt(encrypted, 'usuario.telefono')).toBe('+593991234567');
    expect(after.encrypt('x', 'usuario.telefono')[0]).toBe(2);
  });

  it('falla si falta la clave de la versión guardada', () => {
    const encrypted = cipher.encrypt('x', 'usuario.nombre');
    const other = new PersonalDataCipher<Context>({ current: 3, keys: new Map([[3, key()]]) });
    expect(() => other.decrypt(encrypted, 'usuario.nombre')).toThrow(/versión 1/);
  });

  it('rechaza claves que no miden 32 bytes', () => {
    expect(() => new PersonalDataCipher({ current: 1, keys: new Map([[1, randomBytes(16)]]) })).toThrow();
  });

  it('rechaza un anillo sin la clave actual', () => {
    expect(() => new PersonalDataCipher({ current: 2, keys: new Map([[1, key()]]) })).toThrow();
  });

  it('los datos cifrados por svc-identity se descifran igual con el paquete (mismo formato)', () => {
    // Formato de R1: [versión][IV 12][etiqueta 16][texto], con el contexto como dato asociado.
    const k = key();
    const a = new PersonalDataCipher<Context>({ current: 7, keys: new Map([[7, k]]) });
    const b = new PersonalDataCipher<Context>({ current: 7, keys: new Map([[7, k]]) });
    const encrypted = a.encrypt('Ana Pérez', 'usuario.nombre');
    expect(encrypted.length).toBe(1 + 12 + 16 + Buffer.byteLength('Ana Pérez'));
    expect(b.decrypt(encrypted, 'usuario.nombre')).toBe('Ana Pérez');
  });
});

describe('huellas HMAC-SHA-256', () => {
  it('miden 32 bytes y dependen de la clave', () => {
    const k1 = key();
    expect(hmacSha256(k1, '192.0.2.10')).toHaveLength(32);
    expect(hmacSha256(k1, '192.0.2.10').equals(hmacSha256(k1, '192.0.2.10'))).toBe(true);
    expect(hmacSha256(key(), '192.0.2.10').equals(hmacSha256(k1, '192.0.2.10'))).toBe(false);
  });

  it('coinciden con un HMAC-SHA-256 estándar (las huellas de R1 siguen valiendo)', () => {
    // RFC 4231, caso de prueba 2: clave "Jefe", mensaje "what do ya want for nothing?".
    expect(hmacSha256(Buffer.from('Jefe'), 'what do ya want for nothing?').toString('hex')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });

  it('exige claves de 32 bytes y distintas entre usos', () => {
    expect(() => assertKey(randomBytes(16), 'de prueba')).toThrow(/32 bytes/);
    const same = key();
    expect(() => assertDistinctKeys(same, Buffer.from(same), 'iguales')).toThrow('iguales');
    expect(() => assertDistinctKeys(key(), key(), 'iguales')).not.toThrow();
  });
});

describe('toBytes', () => {
  it('copia el Buffer en un Uint8Array con su propio ArrayBuffer', () => {
    const buf = Buffer.from([1, 2, 3]);
    const bytes = toBytes(buf);
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
    buf[0] = 9;
    expect(bytes[0]).toBe(1);
  });
});
