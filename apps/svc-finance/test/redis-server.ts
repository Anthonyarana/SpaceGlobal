// El servidor, igual que en compose.yaml: la misma imagen, con contraseña.
import { GenericContainer, Wait } from 'testcontainers';

export const REDIS_IMAGE = 'redis:8.12.2-trixie';

export async function startRedisServer(password: string) {
  const container = await new GenericContainer(REDIS_IMAGE)
    .withExposedPorts(6379)
    .withCommand(['redis-server', '--requirepass', password, '--maxmemory-policy', 'noeviction'])
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
    .start();
  return {
    host: container.getHost(),
    port: container.getMappedPort(6379),
    close: async () => void (await container.stop()),
  };
}
