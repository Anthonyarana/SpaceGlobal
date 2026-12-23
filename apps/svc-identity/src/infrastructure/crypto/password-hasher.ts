// T021: cálculo de contraseñas con Argon2id (constitución, principio V; FR-024; research.md §3).
// - 19 MiB de memoria, 2 iteraciones y paralelismo 1 (configuración mínima recomendada por OWASP).
// - Sal aleatoria distinta en cada hash (la genera argon2 y queda incluida en el resultado).
// - Como máximo 4 cálculos simultáneos: 4 × 19 MiB ≈ 76 MiB, dentro de los 256 MB del servicio.
// - La contraseña se usa exactamente como se escribió: sin recortar ni normalizar.
import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { Semaphore } from './semaphore.js';

export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
} as const;

export const PASSWORD_ALGORITHM = 'argon2id';

export class PasswordHasher {
  readonly #semaphore: Semaphore;
  #dummyHash: string | undefined;
  /** Solo para pruebas: avisa cuántos cálculos hay en curso. */
  onConcurrencyChange: ((active: number) => void) | undefined;

  constructor(options: { concurrency: number }) {
    this.#semaphore = new Semaphore(options.concurrency, (active) => this.onConcurrencyChange?.(active));
  }

  /**
   * Crea el calculador ya preparado: el hash ficticio se calcula al arrancar el servicio, no en el primer
   * acceso con un correo inexistente (ese primer intento tardaría el doble y delataría que el correo no existe).
   */
  static async create(options: { concurrency: number }): Promise<PasswordHasher> {
    const hasher = new PasswordHasher(options);
    await hasher.prepare();
    return hasher;
  }

  /** Calcula el hash ficticio con una contraseña aleatoria que nadie conoce. Llamarlo otra vez no hace nada. */
  async prepare(): Promise<void> {
    this.#dummyHash ??= await this.hash(randomBytes(32).toString('base64url'));
  }

  get isPrepared(): boolean {
    return this.#dummyHash !== undefined;
  }

  hash(password: string): Promise<string> {
    return this.#semaphore.run(() => argon2.hash(password, ARGON2_OPTIONS));
  }

  /** Devuelve falso, sin lanzar, si la contraseña no coincide o el hash guardado no es válido. */
  verify(hash: string, password: string): Promise<boolean> {
    return this.#semaphore.run(async () => {
      try {
        return await argon2.verify(hash, password);
      } catch {
        return false;
      }
    });
  }

  /**
   * Cálculo equivalente para correos que no existen: tarda lo mismo que una verificación real, así el tiempo
   * de respuesta no revela si el correo está registrado (FR-010; research.md §7). Siempre devuelve falso.
   * Exige `prepare()` (o `PasswordHasher.create`): no calcula el hash ficticio sobre la marcha.
   */
  async verifyAgainstDummy(password: string): Promise<false> {
    if (this.#dummyHash === undefined) {
      throw new Error('PasswordHasher sin preparar: usa PasswordHasher.create() al arrancar');
    }
    await this.verify(this.#dummyHash, password);
    return false;
  }

  /** Indica si un hash guardado usa parámetros anteriores y conviene recalcularlo al entrar. */
  needsRehash(hash: string): boolean {
    try {
      return argon2.needsRehash(hash, ARGON2_OPTIONS);
    } catch {
      return true;
    }
  }
}
