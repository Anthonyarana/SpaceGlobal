// R2B T324: documentos cifrados en un volumen propio (spec 003, FR-017, SC-007; plan.md). AES-256-GCM antes de
// escribir, con clave propia; el identificador va como dato asociado, así un archivo no sirve en lugar de otro.
// Se escribe en un temporal y se renombra: el archivo existe entero o no existe.
// Formato: [versión de clave: 1 byte][IV: 12 bytes][etiqueta: 16 bytes][contenido cifrado]
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface StoredFile {
  id: string;
  modifiedAt: Date;
}

/** Detrás de esta interfaz se puede cambiar el volumen por otro almacén. */
export interface FileStore {
  save(id: string, content: Buffer): Promise<void>;
  read(id: string): Promise<Buffer>;
  remove(id: string): Promise<void>;
  list(): Promise<StoredFile[]>;
  /** Borra los restos de escrituras interrumpidas anteriores a `olderThan`. */
  removeTemporary(olderThan: Date): Promise<number>;
}

export const FILE_STORE = Symbol('FILE_STORE');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY_VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;
const context = (id: string) => Buffer.from(`documento:${id}`, 'utf8');

export class DiskFileStore implements FileStore {
  readonly #dir: string;
  readonly #tmp: string;
  readonly #key: Buffer;

  constructor(dir: string, key: Buffer) {
    this.#dir = dir;
    this.#tmp = path.join(dir, '.tmp');
    this.#key = key;
  }

  /** Crea las carpetas y comprueba que el proceso pueda escribir. Falla al arrancar, no en la primera carga. */
  async prepare(): Promise<void> {
    await mkdir(this.#tmp, { recursive: true, mode: 0o700 });
    const probe = path.join(this.#tmp, `prueba-${randomUUID()}`);
    await writeFile(probe, '', { mode: 0o600 });
    await unlink(probe);
  }

  async save(id: string, content: Buffer): Promise<void> {
    const target = this.#path(id);
    const temporary = path.join(this.#tmp, `${id}.${randomUUID()}`);
    try {
      const file = await open(temporary, 'wx', 0o600);
      try {
        await file.writeFile(this.#encrypt(id, content));
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
    await this.#syncDirectory();
  }

  async read(id: string): Promise<Buffer> {
    const data = await readFile(this.#path(id));
    if (data.length < HEADER_BYTES || data[0] !== KEY_VERSION) throw new Error('Documento cifrado no válido');
    const decipher = createDecipheriv('aes-256-gcm', this.#key, data.subarray(1, 1 + IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(context(id));
    decipher.setAuthTag(data.subarray(1 + IV_BYTES, HEADER_BYTES));
    return Buffer.concat([decipher.update(data.subarray(HEADER_BYTES)), decipher.final()]);
  }

  async remove(id: string): Promise<void> {
    await rm(this.#path(id), { force: true });
  }

  async list(): Promise<StoredFile[]> {
    const entries = await readdir(this.#dir, { withFileTypes: true });
    const files: StoredFile[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !UUID.test(entry.name)) continue;
      const info = await stat(path.join(this.#dir, entry.name)).catch(() => null);
      if (info) files.push({ id: entry.name, modifiedAt: info.mtime });
    }
    return files;
  }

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

  #path(id: string): string {
    if (!UUID.test(id)) throw new Error('Identificador de archivo no válido');
    return path.join(this.#dir, id);
  }

  #encrypt(id: string, content: Buffer): Buffer {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(context(id));
    const body = Buffer.concat([cipher.update(content), cipher.final()]);
    return Buffer.concat([Buffer.from([KEY_VERSION]), iv, cipher.getAuthTag(), body]);
  }

  /** Para que el nombre nuevo sobreviva a un apagón. Windows no permite abrir carpetas: ahí se omite. */
  async #syncDirectory(): Promise<void> {
    const directory = await open(this.#dir, 'r').catch(() => null);
    if (!directory) return;
    await directory.sync().catch(() => undefined);
    await directory.close();
  }
}
