// T022: cifrado de datos personales y huellas (constitución, principio IX, regla 3; FR-025; research.md §6).
// El cifrado y el HMAC viven en @spaceglobal/service-kit (R2 T107); aquí quedan los contextos y las huellas propias
// de identidad (correo y origen), con sus mismas claves y el mismo resultado.
import {
  assertDistinctKeys,
  assertKey,
  hmacSha256,
  PersonalDataCipher as ServicePersonalDataCipher,
} from '@spaceglobal/service-kit';

export type { KeyRing } from '@spaceglobal/service-kit';

export type CipherContext =
  | 'usuario.nombre'
  | 'usuario.correo'
  | 'usuario.telefono';

export class PersonalDataCipher extends ServicePersonalDataCipher<CipherContext> {}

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
    assertDistinctKeys(keys.emailKey, keys.originKey, 'La huella del correo y la del origen deben usar claves distintas');
    this.#emailKey = keys.emailKey;
    this.#originKey = keys.originKey;
  }

  /** Correo sin espacios al inicio o al final y en minúsculas (FR-002). */
  static normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  email(email: string): Buffer {
    return hmacSha256(this.#emailKey, Fingerprinter.normalizeEmail(email));
  }

  /** Huella de la dirección de red para los límites por origen (FR-017; research.md §8). */
  origin(ip: string): Buffer {
    return hmacSha256(this.#originKey, ip);
  }
}
