// T057: rutas privadas (FR-014; historia 2, escenario 5). Sin sesión vigente, lleva a /entrar recordando la página
// pedida en `?volver=`; al entrar, se vuelve a ella. Solo se vuelve a páginas de este sitio: un enlace
// /entrar?volver=https://otro.sitio no puede usarse para mandar a la persona a otra parte (redirección abierta).
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import { useMe } from './api';

export const LOGIN_PATH = '/entrar';
export const RETURN_PARAM = 'volver';
export const DEFAULT_AFTER_LOGIN = '/cuenta';

/** Aviso que /entrar muestra según cómo se llegó a ella. */
export type LoginNotice = 'needSession' | 'loggedOut';
export interface LoginLocationState {
  notice?: LoginNotice;
}

// Un origen ficticio: si al resolver la ruta el origen cambia, la ruta apuntaba a otro sitio.
const BASE = 'https://sitio.invalid';

/**
 * Devuelve una ruta del sitio a la que volver después de entrar, o /cuenta si `value` falta o no es segura.
 * Se rechazan: lo que no empieza con una sola "/" ("//otro.sitio" es otro sitio), las barras invertidas y los
 * caracteres de control (los navegadores los convierten o los quitan), y la propia pantalla de acceso.
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return DEFAULT_AFTER_LOGIN;
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || char === '\\') return DEFAULT_AFTER_LOGIN;
  }
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== BASE) return DEFAULT_AFTER_LOGIN;
  if (url.pathname === LOGIN_PATH || url.pathname.startsWith(`${LOGIN_PATH}/`)) return DEFAULT_AFTER_LOGIN;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Ruta de /entrar que, al entrar, vuelve a `returnTo`. */
export function loginPathFor(returnTo: string): string {
  return `${LOGIN_PATH}?${RETURN_PARAM}=${encodeURIComponent(returnTo)}`;
}

/** Muestra `children` solo con una sesión vigente. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useTranslation('account');
  const me = useMe();
  const location = useLocation();

  if (me.isError && me.error.status === 401) {
    const state: LoginLocationState = { notice: 'needSession' };
    return <Navigate to={loginPathFor(`${location.pathname}${location.search}${location.hash}`)} replace state={state} />;
  }
  if (me.isPending) return <p role="status">{t('account.loading')}</p>;
  if (me.isError) return <p role="alert">{t('account.unavailable')}</p>;
  return children;
}
