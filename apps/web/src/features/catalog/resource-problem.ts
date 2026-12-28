// R3 T420: qué mensaje corresponde a cada fallo de la pantalla de un recurso.
import { CatalogProblemCode, OfferProblemCode } from '@spaceglobal/contracts';
import type { ApiError } from '@/features/account/api';

export function resourceProblem(failure: ApiError) {
  if (failure.status === 401) return 'session';
  if (failure.status === 403) return 'forbidden';
  if (failure.status === 404) return 'notFound';
  if (failure.code === CatalogProblemCode.VERSION_CONFLICT) return 'conflict';
  if (failure.code === CatalogProblemCode.PHOTO_LIMIT) return 'limit';
  if (failure.code === OfferProblemCode.PHOTO_REQUIRED) return 'photoRequired';
  if (failure.code === CatalogProblemCode.ESTABLISHMENT_INACTIVE) return 'inactive';
  if (failure.status === 413) return 'tooLarge';
  if (failure.status === 415) return 'type';
  if (failure.code === CatalogProblemCode.PHOTO_DAMAGED || failure.code === CatalogProblemCode.PHOTO_PIXELS)
    return 'damaged';
  if (failure.code === CatalogProblemCode.PHOTO_BUSY) return 'busy';
  return 'other';
}
export type ResourceProblem =
  | ReturnType<typeof resourceProblem>
  | 'unreadable'
  | 'altText'
  | 'needPhoto'
  | 'alreadyRegistered'
  | 'otherKind';
