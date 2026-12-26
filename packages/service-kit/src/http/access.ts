// R2B T306 (spec 003, FR-005 y FR-006): qué cuentas pueden usar una ruta. La usan las guardas de sesión de los dos
// servicios. Sin marca, una ruta privada es de clientes: lo que se programe después queda cerrado al personal.
import { SetMetadata } from '@nestjs/common';
import type { AccountType, Permission } from '@spaceglobal/contracts';
import { Problems } from './problem.js';

export const ACCESS_RULE = 'accessRule';
export type AccessRule = 'anyAccount' | 'internalAccount' | { permission: Permission };

/** La cuenta propia: la usan clientes y personal. */
export const AnyAccount = () => SetMetadata(ACCESS_RULE, 'anyAccount' satisfies AccessRule);
/** Solo el personal con ese permiso. */
export const RequirePermission = (permission: Permission) => SetMetadata(ACCESS_RULE, { permission } satisfies AccessRule);

/** Cualquier cuenta interna, tenga el rol que tenga: la entrada al panel. */
export const InternalAccount = () => SetMetadata(ACCESS_RULE, 'internalAccount' satisfies AccessRule);

/** Las rutas del personal no delatan que existen: ante cualquier rechazo responden 404 (FR-005). */
export const isStaffRule = (rule: AccessRule | undefined): boolean => rule !== undefined && rule !== 'anyAccount';

// Claves con las que NestJS marca las rutas y sus guardas.
const PATH_METADATA = 'path';
const GUARDS_METADATA = '__guards__';
type Target = abstract new (...args: never[]) => unknown;

/**
 * Rutas marcadas (`@AnyAccount`, `@InternalAccount`, `@RequirePermission`) que no tienen la guarda de sesión: la marca
 * sola no protege nada y la ruta quedaría abierta. La usa una prueba de cada servicio con todos sus controladores.
 */
export function unguardedRoutes(controllers: readonly Target[], sessionGuard: Target): string[] {
  const guarded = (target: object) =>
    ((Reflect.getMetadata(GUARDS_METADATA, target) as unknown[] | undefined) ?? []).some(
      (guard) => guard === sessionGuard || guard instanceof sessionGuard,
    );
  const found: string[] = [];
  for (const controller of controllers) {
    for (let proto = controller.prototype as object; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto) as object) {
      // El constructor es la propia clase: su "path" es el del controlador, no una ruta.
      for (const name of Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor')) {
        const handler = Object.getOwnPropertyDescriptor(proto, name)?.value as unknown;
        if (typeof handler !== 'function' || !Reflect.hasMetadata(PATH_METADATA, handler)) continue;
        const rule = (Reflect.getMetadata(ACCESS_RULE, handler) ?? Reflect.getMetadata(ACCESS_RULE, controller)) as
          | AccessRule
          | undefined;
        if (rule !== undefined && !guarded(handler) && !guarded(controller)) found.push(`${controller.name}.${name}`);
      }
    }
  }
  return found;
}

/** Sin acceso responde 404, igual que una ruta que no existe. */
export function assertAccess(
  rule: AccessRule | undefined,
  account: { accountType: AccountType; permissions: readonly Permission[] },
): void {
  const internal = account.accountType === 'INTERNAL';
  const allowed =
    rule === 'anyAccount' ||
    (rule === undefined
      ? account.accountType === 'CUSTOMER'
      : internal && (rule === 'internalAccount' || account.permissions.includes(rule.permission)));
  if (!allowed) throw Problems.notFound();
}
