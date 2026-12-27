// R2B fase 3B (FR-033 a FR-037): roles internos creados desde el panel.
import { z } from 'zod';
import { assignablePermissionSchema, permissionSchema } from './access.js';

/** Los niveles de la base (identidad.rol). */
export const ROLE_LEVELS = ['OPERATIVO', 'TACTICO', 'ESTRATEGICO'] as const;
export const roleLevelSchema = z.enum(ROLE_LEVELS);
export type RoleLevel = z.infer<typeof roleLevelSchema>;

/** Sin caracteres de control ni invisibles: dos nombres no pueden verse iguales y ser distintos. */
const VISIBLE = /^[^\p{Cc}\p{Cf}]*$/u;
/** Revisar o decidir sobre un negocio necesita verlo: un rol con lo uno y sin lo otro no serviría para nada. */
const NEEDS_VIEW: readonly string[] = ['DOCUMENTOS_REVISAR', 'NEGOCIOS_DECIDIR'];

const roleFields = {
  name: z.string().trim().min(3).max(60).regex(VISIBLE),
  description: z.string().trim().max(200).regex(VISIBLE),
  level: roleLevelSchema,
  permissions: z
    .array(assignablePermissionSchema)
    .min(1)
    .refine((list) => new Set(list).size === list.length)
    .transform((list) =>
      list.some((p) => NEEDS_VIEW.includes(p)) && !list.includes('NEGOCIOS_VER') ? [...list, 'NEGOCIOS_VER' as const] : list,
    ),
};
const version = z.number().int().positive();

export const createRoleSchema = z.strictObject(roleFields);
export type CreateRole = z.infer<typeof createRoleSchema>;
export const updateRoleSchema = z.strictObject({ ...roleFields, version });
export type UpdateRole = z.infer<typeof updateRoleSchema>;
export const roleVersionSchema = z.strictObject({ version });
export type RoleVersion = z.infer<typeof roleVersionSchema>;

export const internalRoleSchema = z.strictObject({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string(),
  level: roleLevelSchema,
  active: z.boolean(),
  /** El de administrador general no se cambia ni se desactiva. */
  protected: z.boolean(),
  permissions: z.array(permissionSchema),
  /** Cuántas personas sin desactivar lo tienen ahora. */
  people: z.number().int(),
  version,
});
export type InternalRole = z.infer<typeof internalRoleSchema>;
export const internalRoleListSchema = z.strictObject({ roles: z.array(internalRoleSchema) });
export type InternalRoleList = z.infer<typeof internalRoleListSchema>;

export const RoleProblemCode = {
  ROLE_CHANGED: 'ROLE_CHANGED',
  ROLE_NAME_TAKEN: 'ROLE_NAME_TAKEN',
  ROLE_PROTECTED: 'ROLE_PROTECTED',
} as const;
