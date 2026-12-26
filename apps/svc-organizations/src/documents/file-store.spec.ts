// R2B T325: el archivo guardado no se lee ni se cambia por otro, y una escritura a medias no deja restos (spec 003,
// FR-017, SC-007).
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from './file-store.js';

const SECRET = 'NOMBRE INVENTADO 0000000000';

describe('almacén cifrado de documentos', () => {
  let dir: string;
  let store: DiskFileStore;
  const key = randomBytes(32);

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'sg-documentos-'));
    store = new DiskFileStore(dir, key);
    await store.prepare();
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const temporary = () => readdir(path.join(dir, '.tmp'));

  it('guarda y devuelve el mismo contenido, sin dejarlo legible en el disco', async () => {
    const id = randomUUID();
    await store.save(id, Buffer.from(SECRET));
    expect((await readFile(path.join(dir, id))).includes(SECRET)).toBe(false);
    expect((await store.read(id)).toString()).toBe(SECRET);
    expect(await temporary()).toEqual([]);
    expect((await store.list()).map((f) => f.id)).toEqual([id]);
  });

  it('no abre un archivo puesto en el lugar de otro, ni uno alterado, ni con otra clave', async () => {
    const [first, second] = [randomUUID(), randomUUID()];
    await store.save(first, Buffer.from('uno'));
    await store.save(second, Buffer.from('dos'));
    await copyFile(path.join(dir, second), path.join(dir, first));
    await expect(store.read(first)).rejects.toThrow();

    const bytes = await readFile(path.join(dir, second));
    bytes[bytes.length - 1] = (bytes[bytes.length - 1] as number) ^ 1;
    await writeFile(path.join(dir, second), bytes);
    await expect(store.read(second)).rejects.toThrow();

    const third = randomUUID();
    await store.save(third, Buffer.from('tres'));
    await expect(new DiskFileStore(dir, randomBytes(32)).read(third)).rejects.toThrow();
  });

  it('si la escritura falla no queda nada a medias', async () => {
    const id = randomUUID();
    // Una carpeta con ese nombre hace fallar el último paso.
    await mkdir(path.join(dir, id, 'ocupada'), { recursive: true });
    await expect(store.save(id, Buffer.from(SECRET))).rejects.toThrow();
    expect(await temporary()).toEqual([]);
  });

  it('borra los temporales viejos que dejó un corte y conserva los recientes', async () => {
    await writeFile(path.join(dir, '.tmp', 'resto'), 'x');
    expect(await store.removeTemporary(new Date(Date.now() - 3600_000))).toBe(0);
    expect(await store.removeTemporary(new Date(Date.now() + 3600_000))).toBe(1);
    expect(await temporary()).toEqual([]);
  });

  it('solo admite identificadores como nombre', async () => {
    for (const id of ['../fuera', '.tmp', 'a/b', '']) {
      await expect(store.save(id, Buffer.from('x'))).rejects.toThrow();
      await expect(store.read(id)).rejects.toThrow();
      await expect(store.remove(id)).rejects.toThrow();
    }
  });
});
