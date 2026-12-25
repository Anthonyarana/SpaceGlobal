// R2 T203: valor del enlace (256 bits) y su SHA-256. En la base solo queda la huella (data-model.md:
// invitacion.token_hash). Con 256 bits al azar no hace falta clave ni sal.
import { createHash, randomBytes } from 'node:crypto';
import { toBytes } from '@spaceglobal/service-kit';

export const hashInvitationToken = (token: string) => toBytes(createHash('sha256').update(token, 'ascii').digest());

export function newInvitationToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashInvitationToken(token) };
}
