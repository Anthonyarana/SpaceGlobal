// Llamada a la API interna de otro servicio: con su token, sin seguir redirecciones y con 3 s de espera. Si no
// responde, la petición termina en 503.
import { currentCorrelationId, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';

const TIMEOUT_MS = 3000;

export const postInternal = (
  logger: Logger,
  service: string,
  target: { url: string; token: string },
  path: string,
  body: object,
): Promise<Response> => callInternal(logger, service, target, path, body);

/** Sin cuerpo es una consulta. */
export async function callInternal(
  logger: Logger,
  service: string,
  target: { url: string; token: string },
  path: string,
  body?: object,
): Promise<Response> {
  const correlationId = currentCorrelationId();
  try {
    return await fetch(`${target.url}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${target.token}`,
        'Content-Type': 'application/json',
        ...(correlationId ? { 'X-Correlation-Id': correlationId } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    logger.error({ path, reason: error instanceof Error ? error.name : 'desconocido' }, `${service} no responde`);
    throw Problems.unavailable();
  }
}
