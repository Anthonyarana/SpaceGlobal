// R2 T212: el enlace pendiente de una pestaña (FR-047). El valor es un secreto: solo se guarda en `sessionStorage`,
// nunca en `localStorage`, cookies, la dirección ni la consola. Se olvida al aceptar, rechazar, cerrar sesión o si
// ya no sirve.
export const INVITATION_PATH = '/invitacion';
export const INVITATION_KEY = 'sg.invitation.token';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** El valor que trae el fragmento `#t=…`; `''` si el fragmento no tiene la forma de un enlace. */
export function tokenFromHash(hash: string): string | null {
  if (!hash.startsWith('#t=')) return null;
  const value = hash.slice(3);
  return TOKEN.test(value) ? value : '';
}

export function savePendingInvitation(token: string): void {
  try {
    window.sessionStorage.setItem(INVITATION_KEY, token);
  } catch {
    // Sin almacenamiento, la persona tendrá que abrir el enlace otra vez.
  }
}

export function readPendingInvitation(): string | null {
  try {
    const value = window.sessionStorage.getItem(INVITATION_KEY);
    return value && TOKEN.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function forgetPendingInvitation(): void {
  try {
    window.sessionStorage.removeItem(INVITATION_KEY);
  } catch {
    // No había nada guardado.
  }
}

/** A dónde ir al terminar de entrar, crear la cuenta o completar el país: con un enlace pendiente, a él. */
export const afterAccountStep = (otherwise: string): string =>
  readPendingInvitation() ? INVITATION_PATH : otherwise;
