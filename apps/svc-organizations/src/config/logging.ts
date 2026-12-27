// R2 T207: registrador de svc-organizations. Además de los campos comunes de @spaceglobal/service-kit (que ya
// incluyen `token`, `sessionToken`, correo, nombre, teléfono e IP), oculta los datos de la empresa y de los
// establecimientos (FR-033; research.md §7; constitución, principio IX, regla 5).
// Las variantes de mayúsculas, "snake_case", "kebab-case", espacios y tildes las cubre la normalización del paquete
// ("razón_social" = "razonSocial"); aquí se listan solo los nombres distintos, incluidas las columnas de la base.
import { createLogger as createServiceLogger } from '@spaceglobal/service-kit';
import type { DestinationStream, Logger } from 'pino';

export const ORGANIZATIONS_SENSITIVE_KEYS: readonly string[] = [
  // API (contracts/organizations-api.yaml)
  'legalName',
  'taxId',
  'address',
  // Invitaciones: el enlace lleva el valor secreto y su huella tampoco se registra (FR-024)
  'link',
  'enlace',
  'tokenHash',
  // Motivos que escribe el personal (spec 003, FR-021)
  'note',
  'observation',
  'motivoCifrado',
  'observacionCifrada',
  'reasonEncrypted',
  'observationEncrypted',
  // Español y columnas de la base (data-model.md §2)
  'razonSocial',
  'razonSocialCifrada',
  'ruc',
  'identificacion',
  'identificacionCifrada',
  'identificacionIndice',
  'direccion',
  'direccionCifrada',
  // "nombre" (p. ej. de un establecimiento) ya está en la lista común.
];

export function createLogger(level = 'info', destination?: DestinationStream): Logger {
  return createServiceLogger(level, destination, {
    service: 'svc-organizations',
    sensitiveKeys: ORGANIZATIONS_SENSITIVE_KEYS,
  });
}
