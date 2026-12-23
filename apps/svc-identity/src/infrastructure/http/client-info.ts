import type { Request } from 'express';

/**
 * Dirección real del cliente y agente de usuario. Express calcula `req.ip` a partir de X-Forwarded-For solo
 * para los saltos de proxy de confianza (`trust proxy`); el gateway reemplaza esa cabecera con la dirección
 * real, así el cliente no puede falsearla (research.md §8).
 */
export interface ClientInfo {
  ip: string | undefined;
  userAgent: string | undefined;
}

export function clientInfo(req: Request): ClientInfo {
  const raw = req.ip ?? req.socket.remoteAddress;
  // Las direcciones IPv4 llegan a veces como IPv6 mapeadas (::ffff:192.0.2.10).
  const ip = raw?.startsWith('::ffff:') ? raw.slice(7) : raw;
  const ua = req.headers['user-agent'];
  return { ip, userAgent: ua ? ua.slice(0, 255) : undefined };
}
