// Cómo se responde a una foto que no se puede recibir, igual para logos y fotos de recursos.
import { CatalogProblemCode } from '@spaceglobal/contracts';
import { BodyError, ProblemException } from '@spaceglobal/service-kit';
import { PhotoError } from './image.js';
import { PhotoBusy } from './turn.js';

const RETRY_AFTER_SECONDS = 5;

const PROBLEMS = {
  TOO_LARGE: [413, CatalogProblemCode.PHOTO_TOO_LARGE, 'La foto pesa más de 5 MB'],
  INCOMPLETE: [400, CatalogProblemCode.PHOTO_INCOMPLETE, 'La carga se cortó'],
  TYPE: [415, CatalogProblemCode.PHOTO_TYPE, 'La foto debe ser JPG o PNG'],
  DAMAGED: [422, CatalogProblemCode.PHOTO_DAMAGED, 'La foto está dañada o incompleta'],
  PIXELS: [422, CatalogProblemCode.PHOTO_PIXELS, 'La foto tiene demasiados píxeles'],
} as const;

export const photoProblem = (key: keyof typeof PROBLEMS) => {
  const [status, code, title] = PROBLEMS[key];
  return new ProblemException({ status, code, title });
};

export function asPhotoProblem(error: unknown): unknown {
  if (error instanceof BodyError) return photoProblem(error.problem);
  if (error instanceof PhotoError) return photoProblem(error.problem);
  if (error instanceof PhotoBusy) {
    return new ProblemException({
      status: 503,
      code: CatalogProblemCode.PHOTO_BUSY,
      title: 'Hay muchas fotos en proceso',
      headers: { 'Retry-After': String(RETRY_AFTER_SECONDS) },
    });
  }
  return error;
}
