// Cookie de sesión (research.md §5): __Host-sg_session, HttpOnly, Secure, SameSite=Lax, Path=/.
// El prefijo __Host- obliga al navegador a exigir Secure, Path=/ y ningún Domain.
import { SESSION_COOKIE } from '@spaceglobal/service-kit';

export { readCookie, SESSION_COOKIE } from '@spaceglobal/service-kit';

export function sessionCookie(token: string, expiresAt: Date, now: Date): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / 1000));
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
