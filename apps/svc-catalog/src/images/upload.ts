// Recibe el cuerpo de una foto en una ruta. El turno se toma antes de leerlo (plan.md, "Memoria").
import { PHOTO_MAX_BYTES } from '@spaceglobal/contracts';
import { discardBody } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';

/** `signal` se cancela si quien envía la foto se va. */
export async function withUpload<T>(req: Request, res: Response, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const gone = new AbortController();
  res.once('close', () => gone.abort());
  try {
    return await run(gone.signal);
  } catch (error) {
    // Sin guardar nada en memoria: para que quien la envía reciba el motivo y no un corte.
    await discardBody(req, 2 * PHOTO_MAX_BYTES);
    throw error;
  }
}
