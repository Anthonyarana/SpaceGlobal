// R3 T411: toma el turno ANTES de leer el cuerpo y lo libera siempre, se corte la carga, esté dañada la foto o falle
// cualquier otra cosa (plan.md, "Memoria").
import { PHOTO_MAX_BYTES } from '@spaceglobal/contracts';
import { readBody } from '@spaceglobal/service-kit';
import type { Request } from 'express';
import type { Turnstile } from './turn.js';

export async function receivePhoto<T>(
  turns: Turnstile,
  req: Request,
  signal: AbortSignal | undefined,
  handle: (body: Buffer) => Promise<T>,
): Promise<T> {
  const release = await turns.take(signal);
  try {
    return await handle(await readBody(req, PHOTO_MAX_BYTES));
  } finally {
    release();
  }
}
