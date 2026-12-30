// R4 fase 5: reservas falsa para lo que organizaciones le pregunta antes de un cambio. Exige su token, como la real.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export async function startReservationsStub() {
  const token = 'token-de-organizaciones-ante-reservas-01234';
  const stub = {
    asked: [] as Array<Record<string, unknown>>,
    finished: [] as Array<{ changeId: string; applied: boolean }>,
    down: false,
    /** Con qué se responde en lugar de dar el permiso. */
    refuse: undefined as { status: number; body: unknown } | undefined,
    /** Cuántas veces seguidas hay otro cambio en curso. */
    busy: 0,
    /** Para hacer algo mientras organizaciones espera el permiso. */
    meanwhile: undefined as (() => Promise<void> | void) | undefined,
  };
  const server = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      const answer = async (): Promise<{ status: number; body?: unknown }> => {
        if (stub.down) return { status: 503 };
        if (req.headers.authorization !== `Bearer ${token}`) return { status: 403 };
        if (req.url === '/internal/changes/finish') {
          stub.finished.push(body as { changeId: string; applied: boolean });
          return { status: 204 };
        }
        if (req.url !== '/internal/changes/prepare') return { status: 404 };
        if (stub.busy > 0) {
          stub.busy -= 1;
          return { status: 503, body: { code: 'CHANGE_BUSY' } };
        }
        stub.asked.push(body);
        await stub.meanwhile?.();
        return stub.refuse ?? { status: 200, body: { changeId: randomUUID() } };
      };
      const found = await answer();
      res.writeHead(found.status, { 'Content-Type': 'application/json' });
      res.end(found.body === undefined ? '' : JSON.stringify(found.body));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return Object.assign(stub, {
    token,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  });
}
