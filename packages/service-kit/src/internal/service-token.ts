// R2 T158 (compartido desde R3): solo entra quien presenta un token de servicio, y sabe quién es. Se comparan
// huellas, en tiempo constante. Cada par de servicios tiene su propio token.
import { createHash, timingSafeEqual } from 'node:crypto';
import { ProblemException } from '../http/problem.js';
import { isInternalRequest } from './internal-listener.js';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Devuelve una función que dice qué servicio llama, o rechaza la petición. */
export function serviceCallers<Name extends string>(tokens: Record<Name, string>) {
  const expected = (Object.entries(tokens) as Array<[Name, string]>).map(
    ([name, token]) => [name, digest(`Bearer ${token}`)] as const,
  );
  return (req: { headers: { authorization?: string | undefined } }): Name => {
    if (isInternalRequest(req)) {
      const given = digest(req.headers.authorization ?? '');
      for (const [name, value] of expected) if (timingSafeEqual(given, value)) return name;
    }
    throw new ProblemException({ status: 403, code: 'SERVICE_TOKEN_INVALID', title: 'No autorizado' });
  };
}
