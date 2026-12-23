import { AsyncLocalStorage } from 'node:async_hooks';

/** Datos de la petición en curso, disponibles en cualquier punto (registros, actividad, errores). */
export interface RequestContext {
  correlationId: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function currentCorrelationId(): string | undefined {
  return requestContext.getStore()?.correlationId;
}
