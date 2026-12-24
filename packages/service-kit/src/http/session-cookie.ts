// Lectura de la cookie de sesión, común a los servicios que la reciben (R1 research.md §5).
export const SESSION_COOKIE = '__Host-sg_session';

/** Lee una cookie del encabezado Cookie sin dependencias externas. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}
