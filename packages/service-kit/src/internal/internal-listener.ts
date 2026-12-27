// R2 T158 (compartido desde R3 T405): segundo puerto, solo para la red interna de Docker (research §6). Es la misma
// aplicación (una sola conexión a la base), pero cada puerto sirve únicamente lo suyo: /internal/* solo por aquí y
// nada más por aquí.
import { createServer, type Server } from 'node:http';
import type { OnApplicationShutdown } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const INTERNAL = Symbol('internalListener');
type Marked = { [INTERNAL]?: boolean };

export const isInternalRequest = (req: unknown): boolean => (req as Marked)[INTERNAL] === true;

/** Antes de las rutas: la ruta y el puerto deben corresponder; si no, 404 como cualquier ruta desconocida. */
export function separatePorts(req: Request, res: Response, next: NextFunction): void {
  const path = req.path.toLowerCase();
  const internalPath = path === '/internal' || path.startsWith('/internal/');
  if (internalPath === isInternalRequest(req)) return next();
  res.status(404).type('application/problem+json').send({ type: 'about:blank', title: 'No encontrado', status: 404 });
}

// Sin @Injectable: no recibe nada en el constructor, así que Nest la crea igual.
export class InternalListener implements OnApplicationShutdown {
  private server: Server | undefined;

  /** Devuelve el puerto en el que quedó escuchando (con 0, el sistema elige uno: pruebas). */
  async listen(app: { getHttpAdapter(): { getInstance(): unknown } }, port: number, host = '0.0.0.0'): Promise<number> {
    const handler = app.getHttpAdapter().getInstance() as (req: unknown, res: unknown) => void;
    const server = createServer((req, res) => {
      (req as Marked)[INTERNAL] = true;
      handler(req, res);
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
    return (server.address() as { port: number }).port;
  }

  async onApplicationShutdown(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server?.listening) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
