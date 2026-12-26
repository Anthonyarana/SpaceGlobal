// T057: rutas privadas (FR-014; historia 2, escenario 5). Sin sesión vigente, lleva a /entrar recordando la página
// pedida en `?volver=`; al entrar, se vuelve a ella. Solo se vuelve a páginas de este sitio: un enlace
// /entrar?volver=https://otro.sitio no puede usarse para mandar a la persona a otra parte (redirección abierta).
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { afterAccountStep } from '@/features/invitations/pending-invitation';
import { useMe } from './api';

export const LOGIN_PATH = '/entrar';
export const RETURN_PARAM = 'volver';
export const DEFAULT_AFTER_LOGIN = '/cuenta';
/** R2B: el inicio de una cuenta interna. */
export const PANEL_PATH = '/interno';
export const LOCATION_PATH = '/cuenta/ubicacion';
/** R2 FR-009: la pregunta que se hace al terminar de crear la cuenta. */
export const WELCOME_PATH = '/bienvenida';

/** Aviso que /entrar muestra según cómo se llegó a ella. */
export type LoginNotice = 'needSession' | 'loggedOut' | 'activated';
export interface LoginLocationState {
  notice?: LoginNotice;
}

// Un origen ficticio: si al resolver la ruta el origen cambia, la ruta apuntaba a otro sitio.
const BASE = 'https://sitio.invalid';

/**
 * Una ruta de este sitio: empieza con una sola "/" ("//otro.sitio" es otro sitio) y no tiene barras invertidas
 * ni caracteres de control (los navegadores los convierten o los quitan, y pueden cambiar de sitio).
 */
function isSitePath(path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  for (const char of path) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || char === '\\') return false;
  }
  return true;
}

/**
 * Devuelve una ruta del sitio a la que volver después de entrar, o /cuenta si `value` falta o no es segura.
 * Se comprueba lo recibido y también la ruta ya normalizada: "/.//otro.sitio" o "/a/..//otro.sitio" parecen
 * rutas del sitio, pero al quitar "." y ".." quedan como "//otro.sitio". La pantalla de acceso no es destino.
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !isSitePath(value)) return DEFAULT_AFTER_LOGIN;
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== BASE) return DEFAULT_AFTER_LOGIN;
  const normalized = `${url.pathname}${url.search}${url.hash}`;
  if (!isSitePath(normalized)) return DEFAULT_AFTER_LOGIN;
  if (url.pathname === LOGIN_PATH || url.pathname.startsWith(`${LOGIN_PATH}/`)) return DEFAULT_AFTER_LOGIN;
  return normalized;
}

/** Ruta de /entrar que, al entrar, vuelve a `returnTo`. */
export function loginPathFor(returnTo: string): string {
  return `${LOGIN_PATH}?${RETURN_PARAM}=${encodeURIComponent(returnTo)}`;
}

/** A dónde va quien acaba de entrar: una cuenta interna, siempre al panel; un cliente, a la página pedida. */
export function afterLogin(accountType: 'CUSTOMER' | 'INTERNAL', returnTo: string | null): string {
  return accountType === 'INTERNAL' ? PANEL_PATH : afterAccountStep(safeReturnPath(returnTo));
}

/** Muestra `children` solo con una sesión vigente. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { t } = useTranslation('account');
  const me = useMe();
  const location = useLocation();

  if (me.isPending) {
    return <PrivatePageSkeleton label={t('account.loading')} rows={location.pathname === DEFAULT_AFTER_LOGIN ? 9 : 5} />;
  }
  if (me.isError) return <p role="alert">{t('account.unavailable')}</p>;
  if (me.data === null) {
    const state: LoginLocationState = { notice: 'needSession' };
    return <Navigate to={loginPathFor(`${location.pathname}${location.search}${location.hash}`)} replace state={state} />;
  }
  // R2B FR-006: estas páginas son de clientes.
  if (me.data.accountType === 'INTERNAL') return <Navigate to={PANEL_PATH} replace />;
  // R2 FR-007: una cuenta sin país lo completa antes de cualquier otra página privada.
  if (me.data.countryRequired && location.pathname !== LOCATION_PATH) return <Navigate to={LOCATION_PATH} replace />;
  return children;
}

/**
 * Para /entrar y /registro: con una sesión abierta no tiene sentido entrar ni registrarse otra vez, así que lleva a
 * la página pedida en `?volver=` (si es del sitio) o a /cuenta. Mientras se consulta la sesión, o si el servicio no
 * responde, se muestra la pantalla normal. Justo después de cerrar sesión no se redirige: los datos de la sesión
 * cerrada se olvidan al llegar a /entrar.
 */
export function RedirectIfSession({ children, afterSignUp }: { children: ReactNode; afterSignUp?: string }) {
  const me = useMe();
  // Si la sesión empezó en esta pantalla (cuenta recién creada), se va a `afterSignUp` y no a /cuenta.
  const [startedSignedOut, setStartedSignedOut] = useState(false);
  if (me.data === null && !startedSignedOut) setStartedSignedOut(true);
  const location = useLocation();
  // Tras cerrar sesión o activar otra cuenta, /entrar se muestra aunque quede una sesión en la memoria.
  const notice = (location.state as LoginLocationState | null)?.notice;
  if (me.data && notice !== 'loggedOut' && notice !== 'activated') {
    const returnTo = new URLSearchParams(location.search).get(RETURN_PARAM);
    // R2 FR-047: con un enlace de invitación pendiente en la pestaña, se vuelve a él.
    const target =
      startedSignedOut && afterSignUp ? afterAccountStep(afterSignUp) : afterLogin(me.data.accountType, returnTo);
    return <Navigate to={target} replace />;
  }
  return children;
}
