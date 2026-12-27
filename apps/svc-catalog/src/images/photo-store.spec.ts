// R3 T410: archivos de fotos en disco. Lo que se está guardando no se puede borrar aunque la limpieza pase justo ahí.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { text } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeOrphans } from './cleanup.service.js';
import { PhotoStore } from './photo-store.js';

let dir: string;
let store: PhotoStore;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'sg-fotos-'));
  store = new PhotoStore(dir);
  await store.prepare();
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const images = [
  { size: 'list' as const, data: Buffer.from('chica') },
  { size: 'page' as const, data: Buffer.from('grande') },
];

describe('almacén de fotos', () => {
  it('guarda, entrega por trozos y borra los dos tamaños', async () => {
    const id = randomUUID();
    await store.save(id, images);
    const file = await store.open(id, 'page');
    expect(file?.length).toBe(6);
    expect(await text(file!.content)).toBe('grande');
    await store.remove(id);
    expect(await store.open(id, 'list')).toBeNull();
    await expect(store.save('../fuera', images)).rejects.toThrow();
  });

  it('una foto en uso no es huérfana, por vieja que parezca', async () => {
    const id = randomUUID();
    const release = store.hold(id);
    await store.save(id, images);
    const old = new Date(0);
    for (const { size } of images) await utimes(path.join(dir, `${id}-${size}.webp`), old, old);
    const now = Date.now();
    await removeOrphans(store, () => Promise.resolve(new Set<string>()), now);
    expect(await store.open(id, 'page')).not.toBeNull();
    release();
    expect(await removeOrphans(store, () => Promise.resolve(new Set([id])), now)).toBe(0);
    expect(await removeOrphans(store, () => Promise.resolve(new Set<string>()), now)).toBe(1);
    expect(await store.open(id, 'page')).toBeNull();
  });
});
