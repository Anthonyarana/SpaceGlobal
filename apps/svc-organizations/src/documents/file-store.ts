// R2B T324: documentos cifrados en un volumen propio (spec 003, FR-017, SC-007; plan.md). AES-256-GCM antes de
// escribir, con clave propia; el identificador va como dato asociado, así un archivo no sirve en lugar de otro.
// Se escribe en un temporal y se renombra: el archivo existe entero o no existe.
// Formato: [versión de clave: 1 byte][IV: 12 bytes][etiqueta: 16 bytes][contenido cifrado]
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { type FileHandle, mkdir, open, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';

export interface StoredFile {
  id: string;
  modifiedAt: Date;
}

/** `content` se lee una sola vez y cierra el archivo al terminar o al destruirse: hay que consumirlo siempre. */
export interface StoredContent {
  size: number;
  content: Readable;
}

/** Detrás de esta interfaz se puede cambiar el volumen por otro almacén. */
export interface FileStore {
  save(id: string, content: Buffer): Promise<void>;
  /** Comprueba que el archivo entero sea auténtico antes de entregar el primer trozo. */
  read(id: string): Promise<StoredContent>;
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
/** Un archivo se cifra y se descifra por trozos: la memoria no crece con su tamaño ni con cuántos lo piden. */
const CHUNK_BYTES = 64 * 1024;
const context = (id: string) => Buffer.from(`documento:${id}`, 'utf8');

/** `write` puede escribir menos de lo pedido. */
async function writeAll(file: FileHandle, data: Buffer, position: number): Promise<void> {
  for (let done = 0; done < data.length; ) {
    done += (await file.write(data, done, data.length - done, position + done)).bytesWritten;
  }
}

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
        await this.#encrypt(file, id, content);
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

  async read(id: string): Promise<StoredContent> {
    const file = await open(this.#path(id), 'r');
    try {
      const { size } = await file.stat();
      // Primera vuelta: solo comprobar. AES-GCM no dice si algo cambió hasta el final, y nada sale sin saberlo.
      const chunks = this.#decrypt(file, id);
      while (!(await chunks.next()).done);
      const content = Readable.from(this.#decrypt(file, id), { objectMode: false, highWaterMark: CHUNK_BYTES });
      content.once('close', () => void file.close().catch(() => undefined));
      return { size: size - HEADER_BYTES, content };
    } catch (error) {
      await file.close();
      throw error;
    }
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

  async #encrypt(file: FileHandle, id: string, content: Buffer): Promise<void> {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(context(id));
    for (let at = 0; at < content.length; at += CHUNK_BYTES) {
      await writeAll(file, cipher.update(content.subarray(at, at + CHUNK_BYTES)), HEADER_BYTES + at);
    }
    cipher.final();
    // La etiqueta se conoce al final y va al principio.
    await writeAll(file, Buffer.concat([Buffer.from([KEY_VERSION]), iv, cipher.getAuthTag()]), 0);
  }

  async *#decrypt(file: FileHandle, id: string): AsyncGenerator<Buffer, void> {
    const header = Buffer.alloc(HEADER_BYTES);
    const { bytesRead } = await file.read(header, 0, HEADER_BYTES, 0);
    if (bytesRead < HEADER_BYTES || header[0] !== KEY_VERSION) throw new Error('Documento cifrado no válido');
    const decipher = createDecipheriv('aes-256-gcm', this.#key, header.subarray(1, 1 + IV_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(context(id));
    decipher.setAuthTag(header.subarray(1 + IV_BYTES));
    const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
    for (let at = HEADER_BYTES; ; ) {
      const read = await file.read(chunk, 0, CHUNK_BYTES, at);
      if (read.bytesRead === 0) break;
      at += read.bytesRead;
      yield decipher.update(chunk.subarray(0, read.bytesRead));
    }
    decipher.final();
  }

  /** Para que el nombre nuevo sobreviva a un apagón. Windows no permite abrir carpetas: ahí se omite. */
  async #syncDirectory(): Promise<void> {
    const directory = await open(this.#dir, 'r').catch(() => null);
    if (!directory) return;
    await directory.sync().catch(() => undefined);
    await directory.close();
  }
}
