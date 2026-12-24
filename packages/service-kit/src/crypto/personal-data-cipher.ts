// Cifrado de datos personales y huellas (constitución, principio IX, regla 3; R1 research.md §6; R2 research.md §5).
//
// Formato de un dato cifrado (bytea):  [versión de clave: 1 byte][IV: 12 bytes][etiqueta GCM: 16 bytes][texto]
// - AES-256-GCM con un IV aleatorio por dato: el mismo valor cifrado dos veces da resultados distintos.
// - El contexto (p. ej. "usuario.correo") va como dato asociado: un valor no se puede mover a otra columna.
// - La versión permite rotar claves: se cifra con la actual y se descifra con la que indique el dato.
// Las claves viven fuera de la base, en archivos secretos. Si se pierden, los datos no se recuperan.
// Cada servicio declara sus contextos como tipo (`PersonalDataCipher<'empresa.ruc' | ...>`) y usa sus propias claves.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
export const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

export interface KeyRing {
  current: number;
  keys: ReadonlyMap<number, Buffer>;
}

/** Comprueba que una clave mida 32 bytes. `label` describe la clave en el mensaje de error. */
export function assertKey(key: Buffer, label: string): void {
  if (key.length !== KEY_BYTES) {
    throw new Error(`La clave ${label} debe medir ${KEY_BYTES} bytes (mide ${key.length})`);
  }
}

export class PersonalDataCipher<C extends string = string> {
  readonly #ring: KeyRing;

  constructor(ring: KeyRing) {
    if (!Number.isInteger(ring.current) || ring.current < 1 || ring.current > 255) {
      throw new Error('La versión de la clave actual debe estar entre 1 y 255');
    }
    if (!ring.keys.has(ring.current)) {
      throw new Error(`Falta la clave de la versión actual (${ring.current})`);
    }
    for (const [version, key] of ring.keys) assertKey(key, `de la versión ${version}`);
    this.#ring = ring;
  }

  encrypt(plaintext: string, context: C): Buffer {
    const version = this.#ring.current;
    const key = this.#ring.keys.get(version) as Buffer;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), body]);
  }

  decrypt(data: Uint8Array, context: C): string {
    const buf = Buffer.from(data);
    if (buf.length <= HEADER_BYTES) throw new Error('Dato cifrado incompleto');
    const version = buf[0] as number;
    const key = this.#ring.keys.get(version);
    if (!key) throw new Error(`No está disponible la clave de la versión ${version}`);
    const iv = buf.subarray(1, 1 + IV_BYTES);
    const tag = buf.subarray(1 + IV_BYTES, HEADER_BYTES);
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(buf.subarray(HEADER_BYTES)), decipher.final()]).toString('utf8');
  }

  /** Versión de clave con la que se cifró un dato; sirve para recifrar tras una rotación. */
  static keyVersionOf(data: Uint8Array): number {
    return data[0] ?? 0;
  }
}

/**
 * Huella HMAC-SHA-256 con clave: permite buscar y exigir unicidad sin guardar el dato legible. Un hash simple se
 * podría adivinar probando valores; con clave no (R1 research.md §6). Cada uso tiene su propia clave.
 */
export function hmacSha256(key: Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value, 'utf8').digest();
}

/** Exige que dos claves de huella sean distintas: si coincidieran, una huella delataría a la otra. */
export function assertDistinctKeys(a: Buffer, b: Buffer, message: string): void {
  if (a.length === b.length && timingSafeEqual(a, b)) throw new Error(message);
}

/** Huella de la dirección de red que usa el límite por origen. Cada servicio la calcula con su propia clave. */
export interface OriginFingerprinter {
  origin(ip: string): Uint8Array;
}
