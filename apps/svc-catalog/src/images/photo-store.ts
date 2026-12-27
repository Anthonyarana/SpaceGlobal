// R3 T411: fotos en su propio volumen (plan.md, "Fotos"). Sin cifrar: es contenido para publicar. Cada archivo se
// escribe en un temporal y se renombra: existe entero o no existe.
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { PHOTO_SIZES, type PhotoSize } from '@spaceglobal/contracts';
import type { PhotoImage } from './image.js';

export const PHOTO_STORE = Symbol('PHOTO_STORE');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-(list|page)\.webp$/;
const CHUNK_BYTES = 64 * 1024;

export class PhotoStore {
  readonly #dir: string;
  readonly #tmp: string;
  readonly #held = new Set<string>();

  constructor(dir: string) {
    this.#dir = dir;
    this.#tmp = path.join(dir, '.tmp');
  }

  /** Crea las carpetas y comprueba que el proceso pueda escribir. Falla al arrancar, no en la primera carga. */
  async prepare(): Promise<void> {
    await mkdir(this.#tmp, { recursive: true, mode: 0o700 });
    const probe = path.join(this.#tmp, `prueba-${randomUUID()}`);
    await writeFile(probe, '', { mode: 0o600 });
    await unlink(probe);
  }

  /** Marca una foto que se está guardando: la limpieza no la toca aunque todavía no tenga registro. */
  hold(id: string): () => void {
    this.#held.add(id);
    return () => this.#held.delete(id);
  }

  isHeld(id: string): boolean {
    return this.#held.has(id);
  }

  async save(id: string, images: ReadonlyArray<Pick<PhotoImage, 'size' | 'data'>>): Promise<void> {
    try {
      for (const { size, data } of images) {
        const target = this.#path(id, size);
        const temporary = path.join(this.#tmp, `${id}.${randomUUID()}`);
        try {
          const file = await open(temporary, 'wx', 0o600);
          try {
            await file.writeFile(data);
            await file.sync();
          } finally {
            await file.close();
          }
          await rename(temporary, target);
        } finally {
          await rm(temporary, { force: true });
        }
      }
    } catch (error) {
      await this.remove(id).catch(() => undefined);
      throw error;
    }
    await this.#syncDirectory();
  }

  /** Para entregar por trozos (ADR 0010). `content` cierra el archivo al terminar: hay que consumirlo o destruirlo. */
  async open(id: string, size: PhotoSize): Promise<{ length: number; content: Readable } | null> {
    const file = await open(this.#path(id, size), 'r').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!file) return null;
    try {
      const { size: length } = await file.stat();
      // Con `end`, Node reserva solo lo que falta por leer y no 64 KB enteros por cada logo de 2 KB (ADR 0011).
      return { length, content: file.createReadStream({ highWaterMark: CHUNK_BYTES, end: Math.max(length - 1, 0) }) };
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    for (const size of PHOTO_SIZES) await rm(this.#path(id, size), { force: true });
  }

  /** Cada foto guardada, con la fecha de su archivo más nuevo. */
  async list(): Promise<Array<{ id: string; modifiedAt: Date }>> {
    const newest = new Map<string, Date>();
    for (const name of await readdir(this.#dir)) {
      const id = FILE.exec(name)?.[1];
      if (!id) continue;
      const info = await stat(path.join(this.#dir, name)).catch(() => null);
      const known = newest.get(id);
      if (info && (!known || info.mtime > known)) newest.set(id, info.mtime);
    }
    return [...newest].map(([id, modifiedAt]) => ({ id, modifiedAt }));
  }

  /** Borra los restos de escrituras interrumpidas anteriores a `olderThan`. */
  async removeTemporary(olderThan: Date): Promise<number> {
    let removed = 0;
    for (const name of await readdir(this.#tmp)) {
      const file = path.join(this.#tmp, name);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile() || info.mtime >= olderThan) continue;
      await rm(file, { force: true });
      removed += 1;
    }
    return removed;
  }

  #path(id: string, size: PhotoSize): string {
    if (!UUID.test(id)) throw new Error('Identificador de archivo no válido');
    return path.join(this.#dir, `${id}-${size}.webp`);
  }

  /** Para que el nombre nuevo sobreviva a un apagón. Windows no permite abrir carpetas: ahí se omite. */
  async #syncDirectory(): Promise<void> {
    const directory = await open(this.#dir, 'r').catch(() => null);
    if (!directory) return;
    await directory.sync().catch(() => undefined);
    await directory.close();
  }
}
