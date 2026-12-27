// R2B T327 (compartido desde R3): lee el cuerpo binario de una carga. Si la conexión se corta o se pasa del límite, no
// se entrega nada.
import type { Request } from 'express';

export type BodyProblem = 'TOO_LARGE' | 'INCOMPLETE';

export class BodyError extends Error {
  constructor(readonly problem: BodyProblem) {
    super(problem);
  }
}

const TIMEOUT_MS = 60_000;

export function readBody(req: Request, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const finish = (problem?: BodyProblem) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!problem) return resolve(Buffer.concat(chunks));
      chunks.length = 0;
      reject(new BodyError(problem));
    };
    // Una conexión que no avanza no puede ocupar un turno para siempre.
    const timer = setTimeout(() => finish('INCOMPLETE'), TIMEOUT_MS);
    // Si la conexión se cortó antes de empezar a leer, ya no habrá ningún aviso.
    if (req.destroyed && !req.complete) return finish('INCOMPLETE');
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) return finish('TOO_LARGE');
      chunks.push(chunk);
    });
    req.on('end', () => finish(req.complete ? undefined : 'INCOMPLETE'));
    req.on('error', () => finish('INCOMPLETE'));
    req.on('close', () => {
      if (!req.complete) finish('INCOMPLETE');
    });
  });
}

/**
 * Recibe y descarta lo que falte de una carga rechazada. Si se respondiera antes, la conexión podría cerrarse mientras
 * el archivo sigue llegando y quien lo envía vería un corte en lugar del motivo.
 */
export function discardBody(req: Request, maxBytes: number): Promise<void> {
  return new Promise((resolve) => {
    if (req.readableEnded || req.destroyed) return resolve();
    let size = 0;
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, TIMEOUT_MS);
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) done();
    });
    req.on('end', done);
    req.on('error', done);
    req.on('close', done);
    req.resume();
  });
}
