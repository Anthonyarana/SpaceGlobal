// T020: pruebas de Argon2id, AES-256-GCM y huellas (FR-024, FR-025; research.md §3 y §6).
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from './password-hasher.js';
import { Fingerprinter, PersonalDataCipher, type KeyRing } from './personal-data-cipher.js';

const key = () => randomBytes(32);

describe('PasswordHasher (Argon2id)', () => {
  const hasher = new PasswordHasher({ concurrency: 4 });

  it('usa Argon2id con 19 MiB, 2 iteraciones y paralelismo 1', async () => {
    const hash = await hasher.hash('una contraseña larga y segura');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('da valores distintos para la misma contraseña: cada una con su sal (FR-024)', async () => {
    const [a, b] = await Promise.all([hasher.hash('misma contraseña 123'), hasher.hash('misma contraseña 123')]);
    expect(a).not.toBe(b);
    const salt = (h: string) => h.split('$')[4];
    expect(salt(a)).not.toBe(salt(b));
  });

  it('verifica la contraseña correcta y rechaza la equivocada', async () => {
    const hash = await hasher.hash('correcta caballo batería grapa');
    await expect(hasher.verify(hash, 'correcta caballo batería grapa')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'Correcta caballo batería grapa')).resolves.toBe(false);
  });

  it('acepta la contraseña exactamente como se escribió: espacios, tildes y emojis', async () => {
    const password = '  ñandú en la playa 🏖️  ';
    const hash = await hasher.hash(password);
    await expect(hasher.verify(hash, password)).resolves.toBe(true);
    await expect(hasher.verify(hash, password.trim())).resolves.toBe(false);
    await expect(hasher.verify(hash, password.normalize('NFD'))).resolves.toBe(false);
  });

  it('el hash no contiene la contraseña', async () => {
    const hash = await hasher.hash('contraseña-visible-123');
    expect(hash).not.toContain('contraseña-visible-123');
  });

  it('un hash dañado se trata como contraseña incorrecta, sin lanzar', async () => {
    await expect(hasher.verify('no-es-un-hash', 'lo que sea')).resolves.toBe(false);
  });

  it('el cálculo simulado para correos inexistentes devuelve siempre falso', async () => {
    const prepared = await PasswordHasher.create({ concurrency: 4 });
    await expect(prepared.verifyAgainstDummy('cualquier contraseña')).resolves.toBe(false);
  });

  it('create() deja calculado el hash ficticio: el primer intento solo verifica, no calcula un hash', async () => {
    const prepared = await PasswordHasher.create({ concurrency: 4 });
    expect(prepared.isPrepared).toBe(true);
    const hashSpy = vi.spyOn(prepared, 'hash');
    const verifySpy = vi.spyOn(prepared, 'verify');
    await prepared.verifyAgainstDummy('primer intento con correo inexistente');
    expect(hashSpy).not.toHaveBeenCalled();
    expect(verifySpy).toHaveBeenCalledOnce();
  });

  it('el hash ficticio es Argon2id con los mismos parámetros que los reales (mismo tiempo de cálculo)', async () => {
    const prepared = new PasswordHasher({ concurrency: 4 });
    const hashSpy = vi.spyOn(prepared, 'hash');
    await prepared.prepare();
    await prepared.prepare(); // repetirlo no vuelve a calcular
    expect(hashSpy).toHaveBeenCalledOnce();
    expect(await hashSpy.mock.results[0]?.value).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('sin preparar, se niega a calcular el hash ficticio sobre la marcha', async () => {
    const unprepared = new PasswordHasher({ concurrency: 4 });
    expect(unprepared.isPrepared).toBe(false);
    await expect(unprepared.verifyAgainstDummy('x')).rejects.toThrow(/sin preparar/);
  });

  it('no ejecuta más de 4 cálculos a la vez (FR-024, research.md §3)', async () => {
    const limited = new PasswordHasher({ concurrency: 4 });
    const seen: number[] = [];
    limited.onConcurrencyChange = (active) => seen.push(active);
    await Promise.all(Array.from({ length: 10 }, (_, i) => limited.hash(`contraseña número ${i} larga`)));
    expect(Math.max(...seen)).toBe(4);
    expect(seen.at(-1)).toBe(0);
  });

  it('rechaza una configuración de concurrencia inválida', () => {
    expect(() => new PasswordHasher({ concurrency: 0 })).toThrow();
  });
});

describe('PersonalDataCipher (AES-256-GCM con versión de clave)', () => {
  const ring: KeyRing = { current: 1, keys: new Map([[1, key()]]) };
  const cipher = new PersonalDataCipher(ring);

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
    const before = new PersonalDataCipher({ current: 1, keys: new Map([[1, oldKey]]) });
    const encrypted = before.encrypt('+593991234567', 'usuario.telefono');
    const after = new PersonalDataCipher({ current: 2, keys: new Map([[1, oldKey], [2, key()]]) });
    expect(after.decrypt(encrypted, 'usuario.telefono')).toBe('+593991234567');
    expect(after.encrypt('x', 'usuario.telefono')[0]).toBe(2);
  });

  it('falla si falta la clave de la versión guardada', () => {
    const encrypted = cipher.encrypt('x', 'usuario.nombre');
    const other = new PersonalDataCipher({ current: 3, keys: new Map([[3, key()]]) });
    expect(() => other.decrypt(encrypted, 'usuario.nombre')).toThrow(/versión 1/);
  });

  it('rechaza claves que no miden 32 bytes', () => {
    expect(() => new PersonalDataCipher({ current: 1, keys: new Map([[1, randomBytes(16)]]) })).toThrow();
  });

  it('rechaza un anillo sin la clave actual', () => {
    expect(() => new PersonalDataCipher({ current: 2, keys: new Map([[1, key()]]) })).toThrow();
  });
});

describe('Fingerprinter (huellas HMAC-SHA-256)', () => {
  const fp = new Fingerprinter({ emailKey: key(), originKey: key() });

  it('normaliza el correo: sin espacios al inicio o al final y en minúsculas (FR-002)', () => {
    const a = fp.email('ana@ejemplo.com');
    expect(fp.email(' ANA@ejemplo.com ').equals(a)).toBe(true);
    expect(fp.email('Ana@Ejemplo.COM').equals(a)).toBe(true);
    expect(fp.email('ana2@ejemplo.com').equals(a)).toBe(false);
  });

  it('mide 32 bytes, como exige la restricción de la base', () => {
    expect(fp.email('ana@ejemplo.com')).toHaveLength(32);
    expect(fp.origin('192.0.2.10')).toHaveLength(32);
  });

  it('depende de la clave: sin ella no se puede adivinar probando correos', () => {
    const other = new Fingerprinter({ emailKey: key(), originKey: key() });
    expect(other.email('ana@ejemplo.com').equals(fp.email('ana@ejemplo.com'))).toBe(false);
  });

  it('la huella del correo y la del origen usan claves distintas', () => {
    const same = key();
    expect(() => new Fingerprinter({ emailKey: same, originKey: same })).toThrow();
  });
});
