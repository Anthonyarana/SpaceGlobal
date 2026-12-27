// R3 T410: el turno para procesar fotos (plan.md, "Memoria"): 1 a la vez, 4 esperan, la siguiente se rechaza.
import { describe, expect, it, vi } from 'vitest';
import { PhotoBusy, Turnstile } from './turn.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('turno de fotos', () => {
  it('da 1 turno, deja esperar a 4 en orden y rechaza la siguiente', async () => {
    const turns = new Turnstile();
    const release = await turns.take();
    const order: number[] = [];
    const waiting = [1, 2, 3, 4].map((n) => turns.take().then((done) => (order.push(n), done)));
    await expect(turns.take()).rejects.toBeInstanceOf(PhotoBusy);
    await settle();
    expect(order).toEqual([]);
    release();
    for (const next of waiting) (await next)();
    expect(order).toEqual([1, 2, 3, 4]);
    (await turns.take())();
  });

  it('liberar dos veces no deja pasar a dos a la vez', async () => {
    const turns = new Turnstile();
    const release = await turns.take();
    const second = turns.take();
    let third = false;
    void turns.take().then(() => (third = true));
    release();
    release();
    await second;
    await settle();
    expect(third).toBe(false);
  });

  it('quien se va mientras espera deja su lugar', async () => {
    const turns = new Turnstile();
    const release = await turns.take();
    const leaving = new AbortController();
    const gone = turns.take(leaving.signal);
    const others = [1, 2, 3].map(() => turns.take());
    leaving.abort();
    await expect(gone).rejects.toBeInstanceOf(PhotoBusy);
    const last = turns.take();
    release();
    for (const next of [...others, last]) (await next)();
    await expect(turns.take(AbortSignal.abort())).rejects.toBeInstanceOf(PhotoBusy);
    (await turns.take())();
  });

  it('nadie espera para siempre', async () => {
    vi.useFakeTimers();
    try {
      const turns = new Turnstile();
      const release = await turns.take();
      const late = turns.take();
      const rejected = expect(late).rejects.toBeInstanceOf(PhotoBusy);
      await vi.advanceTimersByTimeAsync(31_000);
      await rejected;
      release();
      (await turns.take())();
    } finally {
      vi.useRealTimers();
    }
  });
});
