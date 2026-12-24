// Identificador de correlación: une la petición, sus registros y su registro de actividad (FR-027).
// La implementación vive en @spaceglobal/service-kit (R2 T104).
export { CORRELATION_HEADER, CorrelationIdMiddleware, resolveCorrelationId } from '@spaceglobal/service-kit';
