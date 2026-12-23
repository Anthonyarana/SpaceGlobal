// T022: cifrado de datos personales y huellas (constitución, principio IX, regla 3; FR-025; research.md §6).
//
// Formato de un dato cifrado (bytea):  [versión de clave: 1 byte][IV: 12 bytes][etiqueta GCM: 16 bytes][texto]
// - AES-256-GCM con un IV aleatorio por dato: el mismo valor cifrado dos veces da resultados distintos.
// - El contexto (p. ej. "usuario.correo") va como dato asociado: un valor no se puede mover a otra columna.
// - La versión permite rotar claves: se cifra con la actual y se descifra con la que indique el dato.
// Las claves viven fuera de la base, en archivos secretos. Si se pierden, los datos no se recuperan.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

export type CipherContext =
  | 'usuario.nombre'
  | 'usuario.correo'
  | 'usuario.telefono';

export interface KeyRing {
  current: number;
  keys: ReadonlyMap<number, Buffer>;
}

function assertKey(key: Buffer, label: string): void {
  if (key.length !== KEY_BYTES) {
    throw new Error(`La clave ${label} debe medir ${KEY_BYTES} bytes (mide ${key.length})`);
  }
}

export class PersonalDataCipher {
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

  encrypt(plaintext: string, context: CipherContext): Buffer {
    const version = this.#ring.current;
    const key = this.#ring.keys.get(version) as Buffer;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([Buffer.from([version]), iv, cipher.getAuthTag(), body]);
  }

  decrypt(data: Uint8Array, context: CipherContext): string {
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
 * Huellas HMAC-SHA-256 con clave: permiten buscar y exigir unicidad sin guardar el dato legible. Un hash simple
 * de un correo se podría adivinar probando correos; con clave no (research.md §6). Cada uso tiene su propia clave.
 */
export class Fingerprinter {
  readonly #emailKey: Buffer;
  readonly #originKey: Buffer;

  constructor(keys: { emailKey: Buffer; originKey: Buffer }) {
    assertKey(keys.emailKey, 'de la huella del correo');
    assertKey(keys.originKey, 'de la huella del origen');
    if (timingSafeEqual(keys.emailKey, keys.originKey)) {
      throw new Error('La huella del correo y la del origen deben usar claves distintas');
    }
    this.#emailKey = keys.emailKey;
    this.#originKey = keys.originKey;
  }

  /** Correo sin espacios al inicio o al final y en minúsculas (FR-002). */
  static normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  email(email: string): Buffer {
    return createHmac('sha256', this.#emailKey).update(Fingerprinter.normalizeEmail(email), 'utf8').digest();
  }

  /** Huella de la dirección de red para los límites por origen (FR-017; research.md §8). */
  origin(ip: string): Buffer {
    return createHmac('sha256', this.#originKey).update(ip, 'utf8').digest();
  }
}
