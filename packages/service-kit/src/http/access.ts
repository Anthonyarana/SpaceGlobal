// R2B T306 (spec 003, FR-005 y FR-006): qué cuentas pueden usar una ruta. La usan las guardas de sesión de los dos
// servicios. Sin marca, una ruta privada es de clientes: lo que se programe después queda cerrado al personal.
import { SetMetadata } from '@nestjs/common';
import type { AccountType, Permission } from '@spaceglobal/contracts';
import { Problems } from './problem.js';

export const ACCESS_RULE = 'accessRule';
export type AccessRule = 'anyAccount' | { permission: Permission };

/** La cuenta propia: la usan clientes y personal. */
export const AnyAccount = () => SetMetadata(ACCESS_RULE, 'anyAccount' satisfies AccessRule);
/** Solo el personal con ese permiso. */
export const RequirePermission = (permission: Permission) => SetMetadata(ACCESS_RULE, { permission } satisfies AccessRule);

/** Sin acceso responde 404, igual que una ruta que no existe. */
export function assertAccess(
  rule: AccessRule | undefined,
  account: { accountType: AccountType; permissions: readonly Permission[] },
): void {
  const allowed =
    rule === 'anyAccount' ||
    (rule === undefined
      ? account.accountType === 'CUSTOMER'
      : account.accountType === 'INTERNAL' && account.permissions.includes(rule.permission));
  if (!allowed) throw Problems.notFound();
}
