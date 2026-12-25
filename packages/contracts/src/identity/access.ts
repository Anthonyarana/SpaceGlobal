// R2B (spec 003, FR-001 a FR-006): tipo de cuenta y permisos internos. Los códigos son los de identidad.permiso.
import { z } from 'zod';

export const accountTypeSchema = z.enum(['CUSTOMER', 'INTERNAL']);
export type AccountType = z.infer<typeof accountTypeSchema>;

export const PERMISSIONS = [
  'CUENTAS_ADMINISTRAR',
  'HISTORIAL_VER',
  'CLIENTES_BLOQUEAR',
  'NEGOCIOS_VER',
  'DOCUMENTOS_REVISAR',
  'NEGOCIOS_DECIDIR',
] as const;
export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

/**
 * Campos que R2B agrega a `me` y `verify`. Si faltan, la cuenta es de cliente y sin permisos: así los consumidores y
 * las pruebas de R1 y R2 siguen valiendo. Identidad siempre los envía.
 */
export const accessFields = {
  accountType: accountTypeSchema.default('CUSTOMER'),
  permissions: z.array(permissionSchema).default([]),
};
