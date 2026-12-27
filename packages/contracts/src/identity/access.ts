// R2B (spec 003, FR-001 a FR-006): tipo de cuenta y permisos internos. Los códigos son los de identidad.permiso.
import { z } from 'zod';

export const accountTypeSchema = z.enum(['CUSTOMER', 'INTERNAL']);
export type AccountType = z.infer<typeof accountTypeSchema>;

export const PERMISSIONS = [
  'CUENTAS_ADMINISTRAR',
  'ROLES_ADMINISTRAR',
  'TEXTOS_LEGALES_ADMINISTRAR',
  'HISTORIAL_VER',
  'CLIENTES_BLOQUEAR',
  'NEGOCIOS_VER',
  'DOCUMENTOS_REVISAR',
  'NEGOCIOS_DECIDIR',
] as const;
export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

/** Solo del administrador general (FR-035). La base también lo impide. */
export const RESERVED_PERMISSIONS = [
  'CUENTAS_ADMINISTRAR',
  'ROLES_ADMINISTRAR',
  'TEXTOS_LEGALES_ADMINISTRAR',
] as const satisfies Permission[];
/** Los que se pueden elegir al crear o cambiar un rol: acciones, no tablas. La lista la define el código. */
export const ASSIGNABLE_PERMISSIONS = [
  'HISTORIAL_VER',
  'CLIENTES_BLOQUEAR',
  'NEGOCIOS_VER',
  'DOCUMENTOS_REVISAR',
  'NEGOCIOS_DECIDIR',
] as const satisfies Permission[];
export const assignablePermissionSchema = z.enum(ASSIGNABLE_PERMISSIONS);
export type AssignablePermission = z.infer<typeof assignablePermissionSchema>;

/**
 * Campos que R2B agrega a `me` y `verify`. Si faltan, la cuenta es de cliente y sin permisos: así los consumidores y
 * las pruebas de R1 y R2 siguen valiendo. Identidad siempre los envía.
 */
export const accessFields = {
  accountType: accountTypeSchema.default('CUSTOMER'),
  permissions: z.array(permissionSchema).default([]),
};
