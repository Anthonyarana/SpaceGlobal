// R3 T410: el turno se toma antes de leer el cuerpo y se libera siempre (plan.md, "Memoria").
import { PassThrough } from 'node:stream';
import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { receivePhoto } from './receive.js';
import { Turnstile } from './turn.js';

const upload = () => Object.assign(new PassThrough(), { complete: false, headers: {} }) as unknown as Request & PassThrough & { complete: boolean };
const finish = (req: ReturnType<typeof upload>, data: string) => {
  req.complete = true;
  req.end(Buffer.from(data));
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('recibir una foto', () => {
  it('quien espera turno no ha leído ni un byte', async () => {
    const turns = new Turnstile();
    const release = await turns.take();
    const req = upload();
    const received = receivePhoto(turns, req, undefined, (body) => Promise.resolve(body.toString()));
    req.write('primera parte');
    await settle();
    expect(req.listenerCount('data')).toBe(0);
    expect(req.readableFlowing).toBeNull();
    release();
    await settle();
    finish(req, ' y el resto');
    expect(await received).toBe('primera parte y el resto');
  });

  it.each([
    ['la carga se corta', (req: ReturnType<typeof upload>) => req.destroy()],
    ['falla el proceso', (req: ReturnType<typeof upload>) => finish(req, 'foto dañada')],
  ])('libera el turno si %s', async (_, act) => {
    const turns = new Turnstile();
    const req = upload();
    const received = receivePhoto(turns, req, undefined, () => Promise.reject(new Error('dañada')));
    await settle();
    act(req);
    await expect(received).rejects.toThrow();
    (await turns.take())();
  });
});
