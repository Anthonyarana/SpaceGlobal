// Reloj inyectable: las pruebas de vencimiento y bloqueo usan un reloj controlado (SC-004, SC-006).
// La implementación vive en @spaceglobal/service-kit (R2 T108).
export { CLOCK, FixedClock, SystemClock, type Clock } from '@spaceglobal/service-kit';
