// Qué se muestra de cada código del historial. Un código sin texto no se enseña nunca tal cual (FR-027).
import type { ActivityEntry } from '@spaceglobal/contracts';
import type { TFunction } from 'i18next';

type T = TFunction<'staff'>;
const LEGAL = /^(TERMINOS|PRIVACIDAD)_(\d+)_(\d+)$/;

/** El texto de una clave armada con un código, o `fallback` si no existe. */
function known(t: T, key: string, fallback: string | null): string | null {
  const text = t(key as 'history.title', { defaultValue: '' });
  return text || fallback;
}

export const actionText = (t: T, action: string) => known(t, `history.action.${action}`, t('history.unknownAction'))!;

export function reasonText(t: T, reason: string | null): string | null {
  if (!reason) return null;
  const legal = LEGAL.exec(reason);
  if (legal) return known(t, `history.legal.${legal[1]}`, null)?.concat(` ${legal[2]}.${legal[3]}`) ?? null;
  return known(t, `history.reason.${reason}`, null);
}

export function permissionsText(t: T, codes: ActivityEntry['added']): string {
  return codes.map((code) => known(t, `roles.permission.${code}`, t('history.unknownPermission'))).join(', ');
}
