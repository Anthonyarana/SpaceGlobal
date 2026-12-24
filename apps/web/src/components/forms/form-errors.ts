import type { TFunction } from 'i18next';

/**
 * Traduce un código de error de campo (de Zod o del servidor) a un texto del archivo de idioma, con un
 * mensaje general del campo y, si no existe, uno común.
 */
export function fieldMessage(t: TFunction<'account'>, field: string, code: string | undefined): string {
  const keys = [`errors.${field}.${code ?? 'default'}`, `errors.${field}.default`, 'errors.default'];
  return t(keys);
}

/** Error de Zod a código: los errores propios traen el código como mensaje; los demás, su código de Zod. */
export const zodCodeMap = (issue: { readonly code: string }) => ({ message: issue.code });
