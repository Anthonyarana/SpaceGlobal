// Errores con formato RFC 9457 (application/problem+json). Contrato: components.schemas.Problem.
// La implementación vive en @spaceglobal/service-kit (R2 T103); esta ruta se conserva para el resto del servicio.
export { ProblemException, Problems, problemType, type ProblemOptions } from '@spaceglobal/service-kit';
