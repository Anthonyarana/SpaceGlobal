// R4 fase 9: un Redis real para las pruebas de los avisos (constitución, principio VI), con un paso intermedio que se
// puede cortar para simular que está caído sin perder lo que tenía.
import { randomBytes } from 'node:crypto';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { Redis } from 'ioredis';
import { startRedisServer } from './redis-server.js';

export async function startRedis() {
  const password = randomBytes(24).toString('base64url');
  const server = await startRedisServer(password);
  const open = new Set<Socket>();
  let down = false;
  const proxy = createServer((client) => {
    if (down) return void client.destroy();
    const upstream = connect(server.port, server.host);
    for (const [from, to] of [
      [client, upstream],
      [upstream, client],
    ] as const) {
      open.add(from);
      from.on('error', () => to.destroy());
      from.on('close', () => {
        open.delete(from);
        to.destroy();
      });
      from.pipe(to);
    }
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const { port } = proxy.address() as AddressInfo;
  /** Para mirar y preparar desde la prueba: no pasa por el paso que se corta. */
  const direct = new Redis({ host: server.host, port: server.port, password });
  return {
    url: `redis://127.0.0.1:${port}`,
    password,
    direct,
    down() {
      down = true;
      for (const socket of open) socket.destroy();
    },
    up() {
      down = false;
    },
    async close() {
      direct.disconnect();
      for (const socket of open) socket.destroy();
      await new Promise((resolve) => proxy.close(resolve));
      await server.close();
    },
  };
}
